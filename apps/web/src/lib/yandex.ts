/**
 * Яндекс для Project Tor: статус, вход через OAuth и действия агента
 * (Почта, Диск, Поиск, Вебмастер, Метрика). Доступы хранит только личный сервер.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface YandexStatus {
  ok: boolean;
  configured?: boolean;
  connected?: boolean;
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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: Яндекс настраивается только на нём');
  return r;
}
const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function yandexStatus(): Promise<YandexStatus> {
  return (await needSrv('/api/yandex/status')) as unknown as YandexStatus;
}

export async function yandexOauthStart(clientId: string, clientSecret: string): Promise<{ ok: boolean; url?: string; error?: string; redirectUri?: string }> {
  const r = await srv('/api/yandex/oauth/start', jsonInit('POST', { clientId, clientSecret }), 30000);
  if (!r) return { ok: false, error: 'Яндекс-вход доступен только с личным сервером Project Tor' };
  return r as unknown as { ok: boolean; url?: string; error?: string; redirectUri?: string };
}

export async function yandexOauthStatus(): Promise<{ status: string; error?: string; email?: string }> {
  const r = await srv('/api/yandex/oauth/status');
  if (r && typeof r.status === 'string') return r as unknown as { status: string; error?: string; email?: string };
  return { status: 'idle' };
}

export async function yandexConfig(body: {
  clientId?: string;
  clientSecret?: string;
  searchApiKey?: string;
  searchFolderId?: string;
  mailPassword?: string;
}): Promise<YandexStatus> {
  return (await needSrv('/api/yandex/config', jsonInit('POST', body))) as unknown as YandexStatus;
}

export async function yandexDisconnect(): Promise<YandexStatus> {
  return (await needSrv('/api/yandex/disconnect', jsonInit('POST', {}))) as unknown as YandexStatus;
}

export const YANDEX_NEED_SETUP =
  'Яндекс не подключён. Пользователю нужно открыть Интеграции → Яндекс и войти через Яндекс (OAuth).';

export async function yandexAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await srv('/api/yandex/action', jsonInit('POST', input), 60000);
  if (!r) return { ok: false, needSetup: true, error: 'Личный сервер Project Tor не отвечает' };
  return r;
}
