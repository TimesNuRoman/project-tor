/**
 * Входящие сообщения Telegram → уведомления в приложении и ответы агента.
 * Пока окно Project Tor открыто, раз в long-poll спрашиваем личный сервер о новых
 * входящих (он слушает Telegram на сервере). На каждое сообщение показываем
 * уведомление с кнопкой «Ответить» (она подставляет запрос агенту в чат), а если
 * включён автоответ — агент сам отвечает в Telegram через инструмент telegram.
 */
import { telegramClaim, telegramInbox, type TgIncomingEvent } from './telegram';
import { notifyUser } from './notify';
import { miniAgentReply } from './agent';
import { sendMiniBridge } from './miniBridge';
import { useCloud } from './cloud';

const CURSOR_KEY = 'panel.tg.cursor';
const WAIT_MS = 20000;
const RETRY_MS = 4000;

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

function replyPromptFor(ev: TgIncomingEvent): string {
  const text = ev.text && ev.text.trim() ? '«' + ev.text.trim().slice(0, 700) + '»' : 'вложение (' + messageText(ev) + ')';
  return (
    'В Telegram написал(а) ' + ev.from + ' в чат «' + ev.chatTitle + '» (chat id: ' + ev.chatId +
    ', сообщение id ' + ev.messageId + '): ' + text + '. ' +
    'Ответь ему в Telegram через инструмент telegram: action send, chat "' + ev.chatId + '", replyTo ' + ev.messageId + '. ' +
    'Сначала пойми суть и отправь готовый ответ от моего имени.'
  );
}

function autoPromptFor(ev: TgIncomingEvent): string {
  return (
    'Это автоматический ответ на входящее личное сообщение в Telegram — отвечай сразу, одним действием. ' +
    'Аккаунт Telegram: ' + ev.accountLabel + '. Чат: «' + ev.chatTitle + '» (chat id: ' + ev.chatId + '). ' +
    'Написал(а) ' + ev.from + ': «' + ev.text.trim().slice(0, 1500) + '» (id сообщения ' + ev.messageId + '). ' +
    'Напиши короткий естественный ответ (1–3 предложения) от лица владельца и сразу отправь его инструментом telegram: ' +
    'action send, chat "' + ev.chatId + '", text "…", replyTo ' + ev.messageId + '; затем отметь чат прочитанным: telegram action mark_read chat "' + ev.chatId + '". ' +
    'Ничего не спрашивай у пользователя и не вызывай notify/show — просто отправь ответ. ' +
    'Если это спам, реклама или отвечать не нужно — ничего не отправляй и коротко напиши почему.'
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
  return 'Telegram · ' + who + chat + ': ' + messageText(ev);
}

function handleEvent(ev: TgIncomingEvent, notify: boolean, autoReply: boolean): void {
  const auto = autoReply && ev.chatType === 'user' && !!ev.text && !!ev.text.trim();
  if (notify) {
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
  if (auto) {
    // Два открытых окна (приложение в трее и браузер) получат одно входящее — отвечает
    // только то, которое первым застолбило сообщение на сервере.
    void (async () => {
      let mine = false;
      try {
        mine = await telegramClaim(ev.accountId || '', String(ev.chatId), Number(ev.messageId));
      } catch {
        mine = false;
      }
      if (!mine) return;
      const prompt = autoPromptFor(ev);
      // Сначала отдаём входящее в окно мини-чата: там оно появляется в ленте и агент
      // сразу отвечает сам. Если мини-чат не открыт (браузер без вкладки #/mini) —
      // отвечаем прямо из этого окна, чтобы сообщение не осталось без ответа.
      let handed = false;
      try {
        handed = await sendMiniBridge({ kind: 'incoming', shown: incomingLabel(ev), prompt });
      } catch {
        handed = false;
      }
      if (handed) return;
      autoQueue.push({ ev, prompt });
      void pumpAutoReplies();
    })();
  }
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
