/**
 * Контекстное окно агента для локальной модели: измеряем запрос в токенах,
 * отбираем нужные инструменты, обрезаем длинные результаты и сжимаем старую
 * переписку в краткое резюме, когда всё вместе не помещается в окно модели.
 */
import {
  buildSummaryMessage,
  compactTool,
  contentText,
  estimateMessagesTokens,
  estimateTokens,
  estimateToolsTokens,
  findCutIndex,
  formatCtx,
  isSummaryMessage,
  pickLocalWindow,
  pickTools,
  promptBudget,
  summaryBody,
  summaryTranscript,
  trimToolResults,
  truncateMiddle,
  type FitMessageLike,
  type FitToolLike
} from '@panel/core';
import { api } from './api';
export { microCompact, MICROCOMPACT_TRIGGER } from '@panel/core';
import { getLocalCtxPref, localApi, type LocalStatus } from './localModel';

export type { FitMessageLike, FitToolLike };

/** Окно по умолчанию, если сервер не сказал своё. */
export const DEFAULT_LOCAL_CTX = 8192;

/** Инструменты, которые агенту нужны почти всегда — берём их первыми. */
export const LOCAL_ESSENTIAL_TOOLS = [
  'code',
  'read_canvas',
  'view_canvas',
  'list_nodes',
  'get_node',
  'apply_ops',
  'render_preview',
  'inspect_layout',
  'take_screenshot',
  'show',
  'list_sheets',
  'switch_sheet',
  'project'
];

/** Системная подсказка суммаризатору. */
export const SUMMARY_SYSTEM =
  'Ты сжимаешь длинную переписку дизайнера с ИИ-агентом в редакторе макетов Project Tor. ' +
  'Резюме встанет в контекст модели вместо старых сообщений, поэтому сохрани всё важное: ' +
  'что просил пользователь, что уже сделано (листы, файлы кода, узлы, цвета, тексты), ' +
  'какие инструменты и файлы важны, какие ограничения и договорённости, что осталось. ' +
  'Пиши по-русски, коротко, пунктами, только факты из переписки. Не вызывай инструменты. Отвечай только резюме.';

let ctxCache: { at: number; ctx: number; key: string; ttl: number } | null = null;

/** Сбрасываем кэш окна (после смены модели или настройки). */
export function resetLocalContextCache(): void {
  ctxCache = null;
}

/**
 * Окно, с которым запущена локальная модель.
 *
 * Спрашиваем сервер (кэш 20 с — только для настоящего окна движка). Пока модель
 * перезапускается или грузится, движок ещё не сказал окно: не подставляем «8K»
 * наугад (из-за этого агент сжимал историю при выбранных 64K), а берём выбор
 * человека или окно, которое подобралось бы этой модели. Совсем ничего не известно —
 * 0: запрос уйдёт как есть, без сжатия.
 */
export async function localContextWindow(model?: string): Promise<number> {
  const key = String(model ?? '');
  const hit = ctxCache;
  if (hit && hit.key === key && Date.now() - hit.at < hit.ttl) return hit.ctx;
  let last: LocalStatus | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const st = await localApi.status();
      last = st;
      const live = st?.serving?.ctx && st.serving.ctx > 0 ? st.serving.ctx : 0;
      if (live) {
        ctxCache = { at: Date.now(), ctx: live, key, ttl: 20000 };
        return live;
      }
    } catch {
      /* сервер не ответил — попробуем ещё раз */
    }
    // модель могла в этот момент перезапускаться с новым окном — подождём немного
    if (attempt < 2) await new Promise((r) => setTimeout(r, 700));
  }
  const picked = pickLocalWindow({ prefCtx: getLocalCtxPref(), model, models: last?.models });
  if (picked > 0) {
    ctxCache = { at: Date.now(), ctx: picked, key, ttl: 5000 };
    return picked;
  }
  return 0;
}

/** Ошибка «запрос не помещается в контекст» (от панели или от движка). */
export function isContextOverflowError(err: unknown): boolean {
  const msg = String((err as { message?: string; data?: { error?: string } })?.message ?? err ?? '');
  return /не помещается в контекст|context_overflow|exceed_context|exceeds the available context|context size|n_prompt_tokens/i.test(msg);
}

/** Сколько узлов доски показывать агенту в контексте при таком окне. */
export function ctxNodesCap(ctx: number): number {
  if (!ctx || ctx > 32768) return 160;
  if (ctx <= 8192) return 24;
  if (ctx <= 16384) return 48;
  return 96;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function summaryPrompt(prev: string, transcript: string, maxWords: number): string {
  return (
    'Обнови краткое резюме переписки дизайнера с ИИ-агентом.' +
    (prev ? '\n\nПрежнее резюме (что было раньше):\n' + prev : '') +
    '\n\nСтарые сообщения, которые сейчас уходят из контекста:\n' +
    transcript +
    '\n\nНапиши одно обновлённое резюме до ' +
    maxWords +
    ' слов, пунктами: 1) что просил пользователь; 2) что сделано (листы, код, узлы, инструменты, результат); 3) важные факты, цвета, тексты, ограничения; 4) что осталось. Только факты из переписки.'
  );
}

/** Один вызов суммаризатора (та же локальная модель, без инструментов). */
async function callSummarizer(prompt: string, opts: { ctx: number; model: string; signal?: AbortSignal }): Promise<string> {
  const maxTokens = Math.min(1024, Math.max(256, Math.round(opts.ctx * 0.22)));
  const reply = await api.directLocalToolsChat(
    [
      { role: 'system', content: SUMMARY_SYSTEM },
      { role: 'user', content: prompt }
    ],
    opts.model,
    [],
    undefined,
    undefined,
    { signal: opts.signal, maxTokens }
  );
  return (reply.text ?? '').trim();
}

/** Делит сообщения на группы, каждая из которых влезает в один вызов суммаризатора. */
function groupMessages(messages: FitMessageLike[], budgetTokens: number): FitMessageLike[][] {
  const groups: FitMessageLike[][] = [];
  let cur: FitMessageLike[] = [];
  let tokens = 0;
  for (const m of messages) {
    const t = estimateTokens(summaryTranscript([m], 900));
    if (cur.length && tokens + t > budgetTokens) {
      groups.push(cur);
      cur = [];
      tokens = 0;
    }
    cur.push(m);
    tokens += t;
  }
  if (cur.length) groups.push(cur);
  const MAX = 4;
  if (groups.length > MAX) {
    const merged: FitMessageLike[][] = [];
    const per = Math.ceil(messages.length / MAX);
    for (let i = 0; i < messages.length; i += per) merged.push(messages.slice(i, i + per));
    return merged;
  }
  return groups;
}

export interface SummaryOptions {
  ctx: number;
  model: string;
  signal?: AbortSignal;
}

/**
 * Сжимает выброшенные из контекста сообщения в резюме (с учётом прошлого резюме).
 * Большой кусок переписки режет на части по окну модели. Возвращает '' — если
 * суммаризатор не ответил (тогда агент просто продолжит без сводки).
 */
export async function summarizeDropped(
  prevSummary: string,
  messages: FitMessageLike[],
  opts: SummaryOptions
): Promise<{ text: string; calls: number }> {
  if (!messages.length) return { text: '', calls: 0 };
  const ctx = opts.ctx > 0 ? opts.ctx : DEFAULT_LOCAL_CTX;
  const budget = promptBudget(ctx);
  const transcriptBudget = Math.max(400, Math.min(budget - estimateTokens(SUMMARY_SYSTEM) - 700, Math.round(budget * 0.6)));
  const groups = groupMessages(messages, Math.max(200, transcriptBudget));
  let summary = prevSummary;
  let ok = false;
  let calls = 0;
  for (const group of groups) {
    const limitChars = Math.max(160, Math.min(900, Math.floor((transcriptBudget * 1.8) / Math.max(1, group.length))));
    let transcript = summaryTranscript(group, limitChars);
    if (estimateTokens(transcript) > transcriptBudget) {
      transcript = truncateMiddle(transcript, Math.max(600, Math.floor(transcriptBudget * 1.8)));
    }
    calls++;
    const ask = (text: string) =>
      callSummarizer(summaryPrompt(summary, text, 220), { ctx, model: opts.model, signal: opts.signal });
    try {
      let next = '';
      try {
        next = await ask(transcript);
      } catch (err) {
        // Окно движка оказалось меньше, чем мы думали: ужимаем выдержку и пробуем ещё раз.
        const smaller = truncateMiddle(transcript, Math.max(500, Math.floor(transcript.length / 2)));
        if (!isContextOverflowError(err) || smaller.length >= transcript.length) throw err;
        next = await ask(smaller);
      }
      if (next) {
        summary = next;
        ok = true;
      }
    } catch {
      /* суммаризатор не ответил — попробуем обойтись без сводки */
    }
  }
  return { text: ok ? summary : '', calls };
}

/** Доля окна, при которой старую часть истории пора сжимать в контрольную точку. */
export const CHECKPOINT_TRIGGER = 0.6;
/** Доля окна, которую после сжатия оставляем под свежие сообщения. */
export const CHECKPOINT_KEEP_RATIO = 0.4;
/** Системная подсказка суммаризатору контрольной точки. */
export const CHECKPOINT_SYSTEM =
  'Ты сжимаешь длинную переписку ИИ-агента в контрольную точку (сжатый контекст). ' +
  'Агент продолжит работу по ней, не видя старых сообщений, поэтому первым делом сохрани ЗАДАЧУ пользователя (раздел ЗАДАЧА) — что он просил и чего ждёт; она не должна потеряться, даже если в переписке много шагов. ' +
  'Дальше: что уже сделано (файлы и пути, доски, команды и результат), важные факты, ссылки, ограничения и договорённости, что осталось и следующий шаг. ' +
  'Пиши по-русски, коротко, пунктами, только факты из текста. Не вызывай инструменты. Отвечай только контрольной точкой.';

function messageHasToolResult(m: FitMessageLike): boolean {
  if (!Array.isArray(m.content)) return false;
  return m.content.some((b) => b && typeof b === 'object' && (b as { type?: string }).type === 'tool_result');
}

/** Граница, с которой историю можно резать, не оторвав результат инструмента от вызова. */
function checkpointCleanStart(m: FitMessageLike): boolean {
  if (m.role === 'assistant') return true;
  return m.role === 'user' && !messageHasToolResult(m);
}

export interface CheckpointPlan {
  /** Окно приблизилось к порогу или сработал шаговый саммарайз — старую часть пора сжимать. */
  needed: boolean;
  /** Сколько окна занято сейчас: 0..1+ (система + инструменты + история). */
  ratio: number;
  usedTokens: number;
  windowTokens: number;
  /** Индекс сообщения, с которого начинается свежая часть (её оставляем как есть). */
  cutIndex: number;
  /** Сколько сообщений уйдёт в контрольную точку. */
  compressCount: number;
  /** Сколько токенов в сжимаемой части. */
  compressTokens: number;
  /** В начале истории уже есть контрольная точка. */
  hasCheckpoint: boolean;
  /** Сжатие запущено по шагам (окно ещё не полно), а не по объёму. */
  stepBased?: boolean;
}

/** Насколько занято окно: 0..1+ (система + инструменты + история). */
export function contextRatio(
  messages: FitMessageLike[],
  opts: { system?: string; tools?: FitToolLike[]; windowTokens: number }
): number {
  const win = Math.max(2000, Number(opts.windowTokens) || DEFAULT_LOCAL_CTX);
  const used =
    estimateTokens(String(opts.system ?? '')) + estimateToolsTokens(opts.tools ?? []) + estimateMessagesTokens(messages);
  return used / win;
}

/**
 * План контрольной точки.
 *
 * По объёму окна: если занято больше порога (по умолчанию 60%), первые сообщения
 * истории уходят в резюме (выжимку вырезанного), свежая часть (~40% окна) остаётся.
 *
 * По шагам (opts.force): даже если окно не полно, накопившуюся старую часть
 * (кроме последних keepRecent сообщений) сжимаем в обновлённое резюме — задача
 * остаётся «в голове» агента, а контекст не раздувается на длинных задачах.
 */
export function planCheckpoint(
  messages: FitMessageLike[],
  opts: {
    system?: string;
    tools?: FitToolLike[];
    windowTokens: number;
    trigger?: number;
    keepRatio?: number;
    /** Шаговый саммарайз: можно сжимать до заполнения окна. */
    force?: boolean;
    /** Сколько последних сообщений оставлять при шаговом сжатии. */
    keepRecent?: number;
    /** Минимум токенов в сжимаемой части для шагового сжатия. */
    minCompressTokens?: number;
  }
): CheckpointPlan {
  const win = Math.max(2000, Number(opts.windowTokens) || DEFAULT_LOCAL_CTX);
  const fixed = estimateTokens(String(opts.system ?? '')) + estimateToolsTokens(opts.tools ?? []);
  const usedTokens = fixed + estimateMessagesTokens(messages);
  const ratio = usedTokens / win;
  const trigger = opts.trigger && opts.trigger > 0 && opts.trigger < 1 ? opts.trigger : CHECKPOINT_TRIGGER;
  const hasCheckpoint = !!messages.length && isSummaryMessage(messages[0]);
  const empty: CheckpointPlan = {
    needed: false,
    ratio,
    usedTokens,
    windowTokens: win,
    cutIndex: 0,
    compressCount: 0,
    compressTokens: 0,
    hasCheckpoint
  };
  const start = hasCheckpoint ? 1 : 0;
  const hist = messages.slice(start);
  const volume = ratio >= trigger;
  const step = !volume && !!opts.force && hist.length >= 8;
  if (!volume && !step) return empty;
  let rel = 0;
  if (volume) {
    if (hist.length < 4) return empty;
    const keepRatio = opts.keepRatio && opts.keepRatio > 0.1 && opts.keepRatio < 1 ? opts.keepRatio : CHECKPOINT_KEEP_RATIO;
    const keepTokens = Math.max(400, Math.round(win * keepRatio) - fixed);
    rel = findCutIndex(hist, keepTokens);
    // findCutIndex умеет остановиться на реплике с tool_result — дочищаем до границы шага.
    while (rel < hist.length && !checkpointCleanStart(hist[rel])) rel++;
    if (rel <= 0 || rel >= hist.length) return empty;
    const compress = hist.slice(0, rel);
    if (compress.length < 2) return empty;
    return {
      needed: true,
      ratio,
      usedTokens,
      windowTokens: win,
      cutIndex: start + rel,
      compressCount: compress.length,
      compressTokens: estimateMessagesTokens(compress),
      hasCheckpoint
    };
  }
  // Шаговый саммарайз: оставляем последние keepRecent сообщений, остальное — в резюме.
  const recentKeep = Math.max(4, Math.min(16, opts.keepRecent ?? 8));
  rel = Math.max(0, hist.length - recentKeep);
  while (rel < hist.length && !checkpointCleanStart(hist[rel])) rel++;
  if (rel <= 0 || rel >= hist.length) return empty;
  const compress = hist.slice(0, rel);
  const minTokens = Math.max(500, opts.minCompressTokens ?? 2500);
  if (compress.length < 4 || estimateMessagesTokens(compress) < minTokens) return empty;
  return {
    needed: true,
    ratio,
    usedTokens,
    windowTokens: win,
    cutIndex: start + rel,
    compressCount: compress.length,
    compressTokens: estimateMessagesTokens(compress),
    hasCheckpoint,
    stepBased: true
  };
}

/** Подсказка суммаризатору: прежняя контрольная точка + стенограмма сжимаемой части. */
export function checkpointPrompt(prev: string, transcript: string, maxWords = 350): string {
  return (
    'Обнови контрольную точку работы ИИ-агента.' +
    (prev ? '\n\nПрежняя контрольная точка:\n' + prev : '') +
    '\n\nЧто нужно сжать (старые сообщения агента):\n' +
    transcript +
    '\n\nНапиши одну обновлённую контрольную точку до ' +
    maxWords +
    ' слов, пунктами: 1) ЗАДАЧА — что просил пользователь и чего он ждёт (сохрани исходную цель и важные уточнения); ' +
    '2) СДЕЛАНО — файлы и пути, доски, команды, результат; 3) ВАЖНОЕ — факты, ссылки, ограничения, договорённости; ' +
    '4) ОСТАЛОСЬ — что не сделано и следующий шаг. Только факты из текста.'
  );
}

export interface CheckpointOptions {
  windowTokens: number;
  /** Система и схемы инструментов — чтобы точно измерить занятое окно. */
  system?: string;
  tools?: FitToolLike[];
  trigger?: number;
  keepRatio?: number;
  /** Шаговый саммарайз: можно сжимать до заполнения окна. */
  force?: boolean;
  keepRecent?: number;
  minCompressTokens?: number;
  /** Чем сжать: та же модель без инструментов. Возвращает текст контрольной точки. */
  summarize: (prompt: string, system: string) => Promise<string>;
  maxWords?: number;
  /** Предел знаков стенограммы за один заход суммаризатора. */
  maxTranscriptChars?: number;
  signal?: AbortSignal;
}

export interface CheckpointResult {
  plan: CheckpointPlan;
  /** Новая история: [контрольная точка, ...свежие сообщения] (без системного сообщения). */
  messages: FitMessageLike[];
  checkpoint: string;
  changed: boolean;
}

/**
 * Сжимает старую часть истории в контрольную точку. Если суммаризатор не ответил,
 * история остаётся как была (changed=false) — дальше сработает обычная обрезка окна.
 */
export async function buildCheckpoint(messages: FitMessageLike[], opts: CheckpointOptions): Promise<CheckpointResult> {
  const plan = planCheckpoint(messages, opts);
  const prev = plan.hasCheckpoint ? summaryBody(messages[0]) : '';
  if (!plan.needed || plan.compressCount <= 0) {
    return { plan, messages, checkpoint: prev, changed: false };
  }
  if (opts.signal?.aborted) return { plan, messages, checkpoint: prev, changed: false };
  const start = plan.hasCheckpoint ? 1 : 0;
  const compress = messages.slice(start, plan.cutIndex);
  let transcript = summaryTranscript(compress, 700);
  const maxChars = Math.max(2000, Number(opts.maxTranscriptChars) || 12000);
  if (transcript.length > maxChars) transcript = truncateMiddle(transcript, maxChars);
  let text = '';
  try {
    text = String((await opts.summarize(checkpointPrompt(prev, transcript, opts.maxWords ?? 350), CHECKPOINT_SYSTEM)) ?? '').trim();
  } catch {
    text = '';
  }
  if (!text) return { plan, messages, checkpoint: prev, changed: false };
  let next = messages.slice(plan.cutIndex);
  const summaryMsg = buildSummaryMessage(text) as FitMessageLike;
  if (next.length && next[0].role === 'user' && typeof next[0].content === 'string' && !messageHasToolResult(next[0])) {
    // Реплика пользователя идёт сразу за сводкой — склеиваем, чтобы роли чередовались.
    next = [{ role: 'user', content: String(summaryMsg.content) + '\n\n' + next[0].content }, ...next.slice(1)];
  } else {
    next = [summaryMsg, ...next];
  }
  return { plan, messages: next, checkpoint: text, changed: true };
}

export interface PackInput {
  /** Контекстное окно модели, токенов. */
  ctx: number;
  /** Сообщения в формате OpenAI: [system, ...история]. */
  messages: FitMessageLike[];
  /** Схемы инструментов (OpenAI-формат или Anthropic). */
  tools: FitToolLike[];
  /** Текст текущей задачи — по нему отбираем инструменты. */
  query?: string;
  /** Недавно вызванные инструменты. */
  recentTools?: string[];
  /** Обязательные инструменты. */
  essential?: string[];
  /** Локальная модель — ею же делаем сводку. */
  model: string;
  signal?: AbortSignal;
  /** Сообщение о сжатии истории для пользователя. */
  onNotice?: (text: string) => void;
  /** false — не звать модель ради сводки (только резать). */
  summarize?: boolean;
}

export interface PackResult {
  messages: FitMessageLike[];
  tools: FitToolLike[];
  /** Сколько токенов занимает запрос после упаковки. */
  tokens: number;
  /** Бюджет запроса (окно минус резерв под ответ). */
  budget: number;
  changed: boolean;
  /** Сколько сообщений сжато в сводку. */
  summarized: number;
  /** Сколько сообщений убрано из контекста. */
  dropped: number;
}

/** Системный текст сообщения. */
function systemTextOf(m: FitMessageLike | undefined): string {
  return m ? contentText(m.content) : '';
}

/**
 * Упаковывает запрос в контекстное окно:
 * 1) при нехватке места инструменты ужимаются (короткие описания + только нужные);
 * 2) длинные результаты инструментов обрезаются;
 * 3) старые сообщения уходят в сводку, сделанную той же моделью;
 * 4) если всё ещё не влезает — режем хвосты и старые сообщения.
 */
export async function packContext(input: PackInput): Promise<PackResult> {
  const ctx = input.ctx > 0 ? input.ctx : DEFAULT_LOCAL_CTX;
  const budget = promptBudget(ctx);
  const src = input.messages;
  const system = src[0] ?? { role: 'system', content: '' };
  let hist = src.slice(1);
  let summary = '';
  if (hist[0] && isSummaryMessage(hist[0])) {
    summary = summaryBody(hist[0]);
    hist = hist.slice(1);
  }
  let toolsChanged = false;
  let trimmed = false;
  let truncated = false;

  // 1. Инструменты: если все схемы не влезают в разумную долю окна — короткие описания и отбор.
  let tools = input.tools;
  if (tools.length) {
    const toolsBudget = Math.max(700, Math.min(Math.round(budget * 0.4), 3200));
    if (estimateToolsTokens(tools) > toolsBudget) {
      const compacted = tools.map((t) => compactTool(t, 110));
      tools = pickTools(compacted, {
        query: input.query ?? '',
        budgetTokens: toolsBudget,
        essential: input.essential ?? LOCAL_ESSENTIAL_TOOLS,
        recent: input.recentTools
      });
      toolsChanged = true;
    }
  }

  // 2. Длинные результаты инструментов.
  const tr = trimToolResults(hist, { maxChars: 700, recentChars: 2500, keepRecent: 2 });
  if (tr.savedChars > 0) trimmed = true;
  hist = tr.messages;

  // 3. Длинные тексты старых сообщений (последние два не трогаем).
  hist = hist.map((m, i) => {
    if (i >= hist.length - 2 || Array.isArray(m.content)) return m;
    const text = contentText(m.content);
    if (text.length <= 6000) return m;
    truncated = true;
    return { ...m, content: text.slice(0, 2500) + '\n… (сообщение сокращено)' };
  });

  const sysTokens = estimateTokens(systemTextOf(system));
  const toolsTokens = estimateToolsTokens(tools);
  const summaryTokens = () => (summary ? estimateTokens(summary) + 16 : 0);
  const total = () => sysTokens + toolsTokens + summaryTokens() + estimateMessagesTokens(hist);

  let summarized = 0;
  let dropped = 0;

  if (total() > budget) {
    // 4. Старая история уходит: последние сообщения остаются, остальные — в сводку.
    // Оставляем запас (22% бюджета), чтобы следующие шаги не вызывали сводку каждый раз.
    const summaryReserve = summary ? summaryTokens() : Math.min(650, Math.round(budget * 0.22));
    const headroom = Math.round(budget * 0.2);
    const keepBudget = Math.max(300, budget - sysTokens - toolsTokens - summaryReserve - headroom);
    const cut = findCutIndex(hist, keepBudget);
    const toDrop = hist.slice(0, cut);
    if (toDrop.length) {
      const dropTokens = estimateMessagesTokens(toDrop);
      dropped = toDrop.length;
      if (input.summarize !== false && (toDrop.length >= 2 || dropTokens >= 120)) {
        const res = await summarizeDropped(summary, toDrop, { ctx, model: input.model, signal: input.signal });
        if (res.text) {
          summary = res.text;
          summarized = toDrop.length;
        }
      }
      hist = hist.slice(cut);
    }
  }

  // 5. Всё ещё не влезает — режем дальше без сводки, потом укорачиваем хвосты.
  let guard = 0;
  while (total() > budget && guard++ < 24) {
    const keepBudget = Math.max(200, budget - sysTokens - toolsTokens - summaryTokens());
    const cut = findCutIndex(hist, keepBudget);
    if (cut > 0) {
      hist = hist.slice(cut);
      dropped += cut;
      continue;
    }
    let bi = -1;
    let bl = 0;
    for (let i = 0; i < hist.length - 1; i++) {
      const l = contentText(hist[i].content).length;
      if (l > bl) {
        bl = l;
        bi = i;
      }
    }
    if (bi < 0 || bl <= 400) break;
    const keep = Math.max(300, Math.floor(bl / 2));
    hist = hist.map((m, i) => (i === bi ? { ...m, content: truncateMiddle(contentText(m.content), keep) } : m));
    truncated = true;
  }

  // 6. Сводка сама слишком разрослась — ужимаем её.
  if (total() > budget && summary) {
    const over = total() - budget;
    const keepChars = Math.max(200, summary.length - Math.ceil(over * 2.2) - 100);
    if (keepChars < summary.length) {
      summary = truncateMiddle(summary, keepChars);
      truncated = true;
    }
  }

  // 7. Совсем не помещается — укорачиваем системный текст.
  let finalSystem = system;
  if (total() > budget && sysTokens > 900) {
    const over = total() - budget;
    const keepChars = Math.max(900, systemTextOf(system).length - Math.ceil(over * 2.2) - 200);
    finalSystem = { ...system, content: truncateMiddle(systemTextOf(system), keepChars) };
    truncated = true;
  }

  const outMessages: FitMessageLike[] = [
    finalSystem,
    ...(summary ? [buildSummaryMessage(summary) as FitMessageLike] : []),
    ...hist
  ];
  const tokens =
    estimateTokens(systemTextOf(finalSystem)) +
    toolsTokens +
    summaryTokens() +
    estimateMessagesTokens(hist);
  const changed = toolsChanged || trimmed || truncated || summarized > 0 || dropped > 0;
  if (input.onNotice) {
    if (summarized > 0) {
      input.onNotice(
        'История сжата под контекст ' +
          formatCtx(ctx) +
          ': ' +
          summarized +
          ' ' +
          plural(summarized, 'сообщение', 'сообщения', 'сообщений') +
          ' → краткое содержание' +
          (dropped > summarized ? ' (ещё ' + (dropped - summarized) + ' убрано)' : '')
      );
    } else if (dropped > 0) {
      input.onNotice(
        'Старые сообщения убраны из контекста ' +
          formatCtx(ctx) +
          ': ' +
          dropped +
          ' ' +
          plural(dropped, 'сообщение', 'сообщения', 'сообщений')
      );
    }
  }
  return { messages: outMessages, tools, tokens, budget, changed, summarized, dropped };
}
