// GET /api/ig/profile — профиль Instagram + последние публикации.
// Токен берётся из KV (META_TOKENS, meta:token) и наружу не отдаётся.
import { json } from '../../_lib/meta.js';
import { IG_GRAPH, g, resolveIg, igPublicView } from '../../_lib/ig.js';

export async function onRequestGet({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({
      connected: false,
      hint: r.error || 'Instagram не подключён — войди через Facebook на /api/meta/start',
    }, 401);
  }

  const t = encodeURIComponent(r.rec.access_token);
  const igId = encodeURIComponent(r.ig.id);

  const profile = await g(
    `${IG_GRAPH}/${igId}?fields=id,username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count&access_token=${t}`
  );
  const media = await g(
    `${IG_GRAPH}/${igId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=12&access_token=${t}`
  );
  // Статистика требует права instagram_business_manage_insights — их нет, поэтому
  // запрашиваем отдельно и не считаем ошибкой.
  const insights = await g(
    `${IG_GRAPH}/${igId}/insights?metric=impressions,reach,profile_views&period=day&access_token=${t}`
  );

  const recent = media.error
    ? []
    : (media.data || []).map((m) => ({
        id: m.id,
        type: m.media_type,
        text: (m.caption || '').slice(0, 140),
        permalink: m.permalink,
        timestamp: m.timestamp,
        likes: m.like_count ?? null,
        comments: m.comments_count ?? null,
        image: m.thumbnail_url || m.media_url || null,
      }));

  return json({
    connected: true,
    account: igPublicView(r.rec, r.page, r.ig),
    profile: profile.error ? { error: profile.error.message } : {
      id: profile.id,
      username: profile.username,
      name: profile.name,
      picture: profile.profile_picture_url,
      biography: profile.biography,
      website: profile.website,
      followers: profile.followers_count ?? null,
      follows: profile.follows_count ?? null,
      media_count: profile.media_count ?? null,
    },
    recent,
    media_error: media.error ? media.error.message : null,
    insights: insights.error
      ? {
          error: insights.error.message,
          hint: 'Статистика (insights) требует прав instagram_business_manage_insights — нужен отдельный вход «Instagram API with Instagram login» (graph.instagram.com).',
        }
      : (insights.data || []).map((d) => ({
          metric: d.name,
          value: d.values?.[0]?.value ?? null,
        })),
  });
}
