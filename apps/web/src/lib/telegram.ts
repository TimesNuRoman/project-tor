/**
 * Telegram пользователя (режим аккаунта) для настроек и агента: вход по коду и
 * облачному паролю, статус, действия с чатами. Секреты (сессия, api_hash, код)
 * хранит только личный сервер Project Tor (data/telegram.json, права 0600).
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface TgMe {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface TelegramStatus {
  ok?: boolean;
  configured: boolean;
  hasSession: boolean;
  connected: boolean;
  apiId: string;
  apiHashHint: string;
  phone: string;
  me: TgMe | null;
}

export interface TelegramLoginStart {
  ok: boolean;
  phone?: string;
  viaApp?: boolean;
  error?: string;
}

export interface TelegramLoginDone {
  ok: boolean;
  needPassword?: boolean;
  error?: string;
  status?: TelegramStatus;
}

export const TG_NEED_SETUP =
  'Телеграм не подключён. Пользователю нужно открыть Интеграции → Телеграм и войти в аккаунт: взять api_id и api_hash на my.telegram.org → API development tools, указать номер телефона, ввести код из Telegram и облачный пароль (если он включён). После этого станут доступны чаты, сообщения, поиск и отправка.';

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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: Telegram настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function telegramStatus(): Promise<TelegramStatus> {
  return (await needSrv('/api/telegram/status')) as unknown as TelegramStatus;
}

export async function telegramSaveConfig(patch: Record<string, unknown>): Promise<TelegramStatus> {
  return (await needSrv('/api/telegram/config', jsonInit('POST', patch))) as unknown as TelegramStatus;
}

export async function telegramLoginStart(apiId: string, apiHash: string, phone: string): Promise<TelegramLoginStart> {
  const r = await needSrv('/api/telegram/login/start', jsonInit('POST', { apiId, apiHash, phone }), 45000);
  return r as unknown as TelegramLoginStart;
}

export async function telegramLoginCode(code: string): Promise<TelegramLoginDone> {
  return (await needSrv('/api/telegram/login/code', jsonInit('POST', { code }), 45000)) as unknown as TelegramLoginDone;
}

export async function telegramLoginPassword(password: string): Promise<TelegramLoginDone> {
  return (await needSrv('/api/telegram/login/password', jsonInit('POST', { password }), 45000)) as unknown as TelegramLoginDone;
}

export async function telegramLoginCancel(): Promise<void> {
  try {
    await srv('/api/telegram/login/cancel', jsonInit('POST', {}), 10000);
  } catch {
    /* необязательно */
  }
}

export async function telegramTest(): Promise<{ ok: boolean; summary?: string; error?: string }> {
  const r = await needSrv('/api/telegram/test', jsonInit('POST', {}), 45000);
  return r as unknown as { ok: boolean; summary?: string; error?: string };
}

export async function telegramReset(): Promise<TelegramStatus> {
  return (await needSrv('/api/telegram/reset', jsonInit('POST', {}), 30000)) as unknown as TelegramStatus;
}

export async function telegramRun(action: string, params: Record<string, unknown> = {}, timeoutMs = 60000): Promise<Record<string, unknown>> {
  return await needSrv('/api/telegram/run', jsonInit('POST', { ...params, action }), timeoutMs);
}
