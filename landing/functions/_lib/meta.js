// Общие помощники для OAuth-потока Meta.
// Cloudflare Pages Functions: файлы/папки с "_" не становятся маршрутами.

export const GRAPH_VERSION = 'v23.0';
export const APP_ID = '2659327387875690';
export const REDIRECT_URI = 'https://projecttor.sparkfly.org/api/meta/callback';

// Конфигурация входа "Project Tor Web" (Вход через Facebook для компаний).
// Создана в кабинете 30.12.2026, права: pages_show_list, ads_read,
// pages_read_engagement, business_management.
export const LOGIN_CONFIG_ID = '1485230350427557';

// Права по умолчанию: только public_profile — он всегда доступен.
// ВАЖНО: 'email' Meta отклоняет с "Invalid Scopes: email" для этого приложения
// (нет доступа к почте), поэтому его в списке нет.
// Расширенные (instagram_basic, ads_read...) передаются через ?scope= в /api/meta/start
// и в режиме разработки работают только для админов/тестеров приложения.
export const DEFAULT_SCOPE = ['public_profile'];

export function html(title, body, status = 200) {
  return new Response(
    `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  :root{color-scheme:light dark}
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#0e0f13;color:#e9eaee;line-height:1.6}
  .wrap{max-width:720px;margin:0 auto;padding:64px 24px 96px}
  .logo{width:56px;height:56px;border-radius:14px;background:#FF4D2E;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:28px;color:#fff;margin-bottom:28px}
  h1{font-size:32px;line-height:1.15;margin:0 0 16px;letter-spacing:-.02em}
  p{color:#b9bcc7;margin:0 0 14px;font-size:16px}
  code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px}
  pre{background:#16181f;border:1px solid #2a2d36;border-radius:10px;padding:14px;overflow:auto;color:#cfd3de}
  .ok{color:#54d38a}.err{color:#ff6b6b}
  a{color:#ff7d5c}
  .btn{display:inline-block;margin:10px 10px 0 0;padding:10px 18px;border-radius:10px;background:#1b1d24;color:#e9eaee;text-decoration:none;border:1px solid #2a2d36;font-size:15px;cursor:pointer}
</style></head><body><div class="wrap"><div class="logo">T</div>${body}</div></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } }
  );
}

export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function randomState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Короткоживущий токен (2 часа) -> долгоживущий (60 дней).
export async function exchangeLongLived(shortToken, secret) {
  const url =
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?` +
    `grant_type=fb_exchange_token&client_id=${APP_ID}` +
    `&client_secret=${encodeURIComponent(secret)}` +
    `&fb_exchange_token=${encodeURIComponent(shortToken)}`;
  const r = await fetch(url);
  return r.json();
}

export async function graphMe(token) {
  // без поля email: права email у приложения нет, Meta вернула бы ошибку
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/me?fields=id,name&access_token=${encodeURIComponent(token)}`;
  const r = await fetch(url);
  return r.json();
}
