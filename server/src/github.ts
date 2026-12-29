/**
 * GitHub владельца: подключение аккаунта и прокси к GitHub API для агента.
 *
 * Токен никуда не уходит, кроме api.github.com: он хранится в data-папке
 * личного сервера (github.json, права 0600), а если его там нет — берётся из
 * переменных окружения GITHUB_TOKEN / GH_TOKEN или из GitHub CLI («gh auth token»).
 * Вход по коду (OAuth Device Flow) работает, когда на сервере задан GITHUB_CLIENT_ID:
 * приложение показывает код и ссылку github.com/login/device, сервер обменивает
 * код на токен и сохраняет его.
 *
 * Маршруты требуют guard (на личном сервере — только владелец или этот компьютер),
 * чтобы чужой сайт или постороннее устройство не могли воспользоваться токеном.
 */
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type GhSource = 'server' | 'env' | 'gh';

export interface GhStatus {
  ok: true;
  configured: boolean;
  source?: GhSource;
  login?: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  scopes?: string[];
  savedToken?: boolean;
  deviceFlow: boolean;
  invalid?: boolean;
  error?: string;
  publicRepos?: number;
}

export interface GhResponse {
  ok: boolean;
  status: number;
  data: unknown;
  error?: string;
  scopes?: string[];
  rate?: { remaining?: number; limit?: number; reset?: number };
}

interface GhConfig {
  token?: string;
  login?: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  scopes?: string[];
  publicRepos?: number;
  savedAt?: number;
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

function configFile(): string {
  return join(dataRoot(), 'github.json');
}

function loadConfig(): GhConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as GhConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function saveConfig(cfg: GhConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — токен останется только в памяти до перезапуска */
  }
}

function apiBase(): string {
  return (process.env.GITHUB_API_BASE ?? 'https://api.github.com').replace(/\/$/, '');
}

function oauthBase(): string {
  return (process.env.GITHUB_OAUTH_BASE ?? 'https://github.com').replace(/\/$/, '');
}

function clientId(): string {
  return String(process.env.GITHUB_CLIENT_ID ?? '').trim();
}

/* ---------------- токен: сохранённый, окружение, GitHub CLI ---------------- */

let ghCache: { at: number; token: string | null } | null = null;

function runGhToken(): Promise<string | null> {
  return new Promise((res) => {
    try {
      execFile(
        'gh',
        ['auth', 'token'],
        { timeout: 4000, windowsHide: true, encoding: 'utf8' },
        (err: Error | null, stdout: string) => {
          if (err) return res(null);
          const t = String(stdout ?? '')
            .trim()
            .split(/\r?\n/)[0]
            ?.trim() ?? '';
          res(/^[A-Za-z0-9_]{20,}$/.test(t) ? t : null);
        }
      );
    } catch {
      res(null);
    }
  });
}

async function ghCliToken(): Promise<string | null> {
  if (ghCache && Date.now() - ghCache.at < (ghCache.token ? 5 * 60 * 1000 : 45 * 1000)) return ghCache.token;
  const t = await runGhToken();
  if (t) ghCache = { at: Date.now(), token: t };
  else ghCache = { at: Date.now(), token: null };
  return t;
}

/**
 * Окружение для консоли агента: сохранённый токен GitHub, чтобы git, curl и gh
 * работали от имени владельца без отдельного инструмента. Заголовок git добавляется
 * через GIT_CONFIG_* — ссылки вида https://github.com/… авторизуются сами.
 */
export function githubConsoleEnv(): Record<string, string> {
  let token = '';
  try {
    token = String(loadConfig().token ?? '').trim();
  } catch {
    token = '';
  }
  if (!token) token = String(process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '').trim();
  if (!token) return {};
  const basic = Buffer.from('x-access-token:' + token, 'utf8').toString('base64');
  return {
    GH_TOKEN: token,
    GITHUB_TOKEN: token,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + basic
  };
}

async function resolveToken(): Promise<{ token: string; source: GhSource } | null> {
  const cfg = loadConfig();
  if (cfg.token) return { token: cfg.token, source: 'server' };
  const env = String(process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '').trim();
  if (env) return { token: env, source: 'env' };
  const gh = await ghCliToken();
  if (gh) return { token: gh, source: 'gh' };
  return null;
}

/* ---------------- запросы к GitHub API ---------------- */

export async function ghFetch(
  token: string,
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}
): Promise<GhResponse> {
  const method = String(opts.method ?? 'GET').toUpperCase();
  let url = apiBase() + (path.startsWith('/') ? path : '/' + path);
  const qs = new URLSearchParams();
  if (opts.query && typeof opts.query === 'object') {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v === undefined || v === null || v === '') continue;
      qs.set(k, String(v));
    }
  }
  const qsStr = qs.toString();
  if (qsStr) url += (url.includes('?') ? '&' : '?') + qsStr;
  const sendBody = opts.body !== undefined && method !== 'GET';
  try {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'Project-Tor',
        ...(sendBody ? { 'content-type': 'application/json' } : {})
      },
      ...(sendBody ? { body: JSON.stringify(opts.body) } : {}),
      signal: AbortSignal.timeout(20000)
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    const scopesRaw = res.headers.get('x-oauth-scopes');
    const scopes = scopesRaw ? scopesRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const rem = res.headers.get('x-ratelimit-remaining');
    const lim = res.headers.get('x-ratelimit-limit');
    const rst = res.headers.get('x-ratelimit-reset');
    const rate = {
      ...(rem !== null ? { remaining: Number(rem) } : {}),
      ...(lim !== null ? { limit: Number(lim) } : {}),
      ...(rst !== null ? { reset: Number(rst) } : {})
    };
    let error = '';
    if (!res.ok) {
      const msg = data && typeof data === 'object' ? String((data as Record<string, unknown>).message ?? '') : '';
      if (res.status === 401) error = 'GitHub отклонил токен (401): ' + (msg || 'Bad credentials');
      else if (res.status === 403 && /rate limit/i.test(msg)) error = 'Исчерпан лимит запросов к GitHub: ' + msg;
      else error = 'GitHub: ' + (msg || 'код ' + res.status);
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      ...(error ? { error } : {}),
      ...(scopes ? { scopes } : {}),
      ...(Object.keys(rate).length ? { rate } : {})
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'GitHub не отвечает: ' + String((e as Error)?.message || e).slice(0, 160)
    };
  }
}

/* ---------------- статус аккаунта ---------------- */

let statusCache: { key: string; at: number; data: GhStatus } | null = null;

export async function githubStatus(refresh = false): Promise<GhStatus> {
  const deviceFlow = !!clientId();
  const cfg = loadConfig();
  const rt = await resolveToken();
  if (!rt) {
    return { ok: true, configured: false, deviceFlow, savedToken: false };
  }
  const key = createHash('sha1').update(rt.source + ':' + rt.token).digest('hex');
  if (!refresh && statusCache && statusCache.key === key && Date.now() - statusCache.at < 3 * 60 * 1000) {
    return statusCache.data;
  }
  const saved = rt.source === 'server';
  let data: GhStatus;
  if (saved && cfg.login && !refresh) {
    // Сохранённый профиль — отвечаем сразу, живая проверка по кнопке «Проверить».
    data = {
      ok: true,
      configured: true,
      source: rt.source,
      login: cfg.login,
      name: cfg.name,
      avatarUrl: cfg.avatarUrl,
      htmlUrl: cfg.htmlUrl,
      scopes: cfg.scopes ?? [],
      savedToken: true,
      deviceFlow,
      ...(cfg.publicRepos !== undefined ? { publicRepos: cfg.publicRepos } : {})
    };
  } else {
    const u = await ghFetch(rt.token, '/user');
    const d = u.ok && u.data && typeof u.data === 'object' ? (u.data as Record<string, unknown>) : null;
    if (d && d.login) {
      const profile = {
        login: String(d.login),
        name: String(d.name ?? ''),
        avatarUrl: String(d.avatar_url ?? ''),
        htmlUrl: String(d.html_url ?? ''),
        scopes: u.scopes ?? cfg.scopes ?? [],
        publicRepos: Number(d.public_repos) || 0
      };
      if (saved && cfg.token) saveConfig({ ...cfg, token: cfg.token, ...profile });
      data = { ok: true, configured: true, source: rt.source, ...profile, savedToken: saved, deviceFlow };
    } else {
      const invalid = u.status === 401 || u.status === 403;
      data = {
        ok: true,
        configured: false,
        ...(invalid ? { invalid: true } : {}),
        source: rt.source,
        savedToken: saved,
        deviceFlow,
        ...(cfg.login ? { login: cfg.login, name: cfg.name, avatarUrl: cfg.avatarUrl, htmlUrl: cfg.htmlUrl } : {}),
        error: u.error ?? 'Не удалось проверить токен'
      };
    }
  }
  // Отрицательный ответ не кэшируем: сеть могла пропасть на секунду, и после
  // восстановления статус должен обновиться сразу, а не через три минуты.
  statusCache = data.configured ? { key, at: Date.now(), data } : null;
  return data;
}

/* ---------------- вход по коду (OAuth Device Flow) ---------------- */

interface PendingDevice {
  deviceCode: string;
  interval: number;
  expiresAt: number;
}

const pendingDevices = new Map<string, PendingDevice>();

async function deviceStart(): Promise<Record<string, unknown>> {
  const id = clientId();
  if (!id) return { ok: false, error: 'Вход по коду GitHub не настроен на сервере (нужен GITHUB_CLIENT_ID)' };
  try {
    const res = await fetch(oauthBase() + '/login/device/code', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'Project-Tor' },
      body: JSON.stringify({ client_id: id, scope: 'repo read:user notifications read:org gist' }),
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = Object.fromEntries(new URLSearchParams(text));
    }
    if (!res.ok || !data.device_code) {
      return { ok: false, error: String(data.error_description ?? data.error ?? 'GitHub не выдал код входа') };
    }
    const key = randomBytes(8).toString('hex');
    const expiresIn = Number(data.expires_in) || 900;
    pendingDevices.set(key, {
      deviceCode: String(data.device_code),
      interval: Number(data.interval) || 5,
      expiresAt: Date.now() + expiresIn * 1000
    });
    return {
      ok: true,
      id: key,
      userCode: String(data.user_code ?? ''),
      verificationUri: String(data.verification_uri ?? 'https://github.com/login/device'),
      interval: Number(data.interval) || 5,
      expiresIn
    };
  } catch (e) {
    return { ok: false, error: 'GitHub не отвечает: ' + String((e as Error)?.message || e).slice(0, 160) };
  }
}

async function devicePoll(keyRaw: string): Promise<Record<string, unknown>> {
  const id = clientId();
  const key = String(keyRaw ?? '').trim();
  const p = pendingDevices.get(key);
  if (!id) return { ok: false, error: 'Вход по коду GitHub не настроен на сервере' };
  if (!p) return { ok: false, error: 'Код входа устарел — начни вход заново' };
  if (Date.now() > p.expiresAt) {
    pendingDevices.delete(key);
    return { ok: false, error: 'Код входа истёк — начни вход заново' };
  }
  try {
    const res = await fetch(oauthBase() + '/login/oauth/access_token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'Project-Tor' },
      body: JSON.stringify({
        client_id: id,
        device_code: p.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
      }),
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = Object.fromEntries(new URLSearchParams(text));
    }
    if (data.access_token) {
      const token = String(data.access_token);
      const u = await ghFetch(token, '/user');
      const d = u.ok && u.data && typeof u.data === 'object' ? (u.data as Record<string, unknown>) : null;
      if (!d || !d.login) {
        pendingDevices.delete(key);
        return { ok: false, error: u.error ?? 'GitHub не подтвердил аккаунт' };
      }
      saveConfig({
        token,
        login: String(d.login),
        name: String(d.name ?? ''),
        avatarUrl: String(d.avatar_url ?? ''),
        htmlUrl: String(d.html_url ?? ''),
        scopes: u.scopes ?? [],
        publicRepos: Number(d.public_repos) || 0,
        savedAt: Date.now()
      });
      pendingDevices.delete(key);
      statusCache = null;
      return { ...(await githubStatus(true)), done: true };
    }
    const err = String(data.error ?? '');
    if (err === 'authorization_pending') {
      return { ok: true, pending: true, interval: p.interval };
    }
    if (err === 'slow_down') {
      p.interval += 5;
      pendingDevices.set(key, p);
      return { ok: true, pending: true, interval: p.interval };
    }
    pendingDevices.delete(key);
    return { ok: false, error: String(data.error_description ?? data.error ?? 'Вход не завершён') };
  } catch (e) {
    return { ok: false, error: 'GitHub не отвечает: ' + String((e as Error)?.message || e).slice(0, 160) };
  }
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerGitHub(app: any, guard: Guard): void {
  app.get('/api/github/status', { preHandler: guard }, async () => githubStatus(false));

  app.post('/api/github/refresh', { preHandler: guard }, async () => githubStatus(true));

  app.post('/api/github/token', { preHandler: guard }, async (req: any, reply: any) => {
    const token = String(req.body?.token ?? '')
      .trim()
      .replace(/^Bearer\s+/i, '');
    if (!/^[A-Za-z0-9_]{20,}$/.test(token)) {
      return reply.code(400).send({
        ok: false,
        error: 'Не похоже на токен GitHub: нужна длинная строка из букв, цифр и подчёркиваний (ghp_… или github_pat_…)'
      });
    }
    const u = await ghFetch(token, '/user');
    const d = u.ok && u.data && typeof u.data === 'object' ? (u.data as Record<string, unknown>) : null;
    if (!d || !d.login) {
      const msg = u.status === 401 ? (u.error ?? 'GitHub отклонил токен') : (u.error ?? 'Не удалось проверить токен');
      return reply.code(400).send({ ok: false, error: msg });
    }
    saveConfig({
      token,
      login: String(d.login),
      name: String(d.name ?? ''),
      avatarUrl: String(d.avatar_url ?? ''),
      htmlUrl: String(d.html_url ?? ''),
      scopes: u.scopes ?? [],
      publicRepos: Number(d.public_repos) || 0,
      savedAt: Date.now()
    });
    statusCache = null;
    return await githubStatus(true);
  });

  app.delete('/api/github/token', { preHandler: guard }, async () => {
    const cfg = loadConfig();
    if (cfg.token) {
      const next: GhConfig = { ...cfg };
      delete next.token;
      delete next.savedAt;
      saveConfig(next);
    }
    ghCache = null;
    statusCache = null;
    return githubStatus(true);
  });

  app.post('/api/github/api', { preHandler: guard }, async (req: any, reply: any) => {
    const method = String(req.body?.method ?? 'GET').toUpperCase();
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      return reply.code(400).send({ ok: false, status: 0, error: 'Метод не поддерживается: ' + method });
    }
    const path = String(req.body?.path ?? '').trim();
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('..') || path.length > 400) {
      return reply.code(400).send({ ok: false, status: 0, error: 'Некорректный путь GitHub API' });
    }
    const query =
      req.body?.query && typeof req.body.query === 'object' ? (req.body.query as Record<string, unknown>) : undefined;
    const body = req.body?.body;
    const rt = await resolveToken();
    if (!rt) {
      return { ok: false, status: 0, needSetup: true, error: 'GitHub не подключён' };
    }
    if (method === 'GET') {
      const merged: Record<string, unknown> = { ...(query ?? {}) };
      if (body && typeof body === 'object') {
        for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
          if (merged[k] === undefined) merged[k] = v;
        }
      }
      return ghFetch(rt.token, path, { method, query: merged });
    }
    return ghFetch(rt.token, path, { method, body, query });
  });

  app.post('/api/github/device/start', { preHandler: guard }, async () => deviceStart());

  app.post('/api/github/device/poll', { preHandler: guard }, async (req: any) => devicePoll(String(req.body?.id ?? '')));
}
