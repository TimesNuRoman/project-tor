// POST /api/ig/comments/reply — ответ на комментарий к публикации Instagram.
// Тело (JSON): { comment: <id комментария>, text: <текст ответа> }.
// Нужно право instagram_manage_comments (или instagram_business_manage_comments).
// Ответ публикуется от имени аккаунта Instagram — от имени владельца.
import { json } from '../../../_lib/meta.js';
import { IG_GRAPH, resolveIg } from '../../../_lib/ig.js';

const MAX_TEXT = 2200;

function fail(message) {
  return json({ ok: false, sent: false, error: message }, 400);
}

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return fail('ожидается JSON: { comment, text }');
  }

  const comment = String(body.comment ?? body.commentId ?? body.id ?? '').trim();
  const text = String(body.text ?? body.message ?? '').trim();
  if (!comment) return fail('нужен comment — id комментария из /api/ig/comments');
  if (!text) return fail('пустой текст ответа');
  if (text.length > MAX_TEXT) return fail('ответ длиннее ' + MAX_TEXT + ' символов (' + text.length + ')');

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) return json({ ok: false, sent: false, error: r.error || 'Instagram не подключён' }, 401);
  const token = r.pageToken || r.rec?.access_token;
  if (!token) return json({ ok: false, sent: false, error: 'нет токена Страницы' }, 401);

  const params = new URLSearchParams();
  params.set('message', text);
  params.set('access_token', token);

  let res;
  try {
    const resp = await fetch(IG_GRAPH + '/' + encodeURIComponent(comment) + '/replies', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    res = await resp.json().catch(() => ({}));
  } catch (e) {
    const m = String(e && e.cause && e.cause.message ? e.cause.message : e);
    return fail('сеть до Graph: ' + m);
  }

  if (res?.error) {
    const code = res.error.code;
    const msg = String(res.error.message || 'Graph не принял ответ');
    if (/manage_comments|permission|#10/i.test(msg) || code === 10 || code === 200) {
      return json({ ok: false, sent: false, need_permission: 'instagram_manage_comments', error: msg }, 403);
    }
    if (/does not exist|not exist|unsupported|invalid/i.test(msg)) {
      return fail('комментарий не найден или уже удалён: ' + msg);
    }
    return fail(msg);
  }

  return json({ ok: true, sent: true, id: res.id || null, comment_id: comment });
}

export async function onRequestGet() {
  return json({ hint: 'POST /api/ig/comments/reply — ответ на комментарий. Тело: { comment, text }' });
}
