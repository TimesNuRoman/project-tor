/**
 * Реплеи компьютера — сохранённые сценарии однотипных задач: список шагов
 * (открыть программу, подождать окно, напечатать, нажать, выполнить команду,
 * снять экран). Хранятся в data-папке личного сервера (replays.json), поэтому
 * доступны и с компьютера, и с телефона владельца. Результат выполнения
 * сверяет нейросеть по финальному снимку экрана и цели реплея.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface ReplayStep {
  action: string;
  [key: string]: unknown;
}

export interface Replay {
  id: string;
  name: string;
  /** Что должно получиться в итоге — по этому тексту нейросеть проверяет снимок. */
  goal?: string;
  steps: ReplayStep[];
  createdAt: number;
  updatedAt: number;
  runs: number;
  lastRunAt?: number;
  lastOk?: boolean;
}

export interface ReplayBrief {
  id: string;
  name: string;
  goal?: string;
  stepsCount: number;
  updatedAt: number;
  runs: number;
  lastRunAt?: number;
  lastOk?: boolean;
}

const MAX_STEPS = 80;
const MAX_REPLAYS = 100;
const STEP_ACTIONS = new Set([
  'launch',
  'exec',
  'type',
  'key',
  'click',
  'rightclick',
  'doubleclick',
  'move',
  'scroll',
  'input',
  'wait',
  'screenshot',
  'windows'
]);

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

function file(): string {
  return join(dataRoot(), 'replays.json');
}

export function loadReplays(): Replay[] {
  try {
    const f = file();
    if (!existsSync(f)) return [];
    const raw = JSON.parse(readFileSync(f, 'utf8')) as { replays?: unknown };
    if (!raw || !Array.isArray(raw.replays)) return [];
    return (raw.replays as Replay[]).filter((r) => r && typeof r.id === 'string' && Array.isArray(r.steps));
  } catch {
    return [];
  }
}

function saveReplays(list: Replay[]): void {
  const dir = dataRoot();
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* уже есть */
  }
  const f = file();
  const tmp = f + '.tmp';
  writeFileSync(tmp, JSON.stringify({ version: 1, replays: list }, null, 1), 'utf8');
  renameSync(tmp, f);
}

function str(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}

function num(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function cleanInputSteps(raw: unknown): ReplayStep[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ReplayStep[] = [];
  for (const s of raw.slice(0, MAX_STEPS)) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    const act = String(o.action ?? o.type ?? '').toLowerCase();
    const st = cleanStep({ ...o, action: act });
    if (st) out.push(st);
  }
  return out.length ? out : null;
}

/** Один шаг реплея в каноническом виде или null, если шаг непонятный. */
export function cleanStep(raw: Record<string, unknown>): ReplayStep | null {
  let act = String(raw.action ?? '').toLowerCase().trim();
  if (act === 'open' || act === 'start' || act === 'run' || act === 'program') act = 'launch';
  if (act === 'cmd' || act === 'terminal' || act === 'shell') act = 'exec';
  if (act === 'right-click' || act === 'rightclick') act = 'rightclick';
  if (act === 'double-click' || act === 'doubleclick' || act === 'dblclick') act = 'doubleclick';
  if (act === 'text' || act === 'inputtext') act = 'type';
  if (act === 'press' || act === 'hotkey') act = 'key';
  if (act === 'wheel') act = 'scroll';
  if (act === 'sleep' || act === 'pause' || act === 'delay') act = 'wait';
  if (!STEP_ACTIONS.has(act)) return null;
  if (act === 'launch') {
    const app = str(raw.app ?? raw.program ?? raw.target ?? raw.name, 300);
    if (!app) return null;
    const args = Array.isArray(raw.args) ? (raw.args as unknown[]).map((a) => String(a)).slice(0, 20) : [];
    return { action: 'launch', app, ...(args.length ? { args } : {}) };
  }
  if (act === 'exec') {
    const cmd = str(raw.cmd ?? raw.command, 2000);
    if (!cmd) return null;
    const t = num(raw.timeoutMs);
    return { action: 'exec', cmd, ...(t !== undefined ? { timeoutMs: Math.max(500, Math.min(120000, Math.round(t))) } : {}) };
  }
  if (act === 'wait') {
    const win = str(raw.window ?? raw.title ?? raw.for, 120);
    const ms = num(raw.ms ?? raw.timeoutMs);
    if (!win && ms === undefined) return { action: 'wait', ms: 1000 };
    const out: ReplayStep = { action: 'wait' };
    if (ms !== undefined) out.ms = Math.max(0, Math.min(30000, Math.round(ms)));
    if (win) out.window = win;
    return out;
  }
  if (act === 'screenshot' || act === 'windows') return { action: act };
  if (act === 'type') {
    const text = str(raw.text ?? raw.value ?? raw.content, 5000);
    return text ? { action: 'type', text } : null;
  }
  if (act === 'key') {
    const key = str(raw.key ?? raw.combo ?? raw.keys, 60);
    return key ? { action: 'key', key } : null;
  }
  if (act === 'click' || act === 'rightclick' || act === 'doubleclick' || act === 'move') {
    const x = num(raw.x);
    const y = num(raw.y);
    if (x === undefined || y === undefined) return null;
    const out: ReplayStep = { action: act, x: Math.round(x), y: Math.round(y) };
    if (act === 'click' && raw.button) out.button = str(raw.button, 10);
    if (act === 'click' && raw.double) out.double = true;
    return out;
  }
  if (act === 'scroll') {
    return {
      action: 'scroll',
      dir: String(raw.dir ?? raw.direction ?? 'down').toLowerCase() === 'up' ? 'up' : 'down',
      amount: Math.max(1, Math.min(30, Math.round(num(raw.amount) ?? 3)))
    };
  }
  // input: пачка шагов ввода подряд
  const steps = cleanInputSteps(raw.steps);
  return steps ? { action: 'input', steps } : null;
}

export function normalizeSteps(raw: unknown): { steps?: ReplayStep[]; error?: string } {
  if (!Array.isArray(raw) || !raw.length) return { error: 'Не переданы шаги реплея (steps)' };
  const steps: ReplayStep[] = [];
  for (const s of raw.slice(0, MAX_STEPS)) {
    if (!s || typeof s !== 'object') continue;
    const st = cleanStep(s as Record<string, unknown>);
    if (st) steps.push(st);
  }
  if (!steps.length) return { error: 'Ни один шаг не распознан: нужны действия launch, wait, type, key, click, scroll, exec, screenshot' };
  return { steps };
}

export function listReplays(): ReplayBrief[] {
  return loadReplays()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((r) => ({
      id: r.id,
      name: r.name,
      ...(r.goal ? { goal: r.goal } : {}),
      stepsCount: r.steps.length,
      updatedAt: r.updatedAt,
      runs: r.runs ?? 0,
      ...(r.lastRunAt ? { lastRunAt: r.lastRunAt } : {}),
      ...(r.lastOk !== undefined ? { lastOk: r.lastOk } : {})
    }));
}

export function getReplay(id: string): Replay | null {
  return loadReplays().find((r) => r.id === id) ?? null;
}

export function findReplayByName(name: string): Replay | null {
  const q = String(name ?? '').trim().toLowerCase();
  if (!q) return null;
  const list = loadReplays();
  return (
    list.find((r) => r.name.toLowerCase() === q) ??
    list.find((r) => r.name.toLowerCase().startsWith(q)) ??
    list.find((r) => r.name.toLowerCase().includes(q)) ??
    null
  );
}

export function saveReplay(input: {
  id?: string;
  name?: string;
  goal?: string;
  steps?: unknown;
}): { ok: boolean; replay?: Replay; error?: string } {
  const norm = normalizeSteps(input.steps);
  if (!norm.steps) return { ok: false, error: norm.error };
  const list = loadReplays();
  const name = str(input.name, 60);
  const goal = str(input.goal, 500);
  const now = Date.now();
  let idx = input.id ? list.findIndex((r) => r.id === input.id) : -1;
  if (idx < 0 && name) {
    idx = list.findIndex((r) => r.name.toLowerCase() === name.toLowerCase());
  }
  if (idx >= 0) {
    const cur = list[idx];
    const next: Replay = {
      ...cur,
      name: name || cur.name,
      goal: goal || cur.goal,
      steps: norm.steps,
      updatedAt: now
    };
    list[idx] = next;
    saveReplays(list);
    return { ok: true, replay: next };
  }
  if (!name) return { ok: false, error: 'Не указано название реплея (name)' };
  if (list.length >= MAX_REPLAYS) return { ok: false, error: 'Слишком много реплеев (' + MAX_REPLAYS + '), удали ненужные' };
  const replay: Replay = {
    id: 'r_' + randomBytes(5).toString('hex'),
    name,
    ...(goal ? { goal } : {}),
    steps: norm.steps,
    createdAt: now,
    updatedAt: now,
    runs: 0
  };
  list.push(replay);
  saveReplays(list);
  return { ok: true, replay };
}

export function deleteReplay(id: string): { ok: boolean; error?: string } {
  const list = loadReplays();
  const next = list.filter((r) => r.id !== id);
  if (next.length === list.length) return { ok: false, error: 'Реплей не найден' };
  saveReplays(next);
  return { ok: true };
}

/** Запомнить итог запуска: сколько раз запускали и получилось ли. */
export function recordReplayRun(id: string, ok: boolean): void {
  const list = loadReplays();
  const i = list.findIndex((r) => r.id === id);
  if (i < 0) return;
  list[i] = { ...list[i], runs: (list[i].runs ?? 0) + 1, lastRunAt: Date.now(), lastOk: ok };
  saveReplays(list);
}
