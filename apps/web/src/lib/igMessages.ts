/**
 * Instagram: личные сообщения владельца — список диалогов, чтение переписки
 * и ответ. Как и остальной Instagram, ходит через личный сервер Project Tor
 * (/api/ig/chats, /api/ig/messages, /api/ig/messages/send): токены остаются
 * на сайте и в браузер не попадают.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface IgChat {
  id: string;
  username: string | null;
  name: string | null;
  user_id: string | null;
  updated_at: string | null;
  link?: string | null;
  last?: { from_me: boolean; text: string; has_attachment: boolean; at: string | null } | null;
}

export interface IgChatsResult {
  ok: boolean;
  connected: boolean;
  account?: { id: string; username?: string | null } | null;
  chats: IgChat[];
  need_permission?: string;
  error?: string;
}

export interface IgMessage {
  id: string;
  from: string | null;
  from_me: boolean;
  at: string | null;
  text: string;
  attachments: { type: string; url: string | null }[];
}

export interface IgMessagesResult {
  ok: boolean;
  connected: boolean;
  chat?: string;
  user?: { id: string | null; username: string | null; name: string | null } | null;
  messages: IgMessage[];
  has_more?: boolean;
  next_after?: string | null;
  need_permission?: string;
  error?: string;
}

export interface IgSendResult {
  ok: boolean;
  sent?: boolean;
  message_id?: string | null;
  outside_window?: boolean;
  need_permission?: string;
  error?: string;
}

export const IG_NEED_MESSAGES =
  'Instagram не дал доступ к переписке (нет права instagram_manage_messages). Пользователю нужно открыть Интеграции > Instagram, войти через Facebook заново и выдать доступ к сообщениям.';

export const IG_SEND_WINDOW =
  'Instagram не доставит ответ: с последнего сообщения человека прошло больше 24 часов. Ответить можно только в течение суток после его сообщения.';

/** Ссылка, где выдать право на переписку. */
export function igMessagesScopeUrl(): string {
  return 'https://projecttor.sparkfly.org/api/meta/start?scope=instagram_manage_messages';
}

async function srv(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Record<string, unknown>> {
  let token = '';
  try {
    token = getToken() || (await hostToken()) || '';
  } catch {
    token = '';
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const send = (tk: string) =>
      fetch(getServerUrl() + path, {
        ...init,
        signal: ctrl.signal,
        headers: {
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(tk ? { authorization: 'Bearer ' + tk } : {}),
          ...(init.headers ?? {})
        }
      });
    let res: Response;
    try {
      res = await send(token);
    } catch {
      throw new Error('Личный сервер Project Tor не отвечает: переписка Instagram работает только через него');
    }
    if (res.status === 401 && token) {
      clearHostToken();
      try {
        const fresh = await hostToken(true);
        if (fresh) res = await send(fresh);
      } catch {
        /* нет свежего токена */
      }
    }
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('application/json')) throw new Error('Сервер ответил не JSON (код ' + res.status + ')');
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data) throw new Error('Сервер вернул пустой ответ');
    if (!res.ok && data.ok !== false) {
      throw new Error(String(data.error ?? 'Сервер ответил ' + res.status));
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function toChat(c: any): IgChat {
  const last = c && c.last ? c.last : null;
  return {
    id: String(c?.id ?? ''),
    username: c?.username ? String(c.username) : null,
    name: c?.name ? String(c.name) : null,
    user_id: c?.user_id ? String(c.user_id) : null,
    updated_at: c?.updated_at ? String(c.updated_at) : null,
    link: c?.link ? String(c.link) : null,
    last: last
      ? {
          from_me: Boolean(last.from_me),
          text: String(last.text ?? ''),
          has_attachment: Boolean(last.has_attachment),
          at: last.at ? String(last.at) : null
        }
      : null
  };
}

export async function igChats(limit = 20): Promise<IgChatsResult> {
  try {
    const r = await srv('/api/ig/chats?limit=' + Math.min(50, Math.max(1, Number(limit) || 20)), { method: 'GET' }, 40000);
    return {
      ok: r.ok !== false,
      connected: r.connected !== false,
      ...(r.account ? { account: r.account as IgChatsResult['account'] } : {}),
      chats: Array.isArray(r.chats) ? (r.chats as any[]).map(toChat) : [],
      ...(r.need_permission ? { need_permission: String(r.need_permission) } : {}),
      ...(r.error ? { error: String(r.error) } : {})
    };
  } catch (e) {
    return { ok: false, connected: false, chats: [], error: (e as Error)?.message ?? 'Не удалось прочитать диалоги' };
  }
}

export async function igMessages(chat: string, limit = 20, after = ''): Promise<IgMessagesResult> {
  const q =
    '/api/ig/messages?chat=' + encodeURIComponent(chat) +
    '&limit=' + Math.min(50, Math.max(1, Number(limit) || 20)) +
    (after ? '&after=' + encodeURIComponent(after) : '');
  try {
    const r = await srv(q, { method: 'GET' }, 40000);
    return {
      ok: r.ok !== false,
      connected: r.connected !== false,
      chats: undefined as never,
      ...(r.chat ? { chat: String(r.chat) } : {}),
      ...(r.user ? { user: r.user as IgMessagesResult['user'] } : {}),
      messages: Array.isArray(r.messages)
        ? (r.messages as any[]).map((m) => ({
            id: String(m?.id ?? ''),
            from: m?.from ? String(m.from) : null,
            from_me: Boolean(m?.from_me),
            at: m?.at ? String(m.at) : null,
            text: String(m?.text ?? ''),
            attachments: Array.isArray(m?.attachments)
              ? m.attachments.map((a: any) => ({ type: String(a?.type ?? 'attachment'), url: a?.url ? String(a.url) : null }))
              : []
          }))
        : [],
      has_more: Boolean(r.has_more),
      next_after: r.next_after ? String(r.next_after) : null,
      ...(r.need_permission ? { need_permission: String(r.need_permission) } : {}),
      ...(r.error ? { error: String(r.error) } : {})
    } as IgMessagesResult;
  } catch (e) {
    return { ok: false, connected: false, messages: [], error: (e as Error)?.message ?? 'Не удалось прочитать переписку' };
  }
}

export async function igSend(to: string, text: string): Promise<IgSendResult> {
  try {
    const r = await srv('/api/ig/messages/send', { method: 'POST', body: JSON.stringify({ to, text }) }, 40000);
    return {
      ok: r.ok !== false && r.sent !== false,
      sent: Boolean(r.sent),
      message_id: r.message_id ? String(r.message_id) : null,
      ...(r.outside_window ? { outside_window: true } : {}),
      ...(r.need_permission ? { need_permission: String(r.need_permission) } : {}),
      ...(r.error ? { error: String(r.error) } : {})
    };
  } catch (e) {
    return { ok: false, sent: false, error: (e as Error)?.message ?? 'Не удалось отправить сообщение' };
  }
}

/* ---------------- комментарии к публикациям ---------------- */

export interface IgCommentReply {
  id: string;
  username: string | null;
  text: string;
  at: string | null;
}

export interface IgComment {
  id: string;
  username: string | null;
  text: string;
  at: string | null;
  likes?: number | null;
  replies: IgCommentReply[];
}

export interface IgCommentsResult {
  ok: boolean;
  connected: boolean;
  media?: { id: string; caption?: string | null; permalink?: string | null; timestamp?: string | null; comments_count?: number | null } | null;
  comments: IgComment[];
  need_permission?: string;
  error?: string;
}

export interface IgCommentReplyResult {
  ok: boolean;
  sent?: boolean;
  id?: string | null;
  need_permission?: string;
  error?: string;
}

export const IG_NEED_COMMENTS =
  'Instagram не дал доступ к комментариям (нет права instagram_manage_comments). Пользователю нужно открыть Интеграции > Instagram, войти через Facebook заново и выдать доступ к комментариям.';

/** Ссылка, где выдать право на ответы к комментариям. */
export function igCommentsScopeUrl(): string {
  return 'https://projecttor.sparkfly.org/api/meta/start?scope=instagram_manage_comments';
}

function toComment(c: any): IgComment {
  return {
    id: String(c?.id ?? ''),
    username: c?.username ? String(c.username) : null,
    text: String(c?.text ?? ''),
    at: c?.at ? String(c.at) : null,
    likes: c?.likes ?? null,
    replies: Array.isArray(c?.replies)
      ? c.replies.map((x: any) => ({
          id: String(x?.id ?? ''),
          username: x?.username ? String(x.username) : null,
          text: String(x?.text ?? ''),
          at: x?.at ? String(x.at) : null
        }))
      : []
  };
}

export async function igComments(media = '', limit = 25): Promise<IgCommentsResult> {
  const m = String(media ?? '').trim();
  const q = '/api/ig/comments?limit=' + Math.min(50, Math.max(1, Number(limit) || 25)) + (m ? '&media=' + encodeURIComponent(m) : '');
  try {
    const r = await srv(q, { method: 'GET' }, 40000);
    const md = r.media && typeof r.media === 'object' ? (r.media as any) : null;
    return {
      ok: r.ok !== false,
      connected: r.connected !== false,
      ...(md ? { media: { id: String(md.id ?? ''), caption: md.caption ? String(md.caption) : null, permalink: md.permalink ? String(md.permalink) : null, timestamp: md.timestamp ? String(md.timestamp) : null, comments_count: md.comments_count ?? null } } : {}),
      comments: Array.isArray(r.comments) ? (r.comments as any[]).map(toComment) : [],
      ...(r.need_permission ? { need_permission: String(r.need_permission) } : {}),
      ...(r.error ? { error: String(r.error) } : {})
    };
  } catch (e) {
    return { ok: false, connected: false, comments: [], error: (e as Error)?.message ?? 'Не удалось прочитать комментарии' };
  }
}

export async function igCommentReply(comment: string, text: string): Promise<IgCommentReplyResult> {
  try {
    const r = await srv('/api/ig/comments/reply', { method: 'POST', body: JSON.stringify({ comment, text }) }, 45000);
    return {
      ok: r.ok !== false && r.sent !== false,
      sent: Boolean(r.sent),
      id: r.id ? String(r.id) : null,
      ...(r.need_permission ? { need_permission: String(r.need_permission) } : {}),
      ...(r.error ? { error: String(r.error) } : {})
    };
  } catch (e) {
    return { ok: false, sent: false, error: (e as Error)?.message ?? 'Не удалось отправить ответ на комментарий' };
  }
}

/* ---------------- входящие (long-poll, настройки, захват) ---------------- */

export interface IgIncomingEvent {
  seq: number;
  chatId: string;
  chat?: string;
  account?: string | null;
  userId: string | null;
  username: string | null;
  name: string | null;
  messageId: string;
  text: string;
  at: string | null;
  attachments?: { type: string; url: string | null }[];
  receivedAt?: number;
}

export interface IgInboxResponse {
  ok: boolean;
  events: IgIncomingEvent[];
  cursor: number;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
  lastError?: string;
}

export interface IgWatchState {
  ok: boolean;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
  lastError?: string;
}

export async function igInbox(after: number | null, waitMs = 20000): Promise<IgInboxResponse> {
  const q = new URLSearchParams();
  if (after !== null && Number.isFinite(after)) q.set('after', String(after));
  q.set('wait', String(Math.max(0, Math.min(25000, waitMs))));
  const r = await srv('/api/ig/inbox?' + q.toString(), { method: 'GET' }, waitMs + 20000);
  return r as unknown as IgInboxResponse;
}

export async function igWatchStatus(): Promise<IgWatchState> {
  const r = await srv('/api/ig/watch', { method: 'GET' }, 20000);
  return {
    ok: r.ok !== false,
    notify: r.notify !== false,
    autoReply: r.autoReply !== false,
    watching: Boolean(r.watching),
    ...(r.lastError ? { lastError: String(r.lastError) } : {})
  };
}

export async function igSetWatch(patch: { notify?: boolean; autoReply?: boolean }): Promise<IgWatchState> {
  const r = await srv('/api/ig/watch', { method: 'POST', body: JSON.stringify(patch) }, 20000);
  return {
    ok: r.ok !== false,
    notify: r.notify !== false,
    autoReply: r.autoReply !== false,
    watching: Boolean(r.watching),
    ...(r.lastError ? { lastError: String(r.lastError) } : {})
  };
}

export async function igClaim(chatId: string, messageId: string): Promise<boolean> {
  try {
    const r = await srv('/api/ig/claim', { method: 'POST', body: JSON.stringify({ chat: chatId, id: messageId }) }, 15000);
    return r.claimed !== false;
  } catch {
    return false;
  }
}
