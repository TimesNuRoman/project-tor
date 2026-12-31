import {
  estimateTokens,
  normalizeAiUsageRecord,
  summarizeAiUsage,
  usageCostUsd,
  usageDayKey,
  type AiUsageRecord,
  type AiUsageSummary
} from '@panel/core';

export { estimateTokens } from '@panel/core';

/** Хранилище статистики ИИ в браузере: одна запись — один запрос к модели. */
const KEY = 'panel.aiUsage.v1';
/** Дневные агрегаты записей, вытесненных из основного списка: итоги за всё время не теряются. */
const ARCHIVE_KEY = 'panel.aiUsage.archive.v1';
/** Больше не храним: старые записи сворачиваются в дневной архив, чтобы не раздувать localStorage. */
const MAX_RECORDS = 2000;
const MAX_ARCHIVE = 4000;
const EVENT = 'panel:ai-usage';
/** Канал для других окон приложения (мини-чат): сообщение о новой записи. */
const BC_NAME = 'panel-ai-usage';

function parseRecords(raw: string | null): AiUsageRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((r): r is AiUsageRecord => !!r && typeof r === 'object' && typeof r.at === 'number');
    }
  } catch {
    /* битый JSON — считаем, что записей нет */
  }
  return [];
}

/**
 * Всегда читаем localStorage: статистику пишут и другие окна приложения
 * (мини-чат — отдельное окно), а кеш в памяти окна делал записи невидимыми
 * и приводил к их перезаписи устаревшим списком.
 */
function read(): AiUsageRecord[] {
  try {
    return parseRecords(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function readArchive(): AiUsageRecord[] {
  try {
    return parseRecords(localStorage.getItem(ARCHIVE_KEY));
  } catch {
    return [];
  }
}

function persist(key: string, list: AiUsageRecord[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // переполнение хранилища — оставляем только свежую половину
    try {
      localStorage.setItem(key, JSON.stringify(list.slice(-Math.floor(list.length / 2))));
    } catch {
      /* хранилище недоступно — статистика живёт до перезагрузки */
    }
  }
}

function notify(): void {
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch {
    /* вне браузера */
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(BC_NAME);
      bc.postMessage('changed');
      bc.close();
    }
  } catch {
    /* нет BroadcastChannel — другие окна обновятся по storage или фокусу */
  }
}

function writeRecords(list: AiUsageRecord[]): void {
  persist(KEY, list);
  notify();
}

function archiveKey(r: AiUsageRecord): string {
  return [usageDayKey(r.at), r.provider, r.model, r.agent ?? '', r.estimated ? 1 : 0, r.ok === false ? 0 : 1].join('|');
}

/** Свернуть вытесненные записи в дневные агрегаты (запросы суммируются). */
function foldIntoArchive(dropped: AiUsageRecord[]): void {
  if (!dropped.length) return;
  const byKey = new Map<string, AiUsageRecord>();
  for (const raw of readArchive()) {
    const r = normalizeAiUsageRecord(raw);
    byKey.set(archiveKey(r), r);
  }
  for (const raw of dropped) {
    const r = normalizeAiUsageRecord(raw);
    const key = archiveKey(r);
    const cur = byKey.get(key);
    const addReq = Math.max(1, r.requests ?? 1);
    if (!cur) {
      byKey.set(key, { ...r, requests: addReq });
      continue;
    }
    const curReq = Math.max(1, cur.requests ?? 1);
    const cacheRead = (cur.cacheReadTokens ?? 0) + (r.cacheReadTokens ?? 0);
    const cacheWrite = (cur.cacheWriteTokens ?? 0) + (r.cacheWriteTokens ?? 0);
    const durationMs = (cur.durationMs ?? 0) + (r.durationMs ?? 0);
    const costUsd = Math.round(((cur.costUsd ?? 0) + (r.costUsd ?? 0)) * 1e6) / 1e6;
    byKey.set(key, {
      at: Math.max(cur.at, r.at),
      provider: cur.provider,
      model: cur.model,
      ...(cur.agent ? { agent: cur.agent } : {}),
      promptTokens: cur.promptTokens + r.promptTokens,
      completionTokens: cur.completionTokens + r.completionTokens,
      totalTokens: cur.totalTokens + r.totalTokens,
      ...(cacheRead ? { cacheReadTokens: cacheRead } : {}),
      ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
      ...(cur.estimated || r.estimated ? { estimated: true } : {}),
      ...(durationMs ? { durationMs } : {}),
      ...(costUsd ? { costUsd } : {}),
      ...(cur.ok === false || r.ok === false ? { ok: false } : {}),
      requests: curReq + addReq
    });
  }
  const merged = Array.from(byKey.values()).sort((a, b) => a.at - b.at);
  persist(ARCHIVE_KEY, merged.slice(-MAX_ARCHIVE));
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
    // Свежий список из localStorage, а не из памяти окна: так записи других окон не теряются.
    const list = read().concat(rec);
    if (list.length > MAX_RECORDS) {
      const cut = list.length - MAX_RECORDS;
      try {
        foldIntoArchive(list.slice(0, cut));
      } catch {
        /* архив не сохранился — свежие записи всё равно сохраняем */
      }
      writeRecords(list.slice(cut));
    } else {
      writeRecords(list);
    }
    return rec;
  } catch {
    return null;
  }
}

export function clearAiUsage(): void {
  persist(ARCHIVE_KEY, []);
  writeRecords([]);
}

export function subscribeAiUsage(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === ARCHIVE_KEY || e.key === null) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', onStorage);
  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(BC_NAME);
      bc.onmessage = () => listener();
    } catch {
      bc = null;
    }
  }
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', onStorage);
    try {
      bc?.close();
    } catch {
      /* уже закрыт */
    }
  };
}

export function getAiUsageSummary(now: number = Date.now()): AiUsageSummary {
  return summarizeAiUsage(read().concat(readArchive()), now, 7);
}

/** Человеческое имя провайдера для карточки на главной. */
export function providerLabel(provider: string): string {
  switch (provider) {
    case 'minimax':
      return 'MiniMax';
    case 'anthropic':
      return 'Anthropic (Claude)';
    case 'openai':
      return 'OpenAI';
    case 'google':
      return 'Google Gemini';
    case 'deepseek':
      return 'DeepSeek';
    case 'openrouter':
      return 'OpenRouter';
    case 'groq':
      return 'Groq';
    case 'xai':
      return 'xAI (Grok)';
    case 'cloudflare':
      return 'Cloudflare Workers AI';
    case 'custom':
      return 'Свой API';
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
