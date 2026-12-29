/**
 * Календарь, список дел и отложенные задания агента. Данные — в data/planner.json
 * личного сервера: события по датам, задачи (сделано/не сделано) и расписание
 * запусков агента (один раз / каждый день / с интервалом). Маршруты
 * /api/planner/* под requireLocal. Расписание исполняет приложение Project Tor:
 * пока оно открыто, оно забирает due-задания и запускает агента с заданием.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MAX_EVENTS = 2000;
const MAX_TODOS = 2000;
const MAX_SCHEDULES = 200;
const MAX_TEXT = 600;
const MAX_RESULT = 4000;

export interface PlanEvent {
  id: string;
  title: string;
  date: string;
  start?: string;
  end?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlanTodo {
  id: string;
  text: string;
  due?: string;
  priority?: 'low' | 'normal' | 'high';
  done: boolean;
  createdAt: number;
  doneAt?: number;
}

export interface PlanSchedule {
  id: string;
  name: string;
  task: string;
  kind: 'once' | 'daily' | 'every';
  at?: number;
  time?: string;
  everyMs?: number;
  nextRunAt: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  runs: number;
  lastRunAt?: number;
  lastStatus?: 'ok' | 'error' | 'running';
  lastResult?: string;
  runningAt?: number;
}

interface Store {
  events: PlanEvent[];
  todos: PlanTodo[];
  schedules: PlanSchedule[];
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function file(): string {
  return join(dataRoot(), 'planner.json');
}
function newId(prefix: string): string {
  return prefix + '_' + randomBytes(4).toString('hex');
}
const pad = (n: number) => String(n).padStart(2, '0');
function todayStr(d = new Date()): string {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function dateMs(date: string, time = '00:00'): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}
function validDate(s: unknown): string | null {
  const v = String(s ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return v;
}
function validTime(s: unknown): string | null {
  const v = String(s ?? '').trim();
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v);
  if (!m) return null;
  return pad(Number(m[1])) + ':' + m[2];
}
function clip(s: unknown, n = MAX_TEXT): string {
  return String(s ?? '').trim().slice(0, n);
}
function addDays(date: string, days: number): string {
  const d = new Date(dateMs(date) + days * 86400000);
  return todayStr(d);
}

function normalize(raw: unknown): Store {
  const out: Store = { events: [], todos: [], schedules: [] };
  if (!raw || typeof raw !== 'object') return out;
  const o = raw as Record<string, unknown>;
  if (Array.isArray(o.events)) {
    out.events = (o.events as PlanEvent[])
      .filter((e) => e && typeof e.id === 'string' && validDate(e.date))
      .slice(0, MAX_EVENTS);
  }
  if (Array.isArray(o.todos)) {
    out.todos = (o.todos as PlanTodo[])
      .filter((t) => t && typeof t.id === 'string' && typeof t.text === 'string')
      .slice(0, MAX_TODOS);
  }
  if (Array.isArray(o.schedules)) {
    out.schedules = (o.schedules as PlanSchedule[])
      .filter((s) => s && typeof s.id === 'string' && typeof s.task === 'string')
      .slice(0, MAX_SCHEDULES);
  }
  return out;
}

export function loadPlanner(): Store {
  try {
    if (!existsSync(file())) return { events: [], todos: [], schedules: [] };
    return normalize(JSON.parse(readFileSync(file(), 'utf8')));
  } catch {
    return { events: [], todos: [], schedules: [] };
  }
}

function savePlanner(st: Store): void {
  const dir = dataRoot();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = file() + '.tmp';
  writeFileSync(tmp, JSON.stringify(st, null, 1), 'utf8');
  renameSync(tmp, file());
}

/* ---------------- расписание: расчёт следующего запуска ---------------- */

function nextDaily(time: string, from = Date.now()): number {
  const [hh, mm] = time.split(':').map(Number);
  const now = new Date(from);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  if (d.getTime() <= from) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function parseEvery(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const ms = Math.round(v * 60000);
    return ms >= 60000 && ms <= 30 * 86400000 ? ms : null;
  }
  const s = String(v ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const m = /^(\d+)\s*(m|min|мин|минут[аы]?|h|ч|час[аов]*|d|д|день|дня|дней)$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2][0];
  const mult = unit === 'm' ? 60000 : unit === 'h' ? 3600000 : 86400000;
  const ms = n * mult;
  return ms >= 60000 && ms <= 30 * 86400000 ? ms : null;
}

export function parseAt(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const s = String(v ?? '').trim();
  if (!s) return null;
  // YYYY-MM-DD HH:MM (местное время сервера) или ISO
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(s);
  if (m) {
    const d = validDate(m[1]);
    const t = m[2] ? validTime(m[2] + ':' + m[3]) : '00:00';
    if (!d || !t) return null;
    return dateMs(d, t);
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

function dueList(st: Store, now = Date.now()): PlanSchedule[] {
  const out: PlanSchedule[] = [];
  for (const s of st.schedules) {
    if (!s.enabled || !s.nextRunAt) continue;
    if (s.nextRunAt > now) continue;
    if (s.runningAt && now - s.runningAt < 10 * 60000) continue;
    s.runningAt = now;
    s.lastStatus = 'running';
    s.updatedAt = now;
    out.push(s);
  }
  if (out.length) savePlanner(st);
  return out;
}

function scheduleView(s: PlanSchedule): Record<string, unknown> {
  return {
    id: s.id,
    name: s.name,
    task: s.task,
    kind: s.kind,
    at: s.at || null,
    time: s.time || null,
    everyMs: s.everyMs || null,
    nextRunAt: s.enabled ? s.nextRunAt : 0,
    enabled: s.enabled,
    runs: s.runs,
    lastRunAt: s.lastRunAt || 0,
    lastStatus: s.lastStatus || '',
    lastResult: s.lastResult || ''
  };
}

function normAction(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const map: Record<string, string> = {
    info: 'status', state: 'status',
    event_list: 'events', list_events: 'events', calendar: 'events', calendar_list: 'events',
    event_add: 'add_event', create_event: 'add_event', new_event: 'add_event',
    event_update: 'update_event', edit_event: 'update_event',
    event_delete: 'delete_event', remove_event: 'delete_event',
    todo_add: 'add_todo', create_todo: 'add_todo', new_todo: 'add_todo', remind: 'add_todo', task_add: 'add_todo',
    todos: 'list_todos', todo_list: 'list_todos', list_tasks: 'list_todos',
    todo_done: 'done_todo', complete_todo: 'done_todo', finish_todo: 'done_todo', tick_todo: 'done_todo',
    todo_update: 'update_todo', edit_todo: 'update_todo',
    todo_delete: 'delete_todo', remove_todo: 'delete_todo',
    now: 'agenda', today: 'agenda', upcoming: 'agenda', plan: 'agenda',
    schedule_list: 'list_schedules', schedules: 'list_schedules', list_schedules: 'list_schedules', tasks: 'list_schedules',
    schedule_add: 'add_schedule', defer: 'add_schedule', remind_later: 'add_schedule', add_task: 'add_schedule', create_schedule: 'add_schedule',
    schedule_toggle: 'toggle_schedule', toggle: 'toggle_schedule', enable: 'toggle_schedule', disable: 'toggle_schedule',
    schedule_delete: 'delete_schedule', remove_schedule: 'delete_schedule',
    schedule_run: 'run_schedule', run_now: 'run_schedule', run: 'run_schedule',
    schedule_due: 'due', schedule_report: 'report'
  };
  return map[s] ?? s;
}

function fmtEvent(e: PlanEvent): string {
  const time = e.start ? ' ' + e.start + (e.end ? '–' + e.end : '') : '';
  return '- ' + e.date + time + ' — ' + e.title + (e.note ? ' · ' + e.note : '') + ' (id ' + e.id + ')';
}
function fmtTodo(t: PlanTodo): string {
  const parts: string[] = [];
  if (t.due) parts.push('срок ' + t.due);
  if (t.priority && t.priority !== 'normal') parts.push(t.priority === 'high' ? 'важно' : 'не срочно');
  return '- [' + (t.done ? 'x' : ' ') + '] ' + t.text + (parts.length ? ' (' + parts.join(', ') + ')' : '') + ' · id ' + t.id;
}
function fmtSchedule(s: PlanSchedule): string {
  let when = '';
  if (s.kind === 'once') when = new Date(s.nextRunAt || s.at || 0).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
  else if (s.kind === 'daily') when = 'каждый день в ' + s.time;
  else if (s.kind === 'every') when = 'каждые ' + Math.round((s.everyMs || 0) / 60000) + ' мин';
  const next = s.enabled && s.nextRunAt ? new Date(s.nextRunAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '';
  return (
    '- ' + s.name + ' — ' + when +
    (s.enabled ? (next ? ' · следующий запуск ' + next : '') : ' · выключено') +
    (s.lastRunAt ? ' · последний запуск ' + new Date(s.lastRunAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) + (s.lastStatus === 'error' ? ' (ошибка)' : ' (ок)') : '') +
    (s.lastStatus === 'running' ? ' · выполняется' : '') +
    ' · id ' + s.id + '\n  задание: ' + s.task.slice(0, 300)
  );
}

export async function runPlannerAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rawAction = String(input.action ?? '');
  const action = normAction(rawAction);
  const st = loadPlanner();
  const now = Date.now();
  try {
    if (!action || action === 'status') {
      const today = todayStr();
      const todayEvents = st.events.filter((e) => e.date === today).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      const openTodos = st.todos.filter((t) => !t.done);
      const dueTodos = openTodos.filter((t) => t.due && t.due <= today);
      const nextSched = st.schedules.filter((s) => s.enabled && s.nextRunAt > 0).sort((a, b) => a.nextRunAt - b.nextRunAt)[0];
      return {
        ok: true,
        today,
        now,
        eventsToday: todayEvents.length,
        todosOpen: openTodos.length,
        todosDue: dueTodos.length,
        schedules: st.schedules.length,
        schedulesEnabled: st.schedules.filter((s) => s.enabled).length,
        nextRunAt: nextSched ? nextSched.nextRunAt : 0,
        events: todayEvents,
        todos: dueTodos
      };
    }

    if (action === 'events') {
      const from = validDate(input.from) || todayStr();
      const to = validDate(input.to) || addDays(from, 14);
      const fromMs = dateMs(from);
      const toMs = dateMs(to) + 86400000;
      const list = st.events
        .filter((e) => { const d = dateMs(e.date); return d >= fromMs && d < toMs; })
        .sort((a, b) => (a.date + ' ' + (a.start || '')).localeCompare(b.date + ' ' + (b.start || '')));
      return { ok: true, from, to, total: list.length, events: list };
    }

    if (action === 'agenda') {
      const today = todayStr();
      const days = Math.min(31, Math.max(1, Math.round(Number(input.days) || 1)));
      const to = addDays(today, days - 1);
      const fromMs = dateMs(today);
      const toMs = dateMs(to) + 86400000;
      const events = st.events
        .filter((e) => { const d = dateMs(e.date); return d >= fromMs && d < toMs; })
        .sort((a, b) => (a.date + ' ' + (a.start || '')).localeCompare(b.date + ' ' + (b.start || '')));
      const todos = st.todos
        .filter((t) => !t.done && (!t.due || t.due <= to))
        .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.priority === 'high' ? -1 : 1));
      const overdue = todos.filter((t) => t.due && t.due < today);
      return { ok: true, from: today, to, events, todos, overdue: overdue.length, todayEvents: st.events.filter((e) => e.date === today).length };
    }

    if (action === 'add_event') {
      const title = clip(input.title ?? input.text);
      if (!title) return { ok: false, error: 'Укажи название события: title' };
      const date = validDate(input.date);
      if (!date) return { ok: false, error: 'Укажи дату события YYYY-MM-DD: date' };
      const start = input.start !== undefined && input.start !== '' ? validTime(input.start) : undefined;
      if (input.start !== undefined && input.start !== '' && !start) return { ok: false, error: 'Время начала — в формате HH:MM' };
      const end = input.end !== undefined && input.end !== '' ? validTime(input.end) : undefined;
      if (input.end !== undefined && input.end !== '' && !end) return { ok: false, error: 'Время конца — в формате HH:MM' };
      if (start && end && end < start) return { ok: false, error: 'Время конца раньше начала' };
      if (st.events.length >= MAX_EVENTS) return { ok: false, error: 'Слишком много событий — удали лишние' };
      const ev: PlanEvent = {
        id: newId('ev'),
        title,
        date,
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        ...(input.note ? { note: clip(input.note, 300) } : {}),
        createdAt: now,
        updatedAt: now
      };
      st.events.push(ev);
      savePlanner(st);
      return { ok: true, event: ev, line: fmtEvent(ev) };
    }

    if (action === 'update_event') {
      const id = String(input.id ?? '');
      const ev = st.events.find((e) => e.id === id);
      if (!ev) return { ok: false, error: 'Событие не найдено: ' + id };
      if (input.title !== undefined) {
        const t = clip(input.title);
        if (!t) return { ok: false, error: 'Название события не может быть пустым' };
        ev.title = t;
      }
      if (input.date !== undefined) {
        const d = validDate(input.date);
        if (!d) return { ok: false, error: 'Дата — в формате YYYY-MM-DD' };
        ev.date = d;
      }
      for (const k of ['start', 'end'] as const) {
        if (input[k] !== undefined) {
          if (input[k] === '' || input[k] === null) delete ev[k];
          else {
            const v = validTime(input[k]);
            if (!v) return { ok: false, error: 'Время — в формате HH:MM' };
            ev[k] = v;
          }
        }
      }
      if (ev.start && ev.end && ev.end < ev.start) return { ok: false, error: 'Время конца раньше начала' };
      if (input.note !== undefined) {
        if (input.note === '' || input.note === null) delete ev.note;
        else ev.note = clip(input.note, 300);
      }
      ev.updatedAt = now;
      savePlanner(st);
      return { ok: true, event: ev, line: fmtEvent(ev) };
    }

    if (action === 'delete_event') {
      const id = String(input.id ?? '');
      const i = st.events.findIndex((e) => e.id === id);
      if (i < 0) return { ok: false, error: 'Событие не найдено: ' + id };
      st.events.splice(i, 1);
      savePlanner(st);
      return { ok: true, id, deleted: 1 };
    }

    if (action === 'add_todo') {
      const text = clip(input.text ?? input.title);
      if (!text) return { ok: false, error: 'Укажи текст дела: text' };
      const due = input.due !== undefined && input.due !== '' ? validDate(input.due) : undefined;
      if (input.due !== undefined && input.due !== '' && !due) return { ok: false, error: 'Срок — в формате YYYY-MM-DD' };
      const pr = String(input.priority ?? 'normal').toLowerCase();
      const priority = pr === 'high' || pr === 'low' ? (pr as 'high' | 'low') : 'normal';
      if (st.todos.length >= MAX_TODOS) return { ok: false, error: 'Слишком много дел — удали выполненные' };
      const todo: PlanTodo = {
        id: newId('td'),
        text,
        done: false,
        priority,
        ...(due ? { due } : {}),
        createdAt: now
      };
      st.todos.push(todo);
      savePlanner(st);
      return { ok: true, todo, line: fmtTodo(todo) };
    }

    if (action === 'list_todos') {
      const f = String(input.filter ?? 'open').toLowerCase();
      let list = st.todos.slice();
      if (f === 'open' || f === 'active') list = list.filter((t) => !t.done);
      else if (f === 'done' || f === 'completed') list = list.filter((t) => t.done);
      list.sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999') || (a.priority === 'high' ? -1 : 1));
      return { ok: true, filter: f, total: list.length, open: st.todos.filter((t) => !t.done).length, todos: list };
    }

    if (action === 'done_todo') {
      const id = String(input.id ?? '');
      const todo = st.todos.find((t) => t.id === id);
      if (!todo) return { ok: false, error: 'Дело не найдено: ' + id };
      const done = input.done === undefined ? !todo.done : !!input.done;
      todo.done = done;
      if (done) todo.doneAt = now;
      else delete todo.doneAt;
      savePlanner(st);
      return { ok: true, todo };
    }

    if (action === 'update_todo') {
      const id = String(input.id ?? '');
      const todo = st.todos.find((t) => t.id === id);
      if (!todo) return { ok: false, error: 'Дело не найдено: ' + id };
      if (input.text !== undefined) {
        const t = clip(input.text);
        if (!t) return { ok: false, error: 'Текст дела не может быть пустым' };
        todo.text = t;
      }
      if (input.due !== undefined) {
        if (input.due === '' || input.due === null) delete todo.due;
        else {
          const d = validDate(input.due);
          if (!d) return { ok: false, error: 'Срок — в формате YYYY-MM-DD' };
          todo.due = d;
        }
      }
      if (input.priority !== undefined) {
        const pr = String(input.priority).toLowerCase();
        todo.priority = pr === 'high' || pr === 'low' ? (pr as 'high' | 'low') : 'normal';
      }
      savePlanner(st);
      return { ok: true, todo };
    }

    if (action === 'delete_todo') {
      const id = String(input.id ?? '');
      const i = st.todos.findIndex((t) => t.id === id);
      if (i < 0) return { ok: false, error: 'Дело не найдено: ' + id };
      st.todos.splice(i, 1);
      savePlanner(st);
      return { ok: true, id, deleted: 1 };
    }

    if (action === 'list_schedules') {
      const list = st.schedules.slice().sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt || 0) - (b.nextRunAt || 0));
      return { ok: true, total: list.length, schedules: list.map(scheduleView), lines: list.map(fmtSchedule) };
    }

    if (action === 'add_schedule') {
      const task = clip(input.task ?? input.text ?? input.prompt, 2000);
      if (!task) return { ok: false, error: 'Напиши задание для агента: task' };
      if (st.schedules.length >= MAX_SCHEDULES) return { ok: false, error: 'Слишком много отложенных заданий — удали лишние' };
      let kind: PlanSchedule['kind'] = 'once';
      let at: number | undefined;
      let time: string | undefined;
      let everyMs: number | undefined;
      let nextRunAt = 0;
      if (input.time !== undefined && input.time !== '') {
        const t = validTime(input.time);
        if (!t) return { ok: false, error: 'Время — в формате HH:MM (например 09:00)' };
        kind = 'daily';
        time = t;
        nextRunAt = nextDaily(t, now);
      } else if (input.every !== undefined && input.every !== '') {
        const ms = parseEvery(input.every);
        if (!ms) return { ok: false, error: 'Интервал — от 1 минуты, например 30m, 2h или 1d' };
        kind = 'every';
        everyMs = ms;
        nextRunAt = now + ms;
      } else if (input.at !== undefined && input.at !== '') {
        const ms = parseAt(input.at);
        if (ms === null) return { ok: false, error: 'Время запуска — в формате «YYYY-MM-DD HH:MM» или ISO' };
        kind = 'once';
        at = ms;
        nextRunAt = Math.max(now, ms);
      } else {
        return { ok: false, error: 'Укажи когда запускать: at «YYYY-MM-DD HH:MM», time «HH:MM» каждый день или every «30m»/«2h»/«1d»' };
      }
      const name = clip(input.name ?? task.split(/[\n.!?]/)[0], 80) || 'Отложенное задание';
      const s: PlanSchedule = {
        id: newId('sc'),
        name,
        task,
        kind,
        ...(at !== undefined ? { at } : {}),
        ...(time ? { time } : {}),
        ...(everyMs ? { everyMs } : {}),
        nextRunAt,
        enabled: true,
        createdAt: now,
        updatedAt: now,
        runs: 0
      };
      st.schedules.push(s);
      savePlanner(st);
      return { ok: true, schedule: scheduleView(s), line: fmtSchedule(s), note: 'Задание выполнится, пока приложение Project Tor открыто; пропущенное — при следующем запуске.' };
    }

    if (action === 'toggle_schedule') {
      const id = String(input.id ?? '');
      const s = st.schedules.find((x) => x.id === id);
      if (!s) return { ok: false, error: 'Отложенное задание не найдено: ' + id };
      s.enabled = input.enabled === undefined ? !s.enabled : !!input.enabled;
      if (s.enabled && (!s.nextRunAt || s.nextRunAt <= now)) {
        if (s.kind === 'daily' && s.time) s.nextRunAt = nextDaily(s.time, now);
        else if (s.kind === 'every' && s.everyMs) s.nextRunAt = now + s.everyMs;
        else s.nextRunAt = now;
      }
      s.updatedAt = now;
      savePlanner(st);
      return { ok: true, schedule: scheduleView(s), line: fmtSchedule(s) };
    }

    if (action === 'delete_schedule') {
      const id = String(input.id ?? '');
      const i = st.schedules.findIndex((x) => x.id === id);
      if (i < 0) return { ok: false, error: 'Отложенное задание не найдено: ' + id };
      st.schedules.splice(i, 1);
      savePlanner(st);
      return { ok: true, id, deleted: 1 };
    }

    if (action === 'run_schedule') {
      const id = String(input.id ?? '');
      const s = st.schedules.find((x) => x.id === id);
      if (!s) return { ok: false, error: 'Отложенное задание не найдено: ' + id };
      s.enabled = true;
      s.nextRunAt = now;
      delete s.runningAt;
      s.updatedAt = now;
      savePlanner(st);
      return { ok: true, schedule: scheduleView(s), line: fmtSchedule(s) };
    }

    if (action === 'due') {
      const list = dueList(st, now);
      return {
        ok: true,
        now,
        tasks: list.map((s) => ({ id: s.id, name: s.name, task: s.task, kind: s.kind, runs: s.runs }))
      };
    }

    if (action === 'report') {
      const id = String(input.id ?? '');
      const s = st.schedules.find((x) => x.id === id);
      if (!s) return { ok: false, error: 'Отложенное задание не найдено: ' + id };
      const ok = input.ok !== false;
      s.runs = (s.runs || 0) + 1;
      s.lastRunAt = now;
      s.lastStatus = ok ? 'ok' : 'error';
      s.lastResult = clip(input.result ?? input.error ?? '', MAX_RESULT);
      delete s.runningAt;
      if (s.kind === 'once') {
        s.enabled = false;
        s.nextRunAt = 0;
      } else if (s.kind === 'daily' && s.time) {
        s.nextRunAt = nextDaily(s.time, now);
      } else if (s.kind === 'every' && s.everyMs) {
        s.nextRunAt = now + s.everyMs;
      }
      s.updatedAt = now;
      savePlanner(st);
      return { ok: true, schedule: scheduleView(s) };
    }

    return {
      ok: false,
      error:
        'Неизвестное действие: ' +
        (rawAction || '(пусто)') +
        ' (можно: status, agenda, events, add_event, update_event, delete_event, add_todo, list_todos, done_todo, update_todo, delete_todo, list_schedules, add_schedule, toggle_schedule, delete_schedule, run_schedule)'
    };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

export function plannerStatus(): Record<string, unknown> {
  return { ok: true, now: Date.now(), file: file() };
}

type Guard = (req: any, reply: any) => Promise<void>;

export function registerPlanner(app: any, guard: Guard): void {
  app.get('/api/planner/status', { preHandler: guard }, async () => plannerStatus());
  app.post('/api/planner/run', { preHandler: guard, bodyLimit: 2 * 1024 * 1024 }, async (req: any) => {
    try {
      return await runPlannerAction((req.body ?? {}) as Record<string, unknown>);
    } catch (e) {
      return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) };
    }
  });
}
