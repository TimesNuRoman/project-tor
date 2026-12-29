/**
 * Инструмент агента «telegram» — Telegram пользователя (режим аккаунта): диалоги,
 * чтение и поиск сообщений, отправка и пересылка, вложения. Схема отдельная
 * (как github/hosting), сессию и код входа хранит только личный сервер.
 */
import type { ToolSchema } from '@panel/core';
import { TG_NEED_SETUP, telegramRun, telegramStatus, type TelegramStatus } from './telegram';

export const TELEGRAM_TOOL_SCHEMA: ToolSchema = {
  name: 'telegram',
  description:
    'Telegram пользователя (его аккаунт, вход Интеграции → Телеграм): чаты и сообщения от его имени. ' +
    'action: status|test|chats|chat_info|members|read|search|send|forward|delete|mark_read|download. ' +
    'chat — имя, @username, id, t.me/…; chats — filter all|unread|archive, query; read — offsetId, topic; ' +
    'search — query, chat; send — text, replyTo; forward — from, to, ids; delete — ids; download — id. ' +
    'Не подключён — войти на my.telegram.org.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | test | chats | chat_info | members | read | search | send | forward | delete | mark_read | download' },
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
      text: { type: 'string', description: 'Текст сообщения для send' },
      replyTo: { type: 'number', description: 'Id сообщения, на которое отвечаем (send)' }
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
  if (/не подключён|войди в аккаунт/i.test(err)) return { summary: TG_NEED_SETUP };
  return { summary: 'Телеграм: ' + (err || fallback) };
}

function fmtStatus(st: TelegramStatus): string {
  if (!st?.configured || !st.me) return TG_NEED_SETUP;
  const me = st.me;
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'аккаунт';
  const who = me.username ? name + ' (@' + me.username + ')' : name;
  return (
    'Телеграм подключён: ' + who + '.\n' +
    'Доступно: chats, chat_info, members — чаты и участники; read, search — сообщения и поиск; send, forward, delete, mark_read — отправка и порядок; download — вложения.'
  );
}

function fmtResult(action: string, r: Record<string, unknown>): TelegramOut {
  if (!r.ok) return failOf(r);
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
    const params: Record<string, unknown> = {};
    const str = (v: unknown) => String(v ?? '').trim();
    const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
    if (action === 'chats' || action === 'list_chats' || action === 'dialogs') {
      if (input.query !== undefined) params.query = str(input.query);
      if (input.chat !== undefined && input.query === undefined) params.query = str(input.chat);
      if (input.filter !== undefined) params.filter = str(input.filter).toLowerCase();
      if (input.limit !== undefined) params.limit = num(input.limit);
    } else if (action === 'send' || action === 'send_message') {
      params.chat = str(input.chat ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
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
      if (input.topic !== undefined) params.topic = num(input.topic);
      if (input.id !== undefined) params.id = num(input.id);
      if (input.messageId !== undefined) params.id = num(input.messageId);
      if (input.maxId !== undefined) params.maxId = num(input.maxId);
    }
    const r = await telegramRun(action, params);
    return fmtResult(action, r);
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Телеграм: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Телеграм: ' + tr(msg || 'ошибка', 300) };
  }
}
