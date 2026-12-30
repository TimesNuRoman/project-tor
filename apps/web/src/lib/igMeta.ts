/**
 * Instagram владельца (Meta) для настроек и агента: статус подключения,
 * профиль с последними публикациями, публикация поста и продление токена.
 *
 * Своего входа у Instagram нет — берётся уже выданный токен Meta (вход через
 * Facebook на /api/meta/start). Токен живёт в Cloudflare KV и наружу не отдаётся.
 * Запросы к страницам сайта идут через личный сервер Project Tor (/api/ig/*) —
 * браузер не может звать их напрямую из-за CORS.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface IgAccount {
  user_id: string;
  username: string | null;
  name: string | null;
  picture: string | null;
  page?: { id: string; name: string } | null;
  followers?: number | null;
  media_count?: number | null;
  obtained_at?: number | null;
  expires_at?: number | null;
  days_left?: number | null;
  expired?: boolean;
}

export interface IgStatus {
  ok?: boolean;
  configured: boolean;
  accounts: IgAccount[];
  startUrl: string;
  error?: string;
}

export interface IgPost {
  id: string;
  type?: string;
  text: string;
  permalink?: string;
  timestamp?: string;
  likes?: number | null;
  comments?: number | null;
  image?: string | null;
}

export interface IgProfile {
  ok: boolean;
  connected: boolean;
  account?: IgAccount | null;
  profile?: {
    id?: string;
    username?: string;
    name?: string;
    picture?: string;
    biography?: string;
    website?: string;
    followers?: number | null;
    follows?: number | null;
    media_count?: number | null;
  };
  recent: IgPost[];
  error?: string;
}

export interface IgPublishInput {
  caption?: string;
  imageUrl?: string;
  carousel?: string[];
}

export interface IgPublishResult {
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

export const IG_NEED_SETUP =
  'Instagram не подключён. Пользователю нужно открыть Интеграции → Instagram и войти через Facebook: вход идёт на сайте projecttor.sparkfly.org, после него аккаунт появится в списке. Тогда станут доступны профиль с последними публикациями, публикация постов (картинка или карусель по ссылке) и продление доступа.';

export const IG_MAX_CAPTION = 2200;
export const IG_MAX_CAROUSEL = 10;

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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: Instagram настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

function asStatus(r: Record<string, unknown>): IgStatus {
  const accounts = Array.isArray(r.accounts) ? (r.accounts as IgAccount[]) : [];
  return {
    ok: r.ok !== false,
    configured: accounts.length > 0,
    accounts,
    startUrl: String(r.startUrl ?? 'https://projecttor.sparkfly.org/api/meta/start'),
    ...(r.error ? { error: String(r.error) } : {})
  };
}

export async function igStatus(): Promise<IgStatus> {
  return asStatus(await needSrv('/api/ig/status', { method: 'GET' }, 20000));
}

export async function igProfile(): Promise<IgProfile> {
  const r = await needSrv('/api/ig/profile', { method: 'GET' }, 30000);
  return r as unknown as IgProfile;
}

export async function igPublish(input: IgPublishInput): Promise<IgPublishResult> {
  try {
    const r = await needSrv('/api/ig/publish', jsonInit('POST', input), 90000);
    return r as unknown as IgPublishResult;
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось опубликовать пост' };
  }
}

export async function igRefresh(): Promise<{ ok: boolean; error?: string; accounts?: IgAccount[]; days?: number | null }> {
  try {
    const r = await needSrv('/api/ig/refresh', jsonInit('POST', {}), 50000);
    return r as unknown as { ok: boolean; error?: string; accounts?: IgAccount[]; days?: number | null };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось продлить токен' };
  }
}

export async function igDisconnect(): Promise<{ ok: boolean; error?: string; note?: string; accounts?: IgAccount[] }> {
  try {
    const r = await needSrv('/api/ig/disconnect', jsonInit('POST', {}), 30000);
    return r as unknown as { ok: boolean; error?: string; note?: string; accounts?: IgAccount[] };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось отключить Instagram' };
  }
}

/** Короткая подпись аккаунта: @username, иначе имя, иначе id. */
export function igAccountLabel(a?: IgAccount | null): string {
  if (!a) return 'аккаунт Instagram';
  if (a.username) return '@' + a.username;
  if (a.name) return a.name;
  return a.user_id;
}

/** Сколько дней осталось у токена — «осталось 59 дн.», «истёк». */
export function igTokenLeft(a?: IgAccount | null): string {
  if (!a) return '';
  if (a.expired) return 'токен истёк — войди заново';
  if (a.days_left === null || a.days_left === undefined) return '';
  return 'токен ещё ~' + Math.max(0, Math.round(Number(a.days_left))) + ' дн.';
}
