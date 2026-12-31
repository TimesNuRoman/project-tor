/**
 * Упаковка запроса в контекстное окно модели: оценка токенов, отбор инструментов,
 * обрезка длинных результатов и выбор границы, до которой историю пора сжать.
 * Чистые функции — их же использует сервер и агент.
 */

/** Схема инструмента в любом из форматов (Anthropic / OpenAI). */
export interface FitToolLike {
  type?: string;
  name?: string;
  description?: string;
  parameters?: unknown;
  function?: { name: string; description: string; parameters: unknown };
}

/** Сообщение в формате OpenAI (или плоское {role, content}). */
export interface FitMessageLike {
  role: string;
  content: string | null | unknown[];
  tool_calls?: unknown[];
  tool_call_id?: string;
}

/** Служебная метка сообщения со сводкой старой переписки. */
export const SUMMARY_PREFIX = 'Краткое содержание предыдущей переписки';

/**
 * Оценка числа токенов по тексту (без токенизатора, но с запасом):
 * латиница, код и JSON — ~3.2 символа на токен, кириллица — ~2.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let ascii = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 128) ascii++;
    else if (c >= 0xd800 && c <= 0xdbff) {
      i++;
      other += 2;
    } else other++;
  }
  return Math.max(1, Math.ceil(ascii / 3.2 + other / 2.0));
}

/** Текстовое содержимое сообщения (картинки заменяются пометкой). */
export function contentText(content: string | null | unknown[] | undefined): string {
  return contentTextDepth(content, 0);
}

/** Текст блоков сообщения: текст, вызовы инструментов и их результаты (Anthropic-формат). */
function contentTextDepth(content: string | null | unknown[] | undefined, depth: number): string {
  if (depth > 4) return '';
  if (typeof content === 'string') return content;
  if (!content) return '';
  if (!Array.isArray(content)) return String(content);
  const parts: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      parts.push(item);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const obj = item as { type?: string; text?: string; name?: string; input?: unknown; content?: unknown };
    if (obj.type === 'tool_use') {
      let args = '';
      try {
        args = obj.input === undefined ? '' : JSON.stringify(obj.input);
      } catch {
        args = '';
      }
      parts.push('[вызов ' + String(obj.name ?? '') + (args ? ' ' + args : '') + ']');
      continue;
    }
    if (obj.type === 'tool_result') {
      const inner = typeof obj.content === 'string' ? obj.content : contentTextDepth(obj.content as unknown[] | undefined, depth + 1);
      if (inner) parts.push(inner);
      continue;
    }
    if (obj.type === 'text' || typeof obj.text === 'string') {
      if (obj.text) parts.push(obj.text);
    } else if (obj.type === 'image' || obj.type === 'image_url') {
      parts.push('[изображение]');
    }
  }
  return parts.join(' ');
}

/** Сколько картинок в сообщении. */
function countImages(content: string | null | unknown[] | undefined): number {
  if (!Array.isArray(content)) return 0;
  let n = 0;
  for (const item of content) {
    if (item && typeof item === 'object') {
      const t = (item as { type?: string }).type;
      if (t === 'image' || t === 'image_url') n++;
    }
  }
  return n;
}

/** Оценка токенов одного сообщения: текст + вызовы инструментов + картинки. */
export function estimateMessageTokens(m: FitMessageLike): number {
  let n = 4 + estimateTokens(contentText(m.content));
  if (m.tool_calls) n += estimateTokens(JSON.stringify(m.tool_calls));
  n += countImages(m.content) * 256;
  return n;
}

/** Оценка токенов списка сообщений. */
export function estimateMessagesTokens(messages: FitMessageLike[]): number {
  let n = 0;
  for (const m of messages) n += estimateMessageTokens(m);
  return n;
}

/** Оценка токенов одной схемы инструмента. */
export function estimateToolTokens(tool: FitToolLike): number {
  const body = tool.function
    ? { name: tool.function.name, description: tool.function.description, parameters: tool.function.parameters }
    : {
        name: tool.name,
        description: tool.description,
        // Anthropic-схемы держат параметры в input_schema — без него оценка занижалась в разы.
        parameters:
          tool.parameters ?? (tool as { input_schema?: unknown }).input_schema
      };
  return 8 + estimateTokens(JSON.stringify(body));
}

/** Оценка токенов всех схем инструментов. */
export function estimateToolsTokens(tools: FitToolLike[]): number {
  let n = 0;
  for (const t of tools) n += estimateToolTokens(t);
  return n;
}

/** Оценка всего запроса: сообщения + инструменты. */
export function estimatePromptTokens(messages: FitMessageLike[], tools: FitToolLike[] = []): number {
  return estimateMessagesTokens(messages) + estimateToolsTokens(tools);
}

/** Имя инструмента (в любой из схем). */
export function fitToolName(tool: FitToolLike): string {
  return tool.function?.name ?? tool.name ?? '';
}

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Короткое описание инструмента: первая фраза, не длиннее limit символов. */
export function compactDescribe(desc: string, limit = 120): string {
  const text = normalizeSpace(desc);
  if (text.length <= limit) return text;
  const cut = text.slice(0, Math.max(1, limit - 1));
  const sp = cut.lastIndexOf(' ');
  return (sp > limit * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—-]+$/, '') + '…';
}

/** Схема с коротким описанием — экономит тысячи токенов на каталоге инструментов. */
export function compactTool<T extends FitToolLike>(tool: T, limit = 120): T {
  if (tool.function) {
    return { ...tool, function: { ...tool.function, description: compactDescribe(tool.function.description ?? '', limit) } };
  }
  if (typeof tool.description === 'string') {
    return { ...tool, description: compactDescribe(tool.description, limit) };
  }
  return tool;
}

/** Схема инструмента (Anthropic-формат) — то, что уходит в запрос с инструментами. */
export interface FitSchemaLike {
  name?: string;
  description?: string;
  input_schema?: {
    type?: string;
    properties?: Record<string, Record<string, unknown> & { description?: string }>;
    required?: string[];
    [key: string]: unknown;
  };
}

/**
 * Ужимает схему инструмента: описание — до первой фразы, описания параметров — коротко.
 * Имена, типы, значения по умолчанию и обязательные поля не меняются, поэтому модель
 * по-прежнему знает, как вызвать инструмент, но запрос становится в разы меньше.
 */
export function compactSchema<T extends FitSchemaLike>(schema: T, descLimit = 180, propLimit = 56): T {
  const out: T = { ...schema };
  if (typeof out.description === 'string') out.description = compactDescribe(out.description, descLimit);
  const body = out.input_schema;
  if (body && body.properties && typeof body.properties === 'object') {
    const props: Record<string, Record<string, unknown> & { description?: string }> = {};
    for (const [key, val] of Object.entries(body.properties)) {
      props[key] =
        val && typeof val === 'object' && typeof val.description === 'string'
          ? { ...val, description: compactDescribe(val.description, propLimit) }
          : val;
    }
    out.input_schema = { ...body, properties: props };
  }
  return out;
}

const STOP_WORDS = new Set([
  'это', 'для', 'как', 'что', 'надо', 'нужен', 'нужно', 'сделай', 'пожалуйста', 'чтобы', 'или', 'при', 'все', 'его', 'она', 'они',
  'мне', 'мой', 'моя', 'мои', 'там', 'тут', 'где', 'когда', 'если', 'еще', 'уже', 'только', 'можно', 'давай', 'хочу', 'будет',
  'the', 'and', 'for', 'with', 'you', 'this', 'that', 'from', 'have', 'are', 'was', 'not', 'but', 'can', 'into', 'use', 'all'
]);

/** Значимые слова запроса (без коротких слов и стоп-слов). */
export function queryWords(text: string, limit = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || raw.length > 32) continue;
    if (STOP_WORDS.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
    if (out.length >= limit) break;
  }
  return out;
}

export interface PickToolsOptions {
  /** Текст задачи — по нему ищем нужные инструменты. */
  query: string;
  /** Сколько токенов можно занять схемами. */
  budgetTokens: number;
  /** Инструменты, которые берём всегда (пока влезают). */
  essential?: string[];
  /** Что вызывали на прошлых шагах — тоже важно. */
  recent?: string[];
  /** Брать только совпавшие с запросом (не добивать бюджет случайными схемами). */
  onlyMatched?: boolean;
}

/**
 * Оставляет только нужные инструменты: обязательные + самые близкие к запросу
 * и к недавним вызовам, пока укладываемся в бюджет токенов.
 */
export function pickTools<T extends FitToolLike>(tools: T[], opts: PickToolsOptions): T[] {
  const words = queryWords(opts.query ?? '');
  const essential = new Set(opts.essential ?? []);
  const recent = new Set(opts.recent ?? []);
  const scored = tools.map((t, i) => {
    const name = fitToolName(t).toLowerCase();
    const desc = (t.function?.description ?? t.description ?? '').toLowerCase();
    let score = 0;
    for (const w of words) {
      if (name.includes(w)) score += 4;
      else if (desc.includes(w)) score += 1;
    }
    if (recent.has(fitToolName(t))) score += 8;
    return { t, i, name: fitToolName(t), score, cost: estimateToolTokens(t) };
  });
  scored.sort((a, b) => {
    const ea = essential.has(a.name) ? 1 : 0;
    const eb = essential.has(b.name) ? 1 : 0;
    if (ea !== eb) return eb - ea;
    if (b.score !== a.score) return b.score - a.score;
    return a.i - b.i;
  });
  const picked: typeof scored = [];
  let used = 0;
  for (const s of scored) {
    const must = essential.has(s.name) || recent.has(s.name);
    if (opts.onlyMatched && !must && s.score <= 0) continue;
    if (picked.length > 0 && used + s.cost > opts.budgetTokens && !must) continue;
    if (picked.length > 0 && used + s.cost > opts.budgetTokens * 1.35) continue;
    picked.push(s);
    used += s.cost;
  }
  picked.sort((a, b) => a.i - b.i);
  return picked.map((s) => s.t);
}

/**
 * Обрезает длинные результаты инструментов: старые — до maxChars,
 * последние keepRecent — до recentChars. Возвращает новые сообщения.
 */
export function trimToolResults<M extends FitMessageLike>(
  messages: M[],
  opts: { maxChars?: number; recentChars?: number; keepRecent?: number } = {}
): { messages: M[]; savedChars: number } {
  const maxChars = opts.maxChars ?? 700;
  const recentChars = opts.recentChars ?? 2500;
  const keepRecent = opts.keepRecent ?? 2;
  const toolIdx: number[] = [];
  messages.forEach((m, i) => {
    if (m.role === 'tool') toolIdx.push(i);
  });
  const recent = new Set(toolIdx.slice(-keepRecent));
  let savedChars = 0;
  const out = messages.map((m, i) => {
    if (m.role !== 'tool') return m;
    const limit = recent.has(i) ? recentChars : maxChars;
    const text = contentText(m.content);
    if (text.length <= limit || text.includes('… (сокращено: было')) return m;
    const cut = text.slice(0, limit) + '\n… (сокращено: было ' + text.length + ' символов)';
    savedChars += text.length - cut.length;
    return { ...m, content: cut };
  });
  return { messages: out, savedChars };
}

/** Доля окна, при которой старые результаты инструментов поджимаются без вызова модели. */
export const MICROCOMPACT_TRIGGER = 0.55;

export interface MicroCompactOptions {
  /** Сколько последних сообщений не трогаем. */
  keepRecent?: number;
  /** Максимум символов в старом результате инструмента. */
  maxToolChars?: number;
  /** Максимум символов в старом обычном сообщении. */
  maxTextChars?: number;
  /** Минимум символов в старой части, чтобы вообще что-то поджимать. */
  minChars?: number;
}

export interface MicroCompactResult<M extends FitMessageLike> {
  messages: M[];
  changed: boolean;
  trimmed: number;
  savedChars: number;
}

function trimOldText(text: string, limit: number): { text: string; saved: number } | null {
  if (text.length <= limit || text.includes('… (сжато: было')) return null;
  const cut = truncateMiddle(text, limit) + '\n… (сжато: было ' + text.length + ' символов)';
  return { text: cut, saved: text.length - cut.length };
}

function trimAnthropicBlock(block: unknown, maxTool: number, maxText: number): { block: unknown; saved: number } | null {
  if (!block || typeof block !== 'object') return null;
  const obj = block as { type?: string; content?: unknown; text?: string };
  if (obj.type === 'tool_result') {
    if (typeof obj.content === 'string') {
      const t = trimOldText(obj.content, maxTool);
      if (!t) return null;
      return { block: { ...obj, content: t.text }, saved: t.saved };
    }
    if (Array.isArray(obj.content)) {
      let saved = 0;
      let changed = false;
      const next = obj.content.map((inner) => {
        if (inner && typeof inner === 'object' && (inner as { type?: string }).type === 'text') {
          const tx = (inner as { text?: string }).text;
          if (typeof tx === 'string') {
            const t = trimOldText(tx, maxTool);
            if (t) {
              saved += t.saved;
              changed = true;
              return { ...(inner as Record<string, unknown>), text: t.text };
            }
          }
        }
        return inner;
      });
      return changed ? { block: { ...obj, content: next }, saved } : null;
    }
    return null;
  }
  if (obj.type === 'text' || typeof obj.text === 'string') {
    if (typeof obj.text !== 'string') return null;
    const t = trimOldText(obj.text, maxText);
    return t ? { block: { ...obj, text: t.text }, saved: t.saved } : null;
  }
  return null;
}

/**
 * Ступень 1 сжатия контекста (без вызова модели): старые результаты инструментов и
 * длинные старые сообщения подрезаются по середине, последние keepRecent сообщений
 * остаются как были. Работает и для OpenAI-формата, и для Anthropic-блоков.
 */
export function microCompact<M extends FitMessageLike>(
  messages: M[],
  opts: MicroCompactOptions = {}
): MicroCompactResult<M> {
  const keepRecent = Math.max(0, opts.keepRecent ?? 8);
  const maxTool = Math.max(200, opts.maxToolChars ?? 700);
  const maxText = Math.max(400, opts.maxTextChars ?? 2600);
  const minChars = Math.max(0, opts.minChars ?? 12000);
  const cut = Math.max(0, messages.length - keepRecent);
  if (cut <= 0) return { messages, changed: false, trimmed: 0, savedChars: 0 };
  let oldChars = 0;
  for (let i = 0; i < cut; i++) {
    const m = messages[i];
    if (!m || isSummaryMessage(m)) continue;
    oldChars += contentText(m.content).length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0);
  }
  if (oldChars < minChars) return { messages, changed: false, trimmed: 0, savedChars: 0 };
  let changed = false;
  let trimmed = 0;
  let savedChars = 0;
  const out = messages.map((m, i): M => {
    if (i >= cut || !m || isSummaryMessage(m)) return m;
    if (typeof m.content === 'string') {
      const limit = m.role === 'tool' ? maxTool : maxText;
      const t = trimOldText(m.content, limit);
      if (!t) return m;
      changed = true;
      trimmed++;
      savedChars += t.saved;
      return { ...m, content: t.text };
    }
    if (Array.isArray(m.content)) {
      let saved = 0;
      let any = false;
      const blocks = m.content.map((b) => {
        const r = trimAnthropicBlock(b, maxTool, maxText);
        if (r) {
          saved += r.saved;
          any = true;
          return r.block;
        }
        return b;
      });
      if (!any) return m;
      changed = true;
      trimmed++;
      savedChars += saved;
      return { ...m, content: blocks };
    }
    return m;
  });
  return changed ? { messages: out, changed: true, trimmed, savedChars } : { messages, changed: false, trimmed: 0, savedChars: 0 };
}

/** Сворачивает длинный текст в середине: начало + конец. */
export function truncateMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 40) return text.slice(0, Math.max(0, maxChars));
  const head = Math.floor(maxChars * 0.65);
  const tail = maxChars - head - 8;
  return text.slice(0, head) + '\n…\n' + text.slice(text.length - Math.max(0, tail));
}

/**
 * Индекс первого сообщения, которое стоит оставить при бюджете keepTokens.
 * Режем по границе реплики ассистента (чтобы не оторвать результаты инструментов
 * от их вызовов) и никогда не трогаем последнее сообщение пользователя.
 */
export function findCutIndex(messages: FitMessageLike[], keepTokens: number): number {
  if (!messages.length) return 0;
  let lastUser = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUser = i;
      break;
    }
  }
  let acc = 0;
  let cut = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const t = estimateMessageTokens(messages[i]);
    if (acc + t > keepTokens) break;
    acc += t;
    cut = i;
  }
  if (cut === 0) return 0;
  if (cut > lastUser) return lastUser;
  if (messages[cut].role === 'assistant') return cut;
  for (let i = cut + 1; i <= lastUser; i++) {
    if (messages[i].role === 'assistant') return i;
  }
  return lastUser;
}

/** Имена вызванных инструментов в сообщении ассистента. */
export function toolCallNames(toolCalls: unknown): string[] {
  if (!Array.isArray(toolCalls)) return [];
  const out: string[] = [];
  for (const call of toolCalls) {
    if (!call || typeof call !== 'object') continue;
    const c = call as { name?: string; function?: { name?: string } };
    const name = c.function?.name ?? c.name ?? '';
    if (name) out.push(name);
  }
  return out;
}

/** Текст стенограммы для суммаризатора: кто что сказал и какие инструменты звал. */
export function summaryTranscript(messages: FitMessageLike[], limitChars = 900): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (isSummaryMessage(m)) continue;
    const text = contentText(m.content);
    if (m.role === 'user') {
      lines.push('Пользователь: ' + truncateMiddle(text, limitChars));
    } else if (m.role === 'assistant') {
      const names = toolCallNames(m.tool_calls);
      const parts: string[] = [];
      if (text.trim()) parts.push(truncateMiddle(text.trim(), limitChars));
      if (names.length) parts.push('[вызвал: ' + names.join(', ') + ']');
      if (parts.length) lines.push('Агент: ' + parts.join(' '));
    } else if (m.role === 'tool') {
      lines.push('[результат инструмента]: ' + truncateMiddle(text, Math.min(limitChars, 400)));
    }
  }
  return lines.join('\n');
}

/** Текст служебного сообщения со сводкой. */
export function summaryMessageText(summary: string): string {
  return SUMMARY_PREFIX + ' (сжато, чтобы уместиться в контекст):\n' + summary;
}

/** Сообщение со сводкой — ставится сразу после системного. */
export function buildSummaryMessage(summary: string): { role: 'user'; content: string } {
  return { role: 'user', content: summaryMessageText(summary) };
}

/** Это сообщение со сводкой? */
export function isSummaryMessage(m: FitMessageLike): boolean {
  return m.role === 'user' && typeof m.content === 'string' && m.content.startsWith(SUMMARY_PREFIX);
}

/** Сам текст сводки без служебной метки. */
export function summaryBody(m: FitMessageLike): string {
  const text = typeof m.content === 'string' ? m.content : contentText(m.content);
  const idx = text.indexOf(':\n');
  return idx >= 0 ? text.slice(idx + 2) : text;
}

/** Держит в истории агента только последние keep шагов: старые пары «ответ модели — результаты инструментов» удаляются, чтобы запрос не рос до миллионов токенов за одну задачу. */
export interface StepKeeper {
  /** Запомнить начало очередного шага. */
  mark(): void;
  /** Удалить самые старые шаги (после базовой истории), вернуть, сколько сообщений убрано. */
  prune(): number;
  /** Индекс, до которого сообщения считаются старыми (их можно ужимать). */
  oldBefore(): number;
}

export function makeStepKeeper(messages: unknown[], baseLen: number, keep = 14): StepKeeper {
  const starts: number[] = [];
  return {
    mark() {
      starts.push(messages.length);
    },
    prune() {
      if (starts.length <= keep) return 0;
      const cut = starts[starts.length - keep];
      const drop = cut - baseLen;
      if (drop <= 0) return 0;
      messages.splice(baseLen, drop);
      for (let i = starts.length - 1; i >= 0; i--) {
        if (starts[i] >= cut) starts[i] -= drop;
        else starts.splice(i, 1);
      }
      return drop;
    },
    oldBefore() {
      return starts.length >= 2 ? starts[starts.length - 2] : baseLen;
    }
  };
}

/**
 * Ужимает старые шаги агента: длинные результаты инструментов и тексты в истории
 * больше не пересылаются целиком на каждом шаге, а старые снимки заменяются пометкой.
 * Сообщения из базовой истории (индексы < from, включая текущее сообщение пользователя
 * с прикреплённым фото) не трогаем — иначе агент не увидит фото, которое ему прислали.
 */
export function trimOldSteps<M extends { role: string; content: unknown; tool_calls?: unknown }>(
  messages: M[],
  before: number,
  maxTool = 1200,
  maxText = 2000,
  maxArgs = 1200,
  from = 0
): void {
  const limit = Math.min(before, messages.length);
  for (let i = Math.max(0, from); i < limit; i++) {
    const m = messages[i];
    const c = m.content;
    if (typeof c === 'string') {
      const max = m.role === 'tool' ? maxTool : maxText;
      if (c.length > max) (m as { content: unknown }).content = c.slice(0, max) + '\n… (сокращено)';
      continue;
    }
    if (!Array.isArray(c)) continue;
    let changed = false;
    const next = (c as unknown[]).map((b) => {
      if (!b || typeof b !== 'object') return b;
      const block = b as { type?: string; content?: unknown; text?: string };
      if (block.type === 'image' || block.type === 'image_url') {
        changed = true;
        return { type: 'text', text: '[снимок был показан ранее]' };
      }
      if (block.type === 'tool_result') {
        if (typeof block.content === 'string' && block.content.length > maxTool) {
          changed = true;
          return {
            ...block,
            content: block.content.slice(0, maxTool) + '\n… (сокращено: было ' + block.content.length + ' симв.)'
          };
        }
        if (Array.isArray(block.content)) {
          const inner = (block.content as unknown[]).map((x) => {
            if (!x || typeof x !== 'object') return x;
            const ib = x as { type?: string; text?: string };
            if (ib.type === 'image') {
              changed = true;
              return { type: 'text', text: '[снимок был показан ранее]' };
            }
            if (ib.type === 'text' && typeof ib.text === 'string' && ib.text.length > maxTool) {
              changed = true;
              return { ...ib, text: ib.text.slice(0, maxTool) + '\n… (сокращено)' };
            }
            return x;
          });
          if (changed) return { ...block, content: inner };
        }
        return b;
      }
      if (block.type === 'text' && typeof block.text === 'string' && block.text.length > maxText) {
        changed = true;
        return { ...block, text: block.text.slice(0, maxText) + '\n… (сокращено)' };
      }
      return b;
    });
    if (changed) (m as { content: unknown }).content = next;
  }
  // Аргументы прошлых вызовов инструментов тоже ужимаем: один code write с целой
  // страницей иначе пересылался бы целиком в каждом следующем шаге (десятки тысяч токенов).
  if (maxArgs > 0) {
    for (const m of messages) {
      const c = m.content;
      if (Array.isArray(c)) {
        const next = (c as unknown[]).map((b) => {
          if (!b || typeof b !== 'object') return b;
          const block = b as { type?: string; input?: unknown };
          if (block.type !== 'tool_use' || block.input === undefined) return b;
          const shrunk = shrinkValue(block.input, maxArgs);
          return shrunk === block.input ? b : { ...(b as object), input: shrunk };
        });
        (m as { content: unknown }).content = next;
      }
      if (Array.isArray(m.tool_calls)) {
        (m as { tool_calls?: unknown }).tool_calls = (m.tool_calls as unknown[]).map((tc) => {
          if (!tc || typeof tc !== 'object') return tc;
          const call = tc as { function?: { arguments?: unknown }; input?: unknown };
          if (call.function && typeof call.function === 'object' && typeof call.function.arguments === 'string') {
            const arg = shrinkJsonArgs(call.function.arguments, maxArgs);
            return arg === call.function.arguments ? tc : { ...(tc as object), function: { ...call.function, arguments: arg } };
          }
          if (call.input !== undefined) {
            const shrunk = shrinkValue(call.input, maxArgs);
            return shrunk === call.input ? tc : { ...(tc as object), input: shrunk };
          }
          return tc;
        });
      }
    }
  }
}

/** Ужимает длинные строки в значении (аргументы вызова инструмента): прошлый огромный код не нужен дословно. */
function shrinkValue(v: unknown, max: number): unknown {
  if (typeof v === 'string') return v.length > max ? v.slice(0, max) + '… (сокращено: было ' + v.length + ' симв.)' : v;
  if (Array.isArray(v)) {
    let changed = false;
    const out = v.map((x) => {
      const s = shrinkValue(x, max);
      if (s !== x) changed = true;
      return s;
    });
    return changed ? out : v;
  }
  if (v && typeof v === 'object') {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const s = shrinkValue(val, max);
      if (s !== val) changed = true;
      out[k] = s;
    }
    return changed ? out : v;
  }
  return v;
}

/** Строка JSON-аргументов OpenAI-вызова: разбираем, ужимаем строки, собираем обратно. */
function shrinkJsonArgs(raw: string, max: number): string {
  if (raw.length <= max) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    const shrunk = shrinkValue(parsed, max);
    return JSON.stringify(shrunk);
  } catch {
    return raw.slice(0, max) + '… (сокращено)';
  }
}

/** Предел контекста облачных моделей (токены) и порог, при котором окно сдвигается. */
export const CONTEXT_WINDOW_TOKENS = 200000;
export const CONTEXT_WINDOW_TRIGGER = 0.9;

export interface WindowFitOptions {
  /** Текст системного сообщения — он тоже входит в окно. */
  system?: string;
  /** Схемы инструментов — тоже входят в окно. */
  tools?: FitToolLike[];
  /** Предел окна в токенах (по умолчанию 200k). */
  maxTokens?: number;
  /** Доля предела, при которой окно уже сдвигается (по умолчанию 0.9). */
  trigger?: number;
}

export interface WindowFitResult<M> {
  messages: M[];
  /** Сколько старых сообщений отброшено. */
  dropped: number;
  /** Оценка токенов запроса после сдвига (система + инструменты + сообщения). */
  tokens: number;
  trimmed: boolean;
}

/** Можно ли начинать новое окно с этого сообщения, не оторвав результат инструмента от вызова. */
function cutIsClean(m: FitMessageLike): boolean {
  if (m.role === 'assistant') return true;
  if (m.role === 'user') {
    if (!Array.isArray(m.content)) return true;
    return !m.content.some(
      (b) => b && typeof b === 'object' && (b as { type?: string }).type === 'tool_result'
    );
  }
  return m.role === 'tool' ? false : true;
}

/**
 * Окно контекста 200k: система + инструменты + переписка должны укладываться в предел.
 * Если запрос приблизился к порогу (90% предела) или превысил его — отбрасываем старую
 * половину сообщений и сдвигаем окно вправо; повторяем, пока не уложимся.
 * Последняя реплика пользователя всегда остаётся.
 */
export function fitContextWindow<M extends FitMessageLike>(
  messages: M[],
  opts: WindowFitOptions = {}
): WindowFitResult<M> {
  const maxTokens = opts.maxTokens ?? CONTEXT_WINDOW_TOKENS;
  const trigger = Math.max(1, Math.floor(maxTokens * (opts.trigger ?? CONTEXT_WINDOW_TRIGGER)));
  const fixed = estimateTokens(opts.system ?? '') + estimateToolsTokens(opts.tools ?? []);
  let list = messages.slice();
  const total = (): number => fixed + estimateMessagesTokens(list);
  let tokens = total();
  if (tokens <= trigger) return { messages: list, dropped: 0, tokens, trimmed: false };
  const original = list.length;
  for (let guard = 0; guard < 32 && list.length > 1 && tokens > trigger; guard++) {
    let lastUser = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === 'user') {
        lastUser = i;
        break;
      }
    }
    // Старая половина сообщений (до последней реплики пользователя).
    const half = Math.floor(list.length / 2);
    let cut = half > lastUser ? lastUser : half;
    if (cut > 0) {
      let aligned = -1;
      for (let i = cut; i <= lastUser; i++) {
        if (cutIsClean(list[i])) {
          aligned = i;
          break;
        }
      }
      cut = aligned >= 0 ? aligned : lastUser;
    }
    if (cut <= 0) break;
    const next = list.slice(cut);
    if (next.length >= list.length) break;
    list = next;
    tokens = total();
  }
  return { messages: list, dropped: original - list.length, tokens, trimmed: original > list.length };
}
