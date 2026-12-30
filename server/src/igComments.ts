/**
 * Instagram: комментарии к публикациям и ответ на комментарий.
 *
 * Прокси к страницам сайта projecttor.sparkfly.org/api/ig/comments и
 * /api/ig/comments/reply. Чтение идёт с правом instagram_basic, ответ — с
 * instagram_manage_comments; токен остаётся на сайте и в браузер/к ИИ не попадает.
 */
import { up, igStartUrl } from './igMeta.js';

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
  media?: {
    id: string;
    caption?: string | null;
    permalink?: string | null;
    timestamp?: string | null;
    comments_count?: number | null;
  } | null;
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

/** Ссылка, где выдать право на ответы к комментариям. */
export function igCommentsScopeUrl(): string {
  return igStartUrl() + '?scope=instagram_manage_comments';
}

function str(v: unknown): string | null {
  const s = v === null || v === undefined ? '' : String(v).trim();
  return s ? s : null;
}

/** Комментарии к публикации (media не указан — к последней). */
export async function igComments(media = '', limit = 25): Promise<IgCommentsResult> {
  const m = String(media ?? '').trim();
  const lim = Math.min(50, Math.max(1, Number(limit) || 25));
  const url = '/api/ig/comments?limit=' + lim + (m ? '&media=' + encodeURIComponent(m) : '');
  const r = await up(url, { method: 'GET' }, 30000);
  if (!r.ok) {
    return {
      ok: false,
      connected: r.status !== 401,
      comments: [],
      error: r.error || 'Не удалось прочитать комментарии Instagram',
      ...(r.data && r.data.need_permission ? { need_permission: String(r.data.need_permission) } : {}),
    };
  }
  const d: any = r.data ?? {};
  const list: any[] = Array.isArray(d.comments) ? d.comments : [];
  const md = d.media && typeof d.media === 'object' ? d.media : null;
  return {
    ok: d.ok !== false,
    connected: d.connected !== false,
    media: md
      ? {
          id: String(md.id ?? ''),
          caption: str(md.caption),
          permalink: str(md.permalink),
          timestamp: str(md.timestamp),
          comments_count: md.comments_count ?? null,
        }
      : null,
    comments: list.map((c) => ({
      id: String(c?.id ?? ''),
      username: str(c?.username),
      text: String(c?.text ?? ''),
      at: str(c?.at),
      likes: c?.likes ?? null,
      replies: (Array.isArray(c?.replies) ? c.replies : []).map((x: any) => ({
        id: String(x?.id ?? ''),
        username: str(x?.username),
        text: String(x?.text ?? ''),
        at: str(x?.at),
      })),
    })),
    ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
    ...(d.error ? { error: String(d.error) } : {}),
  };
}

/** Ответ на комментарий от имени аккаунта Instagram. */
export async function igCommentReply(input: { comment: string; text: string }): Promise<IgCommentReplyResult> {
  const comment = String(input.comment ?? '').trim();
  const text = String(input.text ?? '').trim();
  if (!comment) return { ok: false, sent: false, error: 'Не указан комментарий (его id из списка)' };
  if (!text) return { ok: false, sent: false, error: 'Пустой текст ответа' };
  const r = await up('/api/ig/comments/reply', { method: 'POST', body: JSON.stringify({ comment, text }) }, 45000);
  const d: any = r.data ?? {};
  if (!r.ok || d.ok === false) {
    return {
      ok: false,
      sent: false,
      error: String(d.error || r.error || 'Instagram не принял ответ на комментарий'),
      ...(d.need_permission ? { need_permission: String(d.need_permission) } : {}),
    };
  }
  return { ok: true, sent: true, id: str(d.id) };
}

type Guard = (req: any, reply: any) => Promise<void>;

export function registerIgComments(app: any, guard: Guard): void {
  app.get('/api/ig/comments', { preHandler: guard }, async (req: any) =>
    await igComments(String(req?.query?.media || ''), Number(req?.query?.limit || 25))
  );
  app.post('/api/ig/comments/reply', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await igCommentReply({ comment: String(b.comment ?? b.commentId ?? ''), text: String(b.text ?? '') });
  });
}
