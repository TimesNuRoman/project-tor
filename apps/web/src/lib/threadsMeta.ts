/**
 * Threads владельца (Meta) для настроек и агента: статус подключённых аккаунтов,
 * профиль с последними публикациями, публикация поста, продление токена.
 *
 * Вход в Threads идёт на сайте projecttor.sparkfly.org (страница /api/threads/start),
 * токен живёт в Cloudflare KV и наружу не отдаётся. Запросы к этим страницам идут
 * через личный сервер Project Tor (/api/threads/*) — браузер не может звать их
 * напрямую из-за CORS.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface ThreadsAccount {
  user_id: string;
  username: string | null;
  name: string | null;
  picture: string | null;
  scopes?: string[] | null;
  obtained_at?: number | null;
  expires_at?: number | null;
  days_left?: number | null;
  expired?: boolean;
}

export interface ThreadsStatus {
  ok?: boolean;
  configured: boolean;
  accounts: ThreadsAccount[];
  startUrl: string;
  error?: string;
}

export interface ThreadsPost {
  id: string;
  type?: string;
  text: string;
  permalink?: string;
  timestamp?: string;
  likes?: number | null;
  replies?: number | null;
  views?: number | null;
}

export interface ThreadsProfile {
  ok: boolean;
  connected: boolean;
  account?: ThreadsAccount | null;
  profile?: { id?: string; username?: string; name?: string; picture?: string; biography?: string };
  recent: ThreadsPost[];
  error?: string;
}

export interface ThreadsPublishInput {
  text?: string;
  user?: string;
  imageUrl?: string;
  videoUrl?: string;
  replyTo?: string;
}

export interface ThreadsPublishResult {
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

export const THREADS_NEED_SETUP =
  'Threads не подключён. Пользователю нужно открыть Интеграции → Threads и войти через Threads: страница входа откроется в браузере, после неё аккаунт появится в списке. Тогда на странице Threads станут доступны профиль с последними публикациями, публикация постов (текст, картинка или видео по ссылке), продление токена и отключение аккаунта.';

export const THREADS_MAX_TEXT = 500;

async function srv(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Record<string, unknown> | null> {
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

async function needSrv(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Record<string, unknown>> {
  const r = await srv(path, init, timeoutMs);
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: Threads настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

function asStatus(r: Record<string, unknown>): ThreadsStatus {
  const accounts = Array.isArray(r.accounts) ? (r.accounts as ThreadsAccount[]) : [];
  return {
    ok: r.ok !== false,
    configured: accounts.length > 0,
    accounts,
    startUrl: String(r.startUrl ?? 'https://projecttor.sparkfly.org/api/threads/start'),
    ...(r.error ? { error: String(r.error) } : {})
  };
}

export async function threadsStatus(): Promise<ThreadsStatus> {
  return asStatus(await needSrv('/api/threads/status', { method: 'GET' }, 20000));
}

export async function threadsProfile(user?: string): Promise<ThreadsProfile> {
  const q = user ? '?user=' + encodeURIComponent(user) : '';
  const r = await needSrv('/api/threads/profile' + q, { method: 'GET' }, 30000);
  return r as unknown as ThreadsProfile;
}

export async function threadsPublish(input: ThreadsPublishInput): Promise<ThreadsPublishResult> {
  try {
    const r = await needSrv('/api/threads/publish', jsonInit('POST', input), 70000);
    return r as unknown as ThreadsPublishResult;
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось опубликовать пост' };
  }
}

export async function threadsRefresh(user?: string): Promise<{ ok: boolean; error?: string; accounts?: ThreadsAccount[] }> {
  try {
    const r = await needSrv('/api/threads/refresh', jsonInit('POST', user ? { user } : {}), 50000);
    return r as unknown as { ok: boolean; error?: string; accounts?: ThreadsAccount[] };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось продлить токен' };
  }
}

export async function threadsDisconnect(user?: string): Promise<{ ok: boolean; error?: string; accounts?: ThreadsAccount[] }> {
  try {
    const r = await needSrv('/api/threads/disconnect', jsonInit('POST', user ? { user } : {}), 30000);
    return r as unknown as { ok: boolean; error?: string; accounts?: ThreadsAccount[] };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось отключить аккаунт' };
  }
}

/** Короткая подпись аккаунта: @username, иначе имя, иначе id. */
export function threadsAccountLabel(a?: ThreadsAccount | null): string {
  if (!a) return 'аккаунт Threads';
  if (a.username) return '@' + a.username;
  if (a.name) return a.name;
  return a.user_id;
}

/** Сколько дней осталось у токена — «осталось 59 дн.», «истёк». */
export function threadsTokenLeft(a?: ThreadsAccount | null): string {
  if (!a) return '';
  if (a.expired) return 'токен истёк — войди заново';
  if (a.days_left === null || a.days_left === undefined) return '';
  return 'токен ещё ~' + Math.max(0, Math.round(Number(a.days_left))) + ' дн.';
}
