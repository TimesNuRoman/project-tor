/**
 * GitHub владельца для настроек и агента.
 *
 * Если рядом есть личный сервер Project Tor — токен хранится на нём (github.json),
 * а запросы идут через его прокси /api/github/*, поэтому GitHub доступен с любого
 * устройства владельца и не упирается в CORS. Если сервера нет (сайт-версия),
 * токен хранится только в этом браузере (localStorage) и запросы идут прямо
 * на api.github.com.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export type GhSource = 'server' | 'env' | 'gh' | 'local';

export interface GhStatus {
  ok?: boolean;
  configured: boolean;
  source?: GhSource;
  login?: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  scopes?: string[];
  savedToken?: boolean;
  deviceFlow?: boolean;
  oauthClientId?: string;
  oauthSecretSet?: boolean;
  oauthCallback?: string;
  invalid?: boolean;
  error?: string;
  publicRepos?: number;
  /** Статус получен из браузера (без личного сервера). */
  local?: boolean;
}

export interface GhResp {
  ok: boolean;
  status: number;
  data: unknown;
  error?: string;
  needSetup?: boolean;
  scopes?: string[];
}

const LS = 'panel.github.v1';

interface LocalCfg {
  token: string;
  login?: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  scopes?: string[];
  publicRepos?: number;
}

function localGet(): LocalCfg | null {
  try {
    const raw = localStorage.getItem(LS);
    if (!raw) return null;
    const c = JSON.parse(raw) as LocalCfg;
    return c && typeof c.token === 'string' && c.token ? c : null;
  } catch {
    return null;
  }
}

function localSet(c: LocalCfg | null): void {
  try {
    if (c) localStorage.setItem(LS, JSON.stringify(c));
    else localStorage.removeItem(LS);
  } catch {
    /* хранилище недоступно */
  }
}

let cache: { at: number; st: GhStatus } | null = null;
let loginCache: { at: number; login: string } | null = null;

/**
 * Вызов личного сервера. Возвращает null, если сервера нет (статический сайт
 * отвечает html) — тогда работаем в браузерном режиме. Ошибки с текстом
 * (например, неверный токен) пробрасывает наружу.
 */
async function srv(path: string, init: RequestInit = {}, timeoutMs = 9000): Promise<Record<string, unknown> | null> {
  let token = '';
  try {
    token = getToken() || (await hostToken()) || '';
  } catch {
    token = '';
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const send = (tk: string) =>
      fetch(getServerUrl() + path, {
        ...init,
        signal: ctrl.signal,
        headers: {
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(tk ? { authorization: 'Bearer ' + tk } : {}),
          ...(init.headers ?? {})
        }
      });
    let res: Response;
    try {
      res = await send(token);
    } catch {
      return null;
    }
    if (res.status === 401 && token) {
      clearHostToken();
      try {
        const fresh = await hostToken(true);
        if (fresh) res = await send(fresh);
      } catch {
        /* нет свежего токена */
      }
    }
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      return null;
    }
    if (!res.ok) {
      const err = data && typeof data === 'object' ? String((data as Record<string, unknown>).error ?? '') : '';
      throw new Error(err || 'Сервер ответил ' + res.status);
    }
    return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- прямой доступ к GitHub (без сервера) ---------------- */

async function direct(
  token: string,
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}
): Promise<GhResp> {
  const method = String(opts.method ?? 'GET').toUpperCase();
  let url = 'https://api.github.com' + (path.startsWith('/') ? path : '/' + path);
  const qs = new URLSearchParams();
  if (opts.query) {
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
    let error = '';
    if (!res.ok) {
      const msg = data && typeof data === 'object' ? String((data as Record<string, unknown>).message ?? '') : '';
      if (res.status === 401) error = 'GitHub отклонил токен (401): ' + (msg || 'Bad credentials');
      else error = 'GitHub: ' + (msg || 'код ' + res.status);
    }
    return { ok: res.ok, status: res.status, data, ...(error ? { error } : {}), ...(scopes ? { scopes } : {}) };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: 'GitHub не отвечает: ' + String((e as Error)?.message || e).slice(0, 160) };
  }
}

/* ---------------- статус аккаунта ---------------- */

export async function ghStatus(refresh = false): Promise<GhStatus> {
  if (!refresh && cache && Date.now() - cache.at < 25000) return cache.st;
  let st: GhStatus;
  let srvRes: Record<string, unknown> | null = null;
  try {
    srvRes = await srv(refresh ? '/api/github/refresh' : '/api/github/status', refresh ? { method: 'POST', body: '{}' } : { method: 'GET' });
  } catch (e) {
    // Сервер ответил ошибкой (например, 403 из-за Origin) — покажем как есть.
    st = { configured: false, ok: false, error: String((e as Error)?.message || e), deviceFlow: false, local: false };
    cache = { at: Date.now(), st };
    return st;
  }
  if (srvRes && 'configured' in srvRes) {
    st = { ...(srvRes as unknown as GhStatus), local: false };
  } else {
    const cfg = localGet();
    if (!cfg) {
      st = { configured: false, local: true, deviceFlow: false };
    } else {
      const u = await direct(cfg.token, '/user');
      const d = u.ok && u.data && typeof u.data === 'object' ? (u.data as Record<string, unknown>) : null;
      if (d && d.login) {
        const merged: LocalCfg = {
          token: cfg.token,
          login: String(d.login),
          name: String(d.name ?? ''),
          avatarUrl: String(d.avatar_url ?? ''),
          htmlUrl: String(d.html_url ?? ''),
          scopes: u.scopes ?? cfg.scopes ?? [],
          publicRepos: Number(d.public_repos) || 0
        };
        localSet(merged);
        st = {
          ok: true,
          configured: true,
          local: true,
          source: 'local',
          login: merged.login,
          name: merged.name,
          avatarUrl: merged.avatarUrl,
          htmlUrl: merged.htmlUrl,
          scopes: merged.scopes,
          publicRepos: merged.publicRepos,
          savedToken: true,
          deviceFlow: false
        };
      } else {
        st = {
          ok: true,
          configured: false,
          local: true,
          invalid: true,
          source: 'local',
          login: cfg.login,
          error: u.error || 'Токен не принят GitHub',
          deviceFlow: false
        };
      }
    }
  }
  cache = { at: Date.now(), st };
  return st;
}

/** Подключить GitHubb по токену: проверяем его через /user и сохраняем. */
export async function ghConnect(tokenRaw: string): Promise<GhStatus> {
  const token = String(tokenRaw ?? '')
    .trim()
    .replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9_]{20,}$/.test(token)) {
    throw new Error('Не похоже на токен GitHub: нужна длинная строка из букв, цифр и подчёркиваний (ghp_… или github_pat_…)');
  }
  cache = null;
  loginCache = null;
  let srvRes: Record<string, unknown> | null = null;
  let srvErr: Error | null = null;
  try {
    srvRes = await srv('/api/github/token', { method: 'POST', body: JSON.stringify({ token }) });
  } catch (e) {
    srvErr = e as Error;
  }
  if (srvErr) throw srvErr;
  if (srvRes && 'configured' in srvRes) return ghStatus(true);
  // Браузерный режим.
  const u = await direct(token, '/user');
  const d = u.ok && u.data && typeof u.data === 'object' ? (u.data as Record<string, unknown>) : null;
  if (!d || !d.login) {
    throw new Error(u.status === 401 ? u.error || 'GitHub отклонил токен' : u.error || 'Не удалось проверить токен');
  }
  localSet({
    token,
    login: String(d.login),
    name: String(d.name ?? ''),
    avatarUrl: String(d.avatar_url ?? ''),
    htmlUrl: String(d.html_url ?? ''),
    scopes: u.scopes ?? [],
    publicRepos: Number(d.public_repos) || 0
  });
  cache = null;
  return ghStatus(true);
}

/** Отключить GitHub: убрать сохранённый токен (на сервере и в браузере). */
export async function ghDisconnect(): Promise<GhStatus> {
  cache = null;
  loginCache = null;
  try {
    await srv('/api/github/token', { method: 'DELETE' });
  } catch {
    /* не критично */
  }
  localSet(null);
  return ghStatus(true);
}


export async function ghOauthStart(
  clientId: string,
  clientSecret: string
): Promise<{ ok: boolean; url?: string; redirectUri?: string; error?: string }> {
  let r: Record<string, unknown> | null = null;
  try {
    r = await srv('/api/github/oauth/start', { method: 'POST', body: JSON.stringify({ clientId, clientSecret }) }, 30000);
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  if (!r) return { ok: false, error: 'Вход через GitHub доступен только с личным сервером Project Tor' };
  return r as unknown as { ok: boolean; url?: string; redirectUri?: string; error?: string };
}

export async function ghOauthStatus(): Promise<{
  status: 'idle' | 'pending' | 'done' | 'error';
  error?: string;
  login?: string;
  at?: number;
}> {
  try {
    const r = await srv('/api/github/oauth/status');
    if (r && typeof r.status === 'string') {
      return r as unknown as { status: 'idle' | 'pending' | 'done' | 'error'; error?: string; login?: string; at?: number };
    }
  } catch {
    /* сервер недоступен */
  }
  return { status: 'idle' };
}

export async function ghDeviceStart(): Promise<{ ok: boolean; error?: string; id?: string; userCode?: string; verificationUri?: string; interval?: number; expiresIn?: number }> {
  let r: Record<string, unknown> | null = null;
  try {
    r = await srv('/api/github/device/start', { method: 'POST', body: '{}' });
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
  if (!r || !('id' in r)) {
    return { ok: false, error: 'Вход по коду GitHub доступен только с личным сервером Project Tor' };
  }
  return r as { ok: boolean; error?: string; id?: string; userCode?: string; verificationUri?: string; interval?: number; expiresIn?: number };
}

export async function ghDevicePoll(id: string): Promise<{ ok: boolean; pending?: boolean; done?: boolean; error?: string; interval?: number; status?: GhStatus }> {
  cache = null;
  try {
    const r = await srv('/api/github/device/poll', { method: 'POST', body: JSON.stringify({ id }) });
    if (!r) return { ok: false, error: 'Сервер не ответил' };
    if (r.done) {
      cache = null;
      loginCache = null;
      return { ok: true, done: true, status: r as unknown as GhStatus };
    }
    return { ok: r.ok !== false, ...(r.pending ? { pending: true } : {}), ...(r.error ? { error: String(r.error) } : {}), ...(r.interval ? { interval: Number(r.interval) } : {}) };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
}

/** Короткий логин подключённого аккаунта (для «my-repo» → owner/repo). */
export async function ghLogin(): Promise<string> {
  if (loginCache && Date.now() - loginCache.at < 60000) return loginCache.login;
  const st = await ghStatus(false);
  const login = st.configured && st.login ? st.login : '';
  loginCache = { at: Date.now(), login };
  return login;
}

/** Запрос к GitHub API: через личный сервер или напрямую из браузера. */
export async function ghApi(
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}
): Promise<GhResp> {
  const method = String(opts.method ?? 'GET').toUpperCase();
  let srvRes: Record<string, unknown> | null = null;
  try {
    srvRes = await srv('/api/github/api', {
      method: 'POST',
      body: JSON.stringify({ path, method, body: opts.body, query: opts.query })
    });
  } catch (e) {
    // 400 от прокси (некорректный путь/метод) — вернём как ошибку инструменту.
    return { ok: false, status: 400, data: null, error: String((e as Error)?.message || e) };
  }
  if (srvRes && 'status' in srvRes) {
    if (srvRes.needSetup) {
      return { ok: false, status: 0, data: null, needSetup: true, error: String(srvRes.error ?? 'GitHub не подключён') };
    }
    return {
      ok: !!srvRes.ok,
      status: Number(srvRes.status) || 0,
      data: srvRes.data,
      ...(srvRes.error ? { error: String(srvRes.error) } : {}),
      ...(Array.isArray(srvRes.scopes) ? { scopes: srvRes.scopes as string[] } : {})
    };
  }
  const cfg = localGet();
  if (!cfg?.token) return { ok: false, status: 0, data: null, needSetup: true, error: 'GitHub не подключён' };
  return direct(cfg.token, path, { method, body: opts.body, query: opts.query });
}

/** Понятное сообщение, когда GitHub не подключён. */
export const GH_NEED_SETUP =
  'GitHub не подключён. Пользователю нужно открыть Интеграции → GitHub и подключить аккаунт: вставить токен (ссылка на создание покажется там же) или войти через GitHub CLI.';
