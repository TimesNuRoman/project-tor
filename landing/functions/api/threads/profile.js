// GET /api/threads/profile — профиль Threads + последние публикации.
// Аккаунт выбирается параметром ?user=<id|username>; без него — первый подключённый.
// Токен наружу не отдаётся.
import { json } from '../../_lib/meta.js';
import { THREADS_API } from '../../_lib/threads.js';
import { resolveToken, publicView } from '../../_lib/threads-store.js';

async function g(url) {
  try {
    const r = await fetch(url);
    return await r.json();
  } catch (e) {
    return { error: { message: String(e) } };
  }
}

export async function onRequestGet({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const hint = new URL(request.url).searchParams.get('user');
  const rec = await resolveToken(env, hint);

  if (!rec?.access_token) {
    return json({
      connected: false,
      hint: 'Токена Threads нет. Откройте /api/threads/start и войдите.',
    }, 401);
  }

  const t = encodeURIComponent(rec.access_token);

  const me = await g(
    `${THREADS_API}/me?fields=id,username,name,threads_profile_picture_url,threads_biography&access_token=${t}`
  );

  const posts = await g(
    `${THREADS_API}/me/threads?fields=id,media_type,text,permalink,timestamp,like_count,reply_count,views&limit=10&access_token=${t}`
  );

  const pick = (o) => (o?.error ? { error: o.error.message } : o);

  return json({
    connected: true,
    account: publicView(rec),
    profile: pick(me),
    recent: posts.error
      ? { error: posts.error.message }
      : (posts.data || []).map((p) => ({
          id: p.id,
          type: p.media_type,
          text: (p.text || '').slice(0, 140),
          permalink: p.permalink,
          timestamp: p.timestamp,
          likes: p.like_count ?? null,
          replies: p.reply_count ?? null,
          views: p.views ?? null,
        })),
  });
}
