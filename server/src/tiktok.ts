/**
 * TikTok для Project Tor: OAuth-вход через TikTok Login Kit и базовые действия
 * (профиль, список видео через Display API). Токены лежат только на личном сервере
 * (data/tiktok.json, права 0600).
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';

export type Guard = (req: any, reply: any) => Promise<void>;

interface TikTokConfig {
  clientKey?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshExpiresAt?: number;
  openId?: string;
  name?: string;
  username?: string;
  picture?: string;
  scopes?: string[];
  connectedAt?: number;
}

export interface TikTokStatus {
  ok: true;
  configured: boolean;
  connected: boolean;
  name?: string;
  username?: string;
  openId?: string;
  picture?: string;
  clientId?: string;
  clientSecretSet?: boolean;
  oauthCallback?: string;
  connectedAt?: number;
}

const TIKTOK_SCOPES = ['user.info.basic'];

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'tiktok.json');
}
function loadConfig(): TikTokConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as TikTokConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: TikTokConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — настройки останутся в памяти до перезапуска */
  }
}

function cfgClientKey(cfg: TikTokConfig = loadConfig()): string {
  return (
    String(cfg.clientKey ?? '').trim() ||
    String(process.env.TIKTOK_CLIENT_KEY ?? '').trim() ||
    builtEnv('TIKTOK_CLIENT_KEY')
  );
}
function cfgClientSecret(cfg: TikTokConfig = loadConfig()): string {
  return (
    String(cfg.clientSecret ?? '').trim() ||
    String(process.env.TIKTOK_CLIENT_SECRET ?? '').trim() ||
    builtEnv('TIKTOK_CLIENT_SECRET')
  );
}
function oauthAuthUrl(): string {
  return process.env.TIKTOK_OAUTH_AUTH_URL || 'https://www.tiktok.com/v2/auth/authorize/';
}
function oauthTokenUrl(): string {
  return process.env.TIKTOK_OAUTH_TOKEN_URL || 'https://open.tiktokapis.com/v2/oauth/token/';
}
function oauthRedirect(): string {
  return process.env.PANEL_TIKTOK_OAUTH_REDIRECT || 'http://localhost:8981/oauth/tiktok/callback';
}
function apiBase(): string {
  return (process.env.TIKTOK_API_BASE || 'https://open.tiktokapis.com/v2').replace(/\/+$/, '');
}

export function tiktokStatus(): TikTokStatus {
  const cfg = loadConfig();
  const key = cfgClientKey(cfg);
  const connected = !!cfg.accessToken;
  return {
    ok: true,
    configured: connected,
    connected,
    ...(cfg.name ? { name: cfg.name } : {}),
    ...(cfg.username ? { username: cfg.username } : {}),
    ...(cfg.openId ? { openId: cfg.openId } : {}),
    ...(cfg.picture ? { picture: cfg.picture } : {}),
    ...(key ? { clientId: key } : {}),
    clientSecretSet: !!cfgClientSecret(cfg),
    oauthCallback: oauthRedirect(),
    ...(cfg.connectedAt ? { connectedAt: cfg.connectedAt } : {})
  };
}

/* ---------------- OAuth ---------------- */

interface Pending {
  state: string;
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
  createdAt: number;
}
let pending: Pending | null = null;
let result: { status: 'idle' | 'pending' | 'done' | 'error'; error?: string; name?: string; at: number } = { status: 'idle', at: 0 };
let listener: ReturnType<typeof createServer> | null = null;

function oauthHtml(title: string, body: string): string {
  const esc = (s: string) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] || c));
  return (
    '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title><style>body{margin:0;background:#0b0d10;color:#f1f3f6;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.card{max-width:520px;margin:12vh auto;padding:28px 30px;background:#14171c;border:1px solid #262b33;border-radius:14px}' +
    'h2{margin:0 0 10px;font-size:22px}p{margin:0 0 10px;color:#9aa1ad}b{color:#f1f3f6}</style></head><body><div class="card">' +
    body + '</div></body></html>'
  );
}

async function exchangeToken(form: URLSearchParams): Promise<Record<string, unknown>> {
  const res = await fetch(oauthTokenUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(15000)
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    const err = (data.error as unknown) || data.error_description || data.message;
    throw new Error(String((err && typeof err === 'object' ? (err as any).message || (err as any).code : err) || 'TikTok не выдал токен (' + res.status + ')'));
  }
  return data;
}

async function fetchUserInfo(accessToken: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(apiBase() + '/user/info/?fields=open_id,display_name,avatar_url,username', {
      headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return data?.data?.user && typeof data.data.user === 'object' ? (data.data.user as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function handleCallback(url: URL): Promise<{ status: number; html: string }> {
  const esc = (s: string) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] || c));
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const err = url.searchParams.get('error');
  const p = pending;
  if (err) {
    const msg = url.searchParams.get('error_description') || err;
    result = { status: 'error', error: msg, at: Date.now() };
    if (p && state === p.state) pending = null;
    return { status: 200, html: oauthHtml('Вход не выполнен', '<h2>Вход не выполнен</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова в Project Tor.</p>') };
  }
  if (!p || !state || state !== p.state || !code) {
    result = { status: 'error', error: 'Ответ TikTok не совпал с начатым входом', at: Date.now() };
    return { status: 400, html: oauthHtml('Ошибка входа', '<h2>Ошибка входа</h2><p>Ответ не совпал с начатым входом. Вернись в Project Tor и попробуй снова.</p>') };
  }
  pending = null;
  try {
    const data = await exchangeToken(
      new URLSearchParams({
        client_key: p.clientKey,
        client_secret: p.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: p.redirectUri
      })
    );
    const accessToken = String(data.access_token);
    const expiresIn = Number(data.expires_in);
    const refreshExp = Number(data.refresh_expires_in);
    const info = await fetchUserInfo(accessToken);
    const displayName = String(info.display_name ?? loadConfig().name ?? '');
    const username = String(info.username ?? loadConfig().username ?? '');
    saveConfig({
      ...loadConfig(),
      clientKey: p.clientKey,
      clientSecret: p.clientSecret,
      accessToken,
      refreshToken: String(data.refresh_token || loadConfig().refreshToken || ''),
      expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 86400 * 1000,
      refreshExpiresAt: Number.isFinite(refreshExp) && refreshExp > 0 ? Date.now() + refreshExp * 1000 : Date.now() + 365 * 86400000,
      openId: String(data.open_id ?? info.open_id ?? loadConfig().openId ?? ''),
      name: displayName,
      username,
      picture: String(info.avatar_url ?? loadConfig().picture ?? ''),
      scopes: String(data.scope ?? '').split(/[\s,]+/).filter(Boolean),
      connectedAt: Date.now()
    });
    result = { status: 'done', name: displayName, at: Date.now() };
    return {
      status: 200,
      html: oauthHtml('TikTok подключён', '<h2>TikTok подключён ✓</h2><p>Аккаунт <b>' + esc(displayName || username || 'TikTok') + '</b> подключён к Project Tor.</p><p>Можно закрыть вкладку и вернуться в приложение.</p>')
    };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    result = { status: 'error', error: msg, at: Date.now() };
    return { status: 200, html: oauthHtml('Ошибка TikTok', '<h2>Не удалось войти</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова.</p>') };
  }
}

function startListener(redirectUri: string): Promise<void> {
  return new Promise((resolveP, rejectP) => {
    try {
      listener?.close();
    } catch {
      /* не слушал */
    }
    listener = null;
    let u: URL;
    try {
      u = new URL(redirectUri);
    } catch {
      rejectP(new Error('Некорректный redirect URI: ' + redirectUri));
      return;
    }
    const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    const srv = createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', redirectUri);
        if (url.pathname !== u.pathname) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const out = await handleCallback(url);
        res.writeHead(out.status, { 'content-type': 'text/html; charset=utf-8' });
        res.end(out.html);
      } catch (e) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(String(e));
      } finally {
        try {
          srv.close();
        } catch {
          /* уже закрыт */
        }
        if (listener === srv) listener = null;
      }
    });
    srv.on('error', (e: any) => {
      listener = null;
      rejectP(new Error('Не удалось открыть порт ' + port + ' для входа TikTok: ' + String(e?.message || e)));
    });
    srv.listen(port, '127.0.0.1', () => {
      listener = srv;
      resolveP();
    });
  });
}

async function oauthStart(): Promise<{ ok: boolean; error?: string; url?: string; redirectUri?: string }> {
  const cfg = loadConfig();
  const clientKey = cfgClientKey(cfg);
  const clientSecret = cfgClientSecret(cfg);
  if (!clientKey) return { ok: false, error: 'Вход через TikTok не настроен в этой сборке (нет TIKTOK_CLIENT_KEY)' };
  if (!clientSecret) return { ok: false, error: 'Вход через TikTok не настроен в этой сборке (нет TIKTOK_CLIENT_SECRET)' };
  if (!/^[A-Za-z0-9._-]{4,120}$/.test(clientKey)) return { ok: false, error: 'TikTok Client Key выглядит некорректно' };
  if (clientSecret.length > 500) return { ok: false, error: 'Слишком длинный TikTok Client Secret' };
  const redirectUri = oauthRedirect();
  try {
    await startListener(redirectUri);
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  const state = randomBytes(18).toString('hex');
  pending = { state, clientKey, clientSecret, redirectUri, createdAt: Date.now() };
  result = { status: 'pending', at: Date.now() };
  const u = new URL(oauthAuthUrl());
  u.searchParams.set('client_key', clientKey);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', (process.env.TIKTOK_SCOPES || TIKTOK_SCOPES.join(',')).trim());
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return { ok: true, url: u.toString(), redirectUri };
}

function oauthStatus(): { status: string; error?: string; name?: string } {
  const cfg = loadConfig();
  if (result.status === 'idle' && cfg.accessToken) return { status: 'done', name: cfg.name || '' };
  return { status: result.status, ...(result.error ? { error: result.error } : {}), ...(result.name ? { name: result.name } : {}) };
}

/* ---------------- токен и TikTok API ---------------- */

let tokenCache: { at: number; token: string } | null = null;

async function getAccessToken(): Promise<string> {
  const cfg = loadConfig();
  if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt > Date.now() + 60000) return cfg.accessToken;
  if (tokenCache && tokenCache.at > Date.now() - 60000) return tokenCache.token;
  if (cfg.refreshToken && cfgClientKey(cfg) && cfgClientSecret(cfg)) {
    const data = await exchangeToken(
      new URLSearchParams({
        client_key: cfgClientKey(cfg),
        client_secret: cfgClientSecret(cfg),
        grant_type: 'refresh_token',
        refresh_token: cfg.refreshToken
      })
    );
    const accessToken = String(data.access_token);
    const expiresIn = Number(data.expires_in);
    const refreshExp = Number(data.refresh_expires_in);
    saveConfig({
      ...cfg,
      accessToken,
      refreshToken: String(data.refresh_token || cfg.refreshToken),
      expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 86400 * 1000,
      ...(Number.isFinite(refreshExp) && refreshExp > 0 ? { refreshExpiresAt: Date.now() + refreshExp * 1000 } : {})
    });
    tokenCache = { at: Date.now(), token: accessToken };
    return accessToken;
  }
  if (cfg.accessToken) return cfg.accessToken;
  throw new Error('TikTok не подключён — войди в Интеграциях → TikTok');
}

async function ttFetch<T = any>(url: string, init: RequestInit = {}, timeoutMs = 25000): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    authorization: 'Bearer ' + token,
    accept: 'application/json',
    ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined)
  };
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = text;
  }
  const errObj = data && typeof data === 'object' ? data.error : null;
  const errCode = errObj && typeof errObj === 'object' ? String(errObj.code || '') : '';
  if (!res.ok || (errCode && errCode !== 'ok')) {
    const msg =
      (errObj && typeof errObj === 'object' && (errObj.message || errObj.code)) ||
      (typeof data === 'string' ? data.slice(0, 200) : '') ||
      'TikTok API ответил ' + res.status;
    throw new Error(String(msg));
  }
  return data as T;
}

async function ttProfile(): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  let user: Record<string, unknown> = {};
  try {
    const r = await ttFetch<{ data?: { user?: Record<string, unknown> } }>(
      apiBase() + '/user/info/?fields=open_id,display_name,avatar_url,username'
    );
    user = r?.data?.user ?? {};
  } catch {
    user = {};
  }
  return {
    ok: true,
    openId: cfg.openId || String(user.open_id ?? ''),
    name: String(user.display_name ?? cfg.name ?? ''),
    username: String(user.username ?? cfg.username ?? ''),
    picture: String(user.avatar_url ?? cfg.picture ?? '')
  };
}

async function ttVideos(cursor: unknown, count: unknown): Promise<Record<string, unknown>> {
  const maxCount = Math.max(1, Math.min(20, Number(count ?? 10) || 10));
  const body: Record<string, unknown> = { max_count: maxCount };
  if (cursor) body.cursor = Number(cursor) || 0;
  const r = await ttFetch<{ data?: { videos?: any[]; cursor?: number; has_more?: boolean } }>(
    apiBase() + '/video/list/?fields=id,title,video_description,duration,cover_image_url,create_time,view_count,like_count,comment_count,share_count',
    { method: 'POST', body: JSON.stringify(body) }
  );
  const list = Array.isArray(r?.data?.videos) ? r.data!.videos! : [];
  const videos = list.map((v) => ({
    id: v.id,
    title: String(v.title ?? ''),
    description: String(v.video_description ?? '').slice(0, 600),
    duration: Number(v.duration ?? 0),
    cover: String(v.cover_image_url ?? ''),
    createdAt: v.create_time ? new Date(Number(v.create_time) * 1000).toISOString() : '',
    views: Number(v.view_count ?? 0),
    likes: Number(v.like_count ?? 0),
    comments: Number(v.comment_count ?? 0),
    shares: Number(v.share_count ?? 0)
  }));
  return {
    ok: true,
    cursor: Number(r?.data?.cursor ?? 0),
    hasMore: !!r?.data?.has_more,
    count: videos.length,
    videos
  };
}

export async function tiktokAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = String(body.action ?? '').trim().toLowerCase();
  try {
    switch (action) {
      case 'status':
        return { ...tiktokStatus() };
      case 'profile':
        return await ttProfile();
      case 'videos':
      case 'video_list':
        return await ttVideos(body.cursor, body.count ?? body.limit);
      default:
        return { ok: false, error: 'Неизвестное действие: ' + (action || '(пусто)') };
    }
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/не подключён/i.test(msg)) return { ok: false, needSetup: true, error: msg };
    return { ok: false, error: msg };
  }
}

export function registerTiktok(app: any, guard: Guard): void {
  app.get('/api/tiktok', { preHandler: guard }, async () => tiktokStatus());
  app.get('/api/tiktok/status', { preHandler: guard }, async () => tiktokStatus());
  app.post('/api/tiktok/oauth/start', { preHandler: guard }, async () => oauthStart());
  app.get('/api/tiktok/oauth/status', { preHandler: guard }, async () => oauthStatus());
  app.post('/api/tiktok/disconnect', { preHandler: guard }, async () => {
    const cfg = loadConfig();
    const { accessToken: _a, refreshToken: _r, expiresAt: _e, refreshExpiresAt: _re, name: _n, username: _u, openId: _o, picture: _p, scopes: _s, connectedAt: _c, ...keep } = cfg;
    saveConfig(keep);
    tokenCache = null;
    result = { status: 'idle', at: Date.now() };
    return tiktokStatus();
  });
  app.post('/api/tiktok/action', { preHandler: guard }, async (req: any, reply: any) => {
    return reply.send(await tiktokAction(req.body ?? {}));
  });
}
