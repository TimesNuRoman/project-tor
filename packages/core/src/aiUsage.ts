/**
 * Учёт использования ИИ-агентов: одна запись — один запрос к модели.
 * Чистые функции без браузера и сервера: хранение и перехват вызовов — в приложении.
 */

export interface AiUsageRecord {
  /** Время запроса, мс. */
  at: number;
  /** Провайдер: minimax | anthropic | local | bridge | pollinations | server. */
  provider: string;
  model: string;
  /** Имя агента (Дизайнер, Копирайтер, мини-чат…), если известно. */
  agent?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Входные токены, прочитанные из кэша провайдера (считаются дешевле). */
  cacheReadTokens?: number;
  /** Входные токены, записанные в кэш провайдера (Anthropic). */
  cacheWriteTokens?: number;
  /** Токены посчитаны по длине текста, а не получены от провайдера. */
  estimated?: boolean;
  /** Время ответа модели на запрос, мс. */
  durationMs?: number;
  /** Оценка стоимости запроса, $ (по тарифу модели). */
  costUsd?: number;
  ok?: boolean;
  /** Сколько запросов объединено в записи (дневной архив вытесненных записей); по умолчанию 1. */
  requests?: number;
}

export interface AiUsageBucket {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Входные токены из кэша провайдера. */
  cacheReadTokens: number;
  /** Входные токены, записанные в кэш провайдера. */
  cacheWriteTokens: number;
  /** Доля входных токенов из кэша: 0..1 (0 — кэш не использовался или неизвестен). */
  cacheHitRate: number;
  /** Сколько запросов в бакете посчитано оценкой. */
  estimated: number;
  /** Суммарная оценка стоимости запросов бакета, $. */
  costUsd: number;
  /** Суммарное время ответов модели, мс. */
  durationMs: number;
}

export interface AiUsageDay extends AiUsageBucket {
  /** Локальная дата YYYY-MM-DD. */
  day: string;
}

export interface AiUsageBreakdown extends AiUsageBucket {
  key: string;
  label: string;
}

export interface AiUsageSummary {
  all: AiUsageBucket;
  today: AiUsageBucket;
  /** Последние 7 дней, включая сегодня. */
  week: AiUsageBucket;
  /** Последние 30 дней, включая сегодня. */
  month: AiUsageBucket;
  byModel: AiUsageBreakdown[];
  byAgent: AiUsageBreakdown[];
  byProvider: AiUsageBreakdown[];
  /** По дням, от старого к новому; последний элемент — сегодня. */
  days: AiUsageDay[];
  lastAt: number | null;
}

export const AI_USAGE_DAY_MS = 86400000;

/** Оценка числа токенов по тексту: латиница ~4 символа на токен, кириллица ~2. */
export function estimateTokens(text: string | null | undefined): number {
  if (!text) return 0;
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 32) continue;
    if (cp < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4 + other / 2);
}

function toCount(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

/** Деньги: положительное число с точностью до миллионных долей. */
function toCost(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1e6) / 1e6;
}

/** Приводит запись к целостному виду: числа неотрицательные, total = prompt + completion. */
export function normalizeAiUsageRecord(
  input: Partial<AiUsageRecord> & { provider: string; model: string }
): AiUsageRecord {
  const promptTokens = toCount(input.promptTokens);
  const completionTokens = toCount(input.completionTokens);
  const rawCacheRead = toCount(input.cacheReadTokens);
  const rawCacheWrite = toCount(input.cacheWriteTokens);
  // Кэш не может быть больше всего входа: провайдеры по-разному считают вход
  // (Anthropic отдаёт input_tokens без кэша, OpenAI — вместе с ним).
  const cacheReadTokens = promptTokens > 0 ? Math.min(rawCacheRead, promptTokens) : rawCacheRead;
  const cacheWriteTokens = promptTokens > 0 ? Math.min(rawCacheWrite, promptTokens) : rawCacheWrite;
  const cacheFields = {
    ...(cacheReadTokens ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens ? { cacheWriteTokens } : {})
  };
  const durationMs = toCount(input.durationMs);
  const costUsd = toCost(input.costUsd);
  const reqCount = Math.max(1, toCount(input.requests) || 1);
  const extraFields = {
    ...(durationMs ? { durationMs } : {}),
    ...(costUsd ? { costUsd } : {}),
    ...(reqCount > 1 ? { requests: reqCount } : {})
  };
  let totalTokens = promptTokens + completionTokens;
  const givenTotal = toCount(input.totalTokens);
  if (!totalTokens && givenTotal) totalTokens = givenTotal;
  if (!promptTokens && !completionTokens && totalTokens) {
    // известен только общий итог — отнесём его в completion, чтобы сумма сходилась
    return {
      at: toCount(input.at) || Date.now(),
      provider: String(input.provider || 'unknown'),
      model: String(input.model || 'модель'),
      ...(input.agent ? { agent: String(input.agent) } : {}),
      promptTokens: 0,
      completionTokens: totalTokens,
      totalTokens,
      ...cacheFields,
      ...extraFields,
      ...(input.estimated ? { estimated: true } : {}),
      ...(input.ok === false ? { ok: false } : {})
    };
  }
  return {
    at: toCount(input.at) || Date.now(),
    provider: String(input.provider || 'unknown'),
    model: String(input.model || 'модель'),
    ...(input.agent ? { agent: String(input.agent) } : {}),
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    ...cacheFields,
    ...extraFields,
    ...(input.estimated ? { estimated: true } : {}),
    ...(input.ok === false ? { ok: false } : {})
  };
}

export function emptyUsageBucket(): AiUsageBucket {
  return {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheHitRate: 0,
    estimated: 0,
    costUsd: 0,
    durationMs: 0
  };
}

function addToBucket(b: AiUsageBucket, r: AiUsageRecord): void {
  // Запись может быть дневным агрегатом (несколько запросов из архива).
  const n = Math.max(1, Math.round(r.requests ?? 1));
  b.requests += n;
  b.promptTokens += r.promptTokens;
  b.completionTokens += r.completionTokens;
  b.totalTokens += r.totalTokens;
  b.cacheReadTokens += r.cacheReadTokens ?? 0;
  b.cacheWriteTokens += r.cacheWriteTokens ?? 0;
  b.costUsd += r.costUsd ?? 0;
  b.durationMs += r.durationMs ?? 0;
  if (r.estimated) b.estimated += n;
}

/** Доля входных токенов из кэша: 0..1. */
function finalizeCacheRate(b: AiUsageBucket): void {
  b.cacheHitRate = b.promptTokens > 0 ? Math.min(1, b.cacheReadTokens / b.promptTokens) : 0;
}

/** Кэш-хит-рейт в процентах: 0..100 (0 — кэш не использовался или провайдер его не сообщает). */
export function cacheHitPercent(b: Pick<AiUsageBucket, 'cacheReadTokens' | 'promptTokens'>): number {
  if (!b || !b.promptTokens || !b.cacheReadTokens) return 0;
  return Math.max(0, Math.min(100, Math.round((b.cacheReadTokens / b.promptTokens) * 100)));
}

/** Локальная дата YYYY-MM-DD для отметки времени. */
export function usageDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Сводка по записям: итоги за сегодня / 7 / 30 дней и всё время,
 * разбивка по моделям, агентам и провайдерам, столбики по дням.
 */
export function summarizeAiUsage(records: AiUsageRecord[], now: number = Date.now(), dayCount = 7): AiUsageSummary {
  const dayStart = startOfDay(now);
  const weekStart = dayStart - 6 * AI_USAGE_DAY_MS;
  const monthStart = dayStart - 29 * AI_USAGE_DAY_MS;
  const all = emptyUsageBucket();
  const today = emptyUsageBucket();
  const week = emptyUsageBucket();
  const month = emptyUsageBucket();
  const byModel = new Map<string, AiUsageBreakdown>();
  const byAgent = new Map<string, AiUsageBreakdown>();
  const byProvider = new Map<string, AiUsageBreakdown>();
  const count = Number.isFinite(dayCount) ? Math.max(1, Math.min(60, Math.floor(dayCount))) : 7;
  const days: AiUsageDay[] = [];
  for (let i = count - 1; i >= 0; i--) {
    days.push({ day: usageDayKey(dayStart - i * AI_USAGE_DAY_MS), ...emptyUsageBucket() });
  }
  const dayIndex = new Map(days.map((d, i) => [d.day, i]));
  const bump = (map: Map<string, AiUsageBreakdown>, key: string, label: string, r: AiUsageRecord) => {
    const cur = map.get(key) ?? { key, label, ...emptyUsageBucket() };
    addToBucket(cur, r);
    map.set(key, cur);
  };
  let lastAt: number | null = null;

  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const r = normalizeAiUsageRecord(raw);
    addToBucket(all, r);
    if (r.at >= dayStart) addToBucket(today, r);
    if (r.at >= weekStart) addToBucket(week, r);
    if (r.at >= monthStart) addToBucket(month, r);
    bump(byModel, r.provider + '::' + r.model, r.model, r);
    bump(byAgent, r.agent || '—', r.agent || 'Без агента', r);
    bump(byProvider, r.provider, r.provider, r);
    const idx = dayIndex.get(usageDayKey(r.at));
    if (idx !== undefined) addToBucket(days[idx], r);
    if (lastAt === null || r.at > lastAt) lastAt = r.at;
  }

  const sortBuckets = (m: Map<string, AiUsageBreakdown>): AiUsageBreakdown[] =>
    Array.from(m.values()).sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests);

  for (const b of [all, today, week, month, ...days, ...byModel.values(), ...byAgent.values(), ...byProvider.values()]) {
    finalizeCacheRate(b);
    b.costUsd = Math.round(b.costUsd * 1e6) / 1e6;
  }

  return {
    all,
    today,
    week,
    month,
    byModel: sortBuckets(byModel),
    byAgent: sortBuckets(byAgent),
    byProvider: sortBuckets(byProvider),
    days,
    lastAt
  };
}

/** Короткая запись числа: 950 → «950», 12345 → «12,3 тыс», 1234567 → «1,23 млн». */
export function formatTokens(n: number): string {
  const v = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  if (v < 1000) return String(v);
  if (v < 1000000) {
    const k = v / 1000;
    const s = k >= 100 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
    return s.replace('.', ',') + ' тыс';
  }
  const m = v / 1000000;
  const s = m >= 100 ? String(Math.round(m)) : m.toFixed(m >= 10 ? 1 : 2).replace(/0+$/, '').replace(/\.$/, '');
  return s.replace('.', ',') + ' млн';
}

/** Полная запись числа с пробелами между разрядами: 1 234 567. */
export function formatTokensFull(n: number): string {
  const v = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** «Слово» в нужном падеже: 1 запрос, 2 запроса, 5 запросов. */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.round(n)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}
