/**
 * Учёт использования возможностей приложения и инструментов агента.
 * Чистые функции без браузера и сервера: хранение и перехват вызовов — в приложении.
 */
import { usageDayKey } from './aiUsage';

export type UsageKind = 'tool' | 'feature';

export interface UsageDayCounts {
  tools: Record<string, number>;
  features: Record<string, number>;
}

export interface UsageStore {
  version: 1;
  /** Сколько всего за всё время (не зависит от того, какие дни ещё хранятся). */
  totals: { tools: number; features: number };
  /** Счётчики по инструментам за всё время. */
  tools: Record<string, number>;
  /** Счётчики по возможностям приложения за всё время. */
  features: Record<string, number>;
  /** По дням: ключ — локальная дата YYYY-MM-DD. */
  days: Record<string, UsageDayCounts>;
  firstAt?: number;
  lastAt?: number;
}

export interface UsageBreakdown {
  key: string;
  count: number;
}

export interface UsageSummary {
  all: { toolCalls: number; featureUses: number; firstAt: number | null; lastAt: number | null };
  today: { toolCalls: number; featureUses: number };
  /** Последние 7 дней, включая сегодня. */
  week: { toolCalls: number; featureUses: number };
  tools: UsageBreakdown[];
  features: UsageBreakdown[];
  /** По дням, от старого к новому; последний элемент — сегодня. */
  days: { day: string; toolCalls: number; featureUses: number }[];
  /** Сколько дней с хоть какой-то активностью сохранено. */
  activeDays: number;
}

export const USAGE_DAY_MS = 86400000;
/** Сколько дней держим по дням (общие итоги и счётчики по ключам не обрезаются). */
export const USAGE_KEEP_DAYS = 90;

function toCount(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  return Math.min(1e9, Math.round(v));
}

function toTime(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return 0;
  return Math.round(v);
}

function normalizeKey(key: unknown): string {
  return String(key ?? '').trim().slice(0, 80);
}

function normalizeMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeKey(k);
    const n = toCount(v);
    if (!key || !n) continue;
    out[key] = (out[key] ?? 0) + n;
  }
  return out;
}

function sumMap(map: Record<string, number>): number {
  let s = 0;
  for (const v of Object.values(map)) s += v;
  return s;
}

function trimDays(days: Record<string, UsageDayCounts>): Record<string, UsageDayCounts> {
  const keys = Object.keys(days).sort();
  if (keys.length <= USAGE_KEEP_DAYS) return days;
  const out: Record<string, UsageDayCounts> = {};
  for (const k of keys.slice(keys.length - USAGE_KEEP_DAYS)) out[k] = days[k];
  return out;
}

export function emptyUsageStore(): UsageStore {
  return { version: 1, totals: { tools: 0, features: 0 }, tools: {}, features: {}, days: {} };
}

/** Приводит сохранённые данные к целостному виду: только неотрицательные числа и известные поля. */
export function normalizeUsageStore(raw: unknown): UsageStore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyUsageStore();
  const src = raw as Record<string, unknown>;
  const tools = normalizeMap(src.tools);
  const features = normalizeMap(src.features);
  const daysSrc = src.days && typeof src.days === 'object' && !Array.isArray(src.days) ? (src.days as Record<string, unknown>) : {};
  const days: Record<string, UsageDayCounts> = {};
  for (const [day, val] of Object.entries(daysSrc)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const d = val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
    const t = normalizeMap(d.tools);
    const f = normalizeMap(d.features);
    if (!sumMap(t) && !sumMap(f)) continue;
    days[day] = { tools: t, features: f };
  }
  const totalsSrc = src.totals && typeof src.totals === 'object' ? (src.totals as Record<string, unknown>) : {};
  const totals = {
    tools: Math.max(toCount(totalsSrc.tools), sumMap(tools)),
    features: Math.max(toCount(totalsSrc.features), sumMap(features))
  };
  const firstAt = toTime(src.firstAt);
  const lastAt = toTime(src.lastAt);
  return {
    version: 1,
    totals,
    tools,
    features,
    days: trimDays(days),
    ...(firstAt ? { firstAt } : {}),
    ...(lastAt ? { lastAt } : {})
  };
}

/** Записать одно использование инструмента или возможности. Возвращает новое хранилище. */
export function recordUsage(
  store: UsageStore,
  kind: UsageKind,
  key: string,
  now: number = Date.now()
): UsageStore {
  const name = normalizeKey(key);
  if (!name) return store;
  const at = Number.isFinite(now) ? Math.round(now) : Date.now();
  const base = normalizeUsageStore(store);
  const day = usageDayKey(at);
  const dayPrev = base.days[day] ?? { tools: {}, features: {} };
  const bucket = kind === 'tool' ? 'tools' : 'features';
  const nextDay: UsageDayCounts = {
    tools: { ...dayPrev.tools },
    features: { ...dayPrev.features }
  };
  nextDay[bucket][name] = (nextDay[bucket][name] ?? 0) + 1;
  const totals = {
    tools: base.totals.tools + (kind === 'tool' ? 1 : 0),
    features: base.totals.features + (kind === 'feature' ? 1 : 0)
  };
  const all = { ...base[bucket] };
  all[name] = (all[name] ?? 0) + 1;
  return {
    version: 1,
    totals,
    tools: kind === 'tool' ? all : base.tools,
    features: kind === 'feature' ? all : base.features,
    days: trimDays({ ...base.days, [day]: nextDay }),
    firstAt: base.firstAt ? Math.min(base.firstAt, at) : at,
    lastAt: base.lastAt ? Math.max(base.lastAt, at) : at
  };
}

export function clearUsageStore(): UsageStore {
  return emptyUsageStore();
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Сводка: итоги за всё время / сегодня / 7 дней, разбивка по инструментам и возможностям, дни. */
export function sumUsage(store: UsageStore, now: number = Date.now(), dayCount = 7): UsageSummary {
  const base = normalizeUsageStore(store);
  const count = Number.isFinite(dayCount) ? Math.max(1, Math.min(60, Math.floor(dayCount))) : 7;
  const dayStart = startOfDay(now);
  const weekStart = dayStart - 6 * USAGE_DAY_MS;
  const todayKey = usageDayKey(dayStart);
  const today = { toolCalls: 0, featureUses: 0 };
  const week = { toolCalls: 0, featureUses: 0 };
  const dayMap = new Map<string, { day: string; toolCalls: number; featureUses: number }>();
  for (let i = count - 1; i >= 0; i--) {
    const key = usageDayKey(dayStart - i * USAGE_DAY_MS);
    dayMap.set(key, { day: key, toolCalls: 0, featureUses: 0 });
  }
  let activeDays = 0;
  for (const [dayKey, d] of Object.entries(base.days)) {
    const tc = sumMap(d.tools);
    const fu = sumMap(d.features);
    if (tc + fu > 0) activeDays += 1;
    const bucket = dayMap.get(dayKey);
    if (bucket) {
      bucket.toolCalls += tc;
      bucket.featureUses += fu;
    }
    const ts = Date.parse(dayKey + 'T12:00:00');
    if (dayKey === todayKey) {
      today.toolCalls += tc;
      today.featureUses += fu;
    }
    if (Number.isFinite(ts) && ts >= weekStart && ts < dayStart + USAGE_DAY_MS) {
      week.toolCalls += tc;
      week.featureUses += fu;
    }
  }
  const sortMap = (m: Record<string, number>): UsageBreakdown[] =>
    Object.entries(m)
      .map(([key, c]) => ({ key, count: c }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  return {
    all: {
      toolCalls: base.totals.tools,
      featureUses: base.totals.features,
      firstAt: base.firstAt ?? null,
      lastAt: base.lastAt ?? null
    },
    today,
    week,
    tools: sortMap(base.tools),
    features: sortMap(base.features),
    days: Array.from(dayMap.values()),
    activeDays
  };
}
