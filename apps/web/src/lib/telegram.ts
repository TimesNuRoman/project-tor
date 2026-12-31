/**
 * Telegram пользователя (режим аккаунта) для настроек и агента: вход по коду и
 * облачному паролю, статус, действия с чатами. Аккаунтов может быть несколько.
 * Секреты (сессия, api_hash, код) хранит только личный сервер Project Tor
 * (data/telegram.json, права 0600).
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

export interface TgAccountView {
  id: string;
  label: string;
  isDefault: boolean;
  configured: boolean;
  hasSession: boolean;
  connected: boolean;
  apiId: string;
  apiHashHint: string;
  phone: string;
  me: TgMe | null;
  connectedAt?: number;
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
  defaultId?: string;
  accounts?: TgAccountView[];
  /** Уведомления о входящих сообщениях. */
  notify?: boolean;
  /** Агент сам отвечает на личные входящие. */
  autoReply?: boolean;
  /** Вход возможен без своих api_id/api_hash — приложение Project Tor уже встроено. */
  builtinApp?: boolean;
  builtinApiId?: string;
}

/** Входящее сообщение Telegram, которое приложение забирает для уведомлений. */
export interface TgIncomingEvent {
  seq: number;
  accountId: string;
  accountLabel: string;
  accountUsername?: string;
  chatId: string;
  chatTitle: string;
  chatType: string;
  chatUsername?: string;
  messageId: number;
  from: string;
  text: string;
  media?: string;
  date: number;
  receivedAt: number;
  /** Сообщение от самого владельца (исходящее). */
  out?: boolean;
  /** Чат «Избранное» (владелец пишет себе). */
  self?: boolean;
  /** В группе упомянут владелец. */
  mentionsMe?: boolean;
  /** В группе ответили на сообщение владельца. */
  replyToMe?: boolean;
  /** Текст — расшифровка голосового. */
  transcribed?: boolean;
  /** Сообщение пришло боту, а не аккаунту: id, @username и имя бота. */
  botId?: string;
  botUsername?: string;
  botName?: string;
}

export interface TelegramInboxResponse {
  ok: boolean;
  events: TgIncomingEvent[];
  cursor: number;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
  error?: string;
}

export interface TelegramLoginStart {
  ok: boolean;
  accountId?: string;
  phone?: string;
  viaApp?: boolean;
  error?: string;
}

export interface TelegramLoginDone {
  ok: boolean;
  accountId?: string;
  needPassword?: boolean;
  error?: string;
  status?: TelegramStatus;
}

export const TG_NEED_SETUP =
  'Телеграм не подключён. Пользователю нужно открыть Интеграции → Телеграм и войти в аккаунт: указать номер телефона и ввести код из Telegram (облачный пароль, если он включён). api_id и api_hash уже встроены в приложение Project Tor — свои вводить не нужно. После этого станут доступны чаты, сообщения, поиск и отправка.';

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

export async function telegramLoginStart(
  apiId: string,
  apiHash: string,
  phone: string,
  label?: string,
  account?: string
): Promise<TelegramLoginStart> {
  const body: Record<string, unknown> = { apiId, apiHash, phone };
  if (label) body.label = label;
  if (account) body.account = account;
  const r = await needSrv('/api/telegram/login/start', jsonInit('POST', body), 45000);
  return r as unknown as TelegramLoginStart;
}

export async function telegramLoginCode(code: string, account?: string): Promise<TelegramLoginDone> {
  const body: Record<string, unknown> = { code };
  if (account) body.account = account;
  return (await needSrv('/api/telegram/login/code', jsonInit('POST', body), 45000)) as unknown as TelegramLoginDone;
}

export async function telegramLoginPassword(password: string, account?: string): Promise<TelegramLoginDone> {
  const body: Record<string, unknown> = { password };
  if (account) body.account = account;
  return (await needSrv('/api/telegram/login/password', jsonInit('POST', body), 45000)) as unknown as TelegramLoginDone;
}


export interface TelegramQrState {
  state: 'idle' | 'starting' | 'waiting' | 'password' | 'error' | 'done';
  url?: string;
  expiresAt?: number;
  hint?: string;
  error?: string;
  accountId?: string;
  status?: TelegramStatus;
}

/** Вход в Telegram по QR-коду (сканирование в приложении): без SMS-кода. */
export async function telegramLoginQrStart(
  apiId: string,
  apiHash: string,
  label?: string
): Promise<TelegramQrState & { ok?: boolean; error?: string }> {
  const body: Record<string, unknown> = {};
  if (apiId.trim()) body.apiId = apiId.trim();
  if (apiHash.trim()) body.apiHash = apiHash.trim();
  if (label?.trim()) body.label = label.trim();
  const r = await needSrv('/api/telegram/login/qr/start', jsonInit('POST', body), 45000);
  return r as unknown as TelegramQrState & { ok?: boolean; error?: string };
}

export async function telegramLoginQrStatus(): Promise<TelegramQrState> {
  return (await needSrv('/api/telegram/login/qr/status')) as unknown as TelegramQrState;
}

export async function telegramLoginQrPassword(password: string): Promise<TelegramQrState & { ok?: boolean; error?: string }> {
  return (await needSrv('/api/telegram/login/qr/password', jsonInit('POST', { password }), 30000)) as unknown as TelegramQrState & {
    ok?: boolean;
    error?: string;
  };
}

export async function telegramLoginQrCancel(): Promise<void> {
  try {
    await srv('/api/telegram/login/qr/cancel', jsonInit('POST', {}), 10000);
  } catch {
    /* необязательно */
  }
}

export async function telegramLoginCancel(account?: string): Promise<void> {
  try {
    await srv('/api/telegram/login/cancel', jsonInit('POST', account ? { account } : {}), 10000);
  } catch {
    /* необязательно */
  }
}

export async function telegramTest(account?: string): Promise<{ ok: boolean; summary?: string; error?: string }> {
  const r = await needSrv('/api/telegram/test', jsonInit('POST', account ? { account } : {}), 45000);
  return r as unknown as { ok: boolean; summary?: string; error?: string };
}

/** Ответ-статус сервера: ok: false — это ошибка, а не пустой список аккаунтов. */
function statusOrThrow(r: Record<string, unknown>, fallback: string): TelegramStatus {
  if (r && r.ok === false) throw new Error(String(r.error || fallback));
  return r as unknown as TelegramStatus;
}

/** Выйти из аккаунта (account) или из всех сразу (без account). */
export async function telegramReset(account?: string): Promise<TelegramStatus> {
  const r = await needSrv('/api/telegram/reset', jsonInit('POST', account ? { account } : {}), 30000);
  return statusOrThrow(r, 'Не удалось выйти из аккаунта');
}

/** Сделать аккаунт основным — с ним агент работает по умолчанию. */
export async function telegramSetDefault(account: string): Promise<TelegramStatus> {
  const r = await needSrv('/api/telegram/default', jsonInit('POST', { account }), 15000);
  return statusOrThrow(r, 'Не удалось выбрать основной аккаунт');
}

/** Переименовать аккаунт (подпись, по ней же агент его находит). */
export async function telegramRename(account: string, label: string): Promise<TelegramStatus> {
  const r = await needSrv('/api/telegram/rename', jsonInit('POST', { account, label }), 15000);
  return statusOrThrow(r, 'Не удалось переименовать аккаунт');
}

export async function telegramRun(action: string, params: Record<string, unknown> = {}, timeoutMs = 60000): Promise<Record<string, unknown>> {
  return await needSrv('/api/telegram/run', jsonInit('POST', { ...params, action }), timeoutMs);
}

/** Включить/выключить уведомления о входящих и автоответ агента. */
export async function telegramSetWatch(patch: { notify?: boolean; autoReply?: boolean }): Promise<TelegramStatus> {
  const r = await needSrv('/api/telegram/settings', jsonInit('POST', patch), 15000);
  return statusOrThrow(r, 'Не удалось сохранить настройки Telegram');
}

/**
 * Застолбить входящее сообщение за этим окном (чтобы два открытых окна не ответили
 * на него дважды). true — можно отвечать, false — уже занято другим окном.
 */
export async function telegramClaim(account: string, chatId: string, messageId: number): Promise<boolean> {
  try {
    const r = await needSrv('/api/telegram/claim', jsonInit('POST', { account, chatId, messageId }), 10000);
    return !!r && r.ok !== false && r.claimed === true;
  } catch {
    return false;
  }
}

/**
 * Long-poll входящих сообщений: after — курсор (номер последнего обработанного),
 * wait — сколько сервер держит запрос в ожидании нового сообщения.
 */
export async function telegramInbox(after: number | null, waitMs = 20000): Promise<TelegramInboxResponse> {
  const q = new URLSearchParams();
  if (after !== null && Number.isFinite(after)) q.set('after', String(after));
  if (waitMs > 0) q.set('wait', String(waitMs));
  const r = await srv('/api/telegram/inbox' + (q.toString() ? '?' + q.toString() : ''), {}, waitMs + 15000);
  if (!r) throw new Error('Сервер Project Tor не отвечает');
  if (r.ok === false) throw new Error(String(r.error || 'Не удалось получить входящие Telegram'));
  return r as unknown as TelegramInboxResponse;
}
