/**
 * Инструмент агента «telegram» — Telegram пользователя (режим аккаунта): диалоги,
 * чтение и поиск сообщений, отправка и пересылка, вложения. Схема отдельная
 * (как github/hosting), сессию и код входа хранит только личный сервер.
 *
 * Аккаунтов может быть несколько: без поля account работа идёт с основным,
 * с полем account — с указанным (по подписи, id, @username или телефону),
 * action: accounts — список подключённых аккаунтов.
 */
import type { ToolSchema } from '@panel/core';
import { TG_NEED_SETUP, telegramRun, telegramStatus, type TelegramStatus, type TgAccountView } from './telegram';

export const TELEGRAM_TOOL_SCHEMA: ToolSchema = {
  name: 'telegram',
  description:
    'Telegram пользователя (его аккаунт, вход Интеграции → Телеграм): чаты и сообщения от его имени. ' +
    'О новых входящих приложение показывает уведомление; action inbox — недавние входящие, send — ответить (replyTo). ' +
    'action: status|accounts|inbox|test|chats|chat_info|members|read|search|send|send_voice|forward|delete|mark_read|download. ' +
    'Аккаунтов может быть несколько: без account — основной, с account — указанный (подпись, id, @username, телефон), ' +
    'accounts — список всех подключённых. ' +
    'chat — имя, @username, id, t.me/…; chats — filter all|unread|archive, query; read — offsetId, topic; ' +
    'search — query, chat; send — text, replyTo; send_voice — text (озвучить и отправить голосовым, можно replyTo, voice — голос); forward — from, to, ids; delete — ids; download — id. ' +
    'Не подключён — войти на my.telegram.org.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | accounts | inbox | test | chats | chat_info | members | read | search | send | send_voice | forward | delete | mark_read | download' },
      account: { type: 'string', description: 'Аккаунт: подпись, id, @username или телефон. Пусто — основной' },
      chat: { type: 'string', description: 'Чат: имя, @username, id или ссылка t.me/…' },
      to: { type: 'string', description: 'Чат-получатель для forward' },
      from: { type: 'string', description: 'Чат-источник для forward' },
      query: { type: 'string', description: 'Поиск: часть названия чата (chats) или текст (search)' },
      filter: { type: 'string', description: 'Фильтр чатов: all, unread, archive' },
      limit: { type: 'number', description: 'Сколько чатов или сообщений вернуть (по умолчанию 30/20)' },
      offsetId: { type: 'number', description: 'Показать сообщения старше этого id' },
      topic: { type: 'number', description: 'Тема форума (id темы)' },
      ids: { type: 'array', description: 'Id сообщений для forward или delete', items: { type: 'number' } },
      id: { type: 'number', description: 'Id сообщения (download, delete)' },
      text: { type: 'string', description: 'Текст сообщения для send или озвучки для send_voice' },
      replyTo: { type: 'number', description: 'Id сообщения, на которое отвечаем (send, send_voice)' },
      voice: { type: 'string', description: 'Голос для send_voice: имя/id голоса (пусто — установленный по умолчанию)' },
      speed: { type: 'number', description: 'Скорость речи для send_voice: 0.6–1.6 (по умолчанию 1)' }
    },
    required: ['action']
  }
};

export interface TelegramOut {
  summary: string;
}

const MAX_OUT = 6500;
const TYPE_LABEL: Record<string, string> = {
  user: 'личка',
  group: 'группа',
  channel: 'канал',
  bot: 'бот'
};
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

function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function humanBytes(n: number): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  return (v / 1024 / 1024).toFixed(1) + ' МБ';
}
function clock(sec: number): string {
  const n = Number(sec) || 0;
  if (!n) return '';
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function chatLine(c: Record<string, unknown>): string {
  const type = String(c.type ?? '');
  const parts = [TYPE_LABEL[type] ?? type];
  if (c.username) parts.push('@' + String(c.username));
  if (Number(c.unread)) parts.push('непрочитанных: ' + String(c.unread));
  if (c.archived) parts.push('архив');
  const tail = c.lastText ? ' · последнее: «' + tr(c.lastText, 90) + '»' : '';
  return '- ' + String(c.title ?? '?') + ' (' + parts.filter(Boolean).join(' · ') + ')' + tail;
}
function msgLine(m: Record<string, unknown>, withChat?: string): string {
  const media = m.media ? '[' + (MEDIA_LABEL[String(m.media)] ?? String(m.media)) + '] ' : '';
  const from = String(m.from ?? '');
  const date = clock(Number(m.date));
  const head = [date, from].filter(Boolean).join(' ');
  const chat = withChat ? withChat + ' · ' : '';
  return '- ' + chat + (head ? head + ': ' : '') + media + tr(m.text || '(без текста)', 500) + ' · id ' + String(m.id ?? '?');
}

function failOf(r: Record<string, unknown>, fallback = 'Телеграм не выполнил действие'): TelegramOut {
  const err = String(r.error ?? '');
  if (/не подключён|войди в аккаунт/i.test(err)) return { summary: err && /Аккаунт «/.test(err) ? 'Телеграм: ' + err : TG_NEED_SETUP };
  return { summary: 'Телеграм: ' + (err || fallback) };
}

function acctName(a: Record<string, unknown>): string {
  const t = (a.account ?? {}) as Record<string, unknown>;
  const label = String(t.label ?? '').trim();
  const un = String(t.username ?? '').trim();
  if (label) return label;
  if (un) return '@' + un;
  return String(t.id ?? '');
}

function fmtAccounts(list: TgAccountView[]): string {
  if (!list.length) return TG_NEED_SETUP;
  const lines = list.map((a) => {
    const me = a.me;
    const name = me ? [me.firstName, me.lastName].filter(Boolean).join(' ') : '';
    const who = [name, me?.username ? '@' + me.username : ''].filter(Boolean).join(' ');
    const tags = [
      a.id,
      a.isDefault ? 'основной' : '',
      a.configured ? (a.connected ? 'на связи' : 'подключён') : 'не завершён вход',
      who,
      a.phone ? 'тел. ' + a.phone : ''
    ].filter(Boolean);
    return '- ' + (a.label || a.id) + ' · ' + tags.join(' · ');
  });
  const def = list.find((a) => a.isDefault);
  return (
    'Аккаунты Телеграм (' + list.length + '):\n' + lines.join('\n') + '\n' +
    'По умолчанию агент работает с основным' + (def ? ' («' + (def.label || def.id) + '»)' : '') + '. ' +
    'Чтобы взять другой — укажи account: подпись, id, @username или телефон.'
  );
}

function fmtStatus(st: TelegramStatus): string {
  if (!st?.configured || !st.me) return TG_NEED_SETUP;
  const me = st.me;
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'аккаунт';
  const who = me.username ? name + ' (@' + me.username + ')' : name;
  const total = st.accounts?.length ?? 1;
  const others = (st.accounts ?? []).filter((a) => a.configured && !a.isDefault);
  const multi =
    total > 1
      ? '\nАккаунтов подключено: ' + total + (others.length ? ' (ещё: ' + others.map((a) => '«' + (a.label || a.id) + '»').join(', ') + ')' : '') +
        '. Другой аккаунт — полем account (подпись, id, @username или телефон), список — action: accounts.'
      : '\nМожно подключить ещё один аккаунт в Интеграции → Телеграм; тогда аккаунт выбирается полем account.';
  return (
    'Телеграм подключён: ' + who + '.' + multi + '\n' +
    'Доступно: inbox — недавние входящие (на новые приходит уведомление); chats, chat_info, members — чаты и участники; read, search — сообщения и поиск; send, forward, delete, mark_read — отправка и порядок; download — вложения.'
  );
}

function fmtResult(action: string, r: Record<string, unknown>): TelegramOut {
  if (!r.ok) return failOf(r);
  if (action === 'accounts') {
    return { summary: fmtAccounts(Array.isArray(r.accounts) ? (r.accounts as TgAccountView[]) : []) };
  }
  if (action === 'inbox') {
    const list = Array.isArray(r.events) ? (r.events as Record<string, unknown>[]) : [];
    const auto = r.autoReply !== false ? ' Автоответ агента включён (отвечает на личные входящие сразу).' : '';
    if (!list.length) return { summary: 'Новых входящих сообщений в Telegram нет.' + auto };
    const lines = list.map((e) => {
      const media = e.media ? '[' + (MEDIA_LABEL[String(e.media)] ?? String(e.media)) + '] ' : '';
      const type = String(e.chatType ?? '');
      const typeLabel = TYPE_LABEL[type] ?? type;
      return (
        '- ' + String(e.chatTitle ?? '?') + (typeLabel ? ' · ' + typeLabel : '') +
        ' · от ' + String(e.from ?? '?') + ': ' + media + tr(e.text || '(без текста)', 400) +
        ' · chat id ' + String(e.chatId ?? '?') + ' · id ' + String(e.messageId ?? '?')
      );
    });
    return { summary: cap('Входящие сообщения Телеграм (' + list.length + '):\n' + lines.join('\n') + (auto ? '\n' + auto.trim() : '')) };
  }
  if (action === 'test') return { summary: 'Телеграм на связи: ' + String(r.summary ?? 'вход работает') + '.' };
  if (action === 'chats') {
    const list = Array.isArray(r.chats) ? (r.chats as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В Телеграме нет чатов по этому фильтру.' };
    const filter = String(r.filter ?? 'all');
    const label = filter === 'unread' ? 'непрочитанные' : filter === 'archive' ? 'архив' : 'все';
    return { summary: cap('Диалоги Телеграм (' + label + ', ' + (Number(r.total) || list.length) + '):\n' + list.map(chatLine).join('\n')) };
  }
  if (action === 'chat_info') {
    const c = (r.chat ?? {}) as Record<string, unknown>;
    const lines = [chatLine({ ...c, lastText: undefined }).replace(/^\- /, 'Чат «').replace(/ \(/, '» (')];
    lines.push('id: ' + String(c.id ?? '?') + (c.username ? ' · @' + String(c.username) : ''));
    if (r.membersCount) lines.push('участников: ' + String(r.membersCount));
    if (r.about) lines.push('о чате: ' + tr(r.about, 600));
    return { summary: cap(lines.join('\n')) };
  }
  if (action === 'members') {
    const list = Array.isArray(r.members) ? (r.members as Record<string, unknown>[]) : [];
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    if (!list.length) return { summary: 'В чате «' + title + '» не видно участников.' };
    return {
      summary: cap(
        'Участники чата «' + title + '» (' + list.length + '):\n' +
          list.map((m) => '- ' + String(m.name ?? '?') + (m.username ? ' (@' + String(m.username) + ')' : '') + (m.bot ? ' · бот' : '') + ' · id ' + String(m.id ?? '')).join('\n')
      )
    };
  }
  if (action === 'read') {
    const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    if (!list.length) return { summary: 'В чате «' + title + '» нет сообщений' + (r.offsetId ? ' старше указанного' : '') + '.' };
    const chrono = list.slice().reverse();
    return { summary: cap('Чат «' + title + '» (последние ' + list.length + ' сообщений):\n' + chrono.map((m) => msgLine(m)).join('\n')) };
  }
  if (action === 'search') {
    const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
    const q = String(r.query ?? '');
    if (!list.length) return { summary: 'В Телеграме не нашлось сообщений по «' + q + '».' };
    return {
      summary: cap(
        'Найдено сообщений по «' + q + '»: ' + list.length + '\n' +
          list.map((m) => msgLine(m, String(m.chatTitle ?? ''))).join('\n')
      )
    };
  }
  if (action === 'send') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const m = (r.message ?? {}) as Record<string, unknown>;
    return { summary: 'Сообщение отправлено в чат «' + title + '» (id ' + String(m.id ?? '?') + '): «' + tr(m.text ?? '', 160) + '».' };
  }
  if (action === 'send_voice') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const msgs = Array.isArray(r.messages) ? (r.messages as { id?: number; durationSec?: number }[]) : [];
    const ids = msgs.map((m) => String(m?.id ?? '?')).join(', ');
    const sec = Number(r.durationSec) || 0;
    return {
      summary:
        'Голосовое отправлено в чат «' + title + '»' + (ids ? ' (id ' + ids + ')' : '') +
        (sec ? ', длина ' + (Math.round(sec * 10) / 10).toFixed(1) + ' с' : '') +
        (Number(r.parts) > 1 ? ', частей: ' + Number(r.parts) : '') + '.'
    };
  }
  if (action === 'forward') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const ids = Array.isArray(r.ids) ? (r.ids as unknown[]) : [];
    return { summary: 'Переслано сообщений: ' + ids.length + ' в чат «' + title + '»' + (ids.length ? ' (новые id ' + ids.map(String).join(', ') + ')' : '') + '.' };
  }
  if (action === 'delete') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    return { summary: 'Удалено сообщений: ' + (Number(r.deleted) || 0) + ' из чата «' + title + '».' };
  }
  if (action === 'mark_read') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    return { summary: 'Чат «' + title + '» отмечен прочитанным.' };
  }
  if (action === 'download') {
    const kind = MEDIA_LABEL[String(r.kind ?? '')] ?? String(r.kind ?? 'вложение');
    return {
      summary:
        'Вложение сохранено на компьютер: ' + String(r.path ?? '') + ' (' + kind + ', ' + humanBytes(Number(r.size) || 0) + ', имя ' + String(r.name ?? '') + '). ' +
        'Файл можно открыть или обработать инструментами компьютера.'
    };
  }
  return { summary: 'Телеграм: действие выполнено.' };
}

/** Выполнить действие инструмента «telegram». */
export async function runTelegramAction(input: Record<string, unknown>): Promise<TelegramOut> {
  const action = String(input.action ?? '').trim().toLowerCase();
  try {
    if (action === 'status' || action === 'info' || action === '') {
      const st = await telegramStatus();
      return { summary: fmtStatus(st) };
    }
    if (action === 'accounts' || action === 'list_accounts' || action === 'аккаунты') {
      const st = await telegramStatus();
      return { summary: fmtAccounts(st.accounts ?? []) };
    }
    const params: Record<string, unknown> = {};
    const str = (v: unknown) => String(v ?? '').trim();
    const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
    const acct = str(input.account ?? input.accountId ?? input.tgAccount);
    if (acct) params.account = acct;
    if (action === 'chats' || action === 'list_chats' || action === 'dialogs') {
      if (input.query !== undefined) params.query = str(input.query);
      if (input.chat !== undefined && input.query === undefined) params.query = str(input.chat);
      if (input.filter !== undefined) params.filter = str(input.filter).toLowerCase();
      if (input.limit !== undefined) params.limit = num(input.limit);
    } else if (action === 'send' || action === 'send_message') {
      params.chat = str(input.chat ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
    } else if (action === 'send_voice' || action === 'voice' || action === 'voice_message' || action === 'голосовое') {
      params.chat = str(input.chat ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
      if (input.voice !== undefined) params.voice = str(input.voice);
      if (input.speed !== undefined) params.speed = num(input.speed);
    } else if (action === 'forward') {
      params.from = str(input.from);
      params.to = str(input.to ?? input.chat);
      params.ids = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
    } else if (action === 'delete') {
      params.chat = str(input.chat);
      params.ids = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
    } else {
      // chat_info, members, read, search, mark_read, download и синонимы — передаём как есть
      if (input.chat !== undefined) params.chat = str(input.chat);
      if (input.query !== undefined) params.query = str(input.query);
      if (input.limit !== undefined) params.limit = num(input.limit);
      if (input.offsetId !== undefined) params.offsetId = num(input.offsetId);
      if (input.since !== undefined) params.since = num(input.since);
      if (input.topic !== undefined) params.topic = num(input.topic);
      if (input.id !== undefined) params.id = num(input.id);
      if (input.messageId !== undefined) params.id = num(input.messageId);
      if (input.maxId !== undefined) params.maxId = num(input.maxId);
    }
    const r = await telegramRun(action, params);
    const out = fmtResult(action, r);
    const name = acctName(r);
    const isDef = !!((r.account ?? {}) as Record<string, unknown>).isDefault;
    // Действие шло не по основному аккаунту — подписываем ответ, чтобы агент не путал аккаунты.
    if (name && r.ok && !isDef) return { summary: '[' + name + '] ' + out.summary };
    return out;
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Телеграм: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Телеграм: ' + tr(msg || 'ошибка', 300) };
  }
}
