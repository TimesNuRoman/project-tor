/**
 * Фоновый сбор ошибок агентов и отчёты для баг-репортов.
 *
 * Путь: событие ошибки → нормализация и группировка (одинаковые ошибки сливаются)
 * → список проблем с частотой и примерами → markdown-отчёт для GitHub issue
 * или для отправки разработчику. Всё здесь — чистые данные и функции:
 * без сети, без файлов, их можно тестировать.
 */

/** Откуда пришла ошибка. */
export type AgentErrorSource = 'agent' | 'tool' | 'model' | 'local' | 'network' | 'ui';

/** Категории для интерфейса. */
export const AGENT_ERROR_SOURCES: { id: AgentErrorSource; title: string }[] = [
  { id: 'tool', title: 'Инструменты' },
  { id: 'model', title: 'Модель' },
  { id: 'local', title: 'Локальная модель' },
  { id: 'agent', title: 'Агент' },
  { id: 'network', title: 'Сеть' },
  { id: 'ui', title: 'Интерфейс' }
];

/** Одно событие об ошибке. */
export interface AgentErrorEvent {
  /** Время (мс). */
  at: number;
  /** Источник ошибки. */
  source: AgentErrorSource;
  /** Текст ошибки. */
  message: string;
  /** Инструмент агента, если ошибка случилась в инструменте. */
  tool?: string;
  /** Модель, если ошибка связана с моделью. */
  model?: string;
  /** Идентификатор сессии чата. */
  sessionId?: string;
  /** Стек, если есть. */
  stack?: string;
}

/** Сгруппированная проблема: одна и та же ошибка, посчитанная много раз. */
export interface AgentIssue {
  /** Ключ группировки. */
  id: string;
  source: AgentErrorSource;
  /** Короткий заголовок (нормализованное сообщение). */
  title: string;
  tool?: string;
  model?: string;
  /** Сколько раз случилось. */
  count: number;
  firstAt: number;
  lastAt: number;
  /** Последнее сообщение целиком. */
  lastMessage: string;
  /** Последние примеры occurrences. */
  samples: { at: number; message: string; tool?: string; sessionId?: string }[];
}

const MAX_SAMPLES = 5;

/**
 * Нормализуем текст ошибки, чтобы одинаковые по сути ошибки совпадали:
 * убираем числа, id, даты, времена, пути и ссылки.
 */
export function normalizeErrorMessage(message: string): string {
  let s = String(message ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/https?:\/\/\S+/g, 'URL');
  s = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'ID');
  s = s.replace(/\b[0-9a-f]{16,}\b/gi, 'ID');
  s = s.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, 'TIME');
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, 'DATE');
  s = s.replace(/[A-Za-z]:\\[^\s'"]+/g, 'PATH');
  s = s.replace(/\b\d+(?:[.,]\d+)?\b/g, 'N');
  return s.slice(0, 220);
}

/** Ключ группировки: источник, инструмент и нормализованное сообщение. */
export function issueSignature(event: AgentErrorEvent): string {
  return [event.source, event.tool ?? '', normalizeErrorMessage(event.message)].join('|');
}

/**
 * Группирует события в проблемы: одинаковые ошибки сливаются, сортируются
 * по частоте, из каждой группы остаются последние примеры.
 */
export function aggregateAgentIssues(
  events: AgentErrorEvent[],
  opts?: { max?: number; samples?: number }
): AgentIssue[] {
  const maxSamples = Math.max(1, opts?.samples ?? MAX_SAMPLES);
  const map = new Map<string, AgentIssue>();
  const sorted = [...(events || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
  for (const ev of sorted) {
    if (!ev || !ev.message) continue;
    const key = issueSignature(ev);
    const cur = map.get(key);
    const sample = {
      at: ev.at || 0,
      message: String(ev.message),
      ...(ev.tool ? { tool: ev.tool } : {}),
      ...(ev.sessionId ? { sessionId: ev.sessionId } : {})
    };
    if (!cur) {
      map.set(key, {
        id: key,
        source: ev.source,
        title: normalizeErrorMessage(ev.message),
        ...(ev.tool ? { tool: ev.tool } : {}),
        ...(ev.model ? { model: ev.model } : {}),
        count: 1,
        firstAt: ev.at || 0,
        lastAt: ev.at || 0,
        lastMessage: String(ev.message),
        samples: [sample]
      });
      continue;
    }
    cur.count += 1;
    cur.lastAt = ev.at || cur.lastAt;
    cur.lastMessage = String(ev.message);
    if (!cur.model && ev.model) cur.model = ev.model;
    cur.samples.push(sample);
    while (cur.samples.length > maxSamples) cur.samples.shift();
  }
  const out = [...map.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
  return opts?.max && opts.max > 0 ? out.slice(0, opts.max) : out;
}

/** Окружение для отчёта. */
export interface BugReportContext {
  appVersion?: string;
  build?: string;
  platform?: string;
  os?: string;
  server?: string;
  project?: string;
  models?: string[];
  /** Начало периода сбора. */
  since?: number;
  /** Всего событий (не только уникальных проблем). */
  total?: number;
}

/** Дата и время по-русски. */
export function formatWhen(at: number): string {
  if (!at) return '—';
  try {
    return new Date(at).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
}

function cell(text: string): string {
  return String(text ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

/** Имя файла отчёта. */
export function bugReportFileName(at?: number): string {
  const d = new Date(at || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    'project-tor-report-' +
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    '-' +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    '.md'
  );
}

/** Markdown-отчёт: сводка, окружение, проблемы с примерами и инструкция. */
export function buildBugReportMarkdown(issues: AgentIssue[], ctx: BugReportContext = {}): string {
  const list = issues || [];
  const lines: string[] = [];
  lines.push('# Отчёт об ошибках Project Tor');
  lines.push('');
  lines.push(
    'Проблем: ' +
      list.length +
      (ctx.total ? ', событий: ' + ctx.total : '') +
      (ctx.since ? ', период с ' + formatWhen(ctx.since) : '') +
      '.'
  );
  lines.push('');
  lines.push('## Окружение');
  lines.push('- Приложение: ' + (ctx.appVersion || '0.1.0') + (ctx.build ? ' (сборка ' + ctx.build + ')' : ''));
  if (ctx.platform) lines.push('- Платформа: ' + ctx.platform);
  if (ctx.os) lines.push('- Система: ' + ctx.os);
  if (ctx.server) lines.push('- Сервер: ' + ctx.server);
  if (ctx.project) lines.push('- Проект: ' + ctx.project);
  if (ctx.models && ctx.models.length) lines.push('- Модели: ' + ctx.models.join(', '));
  lines.push('');
  lines.push('## Сводка');
  lines.push('| # | Проблема | Источник | Случаев | Последний раз |');
  lines.push('|---|---|---|---|---|');
  list.forEach((issue, n) => {
    lines.push(
      '| ' +
        (n + 1) +
        ' | ' +
        cell(issue.title) +
        ' | ' +
        issue.source +
        (issue.tool ? ' · ' + cell(issue.tool) : '') +
        ' | ' +
        issue.count +
        ' | ' +
        formatWhen(issue.lastAt) +
        ' |'
    );
  });
  lines.push('');
  lines.push('## Подробности');
  list.forEach((issue, n) => {
    lines.push('');
    lines.push('### ' + (n + 1) + '. ' + issue.title);
    lines.push(
      '- Источник: ' +
        issue.source +
        (issue.tool ? ', инструмент: ' + issue.tool : '') +
        (issue.model ? ', модель: ' + issue.model : '')
    );
    lines.push(
      '- Случаев: ' + issue.count + ', первое: ' + formatWhen(issue.firstAt) + ', последнее: ' + formatWhen(issue.lastAt)
    );
    lines.push('- Примеры:');
    for (const s of issue.samples) {
      lines.push('  - ' + formatWhen(s.at) + ' — ' + cell(s.message) + (s.sessionId ? ' (сессия ' + s.sessionId + ')' : ''));
    }
    if (issue.lastMessage !== issue.title) {
      lines.push('- Последнее сообщение целиком: ' + cell(issue.lastMessage));
    }
  });
  lines.push('');
  lines.push('## Как отправить');
  lines.push('- Настройки → Ошибки и отчёты → «Скопировать отчёт» или «Создать issue на GitHub».');
  lines.push('- Отчёт собирается из фоновых ошибок автоматически; секреты и личные данные вырезаются.');
  return lines.join('\n');
}
