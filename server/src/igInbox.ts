/**
 * Instagram: входящие личные сообщения — наблюдение за диалогами и очередь
 * событий для приложения (как у Телеграма).
 *
 * Сервер раз в ~12 секунд спрашивает у сайта список диалогов
 * (/api/ig/chats): если в диалоге появилось новое входящее сообщение (не от
 * владельца), он догружает последние сообщения переписки и кладёт входящие в
 * очередь. Приложение забирает их long-poll'ом /api/ig/inbox, показывает
 * уведомление и, если включён автоответ, агент сам отвечает инструментом
 * instagram (action send). Первый запуск запоминает текущую переписку и не
 * рассылает старые сообщения. Токен остаётся на сайте и сюда не приходит.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { up } from './igMeta.js';

export interface IgIncomingEvent {
  seq: number;
  chatId: string;
  chat: string;
  account?: string | null;
  userId: string | null;
  username: string | null;
  name: string | null;
  messageId: string;
  text: string;
  at: string | null;
  attachments: { type: string; url: string | null }[];
  receivedAt: number;
}

interface IgWatchCfg {
  notify?: boolean;
  autoReply?: boolean;
}

interface IgState {
  seen: string[];
  lastPollAt: number;
}

const INBOX_MAX = 200;
const SEEN_MAX = 5000;
const POLL_EVERY_MS = 12000;
const MIN_POLL_GAP_MS = 4000;
const OVERLAP_MS = 120000;
const CLAIM_TTL_MS = 5 * 60 * 1000;

const inbox: IgIncomingEvent[] = [];
let inboxSeq = 0;
const inboxWaiters = new Set<() => void>();
let state: IgState | null = null;
let cfg: IgWatchCfg | null = null;
let lastPollAttempt = 0;
let polling = false;
let lastError = '';
let watchTimer: ReturnType<typeof setInterval> | null = null;
const claims = new Map<string, number>();

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function igDir(): string {
  return join(dataRoot(), 'instagram');
}
function cfgFile(): string {
  return join(igDir(), 'watch.json');
}
function stateFile(): string {
  return join(igDir(), 'state.json');
}

function loadCfg(): IgWatchCfg {
  if (cfg) return cfg;
  try {
    const raw: any = JSON.parse(readFileSync(cfgFile(), 'utf8'));
    cfg = raw && typeof raw === 'object' ? raw : {};
  } catch {
    cfg = {};
  }
  return cfg ?? {};
}
function saveCfg(next: IgWatchCfg): void {
  cfg = next;
  try {
    mkdirSync(igDir(), { recursive: true });
    writeFileSync(cfgFile(), JSON.stringify(next), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* не смогли сохранить настройки — переживём до перезапуска */
  }
}

function loadState(): IgState {
  if (state) return state;
  try {
    const raw: any = JSON.parse(readFileSync(stateFile(), 'utf8'));
    const seen = Array.isArray(raw?.seen) ? raw.seen.map((x: unknown) => String(x)).filter(Boolean) : [];
    state = { seen, lastPollAt: Number(raw?.lastPollAt) || 0 };
  } catch {
    state = { seen: [], lastPollAt: 0 };
  }
  return state;
}
function saveState(): void {
  const st = loadState();
  if (st.seen.length > SEEN_MAX) st.seen = st.seen.slice(st.seen.length - SEEN_MAX);
  try {
    mkdirSync(igDir(), { recursive: true });
    writeFileSync(stateFile(), JSON.stringify(st), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* не смогли сохранить — после перезапуска возможен повтор */
  }
}

function watchEnabled(c: IgWatchCfg): boolean {
  return c.notify !== false || c.autoReply !== false;
}

function wakeInbox(): void {
  for (const fn of [...inboxWaiters]) {
    try {
      fn();
    } catch {
      /* слушатель уже закрыт */
    }
  }
  inboxWaiters.clear();
}

function str(v: unknown): string | null {
  const s = v === null || v === undefined ? '' : String(v).trim();
  return s ? s : null;
}

function seenHas(id: string): boolean {
  return loadState().seen.includes(id);
}
function seenAdd(id: string): void {
  const st = loadState();
  if (id && !st.seen.includes(id)) st.seen.push(id);
}

function pushEvent(ev: Omit<IgIncomingEvent, 'seq' | 'receivedAt'>): void {
  const full: IgIncomingEvent = { seq: ++inboxSeq, ...ev, receivedAt: Date.now() };
  inbox.push(full);
  while (inbox.length > INBOX_MAX) inbox.shift();
  wakeInbox();
}

function timeMs(at: string | null): number {
  if (!at) return 0;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : 0;
}

function attachmentsOf(m: any): { type: string; url: string | null }[] {
  const list = Array.isArray(m?.attachments) ? m.attachments : [];
  return list.map((a: any) => ({ type: String(a?.type ?? 'attachment'), url: str(a?.url) }));
}

async function pollOnce(): Promise<void> {
  const c = loadCfg();
  if (!watchEnabled(c)) return;
  const now = Date.now();
  if (polling) return;
  if (now - lastPollAttempt < MIN_POLL_GAP_MS) return;
  lastPollAttempt = now;
  polling = true;
  try {
    const res = await up('/api/ig/chats?limit=20', { method: 'GET' }, 20000);
    if (!res.ok) {
      lastError = res.error || 'не удалось прочитать диалоги';
      return;
    }
    const d: any = res.data ?? {};
    if (d.connected === false) {
      lastError = d.error ? String(d.error) : 'Instagram не подключён';
      return;
    }
    if (d.need_permission && !Array.isArray(d.chats)) {
      lastError = String(d.error || 'нет доступа к переписке Instagram');
      return;
    }
    lastError = '';
    const st = loadState();
    const firstRun = !st.lastPollAt;
    const chats: any[] = Array.isArray(d.chats) ? d.chats : [];
    const account = d.account?.username ? String(d.account.username) : null;
    for (const chat of chats) {
      const chatId = String(chat?.id ?? '').trim();
      const last = chat?.last;
      const lastId = last && last.id ? String(last.id) : '';
      if (!chatId || !lastId) continue;
      if (seenHas('last:' + lastId)) continue;
      // Первый запуск: запоминаем текущую переписку без рассылки старых сообщений.
      if (firstRun) {
        seenAdd('last:' + lastId);
        continue;
      }
      if (last.from_me) {
        seenAdd('last:' + lastId);
        continue;
      }
      // В диалоге новое входящее: догружаем последние сообщения и берём всё
      // входящее после прошлой проверки, что ещё не видели.
      const mr = await up('/api/ig/messages?chat=' + encodeURIComponent(chatId) + '&limit=15', { method: 'GET' }, 20000);
      const list: any[] = mr.ok && Array.isArray(mr.data?.messages) ? mr.data.messages : [];
      const since = st.lastPollAt - OVERLAP_MS;
      const fresh: any[] = [];
      for (const m of list) {
        const id = String(m?.id ?? '');
        if (!id || m?.from_me || seenHas('msg:' + id)) continue;
        const t = timeMs(str(m?.at));
        if (t && t < since) {
          seenAdd('msg:' + id);
          continue;
        }
        fresh.push(m);
      }
      fresh.sort((a, b) => timeMs(str(a?.at)) - timeMs(str(b?.at)));
      for (const m of fresh) {
        const id = String(m.id);
        seenAdd('msg:' + id);
        pushEvent({
          chatId,
          chat: chatId,
          account,
          userId: str(chat?.user_id),
          username: str(chat?.username),
          name: str(chat?.name),
          messageId: id,
          text: String(m?.text ?? ''),
          at: str(m?.at),
          attachments: attachmentsOf(m),
        });
      }
      seenAdd('last:' + lastId);
    }
    st.lastPollAt = Date.now();
    saveState();
  } catch (e) {
    lastError = (e as Error)?.message ?? 'сбой опроса Instagram';
  } finally {
    polling = false;
  }
}

/** Запустить фоновое наблюдение за входящими Instagram. */
export function startIgWatch(): void {
  if (watchTimer) return;
  void pollOnce();
  watchTimer = setInterval(() => void pollOnce(), POLL_EVERY_MS);
  try {
    watchTimer.unref?.();
  } catch {
    /* не Node-таймер */
  }
}

export interface IgInboxPoll {
  ok: true;
  events: IgIncomingEvent[];
  cursor: number;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
  lastError: string;
}

/** Отдать новые входящие после cursor. Без after — только запомнить позицию. */
export async function pollIgInbox(afterRaw?: unknown, waitRaw?: unknown): Promise<IgInboxPoll> {
  const c = loadCfg();
  // Опрос Instagram (запросы к сайту идти могут долго) идёт за кадром и не
  // задерживает long-poll: найденные входящие сами разбудят ожидание.
  if (watchEnabled(c)) {
    try {
      void pollOnce();
    } catch {
      /* сбой опроса — просто отдадим, что уже есть */
    }
  }
  const waitMs = Math.min(25000, Math.max(0, Number(waitRaw) || 0));
  const afterNum = afterRaw === undefined || afterRaw === null || afterRaw === '' ? NaN : Number(afterRaw);
  const hasAfter = Number.isFinite(afterNum);
  const baseline = !hasAfter ? inboxSeq : afterNum > inboxSeq ? 0 : afterNum;
  const snapshot = () => inbox.filter((e) => e.seq > baseline).slice(0, 50);
  let events = snapshot();
  if (!events.length && waitMs > 0) {
    await new Promise<void>((resolveWait) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        inboxWaiters.delete(finish);
        resolveWait();
      };
      const t = setTimeout(finish, waitMs);
      try {
        t.unref?.();
      } catch {
        /* не Node-таймер */
      }
      inboxWaiters.add(finish);
    });
    events = snapshot();
  }
  const fresh = loadCfg();
  return {
    ok: true,
    events,
    cursor: events.length ? events[events.length - 1].seq : baseline,
    notify: fresh.notify !== false,
    autoReply: fresh.autoReply !== false,
    watching: watchTimer !== null,
    lastError,
  };
}

/** Настройки уведомлений и автоответа агента в Instagram. */
export function setIgWatch(patch: { notify?: unknown; autoReply?: unknown }): {
  ok: true;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
  lastError: string;
} {
  const c = loadCfg();
  if (patch.notify !== undefined) {
    const off = patch.notify === false || patch.notify === 'false' || patch.notify === 0 || patch.notify === '0';
    if (off) c.notify = false;
    else delete c.notify;
  }
  if (patch.autoReply !== undefined) {
    const on = patch.autoReply === true || patch.autoReply === 'true' || patch.autoReply === 1 || patch.autoReply === '1';
    if (on) delete c.autoReply;
    else c.autoReply = false;
  }
  saveCfg(c);
  return { ok: true, notify: c.notify !== false, autoReply: c.autoReply !== false, watching: watchTimer !== null, lastError };
}

/** Застолбить входящее за одним окном приложения (два окна не ответят дважды). */
export function claimIgEvent(chatId: string, messageId: string): boolean {
  const now = Date.now();
  for (const [k, t] of claims) if (now - t > CLAIM_TTL_MS) claims.delete(k);
  if (!chatId || !messageId) return true;
  const key = chatId + ':' + messageId;
  const prev = claims.get(key);
  if (prev !== undefined && now - prev <= CLAIM_TTL_MS) return false;
  claims.set(key, now);
  if (claims.size > 1000) {
    const first = claims.keys().next().value;
    if (first !== undefined) claims.delete(first);
  }
  return true;
}

type Guard = (req: any, reply: any) => Promise<void>;

export function registerIgInbox(app: any, guard: Guard): void {
  app.get('/api/ig/inbox', { preHandler: guard }, async (req: any) => {
    try {
      return await pollIgInbox(req.query?.after, req.query?.wait);
    } catch (e) {
      return { ok: false, events: [], cursor: 0, notify: true, autoReply: true, watching: false, lastError: String((e as Error)?.message ?? e) };
    }
  });
  app.get('/api/ig/watch', { preHandler: guard }, async () => {
    const c = loadCfg();
    return { ok: true, notify: c.notify !== false, autoReply: c.autoReply !== false, watching: watchTimer !== null, lastError };
  });
  app.post('/api/ig/watch', { preHandler: guard }, async (req: any) => setIgWatch(req.body ?? {}));
  app.post('/api/ig/claim', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    const chatId = String(b.chat ?? b.chatId ?? '').trim();
    const messageId = String(b.id ?? b.messageId ?? '').trim();
    if (!chatId || !messageId) return { ok: false, claimed: false, error: 'Нужны chat и id' };
    return { ok: true, claimed: claimIgEvent(chatId, messageId) };
  });
  startIgWatch();
}
