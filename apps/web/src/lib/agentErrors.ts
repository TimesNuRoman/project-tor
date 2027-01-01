/**
 * Фоновый сбор ошибок агентов: события складываются в localStorage, одинаковые
 * ошибки сливаются в проблемы, из них собирается отчёт для баг-репорта.
 *
 * Сюда попадают: падения инструментов агента, ошибки моделей и локального движка,
 * необработанные исключения интерфейса, сетевые сбои. Ничего лишнего: только
 * текст ошибки, источник, инструмент и модель — без содержимого документов.
 */
import { create } from 'zustand';
import {
  aggregateAgentIssues,
  buildBugReportMarkdown,
  bugReportFileName,
  type AgentErrorEvent,
  type AgentErrorSource,
  type AgentIssue,
  type BugReportContext
} from '@panel/core';
import { getServerUrl } from './api';

const KEY = 'panel.agentErrors.v1';
const MAX_EVENTS = 800;
const MAX_AGE_MS = 7 * 86400000;

export interface AgentErrorInput {
  source: AgentErrorSource;
  message: string;
  tool?: string;
  model?: string;
  sessionId?: string;
  stack?: string;
}

function validEvent(raw: unknown): AgentErrorEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<AgentErrorEvent>;
  if (!e.message || typeof e.message !== 'string') return null;
  const source = (['agent', 'tool', 'model', 'local', 'network', 'ui'] as AgentErrorSource[]).includes(
    e.source as AgentErrorSource
  )
    ? (e.source as AgentErrorSource)
    : 'ui';
  return {
    at: Number(e.at) || Date.now(),
    source,
    message: String(e.message).slice(0, 2000),
    ...(e.tool ? { tool: String(e.tool).slice(0, 80) } : {}),
    ...(e.model ? { model: String(e.model).slice(0, 120) } : {}),
    ...(e.sessionId ? { sessionId: String(e.sessionId).slice(0, 80) } : {}),
    ...(e.stack ? { stack: String(e.stack).slice(0, 4000) } : {})
  };
}

function readStored(): AgentErrorEvent[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { events?: unknown[] }).events)
        ? ((raw as { events: unknown[] }).events)
        : [];
    const now = Date.now();
    return list
      .map(validEvent)
      .filter((e): e is AgentErrorEvent => !!e)
      .filter((e) => now - e.at <= MAX_AGE_MS)
      .slice(-MAX_EVENTS);
  } catch {
    return [];
  }
}

function writeStored(events: AgentErrorEvent[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ events: events.slice(-MAX_EVENTS), at: Date.now() }));
  } catch {
    /* переполнение хранилища не должно ломать работу агента */
  }
}

interface AgentErrorStore {
  events: AgentErrorEvent[];
  issues: AgentIssue[];
  capture: (input: AgentErrorInput) => void;
  clear: () => void;
  refresh: () => void;
}

export const useAgentErrors = create<AgentErrorStore>((set, get) => ({
  events: [],
  issues: [],
  capture: (input) => {
    const event = validEvent({ ...input, at: Date.now() });
    if (!event) return;
    const events = [...get().events, event].slice(-MAX_EVENTS);
    writeStored(events);
    set({ events, issues: aggregateAgentIssues(events) });
  },
  clear: () => {
    writeStored([]);
    set({ events: [], issues: [] });
  },
  refresh: () => {
    const events = readStored();
    set({ events, issues: aggregateAgentIssues(events) });
  }
}));

/** Записать ошибку агента. Вызывается из кода агента, моделей и локального движка. */
export function captureAgentError(input: AgentErrorInput): void {
  try {
    useAgentErrors.getState().capture(input);
  } catch {
    /* сбор ошибок не должен ломать работу */
  }
}

/** Проблемы (агрегаты) из собранных событий. */
export function agentErrorIssues(): AgentIssue[] {
  return useAgentErrors.getState().issues;
}

/** Подключить глобальные ловушки: необработанные исключения и отклонённые промисы. */
let hooksInstalled = false;
export function installAgentErrorHooks(): void {
  if (typeof window === 'undefined' || hooksInstalled) return;
  hooksInstalled = true;
  useAgentErrors.getState().refresh();
  window.addEventListener('error', (e) => {
    const err = e.error as Error | undefined;
    captureAgentError({
      source: 'ui',
      message: String(e.message || (err && err.message) || 'Ошибка интерфейса'),
      stack: err && err.stack ? String(err.stack) : undefined
    });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason as unknown;
    const err = reason instanceof Error ? reason : null;
    captureAgentError({
      source: 'agent',
      message: String((err && err.message) || (typeof reason === 'string' ? reason : 'Необработанный отказ промиса')),
      stack: err && err.stack ? String(err.stack) : undefined
    });
  });
}

/** Окружение для отчёта: версия, сборка, система, сервер, проект, модели. */
export function agentErrorContext(extra?: Partial<BugReportContext>): BugReportContext {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const build = (window as unknown as { __PANEL_BUILD?: string })?.__PANEL_BUILD ?? '';
  let project = '';
  let server = '';
  try {
    server = getServerUrl();
  } catch {
    /* сервера может не быть */
  }
  let models: string[] = [];
  try {
    const chat = (localStorage.getItem('panel.chatModel') || '').trim();
    if (chat) models.push(chat);
  } catch {
    /* нет хранилища */
  }
  try {
    const dev = localStorage.getItem('panel.devstudio.v1');
    if (dev) {
      const parsed = JSON.parse(dev) as { project?: { name?: string }; dir?: string };
      project = String(parsed?.dir || parsed?.project?.name || '');
    }
  } catch {
    /* нет хранилища */
  }
  return {
    appVersion: '0.1.0',
    build,
    platform: nav ? nav.platform + ' · ' + nav.language : '',
    os: nav ? nav.userAgent : '',
    server,
    project,
    models,
    ...(extra || {})
  };
}

/** Текст отчёта (markdown) по собранным ошибкам. */
export function agentErrorReportMarkdown(ctx?: Partial<BugReportContext>): string {
  const state = useAgentErrors.getState();
  const issues = state.issues.length ? state.issues : aggregateAgentIssues(state.events);
  const first = state.events.length ? Math.min(...state.events.map((e) => e.at)) : undefined;
  return buildBugReportMarkdown(issues, {
    ...agentErrorContext(ctx),
    ...(first ? { since: first } : {}),
    total: state.events.length
  });
}

/** Скачать отчёт файлом. */
export function downloadAgentErrorReport(ctx?: Partial<BugReportContext>): void {
  const md = agentErrorReportMarkdown(ctx);
  const name = bugReportFileName();
  try {
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    /* браузер не даёт скачать — отчёт можно скопировать вручную */
  }
}
