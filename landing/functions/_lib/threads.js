// Общие помощники для OAuth-потока Threads (graph.threads.net).
// Threads — отдельное приложение Meta: свой App ID (1179129278069668)
// и свой секрет (THREADS_APP_SECRET), отличные от Facebook-приложения.
export const THREADS_APP_ID = '1179129278069668';
export const THREADS_REDIRECT_URI = 'https://projecttor.sparkfly.org/api/threads/callback';
export const THREADS_GRAPH = 'https://graph.threads.net';
export const THREADS_API = 'https://graph.threads.net/v1.0';

// Права сценария «Доступ к Threads API». В кабинете Meta включены все 12,
// но два из них ломают экран согласия Threads ошибкой "An unknown error has occurred"
// (error_code=1) — проверено перебором 30.12.2026:
//   threads_profile_discovery, threads_trending_topics
// Поэтому в OAuth-запрос они не включаются, пока Meta не починит (или пока не
// выяснятся доп. условия для них).
export const THREADS_SCOPES = [
  'threads_basic',
  'threads_content_publish',
  'threads_delete',
  'threads_keyword_search',
  'threads_location_tagging',
  'threads_manage_insights',
  'threads_manage_mentions',
  'threads_manage_replies',
  'threads_read_replies',
  'threads_share_to_instagram',
];

// Права, которые запрашиваем, но которые сейчас ломают согласие (для справки/статуса).
export const THREADS_SCOPES_BLOCKED = [
  'threads_profile_discovery',
  'threads_trending_topics',
];

const enc = encodeURIComponent;

// code -> короткоживущий токен (1 час). В отличие от Facebook — POST с формой.
export async function exchangeCode(code, secret) {
  const body = new URLSearchParams({
    client_id: THREADS_APP_ID,
    client_secret: secret,
    grant_type: 'authorization_code',
    redirect_uri: THREADS_REDIRECT_URI,
    code,
  });
  const r = await fetch(`${THREADS_GRAPH}/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return r.json();
}

// Короткий токен -> долгоживущий (60 дней).
export async function exchangeLongLived(shortToken, secret) {
  const url = `${THREADS_GRAPH}/access_token?` +
    `grant_type=th_exchange_token&client_secret=${enc(secret)}&access_token=${enc(shortToken)}`;
  const r = await fetch(url);
  return r.json();
}

// Обновление долгоживущего токена (продление ещё на 60 дней).
export async function refreshLongLived(token) {
  const url = `${THREADS_GRAPH}/refresh_access_token?` +
    `grant_type=th_refresh_token&access_token=${enc(token)}`;
  const r = await fetch(url);
  return r.json();
}

export async function threadsMe(token) {
  const url = `${THREADS_API}/me?fields=id,username,name,threads_profile_picture_url,threads_biography&access_token=${enc(token)}`;
  const r = await fetch(url);
  return r.json();
}
