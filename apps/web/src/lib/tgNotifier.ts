/**
 * Входящие сообщения Telegram → уведомления в приложении и ответы агента.
 * Пока окно Project Tor открыто, раз в long-poll спрашиваем личный сервер о новых
 * входящих (он слушает Telegram на сервере). На каждое сообщение показываем
 * уведомление, а если включён автоответ — агент сам отвечает в Telegram через
 * инструмент telegram. Сообщения из одного чата копятся в пачку (несколько
 * коротких сообщений подряд), агент видит историю чата, подстраивается под
 * манеру владельца и сам решает, на что отвечать.
 */
import { telegramClaim, telegramInbox, telegramRun, type TgIncomingEvent } from './telegram';
import { notifyUser } from './notify';
import { miniAgentReply } from './agent';
import { sendMiniBridge } from './miniBridge';
import { useCloud } from './cloud';

const CURSOR_KEY = 'panel.tg.cursor';
const WAIT_MS = 20000;
const RETRY_MS = 4000;
/** Сколько ждём продолжения пачки сообщений из одного чата и максимум с первого сообщения. */
const BATCH_MS = 1300;
const BATCH_MAX_MS = 4200;

const MEDIA_LABEL: Record<string, string> = {
  photo: 'фото',
  document: 'файл',
  voice: 'голосовое',
  audio: 'аудио',
  video: 'видео',
  video_note: 'кружок',
  gif: 'GIF',
  sticker: 'стикер',
  geo: 'геолокация',
  contact: 'контакт',
  poll: 'опрос',
  dice: 'кубик',
  media: 'вложение'
};

let started = false;
let autoRunning = false;
const autoQueue: { ev: TgIncomingEvent; prompt: string }[] = [];

interface Batch {
  key: string;
  accountId: string;
  chatId: string;
  chatTitle: string;
  chatType: string;
  selfChat: boolean;
  events: TgIncomingEvent[];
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

function messageText(ev: TgIncomingEvent): string {
  if (ev.text && ev.text.trim()) return ev.text.trim();
  if (ev.media) return '[' + (MEDIA_LABEL[ev.media] ?? ev.media) + ']';
  return '(без текста)';
}

function mediaNote(ev: TgIncomingEvent): string {
  if (ev.media === 'voice' && ev.text && ev.text.trim()) return ' (голосовое, расшифровка)';
  if (ev.media) return ' [' + (MEDIA_LABEL[ev.media] ?? ev.media) + ']';
  return '';
}

function isSelfEvent(ev: TgIncomingEvent): boolean {
  // Сервер помечает исходящие сообщения владельца только в его «Избранном» (self).
  return ev.self === true;
}

function isGroupAddressed(ev: TgIncomingEvent): boolean {
  return ev.chatType === 'group' && (ev.mentionsMe === true || ev.replyToMe === true);
}

/** Стоит ли вообще запускать автоответ на это входящее. */
function autoEligible(ev: TgIncomingEvent, autoReply: boolean): boolean {
  if (!autoReply) return false;
  if (!ev.text || !ev.text.trim()) return false;
  if (isSelfEvent(ev)) return true;
  if (ev.chatType === 'user' && !ev.out) return true;
  return isGroupAddressed(ev);
}

function replyPromptFor(ev: TgIncomingEvent): string {
  const text = ev.text && ev.text.trim() ? '«' + ev.text.trim().slice(0, 700) + '»' : 'вложение (' + messageText(ev) + ')';
  return (
    'В Telegram написал(а) ' + ev.from + ' в чат «' + ev.chatTitle + '» (chat id: ' + ev.chatId +
    ', сообщение id ' + ev.messageId + '): ' + text + '. ' +
    'Ответь ему в Telegram через инструмент telegram: action send, chat "' + ev.chatId + '", replyTo ' + ev.messageId + '. ' +
    'Сначала пойми суть и отправь готовый ответ от моего имени.'
  );
}

/** Последние сообщения чата — контекст разговора и образцы речи владельца. */
async function chatHistoryLines(chatId: string, excludeIds: Set<number>): Promise<string[]> {
  try {
    const r = await telegramRun('read', { chat: chatId, limit: 12 }, 8000);
    const raw = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
    const chrono = raw
      .filter((m) => !excludeIds.has(Number(m.id)))
      .slice()
      .reverse()
      .slice(-8);
    return chrono
      .map((m) => {
        const who = m.out ? 'Владелец' : String(m.from || 'собеседник').slice(0, 40);
        const med = m.media ? '[' + (MEDIA_LABEL[String(m.media)] ?? String(m.media)) + '] ' : '';
        const body = String(m.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
        return who + ': ' + med + (body || '(без текста)');
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Собрать запрос агенту на пачку входящих из одного чата. */
async function buildAutoPrompt(b: Batch, evs: TgIncomingEvent[]): Promise<string> {
  const first = evs[0];
  const last = evs[evs.length - 1];
  const isGroup = first.chatType === 'group';
  const selfChat = b.selfChat || isSelfEvent(first);
  const many = evs.length > 1;
  const exclude = new Set(evs.map((e) => Number(e.messageId)));
  const history = await chatHistoryLines(first.chatId, exclude);

  const kind = selfChat
    ? 'Владелец сам написал в чат «' + first.chatTitle + '» (его личный чат с тобой — «Избранное»)'
    : isGroup
      ? 'В групповом чате «' + first.chatTitle + '» обратились к владельцу'
      : 'Написал(а) ' + first.from + ' в личном чате «' + first.chatTitle + '»';

  const list = evs
    .map((ev) => '- id ' + ev.messageId + ' · ' + (selfChat ? 'Владелец' : ev.from || ev.chatTitle) + ': «' + String(ev.text || '').trim().slice(0, 1200) + '»' + mediaNote(ev))
    .join('\n');

  const voiceNote = evs.some((e) => e.transcribed || (e.media === 'voice' && e.text))
    ? ' Голосовое сообщение уже расшифровано в текст — отвечай по нему.'
    : '';
  const batchRule = many
    ? ' Сообщений несколько — сначала пойми их общий смысл. Сам реши, на что отвечать: продолжение одной мысли — один ответ на последнее по смыслу (replyTo — его id); разные вопросы — ответь на важные, можно объединить; на флуд, спам, стикеры, «ок» и то, что не требует ответа, не отвечай. Отвечать на каждое сообщение необязательно.'
    : '';
  const skipRule = ' Если это спам, реклама или отвечать не нужно — ничего не отправляй и коротко напиши почему.';
  const historyBlock = history.length
    ? '\nПоследние сообщения этого чата (контекст и примеры речи владельца):\n' + history.map((l) => '  ' + l).join('\n')
    : '';
  const styleRule =
    ' Отвечай в манере владельца — как он сам пишет в этой переписке: тот же тон, длина фраз, сленг, эмодзи и пунктуация (смотри его сообщения в истории чата). Не пиши канцеляритом, не представляйся ассистентом и не используй шаблонные вежливые фразы — звучи как живой человек, владелец.';
  const sendRule =
    ' Ответ отправь инструментом telegram: action send (или action send_voice, если владелец в этом чате пишет голосовыми — озвучь ответ), chat "' +
    first.chatId + '", text "…", replyTo <id подходящего сообщения>; затем отметь чат прочитанным: telegram action mark_read chat "' + first.chatId + '".' +
    ' Ничего не спрашивай у пользователя и не вызывай notify/show — просто отправь ответ.';

  return (
    'Это автоматический ответ на входящее сообщение в Telegram — отвечай сразу, одним действием. ' +
    'Аккаунт Telegram: ' + first.accountLabel + '. ' + kind + ' (chat id: ' + first.chatId + ').' + voiceNote +
    (many ? '\nСообщения подряд (' + evs.length + '):\n' : ' Сообщение (id ' + last.messageId + '): ') +
    list + historyBlock + '\n' + batchRule + styleRule + sendRule + skipRule
  );
}

async function pumpAutoReplies(): Promise<void> {
  if (autoRunning) return;
  autoRunning = true;
  try {
    while (autoQueue.length) {
      const job = autoQueue.shift()!;
      try {
        await miniAgentReply([{ role: 'user', content: job.prompt }], modelNow(), { autoReply: true });
      } catch (e) {
        console.warn('[telegram] автоответ не удался:', (e as Error)?.message ?? e);
      }
    }
  } finally {
    autoRunning = false;
  }
}

function incomingLabel(ev: TgIncomingEvent): string {
  const who = ev.from || ev.chatTitle || 'Telegram';
  const chat = ev.chatTitle && ev.chatTitle !== who ? ' (' + ev.chatTitle + ')' : '';
  const voice = ev.media === 'voice' && ev.text ? ' [голосовое]' : '';
  return 'Telegram · ' + who + chat + voice + ': ' + messageText(ev);
}

function batchLabel(evs: TgIncomingEvent[]): string {
  if (evs.length === 1) return incomingLabel(evs[0]);
  const last = evs[evs.length - 1];
  const who = last.from || last.chatTitle || 'Telegram';
  const chat = last.chatTitle && last.chatTitle !== who ? ' (' + last.chatTitle + ')' : '';
  return 'Telegram · ' + who + chat + ' · ' + evs.length + ' сообщ.: ' + messageText(last);
}

async function flushBatch(key: string): Promise<void> {
  const b = batches.get(key);
  if (!b) return;
  batches.delete(key);
  if (b.timer) clearTimeout(b.timer);
  const evs = b.events.slice().sort((a, c) => Number(a.messageId) - Number(c.messageId));
  if (!evs.length) return;
  // Два открытых окна (приложение в трее и браузер) получат одно входящее — отвечает
  // только то, которое первым застолбило сообщение на сервере.
  let mine = false;
  for (const ev of evs) {
    try {
      if (await telegramClaim(ev.accountId || '', String(ev.chatId), Number(ev.messageId))) mine = true;
    } catch {
      /* если claim не сработал, решает сервер */
    }
  }
  if (!mine) return;
  const prompt = await buildAutoPrompt(b, evs);
  // Сначала отдаём входящее в окно мини-чата: там оно появляется в ленте и агент
  // сразу отвечает сам. Если мини-чат не открыт (браузер без вкладки #/mini) —
  // отвечаем прямо из этого окна, чтобы сообщение не осталось без ответа.
  let handed = false;
  try {
    handed = await sendMiniBridge({ kind: 'incoming', shown: batchLabel(evs), prompt });
  } catch {
    handed = false;
  }
  if (handed) return;
  autoQueue.push({ ev: evs[evs.length - 1], prompt });
  void pumpAutoReplies();
}

function enqueueAuto(ev: TgIncomingEvent): void {
  const key = ev.accountId + ':' + ev.chatId;
  let b = batches.get(key);
  if (!b) {
    b = {
      key,
      accountId: ev.accountId || '',
      chatId: String(ev.chatId),
      chatTitle: ev.chatTitle || ev.from || '',
      chatType: ev.chatType || 'user',
      selfChat: isSelfEvent(ev),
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

function handleEvent(ev: TgIncomingEvent, notify: boolean, autoReply: boolean): void {
  const auto = autoEligible(ev, autoReply);
  const self = isSelfEvent(ev);
  if (notify && !self) {
    const body = (ev.from ? ev.from + ': ' : '') + messageText(ev);
    notifyUser({
      kind: 'note',
      title: 'Telegram · ' + (ev.chatTitle || ev.from),
      body: body.slice(0, 240),
      agent: 'Агент',
      tag: 'tg-' + ev.chatId,
      card: true,
      // При автоответе агент отвечает сам в мини-чате — кнопка «Ответить» не нужна.
      ...(auto ? {} : { replyPrompt: replyPromptFor(ev) })
    });
  }
  if (auto) enqueueAuto(ev);
}

/** Запустить приём входящих Telegram (один раз на окно приложения). */
export function startTelegramNotifier(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  let cursor = readCursor();

  const loop = async (): Promise<void> => {
    while (started) {
      try {
        const res = await telegramInbox(cursor, WAIT_MS);
        const events = Array.isArray(res.events) ? res.events : [];
        if (typeof res.cursor === 'number' && Number.isFinite(res.cursor)) {
          cursor = res.cursor;
          writeCursor(cursor);
        }
        if (res.notify !== false || res.autoReply === true) {
          for (const ev of events) handleEvent(ev, res.notify !== false, res.autoReply === true);
        }
      } catch {
        await sleep(RETRY_MS);
      }
    }
  };
  void loop();
}
