/**
 * VK для Project Tor: OAuth-вход через VK ID (OAuth 2.1 + PKCE) и базовые действия
 * через VK API (профиль, стена). Токены лежат только на личном сервере (data/vk.json, 0600).
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';

export type Guard = (req: any, reply: any) => Promise<void>;

interface VkConfig {
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  userId?: string;
  name?: string;
  email?: string;
  picture?: string;
  deviceId?: string;
  scopes?: string[];
  connectedAt?: number;
}

export interface VkStatus {
  ok: true;
  configured: boolean;
  connected: boolean;
  name?: string;
  email?: string;
  userId?: string;
  picture?: string;
  clientId?: string;
  clientSecretSet?: boolean;
  oauthCallback?: string;
  connectedAt?: number;
}

const VK_SCOPES = ['vkid.personal_info', 'email', 'wall', 'offline'];

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'vk.json');
}
function loadConfig(): VkConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as VkConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: VkConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — настройки останутся в памяти до перезапуска */
  }
}

function cfgClientId(cfg: VkConfig = loadConfig()): string {
  return String(cfg.clientId ?? '').trim() || String(process.env.VK_CLIENT_ID ?? '').trim() || builtEnv('VK_CLIENT_ID');
}
function cfgClientSecret(cfg: VkConfig = loadConfig()): string {
  return (
    String(cfg.clientSecret ?? '').trim() || String(process.env.VK_CLIENT_SECRET ?? '').trim() || builtEnv('VK_CLIENT_SECRET')
  );
}
function oauthAuthUrl(): string {
  return process.env.VK_OAUTH_AUTH_URL || 'https://id.vk.ru/authorize';
}
function oauthTokenUrl(): string {
  return process.env.VK_OAUTH_TOKEN_URL || 'https://id.vk.ru/oauth2/auth';
}
function oauthRedirect(): string {
  return process.env.PANEL_VK_OAUTH_REDIRECT || 'http://localhost:8980/oauth/vk/callback';
}
function userinfoUrl(): string {
  return process.env.VK_USERINFO_URL || 'https://id.vk.ru/oauth2/user_info';
}
function apiBase(): string {
  return (process.env.VK_API_BASE || 'https://api.vk.com/method').replace(/\/+$/, '');
}
function apiVersion(): string {
  return process.env.VK_API_VERSION || '5.199';
}

export function vkStatus(): VkStatus {
  const cfg = loadConfig();
  const cid = cfgClientId(cfg);
  const connected = !!cfg.accessToken;
  return {
    ok: true,
    configured: connected,
    connected,
    ...(cfg.name ? { name: cfg.name } : {}),
    ...(cfg.email ? { email: cfg.email } : {}),
    ...(cfg.userId ? { userId: cfg.userId } : {}),
    ...(cfg.picture ? { picture: cfg.picture } : {}),
    ...(cid ? { clientId: cid } : {}),
    clientSecretSet: !!cfgClientSecret(cfg),
    oauthCallback: oauthRedirect(),
    ...(cfg.connectedAt ? { connectedAt: cfg.connectedAt } : {})
  };
}

/* ---------------- OAuth ---------------- */

interface Pending {
  state: string;
  clientId: string;
  redirectUri: string;
  verifier: string;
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

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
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
    throw new Error(String(data.error_description || data.error || 'VK не выдал токен (' + res.status + ')'));
  }
  return data;
}

function tokenForm(params: Record<string, string>): URLSearchParams {
  return new URLSearchParams({ ...params, state: randomBytes(18).toString('hex') });
}

async function fetchUserInfo(clientId: string, accessToken: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch(userinfoUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: clientId, access_token: accessToken }).toString(),
      signal: AbortSignal.timeout(10000)
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const user = (data.user && typeof data.user === 'object' ? data.user : data) as Record<string, unknown>;
    return user && typeof user === 'object' ? user : {};
  } catch {
    return {};
  }
}

async function handleCallback(url: URL): Promise<{ status: number; html: string }> {
  const esc = (s: string) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] || c));
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const deviceId = url.searchParams.get('device_id') || '';
  const err = url.searchParams.get('error');
  const p = pending;
  if (err) {
    const msg = url.searchParams.get('error_description') || err;
    result = { status: 'error', error: msg, at: Date.now() };
    if (p && state === p.state) pending = null;
    return { status: 200, html: oauthHtml('Вход не выполнен', '<h2>Вход не выполнен</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова в Project Tor.</p>') };
  }
  if (!p || !state || state !== p.state || !code) {
    result = { status: 'error', error: 'Ответ VK не совпал с начатым входом', at: Date.now() };
    return { status: 400, html: oauthHtml('Ошибка входа', '<h2>Ошибка входа</h2><p>Ответ не совпал с начатым входом. Вернись в Project Tor и попробуй снова.</p>') };
  }
  pending = null;
  try {
    const data = await exchangeToken(
      tokenForm({
        grant_type: 'authorization_code',
        code,
        redirect_uri: p.redirectUri,
        client_id: p.clientId,
        device_id: deviceId,
        code_verifier: p.verifier
      })
    );
    const accessToken = String(data.access_token);
    const refreshToken = String(data.refresh_token || loadConfig().refreshToken || '');
    const expiresIn = Number(data.expires_in);
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 3600 * 1000;
    const info = await fetchUserInfo(p.clientId, accessToken);
    const first = String(info.first_name ?? '').trim();
    const last = String(info.last_name ?? '').trim();
    const name = [first, last].filter(Boolean).join(' ') || String(info.name ?? '').trim();
    const userId = String(data.user_id ?? info.user_id ?? loadConfig().userId ?? '');
    saveConfig({
      ...loadConfig(),
      clientId: p.clientId,
      accessToken,
      refreshToken,
      expiresAt,
      userId,
      name,
      email: String(info.email ?? loadConfig().email ?? ''),
      picture: String(info.avatar ?? loadConfig().picture ?? ''),
      deviceId: deviceId || loadConfig().deviceId || '',
      scopes: String(data.scope ?? '').split(/[\s,]+/).filter(Boolean),
      connectedAt: Date.now()
    });
    result = { status: 'done', name, at: Date.now() };
    return {
      status: 200,
      html: oauthHtml('VK подключён', '<h2>VK подключён ✓</h2><p>Аккаунт <b>' + esc(name || 'VK') + '</b> подключён к Project Tor.</p><p>Можно закрыть вкладку и вернуться в приложение.</p>')
    };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    result = { status: 'error', error: msg, at: Date.now() };
    return { status: 200, html: oauthHtml('Ошибка VK', '<h2>Не удалось войти</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова.</p>') };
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
      rejectP(new Error('Не удалось открыть порт ' + port + ' для входа VK: ' + String(e?.message || e)));
    });
    srv.listen(port, '127.0.0.1', () => {
      listener = srv;
      resolveP();
    });
  });
}

async function oauthStart(): Promise<{ ok: boolean; error?: string; url?: string; redirectUri?: string }> {
  const cfg = loadConfig();
  const clientId = cfgClientId(cfg);
  if (!clientId) return { ok: false, error: 'Вход через VK не настроен в этой сборке (нет VK_CLIENT_ID)' };
  if (!/^[A-Za-z0-9._-]{4,120}$/.test(clientId)) return { ok: false, error: 'VK Client ID выглядит некорректно' };
  const redirectUri = oauthRedirect();
  try {
    await startListener(redirectUri);
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  const state = randomBytes(18).toString('hex');
  const verifier = base64Url(randomBytes(48));
  const challenge = base64Url(createHash('sha256').update(verifier).digest());
  pending = { state, clientId, redirectUri, verifier, createdAt: Date.now() };
  result = { status: 'pending', at: Date.now() };
  const u = new URL(oauthAuthUrl());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', (process.env.VK_SCOPES || VK_SCOPES.join(' ')).trim());
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return { ok: true, url: u.toString(), redirectUri };
}

function oauthStatus(): { status: string; error?: string; name?: string; email?: string } {
  const cfg = loadConfig();
  if (result.status === 'idle' && cfg.accessToken) return { status: 'done', name: cfg.name || '', email: cfg.email || '' };
  return { status: result.status, ...(result.error ? { error: result.error } : {}), ...(result.name ? { name: result.name } : {}) };
}

/* ---------------- токен и VK API ---------------- */

let tokenCache: { at: number; token: string } | null = null;

async function getAccessToken(): Promise<string> {
  const cfg = loadConfig();
  if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt > Date.now() + 60000) return cfg.accessToken;
  if (tokenCache && tokenCache.at > Date.now() - 60000) return tokenCache.token;
  if (cfg.refreshToken && cfgClientId(cfg)) {
    const form = tokenForm({
      grant_type: 'refresh_token',
      refresh_token: cfg.refreshToken,
      client_id: cfgClientId(cfg),
      ...(cfg.deviceId ? { device_id: cfg.deviceId } : {})
    });
    const data = await exchangeToken(form);
    const accessToken = String(data.access_token);
    const expiresIn = Number(data.expires_in);
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 3600 * 1000;
    saveConfig({ ...cfg, accessToken, refreshToken: String(data.refresh_token || cfg.refreshToken), expiresAt });
    tokenCache = { at: Date.now(), token: accessToken };
    return accessToken;
  }
  if (cfg.accessToken) return cfg.accessToken;
  throw new Error('VK не подключён — войди в Интеграциях → VK');
}

async function vkApi<T = any>(method: string, params: Record<string, string | number | undefined> = {}, timeoutMs = 25000): Promise<T> {
  const token = await getAccessToken();
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && String(v) !== '') form.set(k, String(v));
  form.set('access_token', token);
  form.set('v', apiVersion());
  const res = await fetch(apiBase() + '/' + method, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (data && data.error) throw new Error(String(data.error.error_msg || data.error.error_code || 'VK API ответил ошибкой'));
  if (!res.ok) throw new Error('VK API ответил ' + res.status);
  return (data?.response ?? data) as T;
}

async function vkProfile(): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  let info: Record<string, unknown> = {};
  try {
    const arr = await vkApi<unknown[]>('users.get', { user_ids: cfg.userId, fields: 'screen_name,photo_200,email' });
    info = Array.isArray(arr) && arr[0] && typeof arr[0] === 'object' ? (arr[0] as Record<string, unknown>) : {};
  } catch {
    info = {};
  }
  return {
    ok: true,
    userId: cfg.userId || String(info.id ?? ''),
    name: [info.first_name, info.last_name].filter(Boolean).join(' ') || cfg.name || '',
    screenName: String(info.screen_name ?? ''),
    email: cfg.email || String(info.email ?? ''),
    picture: cfg.picture || String(info.photo_200 ?? '')
  };
}

async function vkWallGet(ownerId: unknown, count: unknown): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const owner = String(ownerId ?? '').trim() || cfg.userId || '';
  const cnt = Math.max(1, Math.min(50, Number(count ?? 10) || 10));
  const r = await vkApi<{ items?: any[]; count?: number }>('wall.get', { owner_id: owner, count: cnt, filter: 'all' });
  const items = Array.isArray(r?.items)
    ? r.items.map((it) => ({
        id: it.id,
        text: String(it.text ?? '').slice(0, 1200),
        date: it.date ? new Date(Number(it.date) * 1000).toISOString() : '',
        likes: Number(it.likes?.count ?? 0),
        views: Number(it.views?.count ?? 0)
      }))
    : [];
  return { ok: true, ownerId: owner, count: Number(r?.count ?? items.length), items };
}

async function vkWallPost(text: unknown, ownerId: unknown): Promise<Record<string, unknown>> {
  const msg = String(text ?? '').trim();
  if (!msg) return { ok: false, error: 'Нужен текст записи (text)' };
  if (msg.length > 16000) return { ok: false, error: 'Слишком длинный текст записи (максимум 16000 символов)' };
  const cfg = loadConfig();
  const owner = String(ownerId ?? '').trim() || cfg.userId || '';
  const r = await vkApi<{ post_id?: number }>('wall.post', { owner_id: owner, message: msg });
  return { ok: true, postId: r?.post_id ?? null, ownerId: owner };
}

export async function vkAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = String(body.action ?? '').trim().toLowerCase();
  try {
    switch (action) {
      case 'status':
        return { ...vkStatus() };
      case 'profile':
        return await vkProfile();
      case 'wall_list':
      case 'wall_get':
        return await vkWallGet(body.ownerId, body.count ?? body.limit);
      case 'wall_post':
        return await vkWallPost(body.text ?? body.message, body.ownerId);
      default:
        return { ok: false, error: 'Неизвестное действие: ' + (action || '(пусто)') };
    }
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/не подключён/i.test(msg)) return { ok: false, needSetup: true, error: msg };
    return { ok: false, error: msg };
  }
}

export function registerVk(app: any, guard: Guard): void {
  app.get('/api/vk', { preHandler: guard }, async () => vkStatus());
  app.get('/api/vk/status', { preHandler: guard }, async () => vkStatus());
  app.post('/api/vk/oauth/start', { preHandler: guard }, async () => oauthStart());
  app.get('/api/vk/oauth/status', { preHandler: guard }, async () => oauthStatus());
  app.post('/api/vk/disconnect', { preHandler: guard }, async () => {
    const cfg = loadConfig();
    const { accessToken: _a, refreshToken: _r, expiresAt: _e, name: _n, email: _m, picture: _p, userId: _u, scopes: _s, deviceId: _d, connectedAt: _c, ...keep } = cfg;
    saveConfig(keep);
    tokenCache = null;
    result = { status: 'idle', at: Date.now() };
    return vkStatus();
  });
  app.post('/api/vk/action', { preHandler: guard }, async (req: any, reply: any) => {
    return reply.send(await vkAction(req.body ?? {}));
  });
}
