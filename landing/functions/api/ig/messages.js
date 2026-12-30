// GET /api/ig/messages — сообщения одного диалога Instagram.
// ?chat=<id диалога>  &limit=20 (1..50)  &after=<курсор для более старых>
// Возвращает сообщения в порядке от старых к новым и курсор next_after.
import { json } from '../../_lib/meta.js';
import { IG_GRAPH, g, resolveIg } from '../../_lib/ig.js';

function attList(node) {
  const list = Array.isArray(node?.attachments?.data) ? node.attachments.data : [];
  return list.map((a) => ({
    type: String(a?.mime_type || a?.type || 'attachment'),
    url: a?.image_data?.url || a?.video_data?.url || a?.file_url || a?.url || null,
  }));
}

export async function onRequestGet({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const url = new URL(request.url);
  const chat = String(url.searchParams.get('chat') || '').trim();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
  const after = String(url.searchParams.get('after') || '').trim();

  if (!chat) return json({ ok: false, error: 'нужен параметр chat — id диалога из /api/ig/chats' }, 400);

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({ ok: false, connected: false, messages: [], error: r.error || 'Instagram не подключён' }, 401);
  }
  const token = r.pageToken || r.rec?.access_token;
  if (!token) return json({ ok: false, messages: [], error: 'нет токена Страницы' }, 401);

  const selfId = String(r.ig.id);
  const fields = 'participants{id,username,name},messages.limit(' + limit + ')' +
    '{id,created_time,from,to,message,attachments}' + (after ? '.after(' + after + ')' : '');
  const res = await g(
    IG_GRAPH + '/' + encodeURIComponent(chat) + '?fields=' + encodeURIComponent(fields) +
      '&access_token=' + encodeURIComponent(token)
  );

  if (res.error) {
    const msg = res.error.message || 'не удалось прочитать переписку';
    if (/manage_messages/i.test(msg)) {
      return json({ ok: false, connected: true, messages: [], need_permission: 'instagram_manage_messages', error: msg }, 403);
    }
    return json({ ok: false, connected: true, messages: [], error: msg }, 400);
  }

  const parts = Array.isArray(res?.participants?.data) ? res.participants.data : [];
  const other = parts.find((p) => String(p?.id) !== selfId) || {};
  const raw = Array.isArray(res?.messages?.data) ? res.messages.data : [];
  const messages = raw.slice().reverse().map((m) => ({
    id: String(m.id),
    from: m?.from?.username || (m?.from?.id ? String(m.from.id) : null),
    from_me: String(m?.from?.id || '') === selfId || Boolean(r.ig.username && m?.from?.username === r.ig.username),
    at: m.created_time || null,
    text: m.message || '',
    attachments: attList(m),
  }));

  const paging = res?.messages?.paging || {};
  return json({
    ok: true,
    connected: true,
    account: { id: selfId, username: r.ig.username || null },
    chat,
    user: { id: other.id ? String(other.id) : null, username: other.username || null, name: other.name || null },
    messages,
    has_more: Boolean(paging.next),
    next_after: paging?.cursors?.after || null,
  });
}