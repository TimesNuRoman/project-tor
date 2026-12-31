/**
 * Входящие сообщения Instagram → уведомления в приложении и ответы агента.
 * Как у Телеграма: пока окно Project Tor открыто, раз в long-poll спрашиваем
 * личный сервер о новых входящих в переписку Instagram (он слушает диалоги на
 * сервере). На каждое сообщение показываем уведомление, а если включён
 * автоответ — агент сам отвечает в переписке через инструмент instagram
 * (action send) в манере владельца. Несколько сообщений из одного диалога
 * копятся в пачку; если открыто два окна, ответит только одно.
 */
import { igClaim, igInbox, type IgIncomingEvent } from './igMessages';
import { notifyUser } from './notify';
import { miniAgentReply } from './agent';
import { sendMiniBridge } from './miniBridge';
import { useCloud } from './cloud';
import { chatCtxAddIncoming, chatCtxKey, chatCtxPromptBlock, chatCtxRecordSteps } from './chatContexts';

const CURSOR_KEY = 'panel.ig.cursor';
const WAIT_MS = 20000;
const RETRY_MS = 4000;
/** Сколько ждём продолжения пачки сообщений из одного диалога и максимум с первого. */
const BATCH_MS = 800;
const BATCH_MAX_MS = 3500;

let started = false;
let autoRunning = false;
const autoQueue: { ev: IgIncomingEvent; prompt: string; ctxKey: string }[] = [];

interface Batch {
  key: string;
  chatId: string;
  userId: string | null;
  username: string | null;
  name: string | null;
  account: string | null;
  events: IgIncomingEvent[];
  firstAt: number;
  timer: number | null;
}
const batches = new Map<string, Batch>();

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function modelNow(): string {
  try {
    const m = useCloud.getState().chatModel;
    if (m) return m;
  } catch {
    /* облачное состояние ещё не готово */
  }
  try {
    return localStorage.getItem('panel.chatModel') || 'DeepSeek-Flash';
  } catch {
    return 'DeepSeek-Flash';
  }
}

function readCursor(): number | null {
  try {
    const raw = localStorage.getItem(CURSOR_KEY);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeCursor(n: number): void {
  try {
    localStorage.setItem(CURSOR_KEY, String(n));
  } catch {
    /* приватный режим — курсор просто не запомнится */
  }
}

function whoOf(ev: IgIncomingEvent): string {
  if (ev.username) return '@' + ev.username;
  return ev.name || ev.userId || 'собеседник';
}

function messageText(ev: IgIncomingEvent): string {
  if (ev.text && ev.text.trim()) return ev.text.trim();
  const a = Array.isArray(ev.attachments) ? ev.attachments : [];
  if (a.length) {
    const t = a[0]?.type || 'вложение';
    return '[' + t + ']';
  }
  return '(без текста)';
}

function attachmentNote(ev: IgIncomingEvent): string {
  const a = Array.isArray(ev.attachments) ? ev.attachments : [];
  if (!a.length) return '';
  const types = a.map((x) => x.type || 'вложение').join(', ');
  return ' [вложение: ' + types + ']';
}

function replyPromptFor(ev: IgIncomingEvent): string {
  const who = whoOf(ev);
  const text = ev.text && ev.text.trim() ? '«' + ev.text.trim().slice(0, 700) + '»' : 'вложение (' + messageText(ev) + ')';
  return (
    'В Instagram написал(а) ' + who + (ev.name ? ' (' + ev.name + ')' : '') +
    ' (диалог id: ' + ev.chatId + (ev.userId ? ', id собеседника: ' + ev.userId : '') + '): ' + text + '. ' +
    'Посмотри переписку инструментом instagram: action messages, chat "' + ev.chatId + '", затем ответь инструментом instagram: action send' +
    (ev.userId ? ', to "' + ev.userId + '"' : '') + ', text "…". ' +
    'Сначала пойми суть и отправь готовый ответ от моего имени.' + chatCtxPromptBlock(igCtxKey(ev))
  );
}

function igCtxKey(b: Batch | IgIncomingEvent): string {
  const account = 'account' in b ? b.account : null;
  const chatId = String(b.chatId);
  return chatCtxKey('instagram', String(account || 'default') + ':' + chatId);
}

function buildAutoPrompt(b: Batch, evs: IgIncomingEvent[]): string {
  const first = evs[0];
  const last = evs[evs.length - 1];
  const many = evs.length > 1;
  const who = whoOf(first);
  const list = evs
    .map((ev) => {
      const body = String(ev.text || '').trim().slice(0, 1200);
      return '- id ' + ev.messageId + ' · ' + (ev.at ? new Date(ev.at).toLocaleString('ru-RU') + ' · ' : '') + '«' + (body || '(без текста)') + '»' + attachmentNote(ev);
    })
    .join('\n');
  const ctxBlock = chatCtxPromptBlock(igCtxKey(first));
  const attachNote = evs.some((e) => !(String(e.text || '').trim()) && (e.attachments?.length ?? 0) > 0)
    ? ' У части сообщений только вложение без текста — не выдумывай подробностей, суди по подписи к типу вложения.'
    : '';
  const batchRule = many
    ? ' Сообщений несколько — сначала пойми их общий смысл. Сам реши, на что отвечать: продолжение одной мысли — один ответ на последнее по смыслу; разные вопросы — ответь на важные, можно объединить; на флуд, спам и «ок» не отвечай. Отвечать на каждое сообщение необязательно.'
    : '';
  const styleRule =
    ' Отвечай в манере владельца — как он сам пишет в этой переписке: тот же тон, длина фраз, сленг, эмодзи и пунктуация. Не пиши канцеляритом, не представляйся ассистентом и не используй шаблонные вежливые фразы — звучи как живой человек, владелец.';
  const sendRule =
    ' Сначала прочитай последние сообщения диалога: инструмент instagram, action messages, chat "' + first.chatId + '". ' +
    'Ответ отправь инструментом instagram: action send' + (first.userId ? ', to "' + first.userId + '"' : '') + ', text "…". ' +
    'Помни: Instagram доставляет ответ только в течение 24 часов с последнего сообщения человека — отвечай сейчас. ' +
    'Ничего не спрашивай у пользователя и не вызывай notify/show — просто отправь ответ.';
  const skipRule = ' Если это спам, реклама или отвечать не нужно — ничего не отправляй и коротко напиши почему.';
  return (
    'Это автоматический ответ на входящее сообщение в Instagram — отвечай сразу, одним действием. ' +
    'Аккаунт Instagram' + (first.account ? ': @' + first.account : ' владельца') + '. ' +
    'Написал(а) ' + who + (first.name ? ' (' + first.name + ')' : '') +
    ' в личные сообщения (диалог id: ' + first.chatId + (first.userId ? ', id собеседника: ' + first.userId : '') + ').' +
    attachNote + (many ? '\nСообщения подряд (' + evs.length + '):\n' : ' Сообщение (id ' + last.messageId + '): ') +
    list + ctxBlock + batchRule + styleRule + sendRule + skipRule
  );
}

async function pumpAutoReplies(): Promise<void> {
  if (autoRunning) return;
  autoRunning = true;
  try {
    while (autoQueue.length) {
      const job = autoQueue.shift()!;
      try {
        const res = await miniAgentReply([{ role: 'user', content: job.prompt }], modelNow(), { autoReply: 'instagram' });
        chatCtxRecordSteps(job.ctxKey, 'instagram', res.steps);
      } catch (e) {
        console.warn('[instagram] автоответ не удался:', (e as Error)?.message ?? e);
      }
    }
  } finally {
    autoRunning = false;
  }
}

function incomingLabel(ev: IgIncomingEvent): string {
  return 'Instagram · ' + whoOf(ev) + ': ' + messageText(ev);
}

function batchLabel(evs: IgIncomingEvent[]): string {
  if (evs.length === 1) return incomingLabel(evs[0]);
  const last = evs[evs.length - 1];
  return 'Instagram · ' + whoOf(last) + ' · ' + evs.length + ' сообщ.: ' + messageText(last);
}

async function flushBatch(key: string): Promise<void> {
  const b = batches.get(key);
  if (!b) return;
  batches.delete(key);
  if (b.timer) clearTimeout(b.timer);
  const evs = b.events.slice().sort((a, c) => a.seq - c.seq);
  if (!evs.length) return;
  const fresh: IgIncomingEvent[] = [];
  for (const ev of evs) {
    try {
      if (await igClaim(ev.chatId, ev.messageId)) fresh.push(ev);
    } catch {
      /* если claim не сработал, не рискуем дублем — пропускаем сообщение */
    }
  }
  if (!fresh.length) return;
  const prompt = buildAutoPrompt(b, fresh);
  const ctxKey = igCtxKey(fresh[0]);
  for (const ev of fresh) {
    const body = String(ev.text || '').trim() || (ev.attachments?.length ? '[вложение: ' + ev.attachments.map((a) => a.type || 'файл').join(', ') + ']' : '(без текста)');
    chatCtxAddIncoming(ctxKey, 'instagram', whoOf(ev), body);
  }
  let handed = false;
  try {
    handed = await sendMiniBridge({ kind: 'incoming', shown: batchLabel(fresh), prompt, source: 'instagram', ctxKey });
  } catch {
    handed = false;
  }
  if (handed) return;
  autoQueue.push({ ev: fresh[fresh.length - 1], prompt, ctxKey });
  void pumpAutoReplies();
}

function enqueueAuto(ev: IgIncomingEvent): void {
  const key = ev.chatId;
  let b = batches.get(key);
  if (!b) {
    b = {
      key,
      chatId: ev.chatId,
      userId: ev.userId,
      username: ev.username,
      name: ev.name,
      account: ev.account ?? null,
      events: [],
      firstAt: Date.now(),
      timer: null
    };
    batches.set(key, b);
  }
  b.events.push(ev);
  if (b.timer) clearTimeout(b.timer);
  const elapsed = Date.now() - b.firstAt;
  const delay = Math.max(200, Math.min(BATCH_MS, BATCH_MAX_MS - elapsed));
  b.timer = window.setTimeout(() => {
    b!.timer = null;
    void flushBatch(key);
  }, delay);
}

function handleEvent(ev: IgIncomingEvent, notify: boolean, autoReply: boolean): void {
  if (notify) {
    const body = whoOf(ev) + ': ' + messageText(ev);
    notifyUser({
      kind: 'note',
      title: 'Instagram · ' + whoOf(ev),
      body: body.slice(0, 240),
      agent: 'Агент',
      tag: 'ig-' + ev.chatId,
      card: true,
      ...(autoReply ? {} : { replyPrompt: replyPromptFor(ev) })
    });
  }
  if (autoReply) enqueueAuto(ev);
}

/** Запустить приём входящих Instagram (один раз на окно приложения). */
export function startIgNotifier(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  let cursor = readCursor();

  const loop = async (): Promise<void> => {
    while (started) {
      try {
        const res = await igInbox(cursor, WAIT_MS);
        const events = Array.isArray(res.events) ? res.events : [];
        if (res.notify !== false || res.autoReply === true) {
          for (const ev of events) {
            try {
              handleEvent(ev, res.notify !== false, res.autoReply === true);
            } catch (e) {
              console.warn('[instagram] входящее не обработано:', (e as Error)?.message ?? e);
            }
          }
        }
        if (typeof res.cursor === 'number' && Number.isFinite(res.cursor)) {
          cursor = res.cursor;
          writeCursor(cursor);
        }
      } catch {
        await sleep(RETRY_MS);
      }
    }
  };
  void loop();
}
