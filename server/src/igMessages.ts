/**
 * Instagram: личные сообщения владельца (переписка).
 *
 * Прокси к страницам сайта projecttor.sparkfly.org/api/ig/chats|messages|send.
 * Нужен токен Страницы и право instagram_manage_messages; сам токен остаётся
 * на сайте и в браузер/к ИИ не попадает.
 */
import { up, igStartUrl } from './igMeta.js';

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

/** Ссылка, где выдать недостающее право переписки. */
export function igMessagesScopeUrl(): string {
  return igStartUrl() + '?scope=instagram_manage_messages';
}

function str(v: unknown): string | null {
  const s = v === null || v === undefined ? '' : String(v).trim();
  return s ? s : null;
}

function mapChat(c: any): IgChat {
  const last = c && c.last ? c.last : null;
  return {
    id: String(c?.id ?? ''),
    username: str(c?.username),
    name: str(c?.name),
    user_id: str(c?.user_id),
    updated_at: str(c?.updated_at),
    link: str(c?.link),
    last: last
      ? {
          from_me: Boolean(last.from_me),
          text: String(last.text ?? ''),
          has_attachment: Boolean(last.has_attachment),
          at: str(last.at)
        }
      : null
  };
}

/** Диалоги Instagram: кто писал и последнее сообщение. */
export async function igChats(limit = 20): Promise<IgChatsResult> {
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  const r = await up('/api/ig/chats?limit=' + lim, { method: 'GET' }, 30000);
  if (!r.ok) {
    return {
      ok: false,
      connected: r.status !== 401,
      chats: [],
      error: r.error || 'Не удалось прочитать диалоги Instagram',
      ...(r.data && r.data.need_permission ? { need_permission: String(r.data.need_permission) } : {})
    };
  }
  const d: any = r.data ?? {};
  const list: any[] = Array.isArray(d.chats) ? d.chats : [];
  return {
    ok: d.ok !== false,
    connected: d.connected !== false,
    account: d.account ? { id: String(d.account.id ?? ''), username: str(d.account.username) } : null,
    chats: list.map(mapChat),
    ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
    ...(d.error ? { error: String(d.error) } : {})
  };
}

/** Сообщения одного диалога (от старых к новым). */
export async function igMessages(chat: string, limit = 20, after = ''): Promise<IgMessagesResult> {
  const id = String(chat ?? '').trim();
  const lim = Math.min(50, Math.max(1, Number(limit) || 20));
  const url = '/api/ig/messages?chat=' + encodeURIComponent(id) + '&limit=' + lim +
    (after ? '&after=' + encodeURIComponent(after) : '');
  const r = await up(url, { method: 'GET' }, 30000);
  if (!r.ok) {
    return {
      ok: false,
      connected: r.status !== 401,
      messages: [],
      error: r.error || 'Не удалось прочитать переписку',
      ...(r.data && r.data.need_permission ? { need_permission: String(r.data.need_permission) } : {})
    };
  }
  const d: any = r.data ?? {};
  const list: any[] = Array.isArray(d.messages) ? d.messages : [];
  const user = d.user ? { id: str(d.user.id), username: str(d.user.username), name: str(d.user.name) } : null;
  return {
    ok: d.ok !== false,
    connected: d.connected !== false,
    chat: id,
    user,
    messages: list.map((m) => ({
      id: String(m?.id ?? ''),
      from: str(m?.from),
      from_me: Boolean(m?.from_me),
      at: str(m?.at),
      text: String(m?.text ?? ''),
      attachments: Array.isArray(m?.attachments)
        ? m.attachments.map((a: any) => ({ type: String(a?.type ?? 'attachment'), url: str(a?.url) }))
        : []
    })),
    has_more: Boolean(d.has_more),
    next_after: str(d.next_after),
    ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
    ...(d.error ? { error: String(d.error) } : {})
  };
}

/** Ответ в переписку Instagram. */
export async function igSend(input: { to: string; text: string }): Promise<IgSendResult> {
  const to = String(input.to ?? '').trim();
  const text = String(input.text ?? '').trim();
  if (!to) return { ok: false, sent: false, error: 'Не указан собеседник' };
  if (!text) return { ok: false, sent: false, error: 'Пустой текст сообщения' };
  const r = await up('/api/ig/send', { method: 'POST', body: JSON.stringify({ to, text }) }, 45000);
  if (!r.ok) {
    const d: any = r.data ?? {};
    return {
      ok: false,
      sent: false,
      error: String(d.error || r.error || 'Instagram не принял сообщение'),
      ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
      ...(d.outside_window ? { outside_window: true } : {})
    };
  }
  const d: any = r.data ?? {};
  if (d.ok === false) {
    return {
      ok: false,
      sent: false,
      error: String(d.error || 'Instagram не принял сообщение'),
      ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
      ...(d.outside_window ? { outside_window: true } : {})
    };
  }
  return { ok: true, sent: true, message_id: str(d.message_id) };
}

type Guard = (req: any, reply: any) => Promise<void>;

export function registerIgMessages(app: any, guard: Guard): void {
  app.get('/api/ig/chats', { preHandler: guard }, async (req: any) =>
    await igChats(Number(req?.query?.limit || 20))
  );
  app.get('/api/ig/messages', { preHandler: guard }, async (req: any) =>
    await igMessages(String(req?.query?.chat || ''), Number(req?.query?.limit || 20), String(req?.query?.after || ''))
  );
  app.post('/api/ig/messages/send', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await igSend({ to: String(b.to ?? ''), text: String(b.text ?? '') });
  });
}