/**
 * Доступ с телефона к личному серверу Project Tor на компьютере.
 *
 * На компьютере (окно десктоп-приложения) сервер — свой sidecar по localhost.
 * Телефон открывает страницу прямо с этого сервера (домашняя сеть или туннель)
 * и меняет одноразовый код на токен владельца.
 */
import { getServerUrl, setServerUrl, setToken } from './api';

export interface HostInternet {
  state: 'off' | 'checking' | 'on' | 'error';
  url?: string;
  externalIp?: string;
  mapped?: boolean;
  error?: string;
  kind?: 'upnp' | 'ssh' | 'quick';
}

export interface HostSshConfig {
  enabled: boolean;
  host: string;
  port: number;
  user: string;
  remotePort: number;
  publicUrl?: string;
  hasPassword: boolean;
  hasKey: boolean;
}

export interface HostSshStatus {
  state: 'off' | 'starting' | 'on' | 'error';
  url?: string;
  error?: string;
  mode?: 'own' | 'quick';
}

export interface HostSshInput {
  enabled?: boolean;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  key?: string;
  remotePort?: number;
  publicUrl?: string;
}

/** Настройки SSH-туннеля на свой сервер (только с компьютера). */
export async function getHostSsh(): Promise<{ config: HostSshConfig; status: HostSshStatus }> {
  return hostReq<{ config: HostSshConfig; status: HostSshStatus }>(hostBase(), '/api/host/ssh');
}

export async function saveHostSsh(input: HostSshInput): Promise<{ config: HostSshConfig; status: HostSshStatus }> {
  return hostReq<{ config: HostSshConfig; status: HostSshStatus }>(hostBase(), '/api/host/ssh', {
    method: 'POST',
    body: JSON.stringify(input)
  });
}

export interface HostState {
  hostMode: boolean;
  remoteAccess: boolean;
  internet?: HostInternet;
  port?: number;
  ssh?: HostSshStatus;
  /** Имя компьютера в сети (для списка устройств аккаунта). */
  hostName?: string;
}

/** Повторить проброс порта на роутере (UPnP) — если роутер поднялся позже. */
export async function retryHostInternet(): Promise<void> {
  try {
    await hostReq(hostBase(), '/api/host/internet', { method: 'POST', body: '{}' });
  } catch {
    /* не получилось — состояние придёт через опрос */
  }
}

export interface PairCode {
  code: string;
  expiresAt: number;
}

async function hostReq<T>(base: string, path: string, init: RequestInit = {}): Promise<T> {
  const hasBody = init.body !== undefined && init.body !== null && init.body !== '';
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: {
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {})
      }
    });
  } catch {
    const err = new Error('Компьютер не отвечает — проверь, что Project Tor запущен и доступ включён') as Error & {
      offline?: boolean;
    };
    err.offline = true;
    throw err;
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('По этому адресу отвечает не сервер Project Tor');
    }
  }
  if (!res.ok) {
    const err = new Error(String(data.message || data.error || 'Ошибка ' + res.status)) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

function hostBase(): string {
  return getServerUrl().replace(/\/$/, '');
}

/** Состояние личного сервера (только на компьютере; иначе null). */
export async function fetchHostState(): Promise<HostState | null> {
  try {
    const st = await hostReq<HostState>(hostBase(), '/api/host/state');
    return st?.hostMode ? st : null;
  } catch {
    return null;
  }
}

/** Токен владельца этого компьютера (только на самом компьютере, loopback). */
export async function fetchHostSession(): Promise<{ token: string; user: { id: string; email: string } }> {
  return hostReq<{ token: string; user: { id: string; email: string } }>(hostBase(), '/api/host/session', {
    method: 'POST',
    body: '{}'
  });
}

/** Включить или выключить доступ с других устройств. */
export async function setHostRemoteAccess(enabled: boolean): Promise<boolean> {
  const res = await hostReq<{ enabled?: boolean }>(hostBase(), '/api/host/access', {
    method: 'POST',
    body: JSON.stringify({ enabled })
  });
  return !!res.enabled;
}

/** Новый одноразовый код подключения (живёт 10 минут). */
export async function fetchPairCode(): Promise<PairCode> {
  return hostReq<PairCode>(hostBase(), '/api/host/pair', { method: 'POST', body: '{}' });
}

/** Ссылка для телефона: открывает приложение с этого сервера и сразу подключает по коду. */
export function pairLink(base: string, code: string): string {
  const clean = base.replace(/\/$/, '');
  return clean + '/#/join?c=' + encodeURIComponent(code);
}

/** Телефон меняет код на токен владельца (запрос идёт на тот же адрес, откуда открыта страница). */
export async function claimPair(
  base: string,
  code: string
): Promise<{ token: string; user: { id: string; email: string } }> {
  return hostReq<{ token: string; user: { id: string; email: string } }>(
    base.replace(/\/$/, ''),
    '/api/host/claim',
    { method: 'POST', body: JSON.stringify({ code }) }
  );
}

/** Запоминаем подключение на телефоне: адрес сервера и токен владельца. */
export function rememberJoin(base: string, token: string): void {
  setServerUrl(base.replace(/\/$/, ''));
  setToken(token);
}
