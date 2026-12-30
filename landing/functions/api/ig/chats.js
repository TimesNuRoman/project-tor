// GET /api/ig/chats — диалоги Instagram (личные сообщения аккаунта).
// Нужен токен Страницы и право instagram_manage_messages.
// Параметр: ?limit=20 (1..50).
import { json } from '../../_lib/meta.js';
import { IG_GRAPH, g, resolveIg } from '../../_lib/ig.js';

export async function onRequestGet({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({ ok: false, connected: false, chats: [], error: r.error || 'Instagram не подключён' }, 401);
  }
  const token = r.pageToken || r.rec?.access_token;
  if (!token) return json({ ok: false, chats: [], error: 'нет токена Страницы' }, 401);

  const selfId = String(r.ig.id);
  const res = await g(
    IG_GRAPH + '/' + r.page.id + '/conversations?platform=instagram&limit=' + limit +
      '&fields=id,updated_time,link,participants,messages.limit(1){id,created_time,from,message,attachments}' +
      '&access_token=' + encodeURIComponent(token)
  );

  if (res.error) {
    const msg = res.error.message || 'не удалось прочитать диалоги';
    if (/manage_messages/i.test(msg)) {
      return json({ ok: false, connected: true, chats: [], need_permission: 'instagram_manage_messages', error: msg }, 403);
    }
    return json({ ok: false, connected: true, chats: [], error: msg }, 400);
  }

  const chats = (Array.isArray(res.data) ? res.data : []).map((c) => {
    const parts = Array.isArray(c?.participants?.data) ? c.participants.data : [];
    const other = parts.find((p) => String(p?.id) !== selfId) || parts[0] || {};
    const m = Array.isArray(c?.messages?.data) ? c.messages.data[0] : null;
    return {
      id: String(c.id),
      username: other.username || null,
      name: other.name || null,
      user_id: other.id ? String(other.id) : null,
      updated_at: c.updated_time || null,
      link: c.link || null,
      last: m
        ? {
            id: m.id ? String(m.id) : null,
            from_me: String(m?.from?.id || '') === selfId || Boolean(r.ig.username && m?.from?.username === r.ig.username),
            text: m.message || '',
            has_attachment: Boolean(m.attachments && m.attachments.data && m.attachments.data.length),
            at: m.created_time || null,
          }
        : null,
    };
  });

  return json({
    ok: true,
    connected: true,
    account: { id: selfId, username: r.ig.username || null },
    chats,
  });
}