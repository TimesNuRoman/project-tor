/**
 * Google-интеграции Project Tor: вход одного аккаунта (OAuth) и доступ к Gmail,
 * Google Drive, Google Поиску (Custom Search), Search Console, Analytics 4 и PageSpeed.
 * Токены и ключи лежат только на личном сервере (data/google.json, права 0600).
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';
import { searchWeb } from './webSearch.js';

export type Guard = (req: any, reply: any) => Promise<void>;

interface GoogleConfig {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  accessToken?: string;
  expiresAt?: number;
  email?: string;
  name?: string;
  picture?: string;
  scopes?: string[];
  apiKey?: string;
  searchCx?: string;
  connectedAt?: number;
}

export interface GoogleStatus {
  ok: true;
  configured: boolean;
  connected: boolean;
  email?: string;
  name?: string;
  picture?: string;
  scopes?: string[];
  clientId?: string;
  clientSecretSet?: boolean;
  oauthCallback?: string;
  searchReady?: boolean;
  searchKeySet?: boolean;
  searchCxSet?: boolean;
  connectedAt?: number;
}

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/webmasters.readonly',
  'https://www.googleapis.com/auth/analytics.readonly'
];

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'google.json');
}
function loadConfig(): GoogleConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as GoogleConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: GoogleConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — настройки останутся в памяти до перезапуска */
  }
}

function cfgClientId(cfg: GoogleConfig = loadConfig()): string {
  return (
    String(cfg.clientId ?? '').trim() ||
    String(process.env.GOOGLE_CLIENT_ID ?? '').trim() ||
    builtEnv('GOOGLE_CLIENT_ID')
  );
}
function cfgClientSecret(cfg: GoogleConfig = loadConfig()): string {
  return (
    String(cfg.clientSecret ?? '').trim() ||
    String(process.env.GOOGLE_CLIENT_SECRET ?? '').trim() ||
    builtEnv('GOOGLE_CLIENT_SECRET')
  );
}
function oauthAuthUrl(): string {
  return process.env.GOOGLE_OAUTH_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
}
function oauthTokenUrl(): string {
  return process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
}
function oauthRedirect(): string {
  return process.env.PANEL_GOOGLE_OAUTH_REDIRECT || 'http://localhost:8978/oauth/google/callback';
}
const apiBase = (name: string, fallback: string): string => (process.env[name] || fallback).replace(/\/+$/, '');
const gmailBase = (): string => apiBase('GMAIL_API_BASE', 'https://gmail.googleapis.com/gmail/v1');
const driveBase = (): string => apiBase('GOOGLE_DRIVE_API_BASE', 'https://www.googleapis.com/drive/v3');
const driveUploadBase = (): string => apiBase('GOOGLE_DRIVE_UPLOAD_BASE', 'https://www.googleapis.com/upload/drive/v3');
const searchConsoleBase = (): string => apiBase('SEARCH_CONSOLE_API_BASE', 'https://www.googleapis.com/webmasters/v3');
const searchConsoleInspectBase = (): string => apiBase('SEARCH_CONSOLE_INSPECT_BASE', 'https://searchconsole.googleapis.com/v1');
const analyticsAdminBase = (): string => apiBase('ANALYTICS_ADMIN_API_BASE', 'https://analyticsadmin.googleapis.com/v1beta');
const analyticsDataBase = (): string => apiBase('ANALYTICS_DATA_API_BASE', 'https://analyticsdata.googleapis.com/v1beta');
const pagespeedBase = (): string => apiBase('PAGESPEED_API_BASE', 'https://www.googleapis.com/pagespeedonline/v5');
const cseBase = (): string => apiBase('GOOGLE_CSE_API_BASE', 'https://www.googleapis.com/customsearch/v1');
const userinfoBase = (): string => apiBase('GOOGLE_USERINFO_API_BASE', 'https://openidconnect.googleapis.com/v1');

export function googleStatus(): GoogleStatus {
  const cfg = loadConfig();
  const cid = cfgClientId(cfg);
  const connected = !!(cfg.refreshToken || cfg.accessToken);
  return {
    ok: true,
    configured: connected,
    connected,
    ...(cfg.email ? { email: cfg.email } : {}),
    ...(cfg.name ? { name: cfg.name } : {}),
    ...(cfg.picture ? { picture: cfg.picture } : {}),
    ...(cfg.scopes?.length ? { scopes: cfg.scopes } : {}),
    ...(cid ? { clientId: cid } : {}),
    clientSecretSet: !!cfgClientSecret(cfg),
    oauthCallback: oauthRedirect(),
    searchReady: !!(String(cfg.apiKey ?? '').trim() && String(cfg.searchCx ?? '').trim()),
    searchKeySet: !!String(cfg.apiKey ?? '').trim(),
    searchCxSet: !!String(cfg.searchCx ?? '').trim(),
    ...(cfg.connectedAt ? { connectedAt: cfg.connectedAt } : {})
  };
}

/* ---------------- OAuth ---------------- */

interface Pending {
  state: string;
  verifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  createdAt: number;
}
let pending: Pending | null = null;
let result: { status: 'idle' | 'pending' | 'done' | 'error'; error?: string; email?: string; at: number } = { status: 'idle', at: 0 };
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

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
    result = { status: 'error', error: 'Ответ Google не совпал с начатым входом', at: Date.now() };
    return { status: 400, html: oauthHtml('Ошибка входа', '<h2>Ошибка входа</h2><p>Ответ не совпал с начатым входом. Вернись в Project Tor и попробуй снова.</p>') };
  }
  pending = null;
  try {
    const form = new URLSearchParams({
      client_id: p.clientId,
      client_secret: p.clientSecret,
      code,
      redirect_uri: p.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: p.verifier
    });
    const res = await fetch(oauthTokenUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form.toString(),
      signal: AbortSignal.timeout(15000)
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || !data.access_token) {
      throw new Error(String(data.error_description || data.error || 'Google не выдал токен (' + res.status + ')'));
    }
    const accessToken = String(data.access_token);
    const refreshToken = String(data.refresh_token || loadConfig().refreshToken || '');
    const expiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    let info: Record<string, unknown> = {};
    try {
      const ui = await fetch(userinfoBase() + '/userinfo', { headers: { authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(10000) });
      if (ui.ok) info = (await ui.json()) as Record<string, unknown>;
    } catch {
      /* профиль не обязателен */
    }
    const cfg = loadConfig();
    saveConfig({
      ...cfg,
      clientId: p.clientId,
      clientSecret: p.clientSecret,
      accessToken,
      refreshToken,
      expiresAt,
      email: String(info.email ?? cfg.email ?? ''),
      name: String(info.name ?? cfg.name ?? ''),
      picture: String(info.picture ?? cfg.picture ?? ''),
      scopes: String(data.scope ?? '').split(/\s+/).filter(Boolean),
      connectedAt: Date.now()
    });
    result = { status: 'done', email: String(info.email ?? ''), at: Date.now() };
    return {
      status: 200,
      html: oauthHtml('Google подключён', '<h2>Google подключён ✓</h2><p>Аккаунт <b>' + esc(String(info.email ?? 'Google')) + '</b> подключён к Project Tor.</p><p>Можно закрыть вкладку и вернуться в приложение.</p>')
    };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    result = { status: 'error', error: msg, at: Date.now() };
    return { status: 200, html: oauthHtml('Ошибка Google', '<h2>Не удалось войти</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова.</p>') };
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
      rejectP(new Error('Не удалось открыть порт ' + port + ' для входа Google: ' + String(e?.message || e)));
    });
    srv.listen(port, '127.0.0.1', () => {
      listener = srv;
      resolveP();
    });
  });
}

async function oauthStart(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; url?: string; redirectUri?: string }> {
  const cfg = loadConfig();
  const clientId = String(body.clientId ?? '').trim() || cfgClientId(cfg);
  const clientSecret = String(body.clientSecret ?? '').trim() || cfgClientSecret(cfg);
  if (!clientId) return { ok: false, error: 'Нужен Client ID из Google Cloud → Credentials → OAuth 2.0 Client ID' };
  if (!clientSecret) return { ok: false, error: 'Нужен Client Secret OAuth-клиента Google' };
  if (!/^[A-Za-z0-9._-]{10,120}$/.test(clientId)) return { ok: false, error: 'Google Client ID выглядит некорректно' };
  if (clientSecret.length > 500) return { ok: false, error: 'Слишком длинный Client Secret' };
  saveConfig({ ...cfg, clientId, clientSecret });
  const redirectUri = oauthRedirect();
  try {
    await startListener(redirectUri);
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  const state = randomBytes(18).toString('hex');
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  pending = { state, verifier, clientId, clientSecret, redirectUri, createdAt: Date.now() };
  result = { status: 'pending', at: Date.now() };
  const u = new URL(oauthAuthUrl());
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('include_granted_scopes', 'true');
  return { ok: true, url: u.toString(), redirectUri };
}

function oauthStatus(): { status: string; error?: string; email?: string } {
  const cfg = loadConfig();
  if (result.status === 'idle' && cfg.refreshToken) return { status: 'done', email: cfg.email || '' };
  return { status: result.status, ...(result.error ? { error: result.error } : {}), ...(result.email ? { email: result.email } : {}) };
}

/* ---------------- токен и HTTP ---------------- */

let tokenCache: { at: number; token: string } | null = null;

async function getAccessToken(): Promise<string> {
  const cfg = loadConfig();
  if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt > Date.now() + 60000) return cfg.accessToken;
  if (tokenCache && tokenCache.at > Date.now() - 60000) return tokenCache.token;
  if (!cfg.refreshToken) throw new Error('Google не подключён — войди в Интеграциях → Google');
  const cid = cfgClientId(cfg);
  const secret = cfgClientSecret(cfg);
  if (!cid || !secret) throw new Error('Не заполнены Client ID или Client Secret Google');
  const form = new URLSearchParams({ client_id: cid, client_secret: secret, refresh_token: cfg.refreshToken, grant_type: 'refresh_token' });
  const res = await fetch(oauthTokenUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(15000)
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    throw new Error(String(data.error_description || data.error || 'Google не обновил токен (' + res.status + ')'));
  }
  const accessToken = String(data.access_token);
  const expiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  saveConfig({ ...cfg, accessToken, expiresAt });
  tokenCache = { at: Date.now(), token: accessToken };
  return accessToken;
}

async function googleFetch<T = Record<string, unknown>>(url: string, init: RequestInit = {}, timeoutMs = 25000): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    authorization: 'Bearer ' + token,
    accept: 'application/json',
    ...(init.body ? { 'content-type': init.body instanceof FormData ? 'multipart/form-data' : 'application/json' } : {}),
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
  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && (data.error?.message || data.error_description || data.error)) ||
      (typeof data === 'string' ? data.slice(0, 200) : '') ||
      'Google API ответил ' + res.status;
    throw new Error(String(msg));
  }
  return data as T;
}

/* ---------------- Gmail ---------------- */

function gmailHeader(payload: any, name: string): string {
  const h = payload?.headers?.find((x: any) => String(x.name || '').toLowerCase() === name.toLowerCase());
  return String(h?.value || '');
}
function decodeB64url(s: string): string {
  try {
    return Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  } catch {
    return '';
  }
}
function collectGmailText(part: any, out: { plain: string[]; html: string[] }): void {
  if (!part) return;
  const mime = String(part.mimeType || '').toLowerCase();
  const data = part.body?.data;
  if (data) {
    if (mime === 'text/plain') out.plain.push(decodeB64url(data));
    else if (mime === 'text/html') out.html.push(decodeB64url(data));
  }
  if (Array.isArray(part.parts)) for (const p of part.parts) collectGmailText(p, out);
}
function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}
function gmailAttachments(part: any, out: string[] = []): string[] {
  if (!part) return out;
  if (part.filename) out.push(String(part.filename) + (part.body?.size ? ' (' + Math.round(Number(part.body.size) / 1024) + ' КБ)' : ''));
  if (Array.isArray(part.parts)) for (const p of part.parts) gmailAttachments(p, out);
  return out;
}

async function gmailList(q: string, max: number): Promise<Record<string, unknown>> {
  const u = new URL(gmailBase() + '/users/me/messages');
  if (q) u.searchParams.set('q', q);
  u.searchParams.set('maxResults', String(max));
  const list = await googleFetch<any>(u.toString());
  const ids: string[] = Array.isArray(list.messages) ? list.messages.map((m: any) => String(m.id)) : [];
  const items = await Promise.all(
    ids.map(async (id) => {
      const m = await googleFetch<any>(
        gmailBase() + '/users/me/messages/' + encodeURIComponent(id) + '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date'
      );
      return {
        id,
        from: gmailHeader(m.payload, 'From'),
        to: gmailHeader(m.payload, 'To'),
        subject: gmailHeader(m.payload, 'Subject') || '(без темы)',
        date: gmailHeader(m.payload, 'Date'),
        snippet: String(m.snippet || '')
      };
    })
  );
  return { ok: true, messages: items, count: items.length, ...(list.resultSizeEstimate ? { total: list.resultSizeEstimate } : {}) };
}

async function gmailGet(id: string): Promise<Record<string, unknown>> {
  const m = await googleFetch<any>(gmailBase() + '/users/me/messages/' + encodeURIComponent(id) + '?format=full');
  const parts = { plain: [] as string[], html: [] as string[] };
  collectGmailText(m.payload, parts);
  const text = (parts.plain.join('\n\n') || stripHtml(parts.html.join('\n'))).slice(0, 40000);
  return {
    ok: true,
    id: String(m.id || id),
    threadId: m.threadId,
    labelIds: m.labelIds || [],
    from: gmailHeader(m.payload, 'From'),
    to: gmailHeader(m.payload, 'To'),
    cc: gmailHeader(m.payload, 'Cc'),
    subject: gmailHeader(m.payload, 'Subject') || '(без темы)',
    date: gmailHeader(m.payload, 'Date'),
    snippet: String(m.snippet || ''),
    attachments: gmailAttachments(m.payload),
    text
  };
}

function encodeHeader(s: string): string {
  const t = String(s || '');
  return /^[\x20-\x7e]*$/.test(t) ? t : '=?UTF-8?B?' + Buffer.from(t, 'utf8').toString('base64') + '?=';
}

async function gmailSend(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const to = String(body.to ?? '').trim();
  const subject = String(body.subject ?? '').trim();
  const text = String(body.text ?? body.body ?? '');
  const html = String(body.html ?? '');
  const cc = String(body.cc ?? '').trim();
  const bcc = String(body.bcc ?? '').trim();
  if (!to) return { ok: false, error: 'Не указан получатель (to)' };
  if (!text && !html) return { ok: false, error: 'Пустое письмо: нужен text или html' };
  const lines = [
    'To: ' + to,
    ...(cc ? ['Cc: ' + cc] : []),
    ...(bcc ? ['Bcc: ' + bcc] : []),
    'Subject: ' + encodeHeader(subject),
    'MIME-Version: 1.0',
    ...(html
      ? ['Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(html, 'utf8').toString('base64')]
      : ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(text, 'utf8').toString('base64')])
  ];
  const raw = base64url(Buffer.from(lines.join('\r\n'), 'utf8'));
  const r = await googleFetch<any>(gmailBase() + '/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw }) });
  return { ok: true, id: r.id, threadId: r.threadId, summary: 'Письмо отправлено' };
}

async function gmailLabels(): Promise<Record<string, unknown>> {
  const r = await googleFetch<any>(gmailBase() + '/users/me/labels');
  const labels = (Array.isArray(r.labels) ? r.labels : []).map((l: any) => ({ id: l.id, name: l.name, type: l.type }));
  return { ok: true, labels };
}

/* ---------------- Google Drive ---------------- */

function driveEsc(q: string): string {
  return String(q || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveSearch(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const query = String(body.query ?? body.q ?? '').trim();
  const folderId = String(body.folderId ?? '').trim();
  const max = Math.max(1, Math.min(50, Number(body.maxResults ?? body.limit ?? 20) || 20));
  const parts: string[] = ['trashed = false'];
  if (folderId) parts.push("'" + driveEsc(folderId) + "' in parents");
  if (query) parts.push("name contains '" + driveEsc(query) + "'");
  const q = String(body.qRaw ?? '').trim() || parts.join(' and ');
  const u = new URL(driveBase() + '/files');
  u.searchParams.set('q', q);
  u.searchParams.set('pageSize', String(max));
  u.searchParams.set('orderBy', 'modifiedTime desc');
  u.searchParams.set('fields', 'files(id,name,mimeType,size,modifiedTime,webViewLink,parents)');
  const r = await googleFetch<any>(u.toString());
  const files = (Array.isArray(r.files) ? r.files : []).map((f: any) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    size: f.size ? Number(f.size) : undefined,
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink
  }));
  return { ok: true, files, count: files.length };
}

async function driveRead(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = String(body.fileId ?? body.id ?? '').trim();
  if (!id) return { ok: false, error: 'Не указан fileId' };
  const meta = await googleFetch<any>(driveBase() + '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,size,webViewLink,modifiedTime');
  const mime = String(meta.mimeType || '');
  const exportMap: Record<string, string> = {
    'application/vnd.google-apps.document': 'text/plain',
    'application/vnd.google-apps.spreadsheet': 'text/csv',
    'application/vnd.google-apps.presentation': 'text/plain'
  };
  if (exportMap[mime]) {
    const token = await getAccessToken();
    const url = driveBase() + '/files/' + encodeURIComponent(id) + '/export?mimeType=' + encodeURIComponent(exportMap[mime]);
    const res = await fetch(url, { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error('Google Drive: экспорт не удался (' + res.status + ')');
    const text = (await res.text()).slice(0, 40000);
    return { ok: true, id, name: meta.name, mimeType: mime, webViewLink: meta.webViewLink, text };
  }
  const isText = /^text\//.test(mime) || /json|xml|javascript|csv|markdown|yaml/.test(mime);
  if (!isText) {
    return { ok: true, id, name: meta.name, mimeType: mime, size: meta.size ? Number(meta.size) : undefined, webViewLink: meta.webViewLink, note: 'Бинарный файл — текст не извлекается, можно скачать по ссылке.' };
  }
  const token = await getAccessToken();
  const res = await fetch(driveBase() + '/files/' + encodeURIComponent(id) + '?alt=media', { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('Google Drive: не удалось скачать файл (' + res.status + ')');
  const text = (await res.text()).slice(0, 40000);
  return { ok: true, id, name: meta.name, mimeType: mime, size: meta.size ? Number(meta.size) : undefined, webViewLink: meta.webViewLink, text };
}

async function driveUpload(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const name = String(body.name ?? '').trim();
  if (!name) return { ok: false, error: 'Не указано имя файла (name)' };
  const mime = String(body.mime ?? 'text/plain').trim() || 'text/plain';
  const text = body.text !== undefined ? String(body.text) : '';
  const dataB64 = body.data !== undefined ? String(body.data) : '';
  const bytes = dataB64 ? Buffer.from(dataB64.replace(/^data:[^,]*,/, ''), 'base64') : Buffer.from(text, 'utf8');
  const parentId = String(body.parentId ?? body.folderId ?? '').trim();
  const meta: Record<string, unknown> = { name, mimeType: mime, ...(parentId ? { parents: [parentId] } : {}) };
  const boundary = 'projecttor_' + randomBytes(10).toString('hex');
  const head = Buffer.from(
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
    '\r\n--' + boundary + '\r\nContent-Type: ' + mime + '\r\n\r\n',
    'utf8'
  );
  const tail = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
  const payload = Buffer.concat([head, bytes, tail]);
  const r = await googleFetch<any>(driveUploadBase() + '/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink', {
    method: 'POST',
    headers: { 'content-type': 'multipart/related; boundary=' + boundary },
    body: payload as any
  });
  return { ok: true, id: r.id, name: r.name, mimeType: r.mimeType, webViewLink: r.webViewLink };
}

async function driveMkdir(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const name = String(body.name ?? '').trim();
  if (!name) return { ok: false, error: 'Не указано имя папки (name)' };
  const parentId = String(body.parentId ?? body.folderId ?? '').trim();
  const meta: Record<string, unknown> = { name, mimeType: 'application/vnd.google-apps.folder', ...(parentId ? { parents: [parentId] } : {}) };
  const r = await googleFetch<any>(driveBase() + '/files?fields=id,name,webViewLink', { method: 'POST', body: JSON.stringify(meta) });
  return { ok: true, id: r.id, name: r.name, webViewLink: r.webViewLink };
}

/* ---------------- Google Поиск (Custom Search) ---------------- */

async function googleSearch(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const q = String(body.query ?? body.q ?? '').trim();
  if (!q) return { ok: false, error: 'Пустой запрос' };
  const num = Math.max(1, Math.min(10, Number(body.num ?? body.limit ?? 8) || 8));
  const cfg = loadConfig();
  const key = String(cfg.apiKey ?? '').trim();
  const cx = String(cfg.searchCx ?? '').trim();
  if (!key || !cx) {
    const fb = await searchWeb(q, { count: num, site: String(body.site ?? '').trim() || undefined });
    return {
      ok: true,
      engine: 'fallback',
      note: 'Google Поиск не настроен (нужны API key и CX в Интеграциях → Google) — использован обычный веб-поиск.',
      results: fb.results || []
    };
  }
  const u = new URL(cseBase());
  u.searchParams.set('key', key);
  u.searchParams.set('cx', cx);
  u.searchParams.set('q', q + (body.site ? ' site:' + String(body.site).trim() : ''));
  u.searchParams.set('num', String(num));
  const r = await googleFetch<any>(u.toString());
  const items = (Array.isArray(r.items) ? r.items : []).map((it: any) => ({
    title: String(it.title || ''),
    link: String(it.link || ''),
    snippet: String(it.snippet || ''),
    source: it.displayLink ? String(it.displayLink) : undefined
  }));
  return { ok: true, engine: 'google', results: items, count: items.length };
}

/* ---------------- SEO: Search Console, Analytics, PageSpeed ---------------- */

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function defaultRange(days = 28): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date(Date.now() - days * 86400000);
  return { startDate: ymd(start), endDate: ymd(end) };
}

async function seoSites(): Promise<Record<string, unknown>> {
  const r = await googleFetch<any>(searchConsoleBase() + '/sites');
  const sites = (Array.isArray(r.siteEntry) ? r.siteEntry : []).map((s: any) => ({
    siteUrl: s.siteUrl,
    permissionLevel: s.permissionLevel
  }));
  return { ok: true, sites, count: sites.length };
}

async function seoQuery(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const siteUrl = String(body.siteUrl ?? body.site ?? '').trim();
  if (!siteUrl) return { ok: false, error: 'Не указан siteUrl (например https://site.ru/)' };
  const range = defaultRange(Number(body.days ?? 28) || 28);
  const startDate = String(body.startDate ?? range.startDate);
  const endDate = String(body.endDate ?? range.endDate);
  const dimsRaw = body.dimensions ?? body.dimension ?? 'query';
  const dimensions = (Array.isArray(dimsRaw) ? dimsRaw : String(dimsRaw).split(','))
    .map((s: unknown) => String(s).trim())
    .filter(Boolean);
  const rowLimit = Math.max(1, Math.min(500, Number(body.rowLimit ?? body.limit ?? 25) || 25));
  const payload: Record<string, unknown> = {
    startDate,
    endDate,
    dimensions: dimensions.length ? dimensions : ['query'],
    rowLimit,
    ...(body.searchType ? { searchType: String(body.searchType) } : {})
  };
  const r = await googleFetch<any>(searchConsoleBase() + '/sites/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  const rows = (Array.isArray(r.rows) ? r.rows : []).map((row: any) => ({
    keys: row.keys || [],
    clicks: row.clicks ?? 0,
    impressions: row.impressions ?? 0,
    ctr: row.ctr ?? 0,
    position: row.position ?? 0
  }));
  return { ok: true, siteUrl, startDate, endDate, dimensions, rows, count: rows.length };
}

async function seoInspect(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const inspectionUrl = String(body.url ?? body.inspectionUrl ?? '').trim();
  const siteUrl = String(body.siteUrl ?? body.site ?? '').trim();
  if (!inspectionUrl) return { ok: false, error: 'Не указан url' };
  if (!siteUrl) return { ok: false, error: 'Не указан siteUrl' };
  const r = await googleFetch<any>(searchConsoleInspectBase() + '/urlInspection/index:inspect', {
    method: 'POST',
    body: JSON.stringify({ inspectionUrl, siteUrl, languageCode: 'ru' })
  });
  const ir = r.inspectionResult || {};
  return {
    ok: true,
    inspectionUrl,
    verdict: ir.indexStatusResult?.verdict,
    coverageState: ir.indexStatusResult?.coverageState,
    robotsTxtState: ir.indexStatusResult?.robotsTxtState,
    indexingState: ir.indexStatusResult?.indexingState,
    lastCrawlTime: ir.indexStatusResult?.lastCrawlTime,
    pageFetchState: ir.indexStatusResult?.pageFetchState,
    mobileUsability: ir.mobileUsabilityResult?.verdict,
    richResults: ir.richResultsResult?.verdict
  };
}

async function analyticsProperties(): Promise<Record<string, unknown>> {
  const r = await googleFetch<any>(analyticsAdminBase() + '/accountSummaries?pageSize=200');
  const out: { property: string; displayName: string; account?: string }[] = [];
  for (const acc of Array.isArray(r.accountSummaries) ? r.accountSummaries : []) {
    for (const p of Array.isArray(acc.propertySummaries) ? acc.propertySummaries : []) {
      out.push({
        property: String(p.property || ''),
        displayName: String(p.displayName || p.property || ''),
        account: String(acc.displayName || '')
      });
    }
  }
  return { ok: true, properties: out, count: out.length };
}

async function analyticsReport(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let property = String(body.propertyId ?? body.property ?? '').trim();
  if (!property) return { ok: false, error: 'Не указан propertyId (например properties/123456789)' };
  if (!/^properties\//.test(property)) property = 'properties/' + property;
  const range = defaultRange(Number(body.days ?? 28) || 28);
  const startDate = String(body.startDate ?? range.startDate);
  const endDate = String(body.endDate ?? range.endDate);
  const dimsRaw = body.dimensions ?? 'date';
  const dimensions = (Array.isArray(dimsRaw) ? dimsRaw : String(dimsRaw).split(','))
    .map((s: unknown) => String(s).trim())
    .filter(Boolean);
  const metricsRaw = body.metrics ?? 'activeUsers,sessions,pageviews';
  const metrics = (Array.isArray(metricsRaw) ? metricsRaw : String(metricsRaw).split(','))
    .map((s: unknown) => String(s).trim())
    .filter(Boolean);
  const limit = String(Math.max(1, Math.min(500, Number(body.limit ?? 30) || 30)));
  const payload = {
    dateRanges: [{ startDate, endDate }],
    dimensions: dimensions.map((name: string) => ({ name })),
    metrics: metrics.map((name: string) => ({ name })),
    limit
  };
  const r = await googleFetch<any>(analyticsDataBase() + '/' + property + ':runReport', { method: 'POST', body: JSON.stringify(payload) });
  const rows = (Array.isArray(r.rows) ? r.rows : []).map((row: any) => ({
    dimensions: (row.dimensionValues || []).map((v: any) => String(v.value ?? '')),
    metrics: (row.metricValues || []).map((v: any) => String(v.value ?? ''))
  }));
  return { ok: true, property, startDate, endDate, dimensions, metrics, rows, count: rows.length, ...(r.totals?.[0] ? { totals: (r.totals[0].metricValues || []).map((v: any) => String(v.value ?? '')) } : {}) };
}

async function pagespeed(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const url = String(body.url ?? '').trim();
  if (!url) return { ok: false, error: 'Не указан url' };
  const strategy = String(body.strategy ?? 'mobile').toLowerCase() === 'desktop' ? 'desktop' : 'mobile';
  const u = new URL(pagespeedBase() + '/runPagespeed');
  u.searchParams.set('url', url);
  u.searchParams.set('strategy', strategy);
  for (const c of ['performance', 'seo', 'accessibility', 'best-practices']) u.searchParams.append('category', c);
  const key = String(loadConfig().apiKey ?? '').trim() || String(process.env.GOOGLE_API_KEY ?? '').trim();
  if (key) u.searchParams.set('key', key);
  const r = await googleFetch<any>(u.toString(), {}, 60000);
  const cats = r.lighthouseResult?.categories || {};
  const scores: Record<string, number> = {};
  for (const [k, v] of Object.entries(cats)) scores[k] = Math.round(Number((v as any)?.score ?? 0) * 100);
  const audits = r.lighthouseResult?.audits || {};
  const metrics: Record<string, string> = {};
  for (const k of ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index', 'server-response-time']) {
    if (audits[k]?.displayValue) metrics[k] = String(audits[k].displayValue);
  }
  return { ok: true, url, strategy, scores, metrics };
}

/* ---------------- действия ---------------- */

export async function googleAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = String(body.action ?? '').trim().toLowerCase();
  try {
    switch (action) {
      case 'status':
        return { ...googleStatus() };
      case 'gmail_search':
      case 'gmail_list':
        return await gmailList(String(body.q ?? body.query ?? ''), Math.max(1, Math.min(25, Number(body.maxResults ?? body.limit ?? 10) || 10)));
      case 'gmail_get':
        return await gmailGet(String(body.id ?? body.messageId ?? ''));
      case 'gmail_send':
        return await gmailSend(body);
      case 'gmail_labels':
        return await gmailLabels();
      case 'drive_search':
      case 'drive_list':
        return await driveSearch(body);
      case 'drive_read':
        return await driveRead(body);
      case 'drive_upload':
        return await driveUpload(body);
      case 'drive_mkdir':
        return await driveMkdir(body);
      case 'search':
        return await googleSearch(body);
      case 'seo_sites':
        return await seoSites();
      case 'seo_query':
        return await seoQuery(body);
      case 'seo_inspect':
        return await seoInspect(body);
      case 'analytics_properties':
        return await analyticsProperties();
      case 'analytics_report':
        return await analyticsReport(body);
      case 'pagespeed':
        return await pagespeed(body);
      default:
        return { ok: false, error: 'Неизвестное действие: ' + (action || '(пусто)') };
    }
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/не подключён/i.test(msg)) return { ok: false, needSetup: true, error: msg };
    return { ok: false, error: msg };
  }
}

export function registerGoogle(app: any, guard: Guard): void {
  app.get('/api/google/status', { preHandler: guard }, async () => googleStatus());
  app.post('/api/google/oauth/start', { preHandler: guard }, async (req: any) => oauthStart(req.body ?? {}));
  app.get('/api/google/oauth/status', { preHandler: guard }, async () => oauthStatus());
  app.post('/api/google/config', { preHandler: guard }, async (req: any) => {
    const cfg = loadConfig();
    const next: GoogleConfig = { ...cfg };
    if (typeof req.body?.clientId === 'string') next.clientId = req.body.clientId.trim();
    if (typeof req.body?.clientSecret === 'string' && req.body.clientSecret.trim()) next.clientSecret = req.body.clientSecret.trim();
    if (typeof req.body?.apiKey === 'string') next.apiKey = req.body.apiKey.trim();
    if (typeof req.body?.searchCx === 'string') next.searchCx = req.body.searchCx.trim();
    saveConfig(next);
    return googleStatus();
  });
  app.post('/api/google/disconnect', { preHandler: guard }, async () => {
    const cfg = loadConfig();
    const { refreshToken: _r, accessToken: _a, expiresAt: _e, email: _m, name: _n, picture: _p, scopes: _s, connectedAt: _c, ...keep } = cfg;
    saveConfig(keep);
    tokenCache = null;
    result = { status: 'idle', at: Date.now() };
    return googleStatus();
  });
  app.post('/api/google/action', { preHandler: guard }, async (req: any, reply: any) => {
    const out = await googleAction(req.body ?? {});
    return reply.send(out);
  });
}
