/**
 * Календарь, список дел и отложенные задания агента на личном сервере
 * (data/planner.json). Клиент используется вкладкой «Календарь и дела» и
 * инструментами агента planner/schedule.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export interface PlanEvent {
  id: string;
  title: string;
  date: string;
  start?: string;
  end?: string;
  note?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface PlanTodo {
  id: string;
  text: string;
  due?: string;
  priority?: 'low' | 'normal' | 'high';
  done: boolean;
  createdAt?: number;
  doneAt?: number;
}

export interface PlanSchedule {
  id: string;
  name: string;
  task: string;
  kind: 'once' | 'daily' | 'every';
  at?: number | null;
  time?: string | null;
  everyMs?: number | null;
  nextRunAt: number;
  enabled: boolean;
  runs: number;
  lastRunAt?: number;
  lastStatus?: string;
  lastResult?: string;
}

export interface PlannerStatusInfo {
  ok?: boolean;
  now?: number;
  today?: string;
  eventsToday?: number;
  todosOpen?: number;
  todosDue?: number;
  schedules?: number;
  schedulesEnabled?: number;
  events?: PlanEvent[];
  todos?: PlanTodo[];
}

async function srv(path: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Record<string, unknown> | null> {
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

async function needSrv(path: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Record<string, unknown>> {
  const r = await srv(path, init, timeoutMs);
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: календарь и задания хранятся только на нём');
  return r;
}

export async function plannerStatus(): Promise<PlannerStatusInfo> {
  return (await needSrv('/api/planner/status')) as unknown as PlannerStatusInfo;
}

export async function plannerRun(action: string, params: Record<string, unknown> = {}, timeoutMs = 20000): Promise<Record<string, unknown>> {
  return await needSrv('/api/planner/run', { method: 'POST', body: JSON.stringify({ ...params, action }) }, timeoutMs);
}

/** Понятная дата: сегодня / завтра / 29.12.2026. */
export function dayLabel(date: string, today = todayLocal()): string {
  if (!date) return '';
  if (date === today) return 'сегодня';
  if (date === shiftDay(today, 1)) return 'завтра';
  if (date === shiftDay(today, -1)) return 'вчера';
  const [y, m, d] = date.split('-');
  return d + '.' + m + '.' + y;
}

export function todayLocal(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

export function shiftDay(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return todayLocal(dt);
}

export function clockLabel(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  const today = todayLocal();
  const day = todayLocal(d);
  return (day === today ? 'сегодня ' : day === shiftDay(today, 1) ? 'завтра ' : p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ') + p(d.getHours()) + ':' + p(d.getMinutes());
}

export function everyLabel(ms: number): string {
  const m = Math.round((Number(ms) || 0) / 60000);
  if (!m) return '';
  if (m < 60) return 'каждые ' + m + ' мин';
  if (m % 1440 === 0) return 'каждые ' + m / 1440 + ' дн';
  if (m % 60 === 0) return 'каждые ' + m / 60 + ' ч';
  return 'каждые ' + m + ' мин';
}

export function whenLabel(s: PlanSchedule): string {
  if (s.kind === 'daily') return 'каждый день в ' + (s.time || '');
  if (s.kind === 'every') return everyLabel(Number(s.everyMs) || 0);
  return s.at ? clockLabel(Number(s.at)) : '';
}
