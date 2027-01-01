/**
 * Яндекс-интеграции Project Tor: один OAuth-вход Яндекса и доступ к Почте (IMAP/SMTP),
 * Диску, Поиску (Yandex Search API v2), Вебмастеру и Метрике.
 * Токены и ключи лежат только на личном сервере (data/yandex.json, права 0600).
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';
import { searchWeb } from './webSearch.js';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

export type Guard = (req: any, reply: any) => Promise<void>;

interface YandexConfig {
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  email?: string;
  login?: string;
  name?: string;
  picture?: string;
  scopes?: string[];
  mailPassword?: string;
  searchApiKey?: string;
  searchFolderId?: string;
  connectedAt?: number;
}

export interface YandexStatus {
  ok: true;
  configured: boolean;
  connected: boolean;
  email?: string;
  login?: string;
  name?: string;
  picture?: string;
  clientId?: string;
  clientSecretSet?: boolean;
  oauthCallback?: string;
  mailConfigured?: boolean;
  searchReady?: boolean;
  searchKeySet?: boolean;
  searchFolderSet?: boolean;
  connectedAt?: number;
}

// Базовый набор прав. Без `webmaster:hostinfo`: если право не включено у приложения
// на oauth.yandex.ru, Яндекс отвечает invalid_scope и не пускает вообще.
// Кому hostinfo нужно — включите право в кабинете и задайте YANDEX_SCOPES через пробел.
const YANDEX_SCOPES = [
  'login:email',
  'login:info',
  'mail:imap_full',
  'mail:smtp',
  'cloud_api:disk.read',
  'cloud_api:disk.write',
  'webmaster:verify',
  'metrika:read'
];

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'yandex.json');
}
function loadConfig(): YandexConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as YandexConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: YandexConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — настройки останутся в памяти до перезапуска */
  }
}

function cfgClientId(cfg: YandexConfig = loadConfig()): string {
  return (
    String(cfg.clientId ?? '').trim() ||
    String(process.env.YANDEX_CLIENT_ID ?? '').trim() ||
    builtEnv('YANDEX_CLIENT_ID')
  );
}
function cfgClientSecret(cfg: YandexConfig = loadConfig()): string {
  return (
    String(cfg.clientSecret ?? '').trim() ||
    String(process.env.YANDEX_CLIENT_SECRET ?? '').trim() ||
    builtEnv('YANDEX_CLIENT_SECRET')
  );
}
function oauthAuthUrl(): string {
  return process.env.YANDEX_OAUTH_AUTH_URL || 'https://oauth.yandex.ru/authorize';
}
function oauthTokenUrl(): string {
  return process.env.YANDEX_OAUTH_TOKEN_URL || 'https://oauth.yandex.ru/token';
}
function oauthRedirect(): string {
  return process.env.PANEL_YANDEX_OAUTH_REDIRECT || 'http://localhost:8979/oauth/yandex/callback';
}
function yandexScopes(): string[] {
  const env = String(process.env.YANDEX_SCOPES ?? '').trim();
  return env ? env.split(/\s+/).filter(Boolean) : YANDEX_SCOPES;
}
function userinfoUrl(): string {
  return process.env.YANDEX_USERINFO_URL || 'https://login.yandex.ru/info?format=json';
}
const apiBase = (name: string, fallback: string): string => (process.env[name] || fallback).replace(/\/+$/, '');
const diskBase = (): string => apiBase('YANDEX_DISK_API_BASE', 'https://cloud-api.yandex.net/v1/disk');
const webmasterBase = (): string => apiBase('YANDEX_WEBMASTER_API_BASE', 'https://api.webmaster.yandex.net/v4');
const metrikaMgmtBase = (): string => apiBase('YANDEX_METRIKA_MGMT_BASE', 'https://api-metrika.yandex.net/management/v1');
const metrikaStatBase = (): string => apiBase('YANDEX_METRIKA_STAT_BASE', 'https://api-metrika.yandex.net/stat/v1');
const searchApiUrl = (): string => process.env.YANDEX_SEARCH_API_URL || 'https://searchapi.api.cloud.yandex.net/v2/web/search';

export function yandexStatus(): YandexStatus {
  const cfg = loadConfig();
  const cid = cfgClientId(cfg);
  const connected = !!(cfg.accessToken || cfg.refreshToken);
  return {
    ok: true,
    configured: connected,
    connected,
    ...(cfg.email ? { email: cfg.email } : {}),
    ...(cfg.login ? { login: cfg.login } : {}),
    ...(cfg.name ? { name: cfg.name } : {}),
    ...(cfg.picture ? { picture: cfg.picture } : {}),
    ...(cid ? { clientId: cid } : {}),
    clientSecretSet: !!cfgClientSecret(cfg),
    oauthCallback: oauthRedirect(),
    mailConfigured: connected || !!String(cfg.mailPassword ?? '').trim(),
    searchReady: !!(String(cfg.searchApiKey ?? '').trim() && String(cfg.searchFolderId ?? '').trim()),
    searchKeySet: !!String(cfg.searchApiKey ?? '').trim(),
    searchFolderSet: !!String(cfg.searchFolderId ?? '').trim(),
    ...(cfg.connectedAt ? { connectedAt: cfg.connectedAt } : {})
  };
}

/* ---------------- OAuth ---------------- */

interface Pending {
  state: string;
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

async function exchangeToken(form: URLSearchParams): Promise<Record<string, unknown>> {
  const res = await fetch(oauthTokenUrl(), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(15000)
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    throw new Error(String(data.error_description || data.error || 'Яндекс не выдал токен (' + res.status + ')'));
  }
  return data;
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
    result = { status: 'error', error: 'Ответ Яндекса не совпал с начатым входом', at: Date.now() };
    return { status: 400, html: oauthHtml('Ошибка входа', '<h2>Ошибка входа</h2><p>Ответ не совпал с начатым входом. Вернись в Project Tor и попробуй снова.</p>') };
  }
  pending = null;
  try {
    const data = await exchangeToken(
      new URLSearchParams({ grant_type: 'authorization_code', code, client_id: p.clientId, client_secret: p.clientSecret })
    );
    const accessToken = String(data.access_token);
    const refreshToken = String(data.refresh_token || loadConfig().refreshToken || '');
    const expiresIn = Number(data.expires_in);
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 365 * 86400000;
    let info: Record<string, unknown> = {};
    try {
      const ui = await fetch(userinfoUrl(), { headers: { authorization: 'OAuth ' + accessToken }, signal: AbortSignal.timeout(10000) });
      if (ui.ok) info = (await ui.json()) as Record<string, unknown>;
    } catch {
      /* профиль не обязателен */
    }
    const email = String(info.default_email ?? (Array.isArray(info.emails) ? info.emails[0] : '') ?? '');
    const cfg = loadConfig();
    saveConfig({
      ...cfg,
      clientId: p.clientId,
      clientSecret: p.clientSecret,
      accessToken,
      refreshToken,
      expiresAt,
      email,
      login: String(info.login ?? cfg.login ?? ''),
      name: String(info.real_name || info.display_name || cfg.name || ''),
      picture: String(info.default_avatar_id ? 'https://avatars.yandex.net/get-yapic/' + info.default_avatar_id + '/islands-200' : cfg.picture || ''),
      scopes: String(data.scope ?? '').split(/\s+/).filter(Boolean),
      connectedAt: Date.now()
    });
    result = { status: 'done', email, at: Date.now() };
    return {
      status: 200,
      html: oauthHtml('Яндекс подключён', '<h2>Яндекс подключён ✓</h2><p>Аккаунт <b>' + esc(email || String(info.login ?? 'Яндекс')) + '</b> подключён к Project Tor.</p><p>Можно закрыть вкладку и вернуться в приложение.</p>')
    };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    result = { status: 'error', error: msg, at: Date.now() };
    return { status: 200, html: oauthHtml('Ошибка Яндекса', '<h2>Не удалось войти</h2><p><b>' + esc(msg) + '</b></p><p>Закрой вкладку и попробуй снова.</p>') };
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
      rejectP(new Error('Не удалось открыть порт ' + port + ' для входа Яндекса: ' + String(e?.message || e)));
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
  if (!clientId) return { ok: false, error: 'Нужен Client ID приложения из oauth.yandex.ru → Мои приложения' };
  if (!clientSecret) return { ok: false, error: 'Нужен Client Secret приложения Яндекса' };
  if (!/^[A-Za-z0-9._-]{8,120}$/.test(clientId)) return { ok: false, error: 'Яндекс Client ID выглядит некорректно' };
  if (clientSecret.length > 500) return { ok: false, error: 'Слишком длинный Client Secret' };
  saveConfig({ ...cfg, clientId, clientSecret });
  const redirectUri = oauthRedirect();
  try {
    await startListener(redirectUri);
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  const state = randomBytes(18).toString('hex');
  pending = { state, clientId, clientSecret, redirectUri, createdAt: Date.now() };
  result = { status: 'pending', at: Date.now() };
  const u = new URL(oauthAuthUrl());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', yandexScopes().join(' '));
  u.searchParams.set('state', state);
  u.searchParams.set('force_confirm', 'yes');
  return { ok: true, url: u.toString(), redirectUri };
}

function oauthStatus(): { status: string; error?: string; email?: string } {
  const cfg = loadConfig();
  if (result.status === 'idle' && cfg.accessToken) return { status: 'done', email: cfg.email || '' };
  return { status: result.status, ...(result.error ? { error: result.error } : {}), ...(result.email ? { email: result.email } : {}) };
}

/* ---------------- токен и HTTP ---------------- */

let tokenCache: { at: number; token: string } | null = null;

async function getAccessToken(): Promise<string> {
  const cfg = loadConfig();
  if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt > Date.now() + 60000) return cfg.accessToken;
  if (tokenCache && tokenCache.at > Date.now() - 60000) return tokenCache.token;
  if (cfg.refreshToken && cfgClientId(cfg) && cfgClientSecret(cfg)) {
    const data = await exchangeToken(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: cfg.refreshToken,
        client_id: cfgClientId(cfg),
        client_secret: cfgClientSecret(cfg)
      })
    );
    const accessToken = String(data.access_token);
    const expiresIn = Number(data.expires_in);
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : Date.now() + 365 * 86400000;
    saveConfig({ ...cfg, accessToken, refreshToken: String(data.refresh_token || cfg.refreshToken), expiresAt });
    tokenCache = { at: Date.now(), token: accessToken };
    return accessToken;
  }
  if (cfg.accessToken) return cfg.accessToken;
  throw new Error('Яндекс не подключён — войди в Интеграциях → Яндекс');
}

async function yaFetch<T = any>(url: string, init: RequestInit = {}, timeoutMs = 25000): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    authorization: 'OAuth ' + token,
    accept: 'application/json',
    ...(init.body && !(init.body instanceof FormData) && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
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
      (data && typeof data === 'object' && (data.error?.message || data.error_description || data.message || (typeof data.error === 'string' ? data.error : ''))) ||
      (typeof data === 'string' ? data.slice(0, 200) : '') ||
      'Яндекс API ответил ' + res.status;
    throw new Error(String(msg));
  }
  return data as T;
}

/* ---------------- Яндекс Почта (IMAP/SMTP) ---------------- */

const IMAP_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function imapDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return ymd;
  return Number(m[3]) + '-' + IMAP_MONTHS[Number(m[2]) - 1] + '-' + m[1];
}

/** Перевод привычных запросов (from:, is:unread, …) в объект поиска ImapFlow. */
function imapQuery(q: string): Record<string, unknown> {
  const raw = String(q || '').trim();
  if (!raw) return { all: true };
  const out: Record<string, unknown> = {};
  const tokens = raw.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const free: string[] = [];
  for (const tok of tokens) {
    const m = /^(from|to|cc|subject|body|since|before):(.+)$/i.exec(tok);
    if (m) {
      const key = m[1].toLowerCase();
      const val = m[2].replace(/^"|"$/g, '');
      if (key === 'since' || key === 'before') {
        const d = new Date(val + (val.length === 10 ? 'T00:00:00Z' : ''));
        if (Number.isFinite(d.getTime())) out[key] = d;
      } else {
        out[key] = val;
      }
      continue;
    }
    if (/^is:(unread|read)$/i.test(tok)) {
      out.seen = !/unread/i.test(tok);
      continue;
    }
    free.push(tok.replace(/^"|"$/g, ''));
  }
  if (free.length) out.text = free.join(' ');
  return Object.keys(out).length ? out : { all: true };
}

function yandexMailLogin(cfg: YandexConfig): string {
  return String(cfg.email || cfg.login || '').trim();
}

function mailAuth(cfg: YandexConfig, token: string): any {
  const user = yandexMailLogin(cfg);
  if (!user) throw new Error('Яндекс Почта: не известен адрес ящика — переподключи Яндекс');
  const pass = String(cfg.mailPassword ?? '').trim();
  if (pass) return { user, pass };
  return { user, accessToken: token };
}

function imapClient(cfg: YandexConfig, token: string): ImapFlow {
  return new ImapFlow({
    host: process.env.YANDEX_IMAP_HOST || 'imap.yandex.ru',
    port: Number(process.env.YANDEX_IMAP_PORT ?? 993) || 993,
    secure: process.env.YANDEX_IMAP_SECURE !== '0',
    auth: mailAuth(cfg, token),
    logger: false,
    socketTimeout: 25000,
    greetingTimeout: 12000,
    connectionTimeout: 12000
  });
}

function addrText(a: any): string {
  if (!a) return '';
  if (Array.isArray(a)) return a.map((x) => String(x.name ? x.name + ' <' + x.address + '>' : x.address || '')).join(', ');
  return String(a.name ? a.name + ' <' + a.address + '>' : a.address || '');
}

async function mailSearch(q: string, max: number): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const token = await getAccessToken();
  const client = imapClient(cfg, token);
  try {
    await client.connect();
    await client.mailboxOpen('INBOX');
    const uids = (await client.search(imapQuery(q) as any, { uid: true })) as number[];
    const picked = Array.isArray(uids) ? uids.slice(-max).reverse() : [];
    const messages: Record<string, unknown>[] = [];
    if (picked.length) {
      for await (const msg of client.fetch(picked.join(','), { envelope: true, flags: true, internalDate: true }, { uid: true }) as any) {
        const env = msg.envelope || {};
        messages.push({
          id: String(msg.uid),
          from: addrText(env.from),
          to: addrText(env.to),
          subject: String(env.subject || '(без темы)'),
          date: env.date ? new Date(env.date).toISOString() : msg.internalDate ? new Date(msg.internalDate).toISOString() : '',
          seen: msg.flags ? msg.flags.has('\\Seen') : false
        });
      }
    }
    return { ok: true, messages, count: messages.length };
  } finally {
    try {
      await client.logout();
    } catch {
      /* уже отключён */
    }
  }
}

async function mailGet(uid: string): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const token = await getAccessToken();
  const client = imapClient(cfg, token);
  try {
    await client.connect();
    await client.mailboxOpen('INBOX');
    const msg: any = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
    if (!msg || !msg.source) throw new Error('Письмо не найдено (uid ' + uid + ')');
    const parsed = await simpleParser(msg.source);
    const text = String(parsed.text || (parsed.html ? String(parsed.html).replace(/<[^>]+>/g, ' ') : '')).slice(0, 40000);
    return {
      ok: true,
      id: uid,
      from: addrText(parsed.from),
      to: addrText(parsed.to),
      cc: addrText(parsed.cc),
      subject: String(parsed.subject || '(без темы)'),
      date: parsed.date ? parsed.date.toISOString() : '',
      attachments: (parsed.attachments || []).map((a: any) => String(a.filename || 'файл') + (a.size ? ' (' + Math.round(Number(a.size) / 1024) + ' КБ)' : '')),
      text
    };
  } finally {
    try {
      await client.logout();
    } catch {
      /* уже отключён */
    }
  }
}

async function mailSend(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const token = await getAccessToken();
  const user = yandexMailLogin(cfg);
  if (!user) return { ok: false, error: 'Яндекс Почта: не известен адрес ящика' };
  const to = String(body.to ?? '').trim();
  const subject = String(body.subject ?? '').trim();
  const text = String(body.text ?? body.body ?? '');
  const html = String(body.html ?? '');
  if (!to) return { ok: false, error: 'Не указан получатель (to)' };
  if (!text && !html) return { ok: false, error: 'Пустое письмо: нужен text или html' };
  const pass = String(cfg.mailPassword ?? '').trim();
  const transport = nodemailer.createTransport({
    host: process.env.YANDEX_SMTP_HOST || 'smtp.yandex.ru',
    port: Number(process.env.YANDEX_SMTP_PORT ?? 465) || 465,
    secure: process.env.YANDEX_SMTP_SECURE !== '0',
    auth: pass ? { user, pass } : ({ type: 'OAuth2', user, accessToken: token } as any),
    connectionTimeout: 15000,
    greetingTimeout: 12000,
    socketTimeout: 25000
  });
  try {
    const info = await transport.sendMail({
      from: user,
      to,
      ...(body.cc ? { cc: String(body.cc) } : {}),
      ...(body.bcc ? { bcc: String(body.bcc) } : {}),
      subject,
      ...(text ? { text } : {}),
      ...(html ? { html } : {})
    });
    return { ok: true, id: String(info.messageId || ''), summary: 'Письмо отправлено' };
  } finally {
    transport.close();
  }
}

async function mailFolders(): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const token = await getAccessToken();
  const client = imapClient(cfg, token);
  try {
    await client.connect();
    const list = await client.list();
    return {
      ok: true,
      folders: (list || []).map((m: any) => ({ path: String(m.path || ''), name: String(m.name || ''), special: m.specialUse || undefined }))
    };
  } finally {
    try {
      await client.logout();
    } catch {
      /* уже отключён */
    }
  }
}

/* ---------------- Яндекс Диск ---------------- */

function normPath(p: string): string {
  let s = String(p || '/').trim();
  if (!s.startsWith('/')) s = '/' + s;
  return s.replace(/\/{2,}/g, '/') || '/';
}

async function diskStatus(): Promise<Record<string, unknown>> {
  const r = await yaFetch<any>(diskBase() + '/');
  return {
    ok: true,
    login: r.user?.login || '',
    name: r.user?.display_name || '',
    total: r.total_space,
    used: r.used_space
  };
}

async function diskList(path: string, limit: number): Promise<Record<string, unknown>> {
  const u = new URL(diskBase() + '/resources');
  u.searchParams.set('path', normPath(path));
  u.searchParams.set('limit', String(limit));
  u.searchParams.set('sort', 'name');
  u.searchParams.set('fields', '_embedded.items.path,_embedded.items.name,_embedded.items.type,_embedded.items.size,_embedded.items.modified,_embedded.items.mime_type');
  const r = await yaFetch<any>(u.toString());
  const items = (r._embedded?.items || []).map((it: any) => ({
    path: it.path, name: it.name, dir: it.type === 'dir', size: it.size, modified: it.modified, mime: it.mime_type
  }));
  return { ok: true, path: normPath(path), items, count: items.length };
}

async function diskSearch(query: string, limit: number): Promise<Record<string, unknown>> {
  if (!query) return { ok: false, error: 'Пустой запрос поиска по Диску' };
  const u = new URL(diskBase() + '/resources/search');
  u.searchParams.set('query', query);
  u.searchParams.set('limit', String(limit));
  const r = await yaFetch<any>(u.toString());
  const items = (r.items || []).map((it: any) => ({
    path: it.path, name: it.name, dir: it.type === 'dir', size: it.size, modified: it.modified, mime: it.mime_type
  }));
  return { ok: true, items, count: items.length };
}

async function diskRead(path: string): Promise<Record<string, unknown>> {
  const p = normPath(path);
  const meta = await yaFetch<any>(diskBase() + '/resources?' + new URLSearchParams({ path: p, fields: 'name,path,type,size,mime_type,modified' }));
  if (meta.type === 'dir') return { ok: false, error: 'Это папка — нужен путь к файлу' };
  const token = await getAccessToken();
  const link = await yaFetch<any>(diskBase() + '/resources/download?' + new URLSearchParams({ path: p }));
  const res = await fetch(String(link.href || ''), { headers: { authorization: 'OAuth ' + token }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error('Яндекс Диск: не удалось скачать файл (' + res.status + ')');
  const mime = String(meta.mime_type || '');
  const isText = /^text\//.test(mime) || /\.(txt|md|json|xml|csv|html?|css|js|ts|log|ya?ml)$/i.test(p) || /json|xml|javascript|csv|markdown|yaml/.test(mime);
  if (!isText) {
    return { ok: true, name: meta.name, path: p, mime, size: meta.size, note: 'Бинарный файл — текст не извлекается, можно скачать по пути.' };
  }
  const text = (await res.text()).slice(0, 40000);
  return { ok: true, name: meta.name, path: p, mime, size: meta.size, text };
}

async function diskUpload(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const path = normPath(String(body.path ?? ''));
  if (!path || path === '/') return { ok: false, error: 'Не указан путь файла (path)' };
  const text = body.text !== undefined ? String(body.text) : '';
  const dataB64 = body.data !== undefined ? String(body.data) : '';
  const bytes = dataB64 ? Buffer.from(dataB64.replace(/^data:[^,]*,/, ''), 'base64') : Buffer.from(text, 'utf8');
  const mime = String(body.mime ?? 'text/plain') || 'text/plain';
  const link = await yaFetch<any>(diskBase() + '/resources/upload?' + new URLSearchParams({ path, overwrite: 'true' }));
  const res = await fetch(String(link.href || ''), {
    method: 'PUT',
    headers: { 'content-type': mime },
    body: bytes as any,
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok && res.status !== 202) throw new Error('Яндекс Диск: загрузка не удалась (' + res.status + ')');
  return { ok: true, path, name: path.split('/').pop() || path };
}

async function diskMkdir(path: string): Promise<Record<string, unknown>> {
  const p = normPath(path);
  if (!p || p === '/') return { ok: false, error: 'Не указан путь папки' };
  await yaFetch(diskBase() + '/resources?' + new URLSearchParams({ path: p }), { method: 'PUT' });
  return { ok: true, path: p };
}

/* ---------------- Яндекс Поиск (Search API v2) ---------------- */

function xmlTag(xml: string, tag: string): string {
  const m = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i').exec(xml);
  return m ? m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

function parseSearchXml(xml: string, limit: number): { title: string; url: string; snippet: string }[] {
  const out: { title: string; url: string; snippet: string }[] = [];
  const docs = xml.match(/<doc[\s>][\s\S]*?<\/doc>/gi) || [];
  for (const doc of docs) {
    const url = xmlTag(doc, 'url');
    const title = xmlTag(doc, 'title');
    const passage = xmlTag(doc, 'passage') || xmlTag(doc, 'snippet');
    if (url || title) out.push({ title, url, snippet: passage });
    if (out.length >= limit) break;
  }
  return out;
}

async function yandexSearch(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const q = String(body.query ?? body.q ?? '').trim();
  if (!q) return { ok: false, error: 'Пустой запрос' };
  const num = Math.max(1, Math.min(10, Number(body.num ?? body.limit ?? 8) || 8));
  const cfg = loadConfig();
  const key = String(cfg.searchApiKey ?? '').trim() || String(process.env.YANDEX_SEARCH_API_KEY ?? '').trim();
  const folder = String(cfg.searchFolderId ?? '').trim() || String(process.env.YANDEX_SEARCH_FOLDER_ID ?? '').trim();
  if (!key || !folder) {
    const fb = await searchWeb(q, { count: num, site: String(body.site ?? '').trim() || undefined });
    return {
      ok: true,
      engine: 'fallback',
      note: 'Yandex Search API не настроен (нужны API-ключ и folderId в Интеграциях → Яндекс) — использован обычный веб-поиск.',
      results: fb.results || []
    };
  }
  const payload = {
    query: {
      searchType: String(body.searchType ?? 'SEARCH_TYPE_RU'),
      queryText: q,
      page: String(body.page ?? 0)
    },
    folderId: folder,
    responseFormat: 'FORMAT_XML'
  };
  const res = await fetch(searchApiUrl(), {
    method: 'POST',
    headers: { authorization: 'Api-Key ' + key, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000)
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String((data as any)?.message || (data as any)?.error?.message || 'Yandex Search API ответил ' + res.status));
  const raw = typeof data.rawData === 'string' ? Buffer.from(data.rawData, 'base64').toString('utf8') : '';
  const results = parseSearchXml(raw, num);
  return { ok: true, engine: 'yandex', results, count: results.length, ...(results.length ? {} : { note: 'Выдача пустая' }) };
}

/* ---------------- Яндекс Вебмастер ---------------- */

let wmUserId: number | null = null;

async function wmUser(): Promise<number> {
  if (wmUserId) return wmUserId;
  const r = await yaFetch<any>(webmasterBase() + '/user');
  const id = Number(r.user_id);
  if (!Number.isFinite(id)) throw new Error('Вебмастер: не удалось получить user_id');
  wmUserId = id;
  return id;
}

function hostIdArg(v: unknown): string {
  return String(v ?? '').trim();
}

async function wmHosts(): Promise<Record<string, unknown>> {
  const uid = await wmUser();
  const r = await yaFetch<any>(webmasterBase() + '/user/' + uid + '/hosts/');
  const hosts = (r.hosts || []).map((h: any) => ({
    hostId: h.host_id,
    url: h.unicode_host_url || h.ascii_host_url || h.host_id,
    asciiUrl: h.ascii_host_url || '',
    verified: h.verified,
    status: h.host_data_status
  }));
  return { ok: true, hosts, count: hosts.length };
}

async function resolveHostId(body: Record<string, unknown>): Promise<string> {
  const raw = hostIdArg(body.hostId ?? body.host_id ?? body.host);
  if (raw) return raw.includes('%') ? raw : encodeURIComponent(raw);
  const site = String(body.siteUrl ?? body.site ?? body.url ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/:443$/, '');
  if (!site) throw new Error('Не указан hostId или siteUrl');
  const r = await wmHosts();
  const hosts = (r.hosts as Record<string, unknown>[]) || [];
  const found = hosts.find((h) => {
    const a = String(h.asciiUrl || h.url || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/:443$/, '');
    return a === site;
  });
  if (!found) {
    const list = hosts.map((h) => String(h.url || '')).join(', ');
    throw new Error('Сайт не найден в Вебмастере' + (list ? '. Доступные: ' + list : ''));
  }
  const id = String(found.hostId || '');
  return id.includes('%') ? id : encodeURIComponent(id);
}

async function wmSummary(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const uid = await wmUser();
  const hostId = await resolveHostId(body);
  const r = await yaFetch<any>(webmasterBase() + '/user/' + uid + '/hosts/' + hostId + '/summary/');
  return { ok: true, hostId, ...r };
}

async function wmQueries(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const uid = await wmUser();
  const hostId = await resolveHostId(body);
  const limit = Math.max(1, Math.min(500, Number(body.limit ?? 25) || 25));
  const u = new URL(webmasterBase() + '/user/' + uid + '/hosts/' + hostId + '/search-queries/popular/');
  u.searchParams.set('order_by', 'TOTAL_SHOWS');
  u.searchParams.set('query_indicator', 'TOTAL_SHOWS');
  u.searchParams.append('query_indicator', 'TOTAL_CLICKS');
  u.searchParams.append('query_indicator', 'AVG_SHOW_POSITION');
  u.searchParams.append('query_indicator', 'AVG_CLICK_POSITION');
  u.searchParams.set('limit', String(limit));
  if (body.dateFrom) u.searchParams.set('date_from', String(body.dateFrom));
  if (body.dateTo) u.searchParams.set('date_to', String(body.dateTo));
  const r = await yaFetch<any>(u.toString());
  const rows = (r.queries || []).map((q: any) => ({
    query: String(q.query_text ?? q.query ?? ''),
    shows: q.indicators?.TOTAL_SHOWS ?? 0,
    clicks: q.indicators?.TOTAL_CLICKS ?? 0,
    showPos: q.indicators?.AVG_SHOW_POSITION ?? 0,
    clickPos: q.indicators?.AVG_CLICK_POSITION ?? 0
  }));
  return { ok: true, hostId, rows, count: rows.length };
}

async function wmIndex(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const uid = await wmUser();
  const hostId = await resolveHostId(body);
  const u = new URL(webmasterBase() + '/user/' + uid + '/hosts/' + hostId + '/indexing/history/');
  const to = new Date();
  const from = new Date(Date.now() - (Number(body.days ?? 14) || 14) * 86400000);
  u.searchParams.set('date_from', String(body.dateFrom ?? from.toISOString().slice(0, 10)));
  u.searchParams.set('date_to', String(body.dateTo ?? to.toISOString().slice(0, 10)));
  const r = await yaFetch<any>(u.toString());
  const points = (r.indicators || r.points || []).map((p: any) => ({
    date: p.date || '',
    pages: p.pages ?? p.value ?? p.count ?? 0
  }));
  return { ok: true, hostId, points, count: points.length };
}

/* ---------------- Яндекс Метрика ---------------- */

async function metrikaCounters(): Promise<Record<string, unknown>> {
  const r = await yaFetch<any>(metrikaMgmtBase() + '/counters?per_page=200');
  const counters = (r.counters || []).map((c: any) => ({ id: c.id, name: c.name, site: c.site2?.site || c.site || '', status: c.status }));
  return { ok: true, counters, count: counters.length };
}

async function metrikaReport(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const counterId = String(body.counterId ?? body.counter ?? body.id ?? '').trim();
  if (!counterId) return { ok: false, error: 'Не указан counterId (номер счётчика Метрики)' };
  const days = Number(body.days ?? 28) || 28;
  const date2 = String(body.date2 ?? new Date().toISOString().slice(0, 10));
  const date1 = String(body.date1 ?? new Date(Date.now() - days * 86400000).toISOString().slice(0, 10));
  const metrics = String(body.metrics ?? 'ym:s:visits,ym:s:users,ym:s:pageviews').split(',').map((s) => s.trim()).filter(Boolean);
  const dims = String(body.dimensions ?? 'ym:s:date').split(',').map((s) => s.trim()).filter(Boolean);
  const limit = Math.max(1, Math.min(500, Number(body.limit ?? 30) || 30));
  const u = new URL(metrikaStatBase() + '/data');
  u.searchParams.set('ids', counterId);
  u.searchParams.set('date1', date1);
  u.searchParams.set('date2', date2);
  u.searchParams.set('metrics', metrics.join(','));
  if (dims.length) u.searchParams.set('dimensions', dims.join(','));
  u.searchParams.set('limit', String(limit));
  const r = await yaFetch<any>(u.toString());
  const rows = (r.data || []).map((row: any) => ({
    dimensions: (row.dimensions || []).map((d: any) => String(d.name ?? d.id ?? '')),
    metrics: (row.metrics || []).map((v: any) => Number(v))
  }));
  return { ok: true, counterId, date1, date2, dimensions: dims, metrics, rows, count: rows.length, ...(Array.isArray(r.totals) && r.totals.length ? { totals: r.totals.map((v: any) => Number(v)) } : {}), ...(r.sampled ? { sampled: true } : {}) };
}

/* ---------------- действия ---------------- */

export async function yandexAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = String(body.action ?? '').trim().toLowerCase();
  try {
    switch (action) {
      case 'status':
        return { ...yandexStatus() };
      case 'disk_status':
        return await diskStatus();
      case 'disk_list':
        return await diskList(String(body.path ?? '/'), Math.max(1, Math.min(100, Number(body.limit ?? 30) || 30)));
      case 'disk_search':
        return await diskSearch(String(body.query ?? body.q ?? ''), Math.max(1, Math.min(100, Number(body.limit ?? 20) || 20)));
      case 'disk_read':
        return await diskRead(String(body.path ?? ''));
      case 'disk_upload':
        return await diskUpload(body);
      case 'disk_mkdir':
        return await diskMkdir(String(body.path ?? ''));
      case 'search':
        return await yandexSearch(body);
      case 'webmaster_hosts':
        return await wmHosts();
      case 'webmaster_summary':
        return await wmSummary(body);
      case 'webmaster_queries':
        return await wmQueries(body);
      case 'webmaster_index':
        return await wmIndex(body);
      case 'metrika_counters':
        return await metrikaCounters();
      case 'metrika_report':
        return await metrikaReport(body);
      case 'mail_search':
      case 'mail_list':
        return await mailSearch(String(body.q ?? body.query ?? ''), Math.max(1, Math.min(25, Number(body.maxResults ?? body.limit ?? 10) || 10)));
      case 'mail_get':
        return await mailGet(String(body.id ?? body.uid ?? ''));
      case 'mail_send':
        return await mailSend(body);
      case 'mail_folders':
        return await mailFolders();
      default:
        return { ok: false, error: 'Неизвестное действие: ' + (action || '(пусто)') };
    }
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/не подключён/i.test(msg)) return { ok: false, needSetup: true, error: msg };
    return { ok: false, error: msg };
  }
}

export function registerYandex(app: any, guard: Guard): void {
  app.get('/api/yandex', { preHandler: guard }, async () => yandexStatus());
  app.get('/api/yandex/status', { preHandler: guard }, async () => yandexStatus());
  app.post('/api/yandex/oauth/start', { preHandler: guard }, async (req: any) => oauthStart(req.body ?? {}));
  app.get('/api/yandex/oauth/status', { preHandler: guard }, async () => oauthStatus());
  app.post('/api/yandex/config', { preHandler: guard }, async (req: any) => {
    const cfg = loadConfig();
    const next: YandexConfig = { ...cfg };
    if (typeof req.body?.clientId === 'string') next.clientId = req.body.clientId.trim();
    if (typeof req.body?.clientSecret === 'string' && req.body.clientSecret.trim()) next.clientSecret = req.body.clientSecret.trim();
    if (typeof req.body?.searchApiKey === 'string') next.searchApiKey = req.body.searchApiKey.trim();
    if (typeof req.body?.searchFolderId === 'string') next.searchFolderId = req.body.searchFolderId.trim();
    if (typeof req.body?.mailPassword === 'string') next.mailPassword = req.body.mailPassword.trim();
    saveConfig(next);
    return yandexStatus();
  });
  app.post('/api/yandex/disconnect', { preHandler: guard }, async () => {
    const cfg = loadConfig();
    const { accessToken: _a, refreshToken: _r, expiresAt: _e, email: _m, login: _l, name: _n, picture: _p, scopes: _s, connectedAt: _c, ...keep } = cfg;
    saveConfig(keep);
    tokenCache = null;
    wmUserId = null;
    result = { status: 'idle', at: Date.now() };
    return yandexStatus();
  });
  app.post('/api/yandex/action', { preHandler: guard }, async (req: any, reply: any) => {
    const out = await yandexAction(req.body ?? {});
    return reply.send(out);
  });
}
