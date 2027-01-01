// Аккаунты Project Tor на Cloudflare Pages: хранилище в существующем KV META_TOKENS
// (ключи с префиксом acct:), OAuth GitHub/Google, сессии и вход для приложений.

export const SITE_URL_FALLBACK = 'https://projecttor.sparkfly.org';
export const GOOGLE_CLIENT_ID_DEFAULT = '106406877109-i9qgjot98octurs8p7e9sfmf99t4cej5.apps.googleusercontent.com';
const SESSION_TTL = 90 * 86400;
const FLOW_TTL = 900;
const STATE_TTL = 600;

export function siteUrl(env) {
  return String(env?.ACCOUNT_SITE_URL || SITE_URL_FALLBACK).replace(/\/+$/, '');
}

export function providerConfig(env, provider) {
  if (provider === 'github') {
    const clientId = String(env?.ACCOUNT_GITHUB_CLIENT_ID || env?.GITHUB_CLIENT_ID || '').trim();
    const clientSecret = String(env?.ACCOUNT_GITHUB_CLIENT_SECRET || env?.GITHUB_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) return null;
    return { provider: 'github', label: 'GitHub', clientId, clientSecret };
  }
  if (provider === 'google') {
    const clientId = String(env?.ACCOUNT_GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID_DEFAULT).trim();
    const clientSecret = String(env?.ACCOUNT_GOOGLE_CLIENT_SECRET || env?.GOOGLE_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) return null;
    return { provider: 'google', label: 'Google', clientId, clientSecret };
  }
  return null;
}

export function redirectUri(env, provider) {
  return siteUrl(env) + '/api/account/oauth/' + provider + '/callback';
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS'
    }
  });
}

export function htmlPage(title, body, status = 200, script = '') {
  return new Response(
    '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + esc(title) + '</title><style>' +
      ':root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#08090b;color:#f1f3f6;line-height:1.55}' +
      '.wrap{max-width:560px;margin:0 auto;padding:56px 22px 90px}.logo{display:flex;align-items:center;gap:10px;margin-bottom:26px;font-weight:800;font-size:18px;letter-spacing:-.02em}' +
      '.logo i{display:inline-block;width:26px;height:26px;border-radius:8px;background:#FF4D2E}' +
      '.card{background:#111318;border:1px solid #23262f;border-radius:16px;padding:26px 26px 24px}' +
      'h1{font-size:24px;line-height:1.2;margin:0 0 8px;letter-spacing:-.02em}p{color:#9aa1ad;margin:0 0 12px;font-size:15px}' +
      '.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;width:100%;padding:12px 16px;border-radius:9px;border:1px solid #2c303a;background:#171a21;color:#f1f3f6;font-weight:700;font-size:14px;text-decoration:none;cursor:pointer;margin-top:10px}' +
      '.btn:hover{background:#1d212a;border-color:#3a3f4c}.btn.primary{background:#f4f5f7;color:#08090b;border-color:#f4f5f7}.btn.danger{color:#ff6b6b;border-color:#4a2626;background:#1a1214}.btn.small{width:auto;padding:7px 11px;font-size:12.5px;margin:0 0 0 8px}' +
      '.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid #1d2028}.row:first-child{border-top:0}' +
      '.row .t{font-weight:600}.row .s{color:#8b92a0;font-size:13px}.ava{width:48px;height:48px;border-radius:50%;background:#222733;object-fit:cover}' +
      'input{width:100%;padding:11px 12px;border-radius:9px;border:1px solid #2c303a;background:#0e1015;color:#f1f3f6;font-size:15px}' +
      '.muted{color:#7d8291;font-size:13px;margin-top:18px}.err{color:#ff6b6b}.ok{color:#54d38a}' +
      '.back{display:inline-block;margin-top:16px;color:#ff7d5c;text-decoration:none;font-size:14px}' +
      '</style></head><body><div class="wrap"><div class="logo"><i></i>Project Tor</div><div class="card">' + body + '</div></div>' + (script ? '<script>' + script + '</script>' : '') + '</body></html>',
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
  );
}

export function kv(env) {
  return env?.META_TOKENS || null;
}

export function randomHex(bytes = 24) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function cookieValue(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return part.slice(i + 1).trim();
      }
    }
  }
  return '';
}

export function bearerToken(request) {
  const h = request.headers.get('authorization') || '';
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
}

export function sessionToken(request) {
  return bearerToken(request) || cookieValue(request, 'tor_session') || '';
}

export function sessionCookie(token, maxAge = SESSION_TTL) {
  return 'tor_session=' + encodeURIComponent(token) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;
}

export function clearSessionCookie() {
  return 'tor_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

export async function saveSession(env, uid) {
  const k = kv(env);
  const token = randomHex(32);
  await k.put('acct:session:' + token, JSON.stringify({ uid, createdAt: Date.now() }), { expirationTtl: SESSION_TTL });
  return token;
}

export async function deleteSession(env, token) {
  const k = kv(env);
  if (!token) return;
  try { await k.delete('acct:session:' + token); } catch { /* ignore */ }
}

export async function getUserByToken(env, token) {
  const k = kv(env);
  if (!k || !token) return null;
  const raw = await k.get('acct:session:' + token);
  if (!raw) return null;
  let s;
  try { s = JSON.parse(raw); } catch { return null; }
  if (!s?.uid) return null;
  const uraw = await k.get('acct:user:' + s.uid);
  if (!uraw) return null;
  try { return JSON.parse(uraw); } catch { return null; }
}

export function publicUser(user) {
  if (!user) return null;
  const providers = {};
  for (const [name, p] of Object.entries(user.providers || {})) {
    providers[name] = {
      id: p.id || p.sub || '',
      label: name === 'github' ? p.login || p.name || 'GitHub' : name === 'google' ? p.email || p.name || 'Google' : name,
      ...(p.login ? { login: p.login } : {}),
      ...(p.email ? { email: p.email } : {})
    };
  }
  return {
    id: user.id,
    name: user.name || '',
    email: user.email || '',
    avatar: user.avatar || '',
    avatarCustom: !!user.avatarCustom,
    createdAt: user.createdAt || 0,
    providers
  };
}

export async function saveUser(env, user) {
  await kv(env).put('acct:user:' + user.id, JSON.stringify(user));
}

export function emptyPage(message, status = 200) {
  return htmlPage(
    'Project Tor',
    '<h1>' + esc(message) + '</h1><p><a class="back" href="/">На главную</a></p>',
    status
  );
}
