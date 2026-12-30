// Общие помощники для интеграции Instagram (Instagram API через Graph Facebook).
// Отдельного входа нет: используется уже сохранённый токен Meta (meta:token в KV).
// У приложения есть права instagram_basic и instagram_content_publish,
// поэтому доступны и чтение (профиль, медиа), и публикация.
import { GRAPH_VERSION } from './meta.js';

export const IG_START_URL = 'https://projecttor.sparkfly.org/api/meta/start';
export const IG_GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export const IG_MAX_CAPTION = 2200;

// Запрос к Graph с понятным разбором ошибок.
export async function g(url) {
  try {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (j?.error) return { error: { message: j.error.message || 'ошибка Graph', code: j.error.code } };
    return j;
  } catch (e) {
    return { error: { message: String(e) } };
  }
}

export async function readMetaToken(env) {
  if (!env?.META_TOKENS) return null;
  try {
    const raw = await env.META_TOKENS.get('meta:token');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveMetaToken(env, rec) {
  if (!env?.META_TOKENS) return false;
  try {
    await env.META_TOKENS.put('meta:token', JSON.stringify(rec));
    return true;
  } catch {
    return false;
  }
}

// Найти страницу, к которой привязан Instagram-аккаунт (instagram_business_account).
export async function resolveIg(env) {
  const rec = await readMetaToken(env);
  if (!rec?.access_token) {
    return { connected: false, error: 'Токена Meta нет — войди через Facebook' };
  }
  const t = encodeURIComponent(rec.access_token);
  const pages = await g(
    `${IG_GRAPH}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}&access_token=${t}`
  );
  if (pages.error) {
    return { connected: false, rec, error: pages.error.message || 'не удалось прочитать страницы' };
  }
  const list = Array.isArray(pages.data) ? pages.data : [];
  const page = list.find((p) => p?.instagram_business_account?.id);
  if (!page) {
    return {
      connected: true,
      rec,
      page: list[0] ? { id: list[0].id, name: list[0].name } : null,
      ig: null,
      error: 'К Странице не привязан Instagram-аккаунт.',
    };
  }
  return { connected: true, rec, page: { id: page.id, name: page.name }, pageToken: page.access_token || rec.access_token || null, ig: page.instagram_business_account };
}

// Публичное представление (без токена) — формат как у аккаунтов Threads.
export function igPublicView(rec, page, ig) {
  const expires = rec?.expires_at || null;
  return {
    user_id: String(ig?.id || ''),
    username: ig?.username || null,
    name: ig?.name || null,
    picture: ig?.profile_picture_url || null,
    page: page ? { id: page.id, name: page.name } : null,
    followers: ig?.followers_count ?? null,
    media_count: ig?.media_count ?? null,
    obtained_at: rec?.obtained_at || null,
    expires_at: expires,
    days_left: expires ? Math.max(0, Math.round((expires - Date.now()) / 86400000)) : null,
    expired: expires ? expires < Date.now() : false,
  };
}
