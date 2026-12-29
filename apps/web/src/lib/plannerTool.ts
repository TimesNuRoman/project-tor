/**
 * Инструменты агента «planner» (календарь и список дел) и «schedule»
 * (отложенные задания по расписанию). Схемы отдельные (как github/hosting/telegram),
 * данные хранит личный сервер в data/planner.json.
 */
import type { ToolSchema } from '@panel/core';
import { everyLabel, plannerRun, clockLabel, type PlanEvent, type PlanTodo, type PlanSchedule } from './planner';

export const PLANNER_TOOL_SCHEMA: ToolSchema = {
  name: 'planner',
  description:
    'Календарь и список дел пользователя (Настройки → Календарь и дела): события по датам и задачи, которые ты ведёшь сам. ' +
    'action: agenda (days), add_event (title, date, start, end, note), events (from, to), update_event (id), delete_event (id), ' +
    'add_todo (text, due, priority), list_todos (filter all|open|done), done_todo (id, done), delete_todo (id). Даты YYYY-MM-DD, время HH:MM.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'agenda | add_event | events | update_event | delete_event | add_todo | list_todos | done_todo | delete_todo' },
      id: { type: 'string', description: 'Id события или дела для правки, отметки и удаления' },
      title: { type: 'string', description: 'Название события (add_event, update_event)' },
      date: { type: 'string', description: 'Дата события YYYY-MM-DD (add_event, update_event)' },
      start: { type: 'string', description: 'Время начала HH:MM (add_event, update_event)' },
      end: { type: 'string', description: 'Время конца HH:MM (add_event, update_event)' },
      note: { type: 'string', description: 'Заметка к событию (add_event, update_event)' },
      text: { type: 'string', description: 'Текст дела (add_todo, update_todo)' },
      due: { type: 'string', description: 'Срок дела YYYY-MM-DD (add_todo, update_todo)' },
      priority: { type: 'string', description: 'Важность дела: low | normal | high' },
      filter: { type: 'string', description: 'Фильтр дел: all | open | done (list_todos)' },
      days: { type: 'number', description: 'На сколько дней вперёд смотреть в agenda (по умолчанию 1)' },
      from: { type: 'string', description: 'С какой даты YYYY-MM-DD (events)' },
      to: { type: 'string', description: 'По какую дату YYYY-MM-DD (events)' },
      done: { type: 'boolean', description: 'Отметить дело: true — сделано, false — снова в работе (done_todo)' }
    },
    required: ['action']
  }
};

export const SCHEDULE_TOOL_SCHEMA: ToolSchema = {
  name: 'schedule',
  description:
    'Отложенные задания агента: по расписанию Project Tor сам запускает тебя с заданием и присылает итог пользователю ' +
    '(пока приложение открыто; пропущенное выполнится при следующем запуске). action: list, add (task; at «YYYY-MM-DD HH:MM» ' +
    'один раз, time «HH:MM» каждый день или every «30m»/«2h»/«1d»), toggle (id, enabled), remove (id), run_now (id).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'list | add | toggle | remove | run_now' },
      id: { type: 'string', description: 'Id отложенного задания' },
      task: { type: 'string', description: 'Задание для агента: что сделать при запуске' },
      name: { type: 'string', description: 'Короткое название задания (необязательно)' },
      at: { type: 'string', description: 'Один раз: «YYYY-MM-DD HH:MM» или ISO-время' },
      time: { type: 'string', description: 'Каждый день в HH:MM' },
      every: { type: 'string', description: 'Интервал: «30m», «2h», «1d» и т.п.' },
      enabled: { type: 'boolean', description: 'Включить или выключить задание (toggle)' }
    },
    required: ['action']
  }
};

export interface PlanOut {
  summary: string;
}

const MAX_OUT = 6500;
const M_ACTIONS = 'agenda, add_event, events, update_event, delete_event, add_todo, list_todos, done_todo, delete_todo';
const S_ACTIONS = 'list, add, toggle, remove, run_now';

function cap(s: string): string {
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + '\n… (обрезано)' : s;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function eventLine(e: PlanEvent): string {
  return (
    '- ' + e.date + (e.start ? ' ' + e.start + (e.end ? '–' + e.end : '') : '') + ' — ' + e.title +
    (e.note ? ' · ' + tr(e.note, 200) : '') + ' (id ' + e.id + ')'
  );
}
function todoLine(t: PlanTodo): string {
  const tags: string[] = [];
  if (t.due) tags.push('срок ' + t.due);
  if (t.priority === 'high') tags.push('важно');
  if (t.priority === 'low') tags.push('не срочно');
  return '- [' + (t.done ? 'x' : ' ') + '] ' + t.text + (tags.length ? ' (' + tags.join(', ') + ')' : '') + ' · id ' + t.id;
}
function schedWhen(s: PlanSchedule): string {
  if (s.kind === 'daily') return 'каждый день в ' + (s.time || '');
  if (s.kind === 'every') return everyLabel(Number(s.everyMs) || 0);
  if (s.kind === 'once' && s.at) return clockLabel(Number(s.at));
  if (s.kind === 'once' && s.nextRunAt) return clockLabel(Number(s.nextRunAt));
  return '';
}
function schedLine(s: PlanSchedule): string {
  const next = s.enabled && s.nextRunAt ? ' · следующий запуск ' + clockLabel(Number(s.nextRunAt)) : s.enabled ? '' : ' · выключено';
  const last = s.lastRunAt
    ? ' · последний запуск ' + clockLabel(Number(s.lastRunAt)) + (s.lastStatus === 'error' ? ' (ошибка)' : ' (ок)')
    : '';
  const running = s.lastStatus === 'running' ? ' · выполняется' : '';
  return '- ' + s.name + ' — ' + schedWhen(s) + next + last + running + ' · id ' + s.id + '\n  задание: ' + tr(s.task, 300);
}

function fmtEventOut(action: string, r: Record<string, unknown>): PlanOut {
  const e = (r.event ?? {}) as PlanEvent;
  if (action === 'update_event') return { summary: 'Событие обновлено: ' + e.date + (e.start ? ' ' + e.start + (e.end ? '–' + e.end : '') : '') + ' — ' + e.title + ' (id ' + e.id + ').' };
  return { summary: 'Событие добавлено в календарь: ' + e.date + (e.start ? ' ' + e.start + (e.end ? '–' + e.end : '') : '') + ' — ' + e.title + ' (id ' + e.id + ').' };
}

function fmtTodoOut(action: string, r: Record<string, unknown>): PlanOut {
  const t = (r.todo ?? {}) as PlanTodo;
  if (action === 'done_todo') {
    return { summary: t.done ? 'Дело отмечено выполненным: «' + t.text + '».' : 'Дело возвращено в работу: «' + t.text + '».' };
  }
  if (action === 'update_todo') return { summary: 'Дело обновлено: «' + t.text + '»' + (t.due ? ' (срок ' + t.due + ')' : '') + '.' };
  return { summary: 'Дело добавлено: «' + t.text + '»' + (t.due ? ' (срок ' + t.due + ')' : '') + ' · id ' + t.id + '.' };
}

function fmtScheduleOut(action: string, r: Record<string, unknown>): PlanOut {
  const s = (r.schedule ?? {}) as PlanSchedule;
  if (action === 'add') {
    return {
      summary:
        'Отложенное задание создано: «' + s.name + '» — ' + schedWhen(s) +
        (s.nextRunAt ? ', первый запуск ' + clockLabel(Number(s.nextRunAt)) : '') + ' · id ' + s.id + '. ' +
        'Выполнится, пока приложение Project Tor открыто; пропущенное — при следующем запуске.'
    };
  }
  if (action === 'toggle') {
    return { summary: 'Отложенное задание «' + s.name + '» ' + (s.enabled ? 'включено' : 'выключено') + (s.enabled && s.nextRunAt ? ', следующий запуск ' + clockLabel(Number(s.nextRunAt)) : '') + '.' };
  }
  if (action === 'run_now') {
    return { summary: 'Отложенное задание «' + s.name + '» поставлено на выполнение — агент запустится в ближайшие секунды.' };
  }
  return { summary: 'Отложенное задание: действие выполнено.' };
}

export async function runPlannerAction(input: Record<string, unknown>): Promise<PlanOut> {
  const raw = String(input.action ?? '').trim().toLowerCase();
  try {
    const params: Record<string, unknown> = {};
    for (const k of ['id', 'title', 'date', 'start', 'end', 'note', 'text', 'due', 'priority', 'filter', 'from', 'to']) {
      if (input[k] !== undefined && input[k] !== null) params[k] = String(input[k]);
    }
    if (input.days !== undefined) params.days = Number(input.days);
    if (input.done !== undefined) params.done = !!input.done;
    const action = raw === 'today' || raw === 'now' || raw === 'upcoming' ? 'agenda' : raw === 'todos' ? 'list_todos' : raw;
    const r = await plannerRun(action, params);
    if (!r.ok) return { summary: 'Календарь: ' + tr(r.error || 'действие не выполнено', 400) };
    if (action === 'add_event' || action === 'update_event') return fmtEventOut(action, r);
    if (action === 'events') {
      const list = Array.isArray(r.events) ? (r.events as PlanEvent[]) : [];
      if (!list.length) return { summary: 'Событий в календаре на ' + String(r.from) + '…' + String(r.to) + ' нет.' };
      return { summary: cap('События календаря (' + String(r.from) + '…' + String(r.to) + ', ' + list.length + '):\n' + list.map(eventLine).join('\n')) };
    }
    if (action === 'agenda') {
      const events = Array.isArray(r.events) ? (r.events as PlanEvent[]) : [];
      const todos = Array.isArray(r.todos) ? (r.todos as PlanTodo[]) : [];
      const parts: string[] = ['Календарь и дела на ' + String(r.from) + (r.to !== r.from ? '…' + String(r.to) : '') + ':'];
      parts.push(events.length ? 'События (' + events.length + '):\n' + events.map(eventLine).join('\n') : 'Событий нет.');
      parts.push(todos.length ? 'Дела (' + todos.length + ', открытых всего ' + String(r.todosOpen ?? todos.length) + '):\n' + todos.map(todoLine).join('\n') : 'Открытых дел нет.');
      if (Number(r.overdue) > 0) parts.push('Просрочено: ' + String(r.overdue));
      return { summary: cap(parts.join('\n')) };
    }
    if (action === 'delete_event') return { summary: 'Событие удалено из календаря.' };
    if (action === 'add_todo' || action === 'done_todo' || action === 'update_todo') return fmtTodoOut(action, r);
    if (action === 'list_todos') {
      const list = Array.isArray(r.todos) ? (r.todos as PlanTodo[]) : [];
      const filter = String(r.filter ?? 'open');
      const label = filter === 'all' ? 'все' : filter === 'done' ? 'выполненные' : 'открытые';
      if (!list.length) return { summary: 'Дел нет (' + label + ').' };
      return { summary: cap('Дела (' + label + ', ' + list.length + '):\n' + list.map(todoLine).join('\n')) };
    }
    if (action === 'delete_todo') return { summary: 'Дело удалено из списка.' };
    return { summary: 'Календарь: действие выполнено.' };
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|только на нём/i.test(msg)) return { summary: 'Календарь: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    return { summary: 'Календарь: ' + tr(msg || 'ошибка', 300) };
  }
}

export async function runScheduleAction(input: Record<string, unknown>): Promise<PlanOut> {
  const raw = String(input.action ?? '').trim().toLowerCase();
  try {
    const params: Record<string, unknown> = {};
    for (const k of ['id', 'task', 'name', 'at', 'time', 'every']) {
      if (input[k] !== undefined && input[k] !== null) params[k] = String(input[k]);
    }
    if (input.enabled !== undefined) params.enabled = !!input.enabled;
    const action = raw === 'add_schedule' || raw === 'defer' ? 'add' : raw === 'delete' || raw === 'delete_schedule' ? 'remove' : raw === 'list_schedules' ? 'list' : raw === 'run' || raw === 'run_schedule' ? 'run_now' : raw === 'toggle_schedule' ? 'toggle' : raw;
    const toServer: Record<string, string> = { list: 'list_schedules', add: 'add_schedule', toggle: 'toggle_schedule', remove: 'delete_schedule', run_now: 'run_schedule' };
    const r = await plannerRun(toServer[action] ?? action, params);
    if (!r.ok) return { summary: 'Отложенные задания: ' + tr(r.error || 'действие не выполнено', 400) };
    if (action === 'add' || action === 'toggle' || action === 'run_now') return fmtScheduleOut(action, r);
    if (action === 'remove') return { summary: 'Отложенное задание удалено.' };
    const list = Array.isArray(r.schedules) ? (r.schedules as PlanSchedule[]) : [];
    if (!list.length) return { summary: 'Отложенных заданий нет. Создать — schedule action=add с task и at/time/every.' };
    return { summary: cap('Отложенные задания (' + list.length + '):\n' + list.map(schedLine).join('\n')) };
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|только на нём/i.test(msg)) return { summary: 'Отложенные задания: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    return { summary: 'Отложенные задания: ' + tr(msg || 'ошибка', 300) };
  }
}

