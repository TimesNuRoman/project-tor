/**
 * Песочница агента: изолированная рабочая папка на личном сервере Project Tor
 * (data/sandbox). Агент и вкладка «Песочница» в настройках работают через
 * /api/sandbox/*: файлы и команды только внутри папки, окружение без секретов.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface SandboxLimits {
  files: number;
  bytes: number;
  fileBytes: number;
  timeoutMs: number;
}

export interface SandboxContainer {
  name: string;
  image: string;
  exists: boolean;
  running: boolean;
  imageReady: boolean;
  ready: boolean;
  network: string;
  memory: string;
  cpus: string;
  pids: string;
  workdir: string;
}

export interface SandboxRuntime {
  available: boolean;
  kind: string | null;
  version: string;
  reason: string;
}

export interface SandboxStatus {
  ok?: boolean;
  name?: string;
  path?: string;
  mode?: 'container' | 'folder';
  files?: number;
  dirs?: number;
  bytes?: number;
  limits?: SandboxLimits;
  runtimes?: { node?: string | null; python?: string | null };
  runtime?: SandboxRuntime;
  container?: SandboxContainer | null;
  error?: string;
}

export interface SandboxEntry {
  name: string;
  kind: 'file' | 'dir';
  size: number;
  mtime: number;
}

export const SANDBOX_OFFLINE =
  'Песочница работает на личном сервере Project Tor: сервер не отвечает (он должен быть запущен на компьютере или включён в приложении).';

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
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: песочница работает только на нём');
  return r;
}

export async function sandboxStatus(): Promise<SandboxStatus> {
  return (await needSrv('/api/sandbox/status')) as unknown as SandboxStatus;
}

export async function sandboxRun(action: string, params: Record<string, unknown> = {}, timeoutMs = 60000): Promise<Record<string, unknown>> {
  return await needSrv('/api/sandbox/run', { method: 'POST', body: JSON.stringify({ ...params, action }) }, timeoutMs);
}

export async function sandboxExec(cmd: string, timeoutMs?: number): Promise<Record<string, unknown>> {
  const t = Math.min(120000, Math.max(1000, Number(timeoutMs) || 30000));
  // Первая команда может собирать образ и запускать контейнер — даём запас на подготовку.
  return await sandboxRun('exec', { cmd, timeoutMs: t }, t + 600000);
}

export async function sandboxReset(): Promise<Record<string, unknown>> {
  return await sandboxRun('reset', {}, 30000);
}
