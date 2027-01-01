import { create } from 'zustand';
import type { ShownFile } from '@panel/core';
import { useCloud } from './cloud';
import { STORE_CHATS, dbDel, dbGet, dbKeys, dbPut } from './db';
import type { TurnUsage } from './aiUsage';

/** Шаг агента: размышление, реплика модели или вызов инструмента — в ленте видно по отдельности. */
export interface ChatEvent {
  /** note — тихая служебная пометка (история сжата под контекст); branch — карточка ветки контекста. */
  kind: 'thinking' | 'tool' | 'say' | 'note' | 'branch';
  /** id ветки — по нему карточка обновляется и останавливается. */
  branchId?: string;
  text?: string;
  label?: string;
  detail?: string;
  /** Полный вывод команды терминала — раскрывается под шагом. */
  more?: string;
  status?: 'run' | 'done';
}

/** Уточняющий вопрос агента пользователю: карточка с вариантами и ответом. */
export interface ChatAsk {
  id: string;
  question: string;
  options?: string[];
  multiple?: boolean;
  /** Ответ пользователя (пусто — ещё не ответил или пропущено). */
  answer?: string;
  /** Вопрос снят: пропущен или ход остановлен. */
  cancelled?: boolean;
  at: number;
}

export interface ChatMessage {
  /** Уникальный id — чтобы поток ответа писал в своё сообщение, а не в чужое. */
  id?: string;
  role: 'user' | 'agent';
  agent?: string;
  text: string;
  ops?: number;
  durationMs?: number;
  /** Токены этого ответа: вход, выход и доля входа из кэша. */
  usage?: TurnUsage;
  error?: boolean;
  at: number;
  reasoning?: string;
  /** Снимок доски, который агент сделал для себя. */
  image?: string;
  /** Фото, прикреплённые пользователем к сообщению (уменьшенные копии для показа в чате). */
  images?: string[];
  /** Имена файлов, прикреплённых к сообщению (их содержимое ушло агенту в контексте). */
  files?: string[];
  /** Фото и файлы, которые агент показал в этом ответе (инструмент show). */
  show?: ShownFile[];
  /** Diff «до/после» за ход агента. */
  diff?: string;
  calls?: { label: string; detail: string; more?: string; status: 'run' | 'done' }[];
  /** Хронология шагов: размышления и вызовы инструментов по порядку. */
  events?: ChatEvent[];
  status?: 'thinking' | 'working' | 'done' | 'error';
  /** Уточняющие вопросы агента пользователю (инструмент ask). */
  asks?: ChatAsk[];
}

export interface Chat {
  id: string;
  title: string;
  color: string;
  messages: ChatMessage[];
}

interface ScopeState {
  chats: Chat[];
  activeId: string;
}

const COLORS = ['#3b6ef5', '#e5484d', '#f5a524', '#30a46c', '#8e4ec6', '#12a594'];
/** Старый общий список чатов — один на всё приложение. */
const LEGACY = 'panel.chats';
const PREFIX = 'panel.chats.';
const LOCAL_ACTIVE = 'panel.local.active';
/** Компактная копия в localStorage: больше этого — только в IndexedDB. */
const LS_FULL_MAX = 400000;
/** Облегчённая копия для localStorage, если места мало (текст не обрезаем — в нём код ответов). */
const LITE_MESSAGES = 60;
const LITE_TEXT_MAX = 120000;
const SAVE_DELAY = 300;

const EMPTY_REMOTE: ScopeState = { chats: [], activeId: '' };

let chatSeq = 0;
function chatId(): string {
  chatSeq += 1;
  return 'c' + Date.now().toString(36) + chatSeq.toString(36) + Math.random().toString(36).slice(2, 5);
}

/** Свой набор чатов у каждого проекта: lp:<id>, cl:<id> или draft. */
function initialScope(): string {
  try {
    const aid = localStorage.getItem(LOCAL_ACTIVE);
    if (aid) return 'lp:' + aid;
  } catch {
    /* localStorage может быть недоступен */
  }
  return 'draft';
}

let scope = initialScope();

function scopeKey(sc: string): string {
  return PREFIX + sc;
}

function fresh(): ScopeState {
  const first: Chat = {
    id: chatId(),
    title: 'Чат с дизайнером',
    color: COLORS[0],
    messages: []
  };
  return { chats: [first], activeId: first.id };
}

/**
 * Полная копия чатов области — в IndexedDB.
 *
 * localStorage (около 5 МБ на всё приложение) переполняется от ответов с кодом
 * и картинками, запись молча падала — и после перезагрузки ответы исчезали.
 * Теперь основной источник правды — база, а в localStorage лежит компактный кэш.
 */
const REMOTE = new Map<string, ScopeState>();
/** Области, чья копия из базы уже прочитана и слита с памятью в этой сессии. */
const HYDRATED = new Set<string>();
/** Идущие чтения из базы. */
const HYD = new Map<string, Promise<void>>();
/** Незаписанные изменения по областям. */
const PENDING = new Map<string, ScopeState>();
const TIMERS = new Map<string, ReturnType<typeof setTimeout>>();
/** Поколение области: растёт при удалении/сбросе, чтобы старое чтение не вернуло удалённое. */
const GEN = new Map<string, number>();

function genOf(sc: string): number {
  return GEN.get(sc) ?? 0;
}

function forget(sc: string): void {
  GEN.set(sc, genOf(sc) + 1);
  PENDING.delete(sc);
  REMOTE.delete(sc);
  HYDRATED.delete(sc);
  const t = TIMERS.get(sc);
  if (t) {
    clearTimeout(t);
    TIMERS.delete(sc);
  }
}

function messageWeight(m: ChatMessage): number {
  let n = (m.text?.length ?? 0) + (m.reasoning?.length ?? 0);
  for (const e of m.events ?? []) n += (e.text?.length ?? 0) + (e.detail?.length ?? 0);
  if (m.diff) n += m.diff.length;
  if (m.image) n += m.image.length;
  for (const im of m.images ?? []) n += im.length;
  for (const s of m.show ?? []) n += s.url.length + (s.caption?.length ?? 0) + 80;
  return n + 200;
}

function stateScore(s: ScopeState): number {
  let n = 0;
  for (const c of s.chats) for (const m of c.messages) n += messageWeight(m);
  return n;
}

function msgKey(m: ChatMessage): string {
  if (m.id) return 'i:' + m.id;
  return 'k:' + m.role + '|' + m.at + '|' + (m.agent ?? '');
}

function isDefaultTitle(t: string): boolean {
  return !t || t === 'Чат с дизайнером' || t === 'Новый чат';
}

function mergeMessages(base: ChatMessage[], extra: ChatMessage[]): ChatMessage[] {
  const out = base.slice();
  const where = new Map<string, number>();
  out.forEach((m, i) => where.set(msgKey(m), i));
  for (const m of extra) {
    const k = msgKey(m);
    const i = where.get(k);
    if (i === undefined) {
      where.set(k, out.length);
      out.push(m);
    } else if (messageWeight(m) > messageWeight(out[i])) {
      out[i] = m;
    }
  }
  return out;
}

/** Слияние двух копий чатов: объединение по id, из пары сообщений выбираем более полное. */
function mergeStates(a: ScopeState, b: ScopeState): ScopeState {
  const rich = stateScore(a) >= stateScore(b) ? a : b;
  const poor = rich === a ? b : a;
  const chats: Chat[] = rich.chats.map((c) => {
    const other = poor.chats.find((x) => x.id === c.id);
    if (!other) return c;
    return {
      ...c,
      title: isDefaultTitle(c.title) && !isDefaultTitle(other.title) ? other.title : c.title,
      messages: mergeMessages(c.messages, other.messages)
    };
  });
  const richHasContent = rich.chats.some((c) => c.messages.length > 0);
  for (const c of poor.chats) {
    if (rich.chats.some((x) => x.id === c.id)) continue;
    // Пустой «свежий» чат не тащим в историю из базы.
    if (!c.messages.length && richHasContent) continue;
    chats.push(c);
  }
  const activeId = rich.activeId && chats.some((c) => c.id === rich.activeId) ? rich.activeId : chats[0]?.id ?? '';
  return { chats, activeId };
}

function liteMessage(m: ChatMessage): ChatMessage {
  const out: ChatMessage = {
    role: m.role,
    text: (m.text ?? '').slice(0, LITE_TEXT_MAX),
    at: m.at
  };
  if (m.id) out.id = m.id;
  if (m.agent) out.agent = m.agent;
  if (m.ops) out.ops = m.ops;
  if (m.error) out.error = true;
  if (m.status) out.status = m.status;
  if (m.durationMs) out.durationMs = m.durationMs;
  if (m.usage) out.usage = m.usage;
  return out;
}

function liteState(state: ScopeState): ScopeState {
  return {
    chats: state.chats.map((c) => ({ ...c, messages: c.messages.slice(-LITE_MESSAGES).map(liteMessage) })),
    activeId: state.activeId
  };
}

function writeLocal(sc: string, state: ScopeState): void {
  const key = scopeKey(sc);
  try {
    const raw = JSON.stringify(state);
    if (raw.length <= LS_FULL_MAX) {
      localStorage.setItem(key, raw);
      return;
    }
  } catch {
    /* не поместилось — пробуем компактную копию */
  }
  try {
    localStorage.setItem(key, JSON.stringify(liteState(state)));
  } catch {
    /* места нет совсем — полная копия уже в IndexedDB */
  }
}

function flushScope(sc: string): void {
  const state = PENDING.get(sc);
  if (!state) return;
  PENDING.delete(sc);
  REMOTE.set(sc, state);
  writeLocal(sc, state);
  void dbPut(STORE_CHATS, scopeKey(sc), state).catch(() => {
    /* база недоступна — остаётся копия в localStorage */
  });
}

function scheduleFlush(sc: string): void {
  if (TIMERS.has(sc)) return;
  TIMERS.set(sc, setTimeout(() => {
    TIMERS.delete(sc);
    flushScope(sc);
  }, SAVE_DELAY));
}

function flushAll(): void {
  for (const sc of Array.from(PENDING.keys())) flushScope(sc);
}

function save(state: ScopeState, sc: string = scope): void {
  PENDING.set(sc, state);
  if (!HYDRATED.has(sc)) {
    // Копию из базы ещё не читали: в базу пока не пишем, иначе затрём историю.
    // Локальный кэш обновить можно — его потом сольём с базой в hydrateScope.
    writeLocal(sc, state);
    return;
  }
  scheduleFlush(sc);
}

function loadScope(sc: string): ScopeState {
  let local: ScopeState | null = null;
  try {
    const raw = localStorage.getItem(scopeKey(sc));
    if (raw) {
      const parsed = JSON.parse(raw) as ScopeState;
      if (parsed.chats?.length) {
        local = { chats: parsed.chats, activeId: parsed.activeId || parsed.chats[0].id };
      }
    }
    if (!local) {
      // Переезд со старого общего списка: он достаётся той области,
      // которая открылась первой (активный проект или черновик).
      const legacy = localStorage.getItem(LEGACY);
      if (legacy) {
        const parsed = JSON.parse(legacy) as ScopeState;
        if (parsed.chats?.length) {
          local = { chats: parsed.chats, activeId: parsed.activeId || parsed.chats[0].id };
          localStorage.setItem(scopeKey(sc), JSON.stringify(local));
          localStorage.removeItem(LEGACY);
        }
      }
    }
  } catch {
    /* повреждённое хранилище — начнём с того, что есть в базе */
  }
  const pending = PENDING.get(sc);
  if (pending && pending.chats.length) return pending;
  const remote = REMOTE.get(sc);
  if (remote && remote.chats.length) return local ? mergeStates(local, remote) : { chats: remote.chats, activeId: remote.activeId };
  return local ?? fresh();
}

/**
 * Дочитывает полную копию области из IndexedDB и сливает её с тем, что уже
 * в памяти: сообщения, не попавшие в localStorage из-за переполнения, возвращаются.
 */
function hydrateScope(sc: string): Promise<void> {
  if (HYDRATED.has(sc)) return Promise.resolve();
  const known = HYD.get(sc);
  if (known) return known;
  const gen = genOf(sc);
  const p = (async () => {
    let remote: ScopeState | undefined = REMOTE.get(sc);
    if (!remote) {
      try {
        const r = await dbGet<ScopeState>(STORE_CHATS, scopeKey(sc));
        if (r && Array.isArray(r.chats) && r.chats.length) remote = r;
      } catch {
        /* база недоступна — остаёмся на localStorage */
      }
      if (gen !== genOf(sc)) return;
      REMOTE.set(sc, remote ?? EMPTY_REMOTE);
    }
    if (gen !== genOf(sc) || sc !== scope) return;
    const st = useChats.getState();
    const cur: ScopeState = { chats: st.chats, activeId: st.activeId };
    const hasRemote = !!remote && remote.chats.length > 0;
    const merged = hasRemote ? mergeStates(cur, remote as ScopeState) : cur;
    HYDRATED.add(sc);
    if (merged.chats !== cur.chats || merged.activeId !== cur.activeId) {
      useChats.setState({ chats: merged.chats, activeId: merged.activeId });
    }
    PENDING.set(sc, merged);
    flushScope(sc);
  })().finally(() => {
    HYD.delete(sc);
  });
  HYD.set(sc, p);
  return p;
}

/**
 * Чистит чаты проектов, которых больше нет: освобождает место и в localStorage,
 * и в IndexedDB (там лежат полные копии).
 */
export function pruneOrphanChats(keepIds: string[]): number {
  const keep = new Set(keepIds.map((id) => PREFIX + 'lp:' + id));
  let removed = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX + 'lp:')) keys.push(key);
    }
    for (const key of keys) {
      if (keep.has(key)) continue;
      localStorage.removeItem(key);
      removed += 1;
    }
  } catch {
    /* хранилище недоступно */
  }
  void pruneRemoteChats(keep);
  return removed;
}

async function pruneRemoteChats(keep: Set<string>): Promise<void> {
  try {
    const keys = await dbKeys(STORE_CHATS);
    for (const key of keys) {
      if (!key.startsWith(PREFIX + 'lp:')) continue;
      if (keep.has(key)) continue;
      const sc = key.slice(PREFIX.length);
      REMOTE.delete(sc);
      PENDING.delete(sc);
      await dbDel(STORE_CHATS, key);
    }
  } catch {
    /* база недоступна */
  }
}

/** Область чатов, открытая сейчас. */
export function currentChatScope(): string {
  return scope;
}

/** Слушатель смены области чатов: (новая, прежняя, перенесён ли активный чат). */
type ScopeListener = (next: string, prev: string, carry: boolean) => void;
const scopeListeners = new Set<ScopeListener>();

export function onChatScopeChange(fn: ScopeListener): () => void {
  scopeListeners.add(fn);
  return () => {
    scopeListeners.delete(fn);
  };
}

function emitScope(next: string, prev: string, carry: boolean): void {
  for (const fn of Array.from(scopeListeners)) {
    try {
      fn(next, prev, carry);
    } catch {
      /* слушатель не должен ломать переключение */
    }
  }
}

/** Переключить чаты на другую область (проект): старые остаются в хранилище. */
export function setChatScope(next: string): void {
  if (!next || next === scope) return;
  const prev = scope;
  scope = next;
  const state = loadScope(next);
  useChats.setState({ chats: state.chats, activeId: state.activeId });
  void hydrateScope(next);
  emitScope(next, prev, false);
}

/**
 * Правка чатов конкретной области. Нужна фоновому ходу агента: даже если
 * пользователь уже открыл другой проект, сообщение остаётся в чате того проекта,
 * где задача началась, и не попадает в чужой чат.
 */
export function updateChatsInScope(sc: string, updater: (chats: Chat[]) => Chat[]): void {
  if (!sc) return;
  if (sc === scope) {
    const st = useChats.getState();
    const chats = updater(st.chats);
    if (chats === st.chats) return;
    useChats.setState({ chats });
    save({ chats, activeId: st.activeId }, sc);
    return;
  }
  const cur = loadScope(sc);
  const chats = updater(cur.chats);
  if (chats === cur.chats) return;
  save({ chats, activeId: cur.activeId }, sc);
}

/** Активный чат есть в области? (нужно фоновому ходу, чтобы не воскрешать удалённый чат). */
export function scopeHasChat(sc: string, chatId: string): boolean {
  if (sc === scope) return useChats.getState().chats.some((c) => c.id === chatId);
  return loadScope(sc).chats.some((c) => c.id === chatId);
}

/** Удалить чаты проекта (при удалении самого проекта). */
export function dropChatScope(sc: string): void {
  forget(sc);
  try {
    localStorage.removeItem(scopeKey(sc));
  } catch {
    /* нет доступа */
  }
  void dbDel(STORE_CHATS, scopeKey(sc)).catch(() => {
    /* база недоступна */
  });
}

/** Перечитать чаты текущей области из хранилища (после очистки). */
export function resetChatScope(): void {
  forget(scope);
  const state = loadScope(scope);
  useChats.setState({ chats: state.chats, activeId: state.activeId });
  void hydrateScope(scope);
}

/**
 * Унести активный чат в новую область: агент открыл проект посреди разговора,
 * и диалог (вопрос, шаги, ответ) должен продолжиться уже в чате этого проекта.
 */
function carryActiveChat(to: string): void {
  const cur = useChats.getState();
  const chat = cur.chats.find((c) => c.id === cur.activeId);
  if (!chat) return;
  const from = scope;
  const rest = cur.chats.filter((c) => c.id !== chat.id);
  save({ chats: rest, activeId: rest[0]?.id ?? '' }, from);
  const target = loadScope(to);
  const chats = target.chats.some((c) => c.id === chat.id)
    ? target.chats.map((c) => (c.id === chat.id ? chat : c))
    : [...target.chats, chat];
  save({ chats, activeId: chat.id }, to);
}

/** Синхронизировать область чатов с открытым проектом. carryActive — забрать текущий диалог. */
export function syncChatScope(carryActive = false): void {
  let local: string | null = null;
  try {
    local = localStorage.getItem(LOCAL_ACTIVE);
  } catch {
    /* нет доступа */
  }
  const cloudId = useCloud.getState().projectId;
  const next = local ? 'lp:' + local : cloudId ? 'cl:' + cloudId : 'draft';
  if (next === scope) return;
  if (!carryActive) {
    setChatScope(next);
    return;
  }
  const prev = scope;
  carryActiveChat(next);
  scope = next;
  const state = loadScope(next);
  useChats.setState({ chats: state.chats, activeId: state.activeId });
  void hydrateScope(next);
  emitScope(next, prev, true);
}

// Прячем недописанное при уходе со страницы: IndexedDB дописывает транзакцию сам.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
}

interface ChatState {
  chats: Chat[];
  activeId: string;
  newChat(): void;
  setActive(id: string): void;
  patchActive(fn: (c: Chat) => Chat): void;
  setChatsList(list: Chat[]): void;
  clearActive(): void;
  removeChat(id: string): void;
}

export const useChats = create<ChatState>((set, get) => ({
  ...loadScope(scope),
  newChat: () => {
    const id = chatId();
    const chat: Chat = {
      id,
      title: 'Новый чат',
      color: COLORS[get().chats.length % COLORS.length],
      messages: []
    };
    set((s) => {
      const next = { chats: [...s.chats, chat], activeId: id };
      save(next);
      return next;
    });
  },
  setActive: (id) => {
    set((s) => {
      const next = { chats: s.chats, activeId: id };
      save(next);
      return next;
    });
  },
  patchActive: (fn) =>
    set((s) => {
      const chats = s.chats.map((c) => (c.id === s.activeId ? fn(c) : c));
      const next = { chats, activeId: s.activeId };
      save(next);
      return next;
    }),
  setChatsList: (list) =>
    set((s) => {
      const next = { chats: list, activeId: s.activeId };
      save(next);
      return next;
    }),
  clearActive: () =>
    set((s) => {
      const chats = s.chats.map((c) =>
        c.id === s.activeId ? { ...c, messages: c.messages.filter((m) => m.role === 'user') } : c
      );
      const next = { chats, activeId: s.activeId };
      save(next);
      return next;
    }),
  removeChat: (id) =>
    set((s) => {
      const chats = s.chats.filter((c) => c.id !== id);
      const list = chats.length ? chats : s.chats;
      const next = { chats: list, activeId: list[0]?.id ?? '' };
      save(next);
      return next;
    })
}));

// Сразу поднимаем полные копии чатов из базы: в памяти могла оказаться
// неполная картина, если localStorage был переполнен.
void hydrateScope(scope);
