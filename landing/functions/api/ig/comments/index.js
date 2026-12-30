// GET /api/ig/comments — комментарии к публикации Instagram (по умолчанию к последней).
// ?media=<id публикации>  &limit=25 (1..50)
// Чтение идёт с правом instagram_basic (+ pages_read_engagement), ответ — с instagram_manage_comments.
import { json } from '../../../_lib/meta.js';
import { IG_GRAPH, g, resolveIg } from '../../../_lib/ig.js';

const COMMENT_FIELDS =
  'id,text,timestamp,username,like_count,replies.limit(5){id,text,timestamp,username}';

function mapReply(c) {
  return {
    id: String(c?.id ?? ''),
    username: c?.username || null,
    text: String(c?.text ?? ''),
    at: c?.timestamp || null,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  let media = String(url.searchParams.get('media') || '').trim();

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({ ok: false, connected: false, comments: [], error: r.error || 'Instagram не подключён' }, 401);
  }
  const token = r.pageToken || r.rec?.access_token;
  if (!token) return json({ ok: false, comments: [], error: 'нет токена Страницы' }, 401);

  let post = null;
  if (!media) {
    const mediaRes = await g(
      IG_GRAPH + '/' + encodeURIComponent(r.ig.id) +
        '/media?fields=id,caption,permalink,timestamp,comments_count&limit=1&access_token=' + encodeURIComponent(token)
    );
    if (mediaRes.error) {
      return json({ ok: false, connected: true, comments: [], error: mediaRes.error.message || 'не удалось прочитать публикации' }, 400);
    }
    const first = Array.isArray(mediaRes.data) ? mediaRes.data[0] : null;
    if (!first) {
      return json({ ok: true, connected: true, media: null, comments: [] });
    }
    media = String(first.id);
    post = {
      id: String(first.id),
      caption: first.caption ? String(first.caption).slice(0, 300) : null,
      permalink: first.permalink || null,
      timestamp: first.timestamp || null,
      comments_count: first.comments_count ?? null,
    };
  } else if (!post) {
    post = { id: media, caption: null, permalink: null, timestamp: null, comments_count: null };
  }

  const res = await g(
    IG_GRAPH + '/' + encodeURIComponent(media) + '/comments?fields=' +
      encodeURIComponent(COMMENT_FIELDS) + '&limit=' + limit +
      '&access_token=' + encodeURIComponent(token)
  );

  if (res.error) {
    const msg = String(res.error.message || 'не удалось прочитать комментарии');
    if (/manage_comments|permission|#10/i.test(msg)) {
      return json({ ok: false, connected: true, comments: [], need_permission: 'instagram_manage_comments', error: msg }, 403);
    }
    return json({ ok: false, connected: true, comments: [], error: msg }, 400);
  }

  const comments = (Array.isArray(res.data) ? res.data : []).map((c) => ({
    id: String(c.id),
    username: c.username || null,
    text: String(c.text ?? ''),
    at: c.timestamp || null,
    likes: c.like_count ?? null,
    replies: (Array.isArray(c?.replies?.data) ? c.replies.data : []).map(mapReply),
  }));

  return json({
    ok: true,
    connected: true,
    account: { id: String(r.ig.id), username: r.ig.username || null },
    media: post,
    comments,
  });
}
