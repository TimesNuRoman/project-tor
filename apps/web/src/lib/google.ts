/**
 * Google для Project Tor: статус, вход через OAuth и действия агента
 * (Gmail, Drive, Google Поиск, Search Console, Analytics, PageSpeed).
 * Доступы хранит только личный сервер (data/google.json, права 0600).
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface GoogleStatus {
  ok: boolean;
  configured?: boolean;
  connected?: boolean;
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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: Google настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function googleStatus(): Promise<GoogleStatus> {
  return (await needSrv('/api/google/status')) as unknown as GoogleStatus;
}

export async function googleOauthStart(clientId: string, clientSecret: string): Promise<{ ok: boolean; url?: string; error?: string; redirectUri?: string }> {
  const r = await srv('/api/google/oauth/start', jsonInit('POST', { clientId, clientSecret }), 30000);
  if (!r) return { ok: false, error: 'Google-вход доступен только с личным сервером Project Tor' };
  return r as unknown as { ok: boolean; url?: string; error?: string; redirectUri?: string };
}

export async function googleOauthStatus(): Promise<{ status: string; error?: string; email?: string }> {
  const r = await srv('/api/google/oauth/status');
  if (r && typeof r.status === 'string') return r as unknown as { status: string; error?: string; email?: string };
  return { status: 'idle' };
}

export async function googleConfig(body: { apiKey?: string; searchCx?: string; clientId?: string; clientSecret?: string }): Promise<GoogleStatus> {
  return (await needSrv('/api/google/config', jsonInit('POST', body))) as unknown as GoogleStatus;
}

export async function googleDisconnect(): Promise<GoogleStatus> {
  return (await needSrv('/api/google/disconnect', jsonInit('POST', {}))) as unknown as GoogleStatus;
}

export const GOOGLE_NEED_SETUP =
  'Google не подключён. Пользователю нужно открыть Интеграции → Google, войти через Google и при необходимости заполнить API-ключ и CX для Google Поиска.';

export async function googleAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await srv('/api/google/action', jsonInit('POST', input), 60000);
  if (!r) return { ok: false, needSetup: true, error: 'Личный сервер Project Tor не отвечает' };
  return r;
}
