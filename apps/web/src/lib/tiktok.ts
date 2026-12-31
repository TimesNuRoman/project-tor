/**
 * TikTok для Project Tor: статус, вход через OAuth и действия агента.
 * Доступы хранит только личный сервер (data/tiktok.json, права 0600).
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface TikTokStatus {
  ok: boolean;
  configured?: boolean;
  connected?: boolean;
  name?: string;
  picture?: string;
  username?: string;
  openId?: string;
  clientId?: string;
  clientSecretSet?: boolean;
  oauthCallback?: string;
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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: TikTok настраивается только на нём');
  return r;
}
const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function tiktokStatus(): Promise<TikTokStatus> {
  return (await needSrv('/api/tiktok/status')) as unknown as TikTokStatus;
}

export async function tiktokOauthStart(): Promise<{ ok: boolean; url?: string; error?: string; redirectUri?: string }> {
  const r = await srv('/api/tiktok/oauth/start', jsonInit('POST', {}), 30000);
  if (!r) return { ok: false, error: 'TikTok-вход доступен только с личным сервером Project Tor' };
  return r as unknown as { ok: boolean; url?: string; error?: string; redirectUri?: string };
}

export async function tiktokOauthStatus(): Promise<{ status: string; error?: string; name?: string }> {
  const r = await srv('/api/tiktok/oauth/status');
  if (r && typeof r.status === 'string') return r as unknown as { status: string; error?: string; name?: string };
  return { status: 'idle' };
}

export async function tiktokDisconnect(): Promise<TikTokStatus> {
  return (await needSrv('/api/tiktok/disconnect', jsonInit('POST', {}))) as unknown as TikTokStatus;
}

export const TIKTOK_NEED_SETUP =
  'TikTok не подключён. Пользователю нужно открыть Интеграции → TikTok и войти через TikTok (OAuth).';

export async function tiktokAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await srv('/api/tiktok/action', jsonInit('POST', input), 60000);
  if (!r) return { ok: false, needSetup: true, error: 'Личный сервер Project Tor не отвечает' };
  return r;
}
