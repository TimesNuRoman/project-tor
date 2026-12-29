/**
 * Клиент рабочей среды проекта: файлы на диске, терминал, тесты, git, секреты,
 * долгие процессы. Всё ходит на локальный сервер Project Tor (serverUrl + token).
 * Если сервера нет — на экране остаётся клиентская часть (проект, сборка,
 * история, консоль), а серверные вкладки честно говорят, что нужен компьютер.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface WsTreeEntry {
  path: string;
  dir: boolean;
  size: number;
}

export interface WsExecOut {
  ok: boolean;
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
  /** Папка, в которой выполнилась команда. */
  cwd?: string;
  issues?: { path: string; line?: number; col?: number; level: string; message: string }[];
}

export interface WsTestOut extends WsExecOut {
  cmd: string;
  source: string;
  cases: { ok: boolean; name: string }[];
  passed: number;
  failed: number;
}

export interface WsGitStatus {
  ok?: boolean;
  initialized: boolean;
  branch: string;
  files: { path: string; status: string }[];
  hash?: string;
  list?: string[];
  current?: string;
  commits?: { hash: string; author: string; when: string; subject: string }[];
}

export interface WsProcInfo {
  id: string;
  cmd: string;
  status: string;
  exitCode: number | null;
  startedAt: number;
  lines: number;
}

async function send(path: string, init: RequestInit, token: string): Promise<Response> {
  return fetch(getServerUrl() + path, {
    ...init,
    headers: {
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(init.headers ?? {})
    }
  });
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Свой вход в аккаунт важнее; без него — владелец этого компьютера (host-режим десктопа).
  const own = getToken();
  let token = own || (await hostToken()) || '';
  let res = await send(path, init, token);
  if (res.status === 401 && !own) {
    // Токен владельца мог устареть (сервер перезапустился с другим секретом) — берём свежий.
    clearHostToken();
    const fresh = await hostToken(true);
    if (fresh) {
      token = fresh;
      res = await send(path, init, token);
    }
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* не JSON */
  }
  if (!res.ok) {
    const err = (data && (data as { error?: string }).error) || 'Сервер ответил ' + res.status;
    throw new Error(String(err));
  }
  return data as T;
}

/** Быстрая проверка: сервер Project Tor жив и отвечает (а не статический хостинг). */
export async function wsHealth(timeoutMs = 2500): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(getServerUrl() + '/api/health', { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return false;
    // Статический сайт отвечает index.html с кодом 200 на любой /api/* — это не сервер.
    try {
      const data = (await res.json()) as { ok?: boolean };
      return !!data?.ok;
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

/** Базовые операции над файлами на сервере. */
export function wsServerTree(pid: string): Promise<{ ok: boolean; entries: WsTreeEntry[]; dir?: string }> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/tree');
}

export function wsServerFs(pid: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/fs', { method: 'POST', body: JSON.stringify(body) });
}

export function wsServerExec(pid: string, cmd: string, timeoutMs?: number): Promise<WsExecOut> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/exec', {
    method: 'POST',
    body: JSON.stringify({ cmd, ...(timeoutMs ? { timeoutMs } : {}) })
  });
}

export function wsServerTest(pid: string, script?: string): Promise<WsTestOut> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/test', {
    method: 'POST',
    body: JSON.stringify(script ? { script } : {})
  });
}

export function wsServerSecrets(pid: string): Promise<{ ok: boolean; names: string[] }> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/secrets');
}

export function wsServerSecretSet(pid: string, name: string, value: string): Promise<{ ok: boolean; names: string[] }> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/secrets', { method: 'POST', body: JSON.stringify({ name, value }) });
}

export function wsServerSecretDel(pid: string, name: string): Promise<{ ok: boolean; names: string[] }> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/secrets?name=' + encodeURIComponent(name), { method: 'DELETE' });
}

export function wsServerProc(
  pid: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; id?: string; procs?: WsProcInfo[]; status?: string; exitCode?: number | null; lines?: string[]; cmd?: string; error?: string }> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/proc', { method: 'POST', body: JSON.stringify(body) });
}

export function wsServerGit(pid: string, body: Record<string, unknown>): Promise<WsGitStatus> {
  return call('/api/workspace/' + encodeURIComponent(pid) + '/git', { method: 'POST', body: JSON.stringify(body) });
}

/* ---- Компьютер владельца: экран, мышь, клавиатура, программы, терминал ---- */

export function computerStatus(): Promise<Record<string, unknown>> {
  return call('/api/computer/status');
}

export function computerAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return call('/api/computer/action', { method: 'POST', body: JSON.stringify(body) });
}

/* ---- Реплеи компьютера: сохранённые сценарии типовых задач ---- */

export function replaysList(): Promise<Record<string, unknown>> {
  return call('/api/replays');
}

export function replayGet(id: string): Promise<Record<string, unknown>> {
  return call('/api/replays/' + encodeURIComponent(id));
}

export function replaySave(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return call('/api/replays', { method: 'POST', body: JSON.stringify(body) });
}

export function replayDelete(id: string): Promise<Record<string, unknown>> {
  return call('/api/replays/' + encodeURIComponent(id), { method: 'DELETE' });
}

export function replayRun(id: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return call('/api/replays/' + encodeURIComponent(id) + '/run', { method: 'POST', body: JSON.stringify(body) });
}
