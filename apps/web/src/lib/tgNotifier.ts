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
import { chatCtxAddIncoming, chatCtxKey, chatCtxPromptBlock, chatCtxRecordSteps } from './chatContexts';

const CURSOR_KEY = 'panel.tg.cursor';
const WAIT_MS = 20000;
const RETRY_MS = 4000;
/** Сколько ждём продолжения пачки сообщений из одного чата и максимум с первого сообщения. */
const BATCH_MS = 800;
const BATCH_MAX_MS = 3500;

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
const autoQueue: { ev: TgIncomingEvent; prompt: string; ctxKey: string }[] = [];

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
  if (ev.media === 'voice') return ' (голосовое, расшифровать не удалось)';
  if (ev.media) return ' [' + (MEDIA_LABEL[ev.media] ?? ev.media) + ']';
  return '';
}

function isSelfEvent(ev: TgIncomingEvent): boolean {
  // Сервер помечает исходящие сообщения владельца только в его «Избранном» (self).
  return ev.self === true;
}

/** Сообщение пришло боту пользователя (@username бота). */
function isBotEvent(ev: TgIncomingEvent): boolean {
  return !!(ev.botUsername || ev.botId);
}

function botTagOf(ev: TgIncomingEvent): string {
  return '@' + String(ev.botUsername || ev.botId || '');
}

function isGroupAddressed(ev: TgIncomingEvent): boolean {
  return ev.chatType === 'group' && (ev.mentionsMe === true || ev.replyToMe === true);
}

/** Ключ контекста именно этого чата (аккаунт/бот + chatId). */
function tgCtxKey(ev: TgIncomingEvent): string {
  if (isBotEvent(ev)) return chatCtxKey('telegram', 'bot:' + botTagOf(ev).replace(/^@/, '') + ':' + ev.chatId);
  return chatCtxKey('telegram', String(ev.accountId || ev.accountLabel || 'default') + ':' + ev.chatId);
}

/**
 * Кому из входящих вообще передаём агенту. Отсекаем только служебное:
 * исходящие владельца в обычных чатах (не «Избранное») и ботов (иначе возможен
 * цикл «бот → агент → бот»). Всё остальное — личка, группы, «Избранное», в том числе
 * вложения, стикеры и нерасшифрованные голосовые, — доходит до агента, а он сам решает,
 * на что отвечать. В группах без обращения агент молчит (правило в запросе). */
function autoEligible(ev: TgIncomingEvent, autoReply: boolean): boolean {
  if (!autoReply) return false;
  // Сообщения боту (его владельцу пишут пользователи) всегда передаём агенту: он отвечает от имени бота.
  if (isBotEvent(ev)) return !ev.out;
  if (isSelfEvent(ev)) return true;
  if (ev.chatType === 'bot') return false;
  if (ev.chatType === 'user') return !ev.out;
  if (ev.chatType === 'group') return !ev.out;
  return false;
}

function replyPromptFor(ev: TgIncomingEvent): string {
  const text = ev.text && ev.text.trim() ? '«' + ev.text.trim().slice(0, 700) + '»' : 'вложение (' + messageText(ev) + ')';
  const ctxBlock = chatCtxPromptBlock(tgCtxKey(ev));
  if (isBotEvent(ev)) {
    return (
      'Пользователь ' + ev.from + ' написал боту ' + botTagOf(ev) + ' (chat id: ' + ev.chatId + ', сообщение id ' + ev.messageId + '): ' + text + '. ' +
      'Ответь от имени бота инструментом telegram: action bot_send, bot "' + botTagOf(ev) + '", chat "' + ev.chatId + '", text "…", replyTo ' + ev.messageId + '.' + ctxBlock
    );
  }
  return (
    'В Telegram написал(а) ' + ev.from + ' в чат «' + ev.chatTitle + '» (chat id: ' + ev.chatId +
    ', сообщение id ' + ev.messageId + '): ' + text + '. ' +
    'Ответь ему в Telegram через инструмент telegram: action send, chat "' + ev.chatId + '", replyTo ' + ev.messageId + '. ' +
    'Сначала пойми суть и отправь готовый ответ от моего имени.' + ctxBlock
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

/** История переписки бота с пользователем: журнал полученных ботом сообщений. */
async function botHistoryLines(botUsername: string, chatId: string, excludeIds: Set<number>): Promise<string[]> {
  try {
    const r = await telegramRun('bot_updates', { bot: botUsername, limit: 50 }, 8000);
    const raw = Array.isArray(r.updates) ? (r.updates as Record<string, unknown>[]) : [];
    const msgs = raw
      .map((u) => u.message as Record<string, unknown> | undefined)
      .filter((m): m is Record<string, unknown> => !!m && String(m.chatId ?? '') === String(chatId) && !excludeIds.has(Number(m.id)));
    return msgs
      .slice(-8)
      .map((m) => {
        const med = m.media ? '[' + (MEDIA_LABEL[String(m.media)] ?? String(m.media)) + '] ' : '';
        const body = String(m.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
        return String(m.from || 'пользователь').slice(0, 40) + ': ' + med + (body || '(без текста)');
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Запрос агенту на сообщения, которые написали боту: ответ от имени бота. */
async function buildBotPrompt(b: Batch, evs: TgIncomingEvent[], bot: TgIncomingEvent): Promise<string> {
  const first = evs[0];
  const last = evs[evs.length - 1];
  const many = evs.length > 1;
  const exclude = new Set(evs.map((e) => Number(e.messageId)));
  const botTag = botTagOf(bot);
  const history = await botHistoryLines(String(bot.botUsername || bot.botId || '').replace(/^@/, ''), first.chatId, exclude);
  const ctxBlock = chatCtxPromptBlock(tgCtxKey(bot));
  const list = evs
    .map((ev) => {
      const body = String(ev.text || '').trim().slice(0, 1200);
      return '- id ' + ev.messageId + ' · ' + (ev.from || 'пользователь') + ': «' + body + '»' + mediaNote(ev);
    })
    .join('\n');
  const historyBlock = history.length
    ? '\nПоследние сообщения этому боту в чате (контекст):\n' + history.map((l) => '  ' + l).join('\n')
    : '';
  return (
    'Это автоматический ответ на сообщение, которое написали Telegram-боту ' + botTag + (bot.botName ? ' (' + bot.botName + ')' : '') + '. ' +
    'Пишет ' + (first.from || 'пользователь') + ' в чате «' + first.chatTitle + '» (chat id: ' + first.chatId + ').' +
    (many ? '\nСообщения подряд (' + evs.length + '):\n' : ' Сообщение (id ' + last.messageId + '):\n') + list + ctxBlock + historyBlock + '\n' +
    'Ты отвечаешь от имени этого бота, а не от имени владельца. Ответь инструментом telegram: action bot_send, bot "' + botTag + '", chat "' + first.chatId + '", text "…"' +
    (many ? '' : ', replyTo ' + last.messageId) + '. ' +
    'Если это /start или приветствие — поздоровайся и коротко скажи, что умеет бот (посмотри bot_info: описание и команды). ' +
    'Если сообщение не требует ответа — ничего не отправляй и коротко напиши почему. Ничего не спрашивай у пользователя и не вызывай notify/show.'
  );
}

/** Собрать запрос агенту на пачку входящих из одного чата. */
async function buildAutoPrompt(b: Batch, evs: TgIncomingEvent[], preloaded?: string[]): Promise<string> {
  const botEv = evs.find((e) => isBotEvent(e));
  if (botEv) return await buildBotPrompt(b, evs, botEv);
  const first = evs[0];
  const last = evs[evs.length - 1];
  const isGroup = first.chatType === 'group';
  const selfChat = b.selfChat || isSelfEvent(first);
  const many = evs.length > 1;
  const exclude = new Set(evs.map((e) => Number(e.messageId)));
  const history = preloaded ?? (await chatHistoryLines(first.chatId, exclude));
  const ctxBlock = chatCtxPromptBlock(tgCtxKey(first));

  const addressed = evs.some((e) => e.mentionsMe || e.replyToMe);
  const kind = selfChat
    ? 'Владелец сам написал в чат «' + first.chatTitle + '» (его личный чат с тобой — «Избранное»)'
    : isGroup
      ? addressed
        ? 'В групповом чате «' + first.chatTitle + '» обратились к владельцу'
        : 'В групповом чате «' + first.chatTitle + '» пишет ' + (first.from || 'участник') + ' (сообщение не адресовано владельцу)'
      : 'Написал(а) ' + first.from + ' в личном чате «' + first.chatTitle + '»';

  const list = evs
    .map((ev) => {
      const mark = [
        ev.mentionsMe ? 'упомянули владельца' : '',
        ev.replyToMe ? 'ответ на сообщение владельца' : ''
      ].filter(Boolean);
      const body = String(ev.text || '').trim().slice(0, 1200);
      return (
        '- id ' + ev.messageId + ' · ' + (selfChat ? 'Владелец' : ev.from || ev.chatTitle) + ': «' + body + '»' +
        mediaNote(ev) + (mark.length ? ' [' + mark.join(', ') + ']' : '')
      );
    })
    .join('\n');

  const hasVoice = evs.some((e) => e.media === 'voice');
  const hasVoiceText = evs.some((e) => e.transcribed || (e.media === 'voice' && e.text && e.text.trim()));
  const voiceNote = hasVoiceText
    ? ' Голосовое сообщение уже расшифровано в текст — отвечай по нему.'
    : hasVoice
      ? ' Голосовое расшифровать не удалось: не выдумывай его содержание — если оно важно, коротко скажи, что не смог послушать, и попроси написать текстом.'
      : '';
  const attachmentNote = evs.some((e) => e.media && !(String(e.text || '').trim()))
    ? ' У части сообщений только вложение без текста — суди по подписи к типу вложения, не выдумывай подробностей.'
    : '';
  const groupRule = isGroup
    ? (evs.some((e) => e.mentionsMe || e.replyToMe)
        ? ' В группе обращаются к владельцу — ответь именно на это, коротко и по делу.'
        : ' В группе это сообщение не адресовано владельцу: обычную болтовню, флуд и переписку других пропускай — ничего не отправляй и коротко напиши почему. Отвечай только если прямо спрашивают владельца или нужно коротко вмешаться по сути.')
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
    'Аккаунт Telegram: ' + first.accountLabel + '. ' + kind + ' (chat id: ' + first.chatId + ').' + voiceNote + attachmentNote +
    (many ? '\nСообщения подряд (' + evs.length + '):\n' : ' Сообщение (id ' + last.messageId + '): ') +
    list + ctxBlock + historyBlock + '\n' + groupRule + batchRule + styleRule + sendRule + skipRule
  );
}

async function pumpAutoReplies(): Promise<void> {
  if (autoRunning) return;
  autoRunning = true;
  try {
    while (autoQueue.length) {
      const job = autoQueue.shift()!;
      try {
        const res = await miniAgentReply([{ role: 'user', content: job.prompt }], modelNow(), { autoReply: 'telegram' });
        chatCtxRecordSteps(job.ctxKey, 'telegram', res.steps);
      } catch (e) {
        console.warn('[telegram] автоответ не удался:', (e as Error)?.message ?? e);
      }
    }
  } finally {
    autoRunning = false;
  }
}

function incomingLabel(ev: TgIncomingEvent): string {
  if (isBotEvent(ev)) {
    return 'Telegram-бот ' + botTagOf(ev) + ' · ' + (ev.from || 'пользователь') + ': ' + messageText(ev);
  }
  const who = ev.from || ev.chatTitle || 'Telegram';
  const chat = ev.chatTitle && ev.chatTitle !== who ? ' (' + ev.chatTitle + ')' : '';
  const voice = ev.media === 'voice' && ev.text ? ' [голосовое]' : '';
  return 'Telegram · ' + who + chat + voice + ': ' + messageText(ev);
}

function batchLabel(evs: TgIncomingEvent[]): string {
  if (evs.length === 1) return incomingLabel(evs[0]);
  const last = evs[evs.length - 1];
  if (isBotEvent(last)) {
    return 'Telegram-бот ' + botTagOf(last) + ' · ' + (last.from || 'пользователь') + ' · ' + evs.length + ' сообщ.: ' + messageText(last);
  }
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
  // только то, которое первым застолбило сообщение на сервере. Уже занятые другим
  // окном сообщения из пачки выбрасываем, остальные обрабатываем (иначе терялись бы).
  // Историю чата тянем параллельно с захватом сообщений — не задерживаем показ входящего в чате.
  const firstEv = evs[0];
  const historyP = isBotEvent(firstEv)
    ? Promise.resolve<string[]>([])
    : chatHistoryLines(String(firstEv.chatId), new Set(evs.map((e) => Number(e.messageId))));
  const fresh: TgIncomingEvent[] = [];
  for (const ev of evs) {
    try {
      if (await telegramClaim(ev.accountId || '', String(ev.chatId), Number(ev.messageId))) fresh.push(ev);
    } catch {
      /* если claim не сработал, не рискуем дублем — пропускаем сообщение */
    }
  }
  const history = await historyP.catch(() => []);
  if (!fresh.length) return;
  let prompt = '';
  try {
    prompt = await buildAutoPrompt(b, fresh, history);
  } catch {
    // Совсем редкий сбой сборки запроса — не теряем входящее, отвечаем по простому шаблону.
    prompt = replyPromptFor(fresh[fresh.length - 1]) +
      ' Ответь в манере владельца. Если отвечать не нужно — ничего не отправляй.';
  }
  const ctxKey = tgCtxKey(fresh[0]);
  for (const ev of fresh) {
    const who = ev.out || isSelfEvent(ev) ? 'Владелец' : ev.from || ev.chatTitle || 'собеседник';
    const body = String(ev.text || '').trim() || (ev.media ? '[' + (MEDIA_LABEL[ev.media] ?? ev.media) + ']' : '(без текста)');
    chatCtxAddIncoming(ctxKey, 'telegram', ev.botUsername ? (ev.from || 'пользователь') : who, body);
  }
  // Сначала отдаём входящее в окно мини-чата: там оно появляется в ленте и агент
  // сразу отвечает сам. Если мини-чат не открыт (браузер без вкладки #/mini) —
  // отвечаем прямо из этого окна, чтобы сообщение не осталось без ответа.
  let handed = false;
  try {
    handed = await sendMiniBridge({ kind: 'incoming', shown: batchLabel(fresh), prompt, source: 'telegram', ctxKey });
  } catch {
    handed = false;
  }
  if (handed) return;
  autoQueue.push({ ev: fresh[fresh.length - 1], prompt, ctxKey });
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
      title: isBotEvent(ev) ? 'Telegram-бот ' + botTagOf(ev) + ' · ' + (ev.chatTitle || ev.from) : 'Telegram · ' + (ev.chatTitle || ev.from),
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
        // Обрабатываем все события пачки и только потом сдвигаем курсор: если одно
        // событие упадёт, остальные не должны потеряться вместе с курсором.
        if (res.notify !== false || res.autoReply === true) {
          for (const ev of events) {
            try {
              handleEvent(ev, res.notify !== false, res.autoReply === true);
            } catch (e) {
              console.warn('[telegram] входящее не обработано:', (e as Error)?.message ?? e);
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
