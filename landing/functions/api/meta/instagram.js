// GET /api/meta/instagram — профиль Instagram + последние публикации по сохранённому токену.
// Токен берётся из KV (META_TOKENS, ключ meta:token) и НЕ отдаётся наружу.
import { GRAPH_VERSION, json } from '../../_lib/meta.js';

async function g(url) {
  try {
    const r = await fetch(url);
    return await r.json();
  } catch (e) {
    return { error: { message: String(e) } };
  }
}

export async function onRequestGet({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let rec = null;
  try {
    const raw = await env.META_TOKENS.get('meta:token');
    if (raw) rec = JSON.parse(raw);
  } catch { rec = null; }

  if (!rec?.access_token) {
    return json({ connected: false, hint: 'Токена нет. Откройте /api/meta/start и войдите.' }, 401);
  }

  const token = encodeURIComponent(rec.access_token);
  const base = `https://graph.facebook.com/${GRAPH_VERSION}`;

  // 1. Страница → привязанный Instagram-аккаунт
  const pages = await g(`${base}/me/accounts?fields=id,name,instagram_business_account{id,username}&access_token=${token}`);
  const page = (pages.data || [])[0];
  const igId = page?.instagram_business_account?.id;
  if (!igId) {
    return json({
      connected: true,
      page: page ? { id: page.id, name: page.name } : null,
      instagram: null,
      hint: 'К Странице не привязан Instagram-аккаунт.',
      pages_error: pages.error?.message || null,
    });
  }

  const p = encodeURIComponent(igId);

  // 2. Профиль + статистика
  const profile = await g(
    `${base}/${p}?fields=id,username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count&access_token=${token}`
  );

  // 3. Последние публикации
  const media = await g(
    `${base}/${p}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=10&access_token=${token}`
  );

  // 4. Статистика аккаунта (insights)
  const insights = await g(
    `${base}/${p}/insights?metric=impressions,reach,profile_views&period=day&access_token=${token}`
  );

  const pick = (o) => (o?.error ? { error: o.error.message } : o);

  return json({
    connected: true,
    page: { id: page.id, name: page.name },
    instagram: pick(profile),
    media: media.error
      ? { error: media.error.message }
      : (media.data || []).map((m) => ({
          id: m.id,
          type: m.media_type,
          caption: (m.caption || '').slice(0, 120),
          permalink: m.permalink,
          timestamp: m.timestamp,
          likes: m.like_count ?? null,
          comments: m.comments_count ?? null,
        })),
    insights: insights.error
      ? {
          error: insights.error.message,
          hint: 'Статистика (insights) требует прав instagram_business_manage_insights — они выдаются только через отдельный вход «Instagram API with Instagram login» (graph.instagram.com), а не через Facebook Login.',
        }
      : (insights.data || []).map((d) => ({
          metric: d.name,
          value: d.values?.[0]?.value ?? null,
        })),
  });
}
