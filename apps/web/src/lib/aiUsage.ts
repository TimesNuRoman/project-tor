import {
  estimateTokens,
  normalizeAiUsageRecord,
  summarizeAiUsage,
  usageCostUsd,
  type AiUsageRecord,
  type AiUsageSummary
} from '@panel/core';

export { estimateTokens } from '@panel/core';

/** Хранилище статистики ИИ в браузере: одна запись — один запрос к модели. */
const KEY = 'panel.aiUsage.v1';
/** Больше не храним: старые записи вытесняются, чтобы не раздувать localStorage. */
const MAX_RECORDS = 2000;
const EVENT = 'panel:ai-usage';

let cache: AiUsageRecord[] | null = null;

function read(): AiUsageRecord[] {
  if (cache) return cache;
  let list: AiUsageRecord[] = [];
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed.filter((r): r is AiUsageRecord => !!r && typeof r === 'object' && typeof r.at === 'number');
      }
    }
  } catch {
    list = [];
  }
  cache = list;
  return list;
}

function write(list: AiUsageRecord[]): void {
  cache = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // переполнение хранилища — оставляем только свежую половину
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(-Math.floor(MAX_RECORDS / 2))));
    } catch {
      /* хранилище недоступно — статистика живёт до перезагрузки */
    }
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch {
    /* вне браузера */
  }
}

export function getAiUsageRecords(): AiUsageRecord[] {
  return read();
}

/** Добавить запись об использовании модели. Не бросает ошибок — чат не должен ломаться из-за учёта. */
export function recordAiUsage(
  input: Partial<AiUsageRecord> & { provider: string; model: string }
): AiUsageRecord | null {
  try {
    const rec = normalizeAiUsageRecord({ ...input, at: input.at ?? Date.now() });
    if (rec.totalTokens <= 0 && !input.ok) {
      // пустой запрос без токенов не храним
      if (rec.promptTokens <= 0 && rec.completionTokens <= 0) return null;
    }
    const list = read().concat(rec);
    write(list.length > MAX_RECORDS ? list.slice(list.length - MAX_RECORDS) : list);
    return rec;
  } catch {
    return null;
  }
}

export function clearAiUsage(): void {
  write([]);
}

export function subscribeAiUsage(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

export function getAiUsageSummary(now: number = Date.now()): AiUsageSummary {
  return summarizeAiUsage(read(), now, 7);
}

/** Человеческое имя провайдера для карточки на главной. */
export function providerLabel(provider: string): string {
  switch (provider) {
    case 'minimax':
      return 'MiniMax';
    case 'anthropic':
      return 'MiniMax · Anthropic API';
    case 'local':
      return 'Локальная модель';
    case 'bridge':
      return 'Мост Antigravity / Zed';
    case 'pollinations':
      return 'Pollinations';
    case 'server':
      return 'Сервер Project Tor';
    default:
      return provider || 'Модель';
  }
}

/** Оценка токенов запроса по сообщениям и схемам инструментов (картинка ~800 токенов). */
export function estimatePromptTokens(messages: unknown, tools?: unknown): number {
  let total = 0;
  const walk = (content: unknown, depth: number): void => {
    if (content == null || depth > 4) return;
    if (typeof content === 'string') {
      total += estimateTokens(content);
      return;
    }
    if (Array.isArray(content)) {
      for (const part of content) walk(part, depth + 1);
      return;
    }
    if (typeof content !== 'object') {
      total += estimateTokens(String(content));
      return;
    }
    const block = content as { type?: string; text?: string; content?: unknown; input?: unknown; name?: string; function?: { name?: string; arguments?: string } };
    if (block.type === 'image' || block.type === 'image_url') {
      total += 800;
      return;
    }
    if (typeof block.text === 'string') total += estimateTokens(block.text);
    if (block.type === 'tool_use' || block.type === 'tool_result') {
      if (typeof block.name === 'string') total += estimateTokens(block.name);
      if (block.input !== undefined) total += estimateTokens(JSON.stringify(block.input));
      if (block.content !== undefined) walk(block.content, depth + 1);
      return;
    }
    if (block.function && typeof block.function === 'object') {
      if (typeof block.function.name === 'string') total += estimateTokens(block.function.name);
      if (typeof block.function.arguments === 'string') total += estimateTokens(block.function.arguments);
      return;
    }
    if (block.content !== undefined) walk(block.content, depth + 1);
  };
  if (Array.isArray(messages)) {
    for (const m of messages) {
      if (!m || typeof m !== 'object') continue;
      const msg = m as { content?: unknown; tool_calls?: unknown };
      walk(msg.content, 0);
      if (msg.tool_calls !== undefined) total += estimateTokens(JSON.stringify(msg.tool_calls));
    }
  } else {
    walk(messages, 0);
  }
  if (tools !== undefined) {
    try {
      if (Array.isArray(tools) && tools.length) total += estimateTokens(JSON.stringify(tools));
    } catch {
      /* некорректные схемы не считаем */
    }
  }
  return total;
}

/** Итог токенов одного ответа в чате (отправили запрос — получили ответ). */
export interface TurnUsage {
  /** Сколько обращений к модели было за ответ (шаги инструментов тоже считаются). */
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Доля входных токенов, прочитанных из кэша провайдера: 0..1. */
  cacheHitRate: number;
  /** Сколько запросов посчитано оценкой по тексту, а не по данным провайдера. */
  estimated: number;
  /** Оценка стоимости ответа по тарифам моделей, $ (0 — тариф неизвестен или модель локальная). */
  costUsd: number;
}

let turnAcc: TurnUsage | null = null;

/** Начать копить токены текущего ответа агента. */
export function startTurnUsage(): void {
  turnAcc = {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheHitRate: 0,
    estimated: 0,
    costUsd: 0
  };
}

function addTurnUsage(
  prompt: number,
  completion: number,
  cacheRead: number,
  cacheWrite: number,
  estimated: boolean,
  costUsd = 0
): void {
  if (!turnAcc) return;
  turnAcc.requests += 1;
  turnAcc.promptTokens += Math.max(0, Math.round(prompt));
  turnAcc.completionTokens += Math.max(0, Math.round(completion));
  turnAcc.cacheReadTokens += Math.max(0, Math.round(cacheRead));
  turnAcc.cacheWriteTokens += Math.max(0, Math.round(cacheWrite));
  turnAcc.costUsd = Math.round((turnAcc.costUsd + Math.max(0, Number(costUsd) || 0)) * 1e6) / 1e6;
  if (estimated) turnAcc.estimated += 1;
}

/** Посмотреть накопленные токены текущего ответа, не обнуляя накопитель (для живого показа). */
export function peekTurnUsage(): TurnUsage | null {
  const acc = turnAcc;
  if (!acc || acc.requests === 0) return null;
  return {
    ...acc,
    totalTokens: acc.promptTokens + acc.completionTokens,
    cacheHitRate: acc.promptTokens > 0 ? Math.min(1, acc.cacheReadTokens / acc.promptTokens) : 0
  };
}

/** Забрать итог накопленных токенов ответа (и обнулить накопитель). */
export function takeTurnUsage(): TurnUsage | null {
  const acc = turnAcc;
  turnAcc = null;
  if (!acc || acc.requests === 0) return null;
  acc.totalTokens = acc.promptTokens + acc.completionTokens;
  acc.cacheHitRate = acc.promptTokens > 0 ? Math.min(1, acc.cacheReadTokens / acc.promptTokens) : 0;
  return acc;
}

/** Сбросить накопитель (ответ прервали или упал с ошибкой). */
export function resetTurnUsage(): void {
  turnAcc = null;
}

export interface TrackAiUsageInput {
  provider: string;
  model: string;
  agent?: string;
  /** Токены от провайдера (если поток их прислал). */
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** Входные токены из кэша провайдера. */
  cacheReadTokens?: number;
  /** Входные токены, записанные в кэш провайдера. */
  cacheWriteTokens?: number;
  /** Оценка по длине текста на случай, если провайдер usage не прислал. */
  promptFallback?: number;
  completionFallback?: number;
  /** Время ответа модели на этот запрос, мс. */
  durationMs?: number;
  ok?: boolean;
}

/** Записать факт запроса к модели: точные токены провайдера или оценка по тексту. */
export function trackAiUsage(input: TrackAiUsageInput): void {
  try {
    const p = Math.max(0, Math.round(input.promptTokens ?? 0));
    const c = Math.max(0, Math.round(input.completionTokens ?? 0));
    const t = Math.max(0, Math.round(input.totalTokens ?? 0));
    const hasReal = p + c + t > 0;
    const durationMs = Math.max(0, Math.round(input.durationMs ?? 0));
    if (hasReal) {
      const cc = c || Math.max(0, t - p);
      const costUsd = usageCostUsd(
        input.model,
        { promptTokens: p, completionTokens: cc, cacheReadTokens: input.cacheReadTokens ?? 0, cacheWriteTokens: input.cacheWriteTokens ?? 0 },
        input.provider
      ) ?? 0;
      const rec = recordAiUsage({
        provider: input.provider,
        model: input.model,
        agent: input.agent,
        promptTokens: p,
        completionTokens: cc,
        totalTokens: p + cc || t,
        cacheReadTokens: input.cacheReadTokens ?? 0,
        cacheWriteTokens: input.cacheWriteTokens ?? 0,
        ...(durationMs ? { durationMs } : {}),
        ...(costUsd ? { costUsd } : {}),
        ok: input.ok
      });
      void rec;
      addTurnUsage(p, cc, input.cacheReadTokens ?? 0, input.cacheWriteTokens ?? 0, false, costUsd);
      return;
    }
    const pf = Math.max(0, Math.round(input.promptFallback ?? 0));
    const cf = Math.max(0, Math.round(input.completionFallback ?? 0));
    if (pf + cf <= 0 && input.ok !== false) return;
    const estCost = usageCostUsd(
      input.model,
      { promptTokens: pf, completionTokens: cf },
      input.provider
    ) ?? 0;
    recordAiUsage({
      provider: input.provider,
      model: input.model,
      agent: input.agent,
      promptTokens: pf,
      completionTokens: cf,
      totalTokens: pf + cf,
      estimated: true,
      ...(durationMs ? { durationMs } : {}),
      ...(estCost ? { costUsd: estCost } : {}),
      ok: input.ok
    });
    addTurnUsage(pf, cf, 0, 0, true, estCost);
  } catch {
    /* учёт не должен ломать чат */
  }
}
