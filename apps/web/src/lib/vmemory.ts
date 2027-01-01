/**
 * vMemory — виртуальная память Project Tor для агента.
 *
 * Агент по своему запросу находит контекст, который уже был в приложении:
 *   • chat    — переписка основного чата (по всем проектам, из памяти и IndexedDB);
 *   • mini    — история мини-чата;
 *   • memory  — записи хранилища знаний;
 *   • projects — проекты и их краткие описания;
 *   • facts   — собственные записи vMemory (remember/forget), хранятся в localStorage;
 *   • steps   — журнал шагов: каждый вызов инструмента с меткой label и его результат (пишется сам).
 *
 * Поиск локальный, без сети: нормализация слов, совпадение по корням (первые 5 букв),
 * учёт заголовка, свежести и явных записей; в ответе — фрагмент, дата, источник и id,
 * полный текст берётся действием get.
 */
import { estimateTokens, projectBrief, writeNote, type Document, type ProjectRef, type ToolSchema } from '@panel/core';
import { dbGet, dbKeys, STORE_CHATS } from './db';
import { currentChatScope, useChats, type Chat, type ChatMessage } from './chat';
import { useEditor } from '../state';
import { localActiveId, localProjects, loadLocalProjectDoc, saveLocalProjectDoc } from './persist';
import { plannerRun } from './planner';
import { collectProjectRefs } from './projectTool';
import { knowledgeNow, loadKnowledge } from './knowledge';
import { VM_MANUALS } from './vmemoryManuals';

export type VmScope = 'chat' | 'mini' | 'memory' | 'projects' | 'facts' | 'steps' | 'tasks' | 'manuals';
const SCOPES: VmScope[] = ['chat', 'mini', 'memory', 'projects', 'facts', 'steps', 'tasks', 'manuals'];
const SCOPE_LABEL: Record<VmScope, string> = {
  chat: 'основной чат',
  mini: 'мини-чат',
  memory: 'знания',
  projects: 'проекты',
  facts: 'vMemory',
  steps: 'журнал шагов',
  tasks: 'задачи',
  manuals: 'мануалы'
};

export const VMEMORY_TOOL_SCHEMA: ToolSchema = {
  name: 'vmemory',
  description:
    'Свой слой памяти агента: action=layer — прочитать инструкции в конце системного промта (до 2000 токенов); ' +
    'layer_set (text) — переписать слой целиком; layer_add (text) — дописать; layer_clear — очистить. ' +
    'brief (query — задача или тема) — ОДИН вызов даёт полный контекст задачи: правила и предпочтения, знания, прошлые обсуждения, задачи, проект, мануалы по инструментам и журнал шагов; начинай с него любую большую задачу. ' +
    'Память приложения: search (query, scope: all|chat|mini|memory|projects|facts|steps|tasks|manuals, limit, since) — поиск по прошлым перепискам, знаниям, проектам; queries: […] — батчем; ' +
    'recent — что обсуждалось последним; get (id) — полный текст записи; ' +
    'remember (text, title, tags, kind) — сохранить факт; addline (id, line) — добавить строку; remline (id, line | lineNo) — удалить строку; ' +
    'forget (id) — удалить запись; stats — сколько чего в памяти. ' +
    'scope=steps — журнал шагов с метками label; scope=manuals — инструкции по инструментам. ' +
    'Зови, когда пользователь ссылается на прошлый разговор, просит вспомнить или нужно правило из истории.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'brief|search|recent|get|remember|addline|remline|forget|stats|layer|layer_set|layer_add|layer_clear' },
      query: { type: 'string', description: 'Что найти или задача/тема для brief (например: «сделать лендинг для салона красоты»)' },
      queries: { type: 'array', items: { type: 'string' }, description: 'Несколько запросов сразу (search, до 6) — батчем' },
      scope: {
        type: 'string',
        description: 'Где искать: all (по умолчанию) | chat (основной чат) | mini (мини-чат) | memory (знания) | projects (проекты) | facts (записи vMemory) | steps (журнал шагов) | tasks (задачи vMemory, дела planner, kind=task) | manuals (мануалы и инструкции)'
      },
      limit: { type: 'number', description: 'Сколько результатов вернуть (по умолчанию 12)' },
      since: { type: 'string', description: 'Только свежее: 7d, 12h, 30d или дата' },
      id: { type: 'string', description: 'id записи из search/recent (для get, addline, remline и forget)' },
      text: { type: 'string', description: 'Что запомнить (remember) или текст строки (addline)' },
      line: { type: 'string', description: 'Строка записи: что добавить (addline) или что удалить (remline)' },
      lineNo: { type: 'number', description: 'Номер строки для удаления (remline): 1 — первая' },
      title: { type: 'string', description: 'Короткий заголовок записи (remember)' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Теги записи (remember)' },
      kind: { type: 'string', description: 'Тип записи: fact | decision | preference | episode | link | task' }
    },
    required: ['action']
  }
};

/* ---------------- утилиты ---------------- */

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function oneLine(s: string): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function clip(s: string, n: number): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function fmtDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function parseScope(v: unknown): VmScope | undefined {
  const s = str(v).trim().toLowerCase();
  if (!s || s === 'all' || s === 'все' || s === 'всё') return undefined;
  const map: Record<string, VmScope> = {
    chat: 'chat', chats: 'chat', 'чат': 'chat', 'чаты': 'chat', main: 'chat', 'основной': 'chat',
    mini: 'mini', 'мини-чат': 'mini', minichat: 'mini', 'мини': 'mini',
    memory: 'memory', knowledge: 'memory', 'знания': 'memory', 'знание': 'memory',
    projects: 'projects', project: 'projects', 'проекты': 'projects', 'проект': 'projects',
    facts: 'facts', fact: 'facts', vmemory: 'facts', memories: 'facts', 'память': 'facts',
    steps: 'steps', step: 'steps', 'шаг': 'steps', 'шаги': 'steps', 'журнал': 'steps', 'журнал шагов': 'steps', actions: 'steps', 'действия': 'steps',
    tasks: 'tasks', task: 'tasks', todo: 'tasks', todos: 'tasks', 'задачи': 'tasks', 'задача': 'tasks', 'дела': 'tasks',
    manuals: 'manuals', manual: 'manuals', 'мануал': 'manuals', 'мануалы': 'manuals', 'инструкции': 'manuals', 'инструкция': 'manuals', help: 'manuals'
  };
  return map[s];
}

function parseSince(v: unknown): number {
  const n0 = typeof v === 'number' ? v : Number(str(v));
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v > 1e12 ? v : Date.now() - v * 86400000;
  const s = str(v).trim().toLowerCase();
  if (!s) return 0;
  const m = s.match(/^(\d+)\s*(d|д|дн|дня|дней|h|ч|час|часа|часов|w|н|нед|неделю|недели|m|мес|месяц|месяца|месяцев)?$/);
  if (m && s === String(n0 || s)) {
    const n = Number(m[1]);
    const u = m[2] || 'd';
    const days = /^(h|ч)/.test(u) ? n / 24 : /^(w|н)/.test(u) ? n * 7 : /^(m|мес)/.test(u) ? n * 30 : n;
    return Date.now() - days * 86400000;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

/* ---------------- словари и поиск ---------------- */

const STOP = new Set([
  'что', 'чтобы', 'как', 'когда', 'где', 'куда', 'зачем', 'почему', 'кто', 'кого', 'кому', 'чем', 'про', 'обо', 'об',
  'о', 'и', 'а', 'но', 'или', 'да', 'нет', 'не', 'ни', 'же', 'ли', 'бы', 'ты', 'мы', 'вы', 'я', 'он', 'она', 'они',
  'оно', 'мне', 'меня', 'мной', 'нам', 'нас', 'нами', 'вам', 'вас', 'тебе', 'тебя', 'тобой', 'его', 'ее', 'её', 'их',
  'это', 'этот', 'эта', 'эти', 'тот', 'та', 'то', 'те', 'все', 'всё', 'весь', 'вся', 'уже', 'еще', 'ещё', 'было',
  'был', 'была', 'были', 'будет', 'есть', 'быть', 'может', 'можно', 'надо', 'нужно', 'просто', 'тоже', 'также',
  'там', 'тут', 'здесь', 'сейчас', 'раньше', 'потом', 'давай', 'скажи', 'расскажи', 'напомни', 'вспомни',
  'помнишь', 'помню', 'помнить', 'найди', 'ищи', 'поиск', 'искать', 'покажи', 'дай', 'хочу', 'хотел', 'хотела',
  'просил', 'просила', 'просили', 'говорил', 'говорила', 'говорили', 'обсуждали', 'обсуждал', 'обсуждала',
  'делали', 'сделал', 'сделали', 'что-то', 'чтото', 'вроде', 'мой', 'моя', 'моё', 'мое', 'мои', 'наш', 'наша',
  'наше', 'наши', 'твой', 'твоя', 'твоё', 'твое', 'твои', 'прошлый', 'прошлом', 'прошлая', 'прошлое', 'раз',
  'ранее', 'этом', 'какой', 'какая', 'какое', 'какие', 'вчера', 'сегодня', 'немного', 'чуть', 'кажется', 'ну',
  'вот', 'именно', 'так', 'такой', 'такая', 'такое', 'такие', 'всю', 'что-нибудь', 'чтонибудь', 'пожалуйста',
  'привет', 'здравствуй', 'спасибо'
]);

function norm(s: string): string {
  return String(s ?? '').toLowerCase().replace(/ё/g, 'е');
}

function wordsOf(s: string): string[] {
  return norm(s)
    .split(/[^a-zа-я0-9]+/i)
    .filter((w) => w.length >= 2);
}

function tokens(s: string): string[] {
  const out: string[] = [];
  for (const w of wordsOf(s)) {
    if (w.length < 2 || STOP.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** Теги из любого вида: массив, строка через запятую или что-то ещё (старые записи). */
function tagList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
  return [];
}

/** Совпадение слов по корню: первые 3–5 букв (падежи, окончания). */
function matchWord(q: string, w: string): boolean {
  if (q === w) return true;
  const n = Math.min(q.length, w.length, 5);
  return n >= 3 && q.slice(0, n) === w.slice(0, n);
}

interface VmDoc {
  id: string;
  scope: VmScope;
  title: string;
  text: string;
  at: number;
  where: string;
  role?: string;
  tags?: string[];
  /** Предыдущий вопрос пользователя — для ответов агента. */
  context?: string;
  /** Запись можно править построчно: факт, задача, шаг, заметка, дело planner. */
  editKind?: EditKind;
  /** Редактируемый текст записи (у шага — только итог; у остальных — весь текст). */
  editText?: string;
  /** Постоянная шапка записи, не участвующая в построчном редактировании (шаг: метка, инструмент, аргументы). */
  head?: string;
}

/** Чем правится запись при построчном управлении. */
export type EditKind = 'fact' | 'task' | 'step' | 'note' | 'plan';

interface Scored {
  doc: VmDoc;
  score: number;
  matched: number;
}

interface DocFields {
  doc: VmDoc;
  titleWords: string[];
  tagWords: string[];
  textWords: string[];
  whereWords: string[];
}

function fieldsOf(doc: VmDoc): DocFields {
  return {
    doc,
    titleWords: wordsOf(doc.title),
    tagWords: wordsOf(tagList(doc.tags).join(' ') + ' ' + doc.where),
    textWords: wordsOf(doc.text + ' ' + (doc.context ?? '')),
    whereWords: wordsOf(doc.where)
  };
}

/** Качество совпадения слова запроса со словами поля: 1 — точное, 0.7 — по корню, 0 — нет. */
function matchQuality(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 1;
    const minLen = Math.min(q.length, w.length);
    if (minLen < 3) continue;
    const n = Math.min(minLen, 5);
    if (q.slice(0, n) !== w.slice(0, n)) continue;
    if (n <= 3) {
      // короткие слова («чат», «баг») — только если совпадает короткое слово целиком как префикс
      if (q.length <= 4 || w.length <= 4) best = Math.max(best, 0.55);
    } else {
      best = Math.max(best, 0.7);
    }
  }
  return best;
}

/**
 * Ранжирование по IDF: редкие для выдачи слова («hermes») весят больше общих
 * («агент», «github»), поле заголовка/тегов — больше текста. Если в запросе есть
 * особые слова, результат без них считается шумом и отбрасывается. Журнал шагов
 * и прочие шумные области получают понижающий коэффициент.
 */
function rankDocs(qTokens: string[], qNormRaw: string, docs: VmDoc[]): { hits: Scored[]; qTokens: string[]; qNorm: string } {
  const qNorm = oneLine(norm(qNormRaw));
  const fields = docs.map(fieldsOf);
  const N = fields.length || 1;
  const df = new Map<string, number>();
  for (const t of qTokens) {
    let c = 0;
    for (const f of fields) {
      if (
        matchQuality(t, f.titleWords) ||
        matchQuality(t, f.tagWords) ||
        matchQuality(t, f.textWords) ||
        matchQuality(t, f.whereWords)
      ) {
        c++;
      }
    }
    df.set(t, c);
  }
  const info = qTokens.map((t) => {
    const d = df.get(t) || 0;
    const idf = Math.log(1 + N / (1 + Math.max(0, d - 0.5)));
    return { t, d, w: Math.max(0.3, idf) };
  });
  const totalW = info.reduce((s, x) => s + x.w, 0) || 1;
  const positive = info.filter((x) => x.d > 0);
  const minDf = positive.length ? Math.min(...positive.map((x) => x.d)) : 0;
  const special = positive.filter((x) => x.d <= Math.max(minDf, 1) && x.d <= Math.max(2, Math.floor(N * 0.35)));
  const needSpecific = special.some((x) => x.d <= Math.max(2, Math.floor(N * 0.2)));
  const hits: Scored[] = [];
  for (const f of fields) {
    const doc = f.doc;
    let matchedW = 0;
    let matched = 0;
    let specialHit = 0;
    let score = 0;
    for (const x of info) {
      const tq = matchQuality(x.t, f.titleWords);
      const gq = matchQuality(x.t, f.tagWords);
      const xq = matchQuality(x.t, f.textWords);
      const wq = matchQuality(x.t, f.whereWords) * 0.4;
      const best = Math.max(tq, gq, xq, wq);
      if (!best) continue;
      matched++;
      matchedW += x.w;
      if (special.some((s) => s.t === x.t)) specialHit++;
      score += x.w * (4.2 * tq + 2.2 * gq + 1.5 * xq + 0.5 * wq);
      if (tq === 1 || gq === 1) score += 1.2;
    }
    if (!matched) continue;
    const coverage = matchedW / totalW;
    const phraseHit =
      qNorm.length >= 4 && norm(doc.title + ' ' + doc.text + ' ' + tagList(doc.tags).join(' ')).includes(qNorm);
    if (phraseHit) score += 5;
    if (needSpecific && specialHit === 0) continue;
    if (qTokens.length > 1 && coverage < 0.4 && !phraseHit) continue;
    score += coverage * 4;
    const ageDays = doc.at ? (Date.now() - doc.at) / 86400000 : 365;
    score += Math.max(0, 2.2 - Math.min(2.2, ageDays / 20));
    const scopeBoost: Partial<Record<VmScope, number>> = {
      facts: 1.4, memory: 1.15, projects: 1.0, tasks: 1.0, chat: 0.95, mini: 0.9, manuals: 0.85, steps: 0.78
    };
    score *= scopeBoost[doc.scope] ?? 1;
    hits.push({ doc, score, matched });
  }
  hits.sort((a, b) => b.score - a.score);
  return { hits, qTokens, qNorm };
}

function snippet(text: string, qTokens: string[], maxLen = 230): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const low = norm(clean);
  let pos = -1;
  for (const t of qTokens) {
    const stem = t.slice(0, Math.min(t.length, 5));
    const i = low.indexOf(stem);
    if (i >= 0 && (pos < 0 || i < pos)) pos = i;
  }
  if (pos < 0) return clean.slice(0, maxLen - 1).trimEnd() + '…';
  const start = Math.max(0, pos - Math.floor(maxLen * 0.35));
  const end = Math.min(clean.length, start + maxLen);
  return (start > 0 ? '…' : '') + clean.slice(start, end).trim() + (end < clean.length ? '…' : '');
}

/* ---------------- собственные записи vMemory ---------------- */

const LS_FACTS = 'panel.vmemory.v1';
const MAX_FACTS = 500;

interface VmFact {
  id: string;
  title: string;
  text: string;
  tags: string[];
  kind: string;
  at: number;
  updatedAt: number;
  projectId?: string;
  source?: string;
}

function loadFacts(): VmFact[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_FACTS) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (x): x is VmFact =>
        !!x && typeof x === 'object' && typeof (x as VmFact).id === 'string' && typeof (x as VmFact).text === 'string'
    );
  } catch {
    return [];
  }
}

function saveFacts(list: VmFact[]): void {
  try {
    localStorage.setItem(LS_FACTS, JSON.stringify(list.slice(-MAX_FACTS)));
  } catch {
    /* хранилище недоступно — запись останется только в памяти до перезагрузки */
  }
}

/* ---------------- слой памяти агента (инструкции в системном промте) ---------------- */

const LS_LAYER = 'panel.vmemory.layer.v1';
/** Сколько токенов максимум можно записать в слой памяти агента. */
export const VM_LAYER_MAX_TOKENS = 2000;

interface VmLayer {
  text: string;
  updatedAt: number;
}

function loadLayer(): VmLayer {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_LAYER) || 'null') as unknown;
    if (raw && typeof raw === 'object' && typeof (raw as VmLayer).text === 'string') {
      return { text: (raw as VmLayer).text, updatedAt: Number((raw as VmLayer).updatedAt) || 0 };
    }
  } catch {
    /* хранилище недоступно */
  }
  return { text: '', updatedAt: 0 };
}

function saveLayer(layer: VmLayer): void {
  try {
    localStorage.setItem(LS_LAYER, JSON.stringify(layer));
  } catch {
    /* хранилище недоступно — слой останется в памяти до перезагрузки */
  }
}

/** Слой памяти агента: что и сколько занято. */
export function vmLayer(): { text: string; tokens: number; maxTokens: number; updatedAt: number } {
  const layer = loadLayer();
  return {
    text: layer.text,
    tokens: estimateTokens(layer.text),
    maxTokens: VM_LAYER_MAX_TOKENS,
    updatedAt: layer.updatedAt
  };
}

/** Текст слоя памяти для системного промта (пусто — слоя нет). */
export function vmLayerText(): string {
  return loadLayer().text.trim();
}

/** Ответ инструмента: показать слой памяти и лимит. */
export function vmLayerStatus(): string {
  const lay = vmLayer();
  if (!lay.text.trim()) {
    return (
      'Слой памяти пуст (0 из ' + VM_LAYER_MAX_TOKENS + ' токенов). Записать: vmemory action=layer_set text=… (переписать целиком), ' +
      'layer_add text=… (дописать), layer_clear — очистить. Слой всегда идёт в конце твоего системного промта.'
    );
  }
  return (
    'Слой памяти (' + lay.tokens + ' из ' + VM_LAYER_MAX_TOKENS + ' токенов' +
    (lay.updatedAt ? ', обновлён ' + fmtDate(lay.updatedAt) : '') + '):\n' +
    '«' + lay.text.trim() + '»\n' +
    'Изменить: layer_set (переписать целиком), layer_add (дописать), layer_clear (очистить).'
  );
}

/** Записать слой памяти целиком (с проверкой лимита токенов). */
export function vmLayerSet(input: Record<string, unknown>): string {
  const raw = str(input.text ?? input.layer ?? input.content ?? input.value);
  const text = raw.trim();
  const tokens = estimateTokens(text);
  if (tokens > VM_LAYER_MAX_TOKENS) {
    return (
      'Слой памяти не записан: ' + tokens + ' токенов при лимите ' + VM_LAYER_MAX_TOKENS + '. ' +
      'Сократи текст и повтори layer_set. Текущий слой: ' + vmLayer().tokens + ' токенов.'
    );
  }
  saveLayer({ text, updatedAt: Date.now() });
  if (!text) return 'Слой памяти очищен (0 токенов).';
  return (
    'Слой памяти сохранён: ' + tokens + ' из ' + VM_LAYER_MAX_TOKENS + ' токенов. ' +
    'Он встанет в конец системного промта со следующего запроса.'
  );
}

/** Дописать текст к слою памяти (с проверкой лимита). */
export function vmLayerAdd(input: Record<string, unknown>): string {
  const add = str(input.text ?? input.line ?? input.layer ?? input.content).trim();
  if (!add) return 'Напиши text — что дописать в слой памяти.';
  const cur = loadLayer();
  const base = cur.text.trim();
  const next = (base ? base + '\n' : '') + add;
  const tokens = estimateTokens(next);
  if (tokens > VM_LAYER_MAX_TOKENS) {
    return (
      'Слой памяти не дописан: получилось ' + tokens + ' токенов при лимите ' + VM_LAYER_MAX_TOKENS + '. ' +
      'Сократи добавляемый текст или используй layer_set. Текущий слой: ' + estimateTokens(base) + ' токенов.'
    );
  }
  saveLayer({ text: next, updatedAt: Date.now() });
  return (
    'Добавил в слой памяти: ' + tokens + ' из ' + VM_LAYER_MAX_TOKENS + ' токенов. ' +
    'Слой встанет в конец системного промта со следующего запроса.'
  );
}

/** Очистить слой памяти. */
export function vmLayerClear(): string {
  const before = vmLayer();
  saveLayer({ text: '', updatedAt: Date.now() });
  return before.text.trim()
    ? 'Слой памяти очищен (было ' + before.tokens + ' токенов).'
    : 'Слой памяти и так пуст.';
}

function factDocs(onlyTask = false): VmDoc[] {
  return loadFacts()
    .filter((f) => (f.kind === 'task') === onlyTask)
    .map((f) => ({
    id: f.id,
    scope: (onlyTask ? 'tasks' : 'facts') as VmScope,
    title: f.title || 'Запись vMemory',
    text: f.text,
    at: Number(f.updatedAt || f.at) || 0,
    where: 'vMemory · ' + (f.kind || 'факт'),
    tags: tagList(f.tags),
    editKind: 'fact' as const,
    editText: f.text,
    ...(f.source ? { context: f.source } : {})
  }));
}

/* ---------------- журнал шагов (метки вызовов) ---------------- */

const LS_STEPS = 'panel.vmemory.steps.v1';
const MAX_STEPS = 1500;

export interface VmStepRecord {
  id: string;
  ts: number;
  label: string;
  tool: string;
  args: string;
  summary: string;
}

function loadSteps(): VmStepRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_STEPS) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (x): x is VmStepRecord =>
        !!x && typeof x === 'object' && typeof (x as VmStepRecord).id === 'string' && typeof (x as VmStepRecord).tool === 'string'
    );
  } catch {
    return [];
  }
}

function saveSteps(list: VmStepRecord[]): void {
  try {
    localStorage.setItem(LS_STEPS, JSON.stringify(list.slice(-MAX_STEPS)));
  } catch {
    /* хранилище недоступно */
  }
}

/**
 * Записывает шаг агента в журнал vMemory: метка (что делаем), инструмент,
 * аргументы и краткий результат. Возвращает id записи (или пустую строку).
 */
export function recordVmStep(tool: string, input: Record<string, unknown>, summary: string): string {
  try {
    const name = str(tool).trim();
    if (!name || name === 'vmemory' || name === 'batch') return '';
    const label0 = oneLine(str(input?.label)).slice(0, 140);
    const hint =
      str(input?.query) || str(input?.url) || str(input?.path) || str(input?.command) || str(input?.cmd) || str(input?.title) || str(input?.task);
    const action = str(input?.action).trim();
    const auto = name + (action ? ' ' + action : '') + (hint ? ': ' + clip(oneLine(hint), 80) : '');
    const label = label0 || clip(auto, 140);
    let args = '';
    try {
      const rest: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(input ?? {})) {
        if (k === 'label') continue;
        if (typeof val === 'string') rest[k] = clip(oneLine(val), 160);
        else if (typeof val === 'number' || typeof val === 'boolean') rest[k] = val;
        else if (Array.isArray(val)) rest[k] = val.slice(0, 6).map((x) => (typeof x === 'string' ? clip(x, 80) : String(x)));
        else rest[k] = '[объект]';
      }
      args = clip(JSON.stringify(rest), 260);
    } catch {
      args = '';
    }
    const rec: VmStepRecord = {
      id: 'vm_step_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      label,
      tool: clip(name, 60),
      args,
      summary: clip(oneLine(summary), 700)
    };
    const steps = loadSteps();
    steps.push(rec);
    saveSteps(steps);
    return rec.id;
  } catch {
    return '';
  }
}

function manualDocs(): VmDoc[] {
  return VM_MANUALS.map((m) => ({
    id: 'manual:' + m.id,
    scope: 'manuals' as const,
    title: m.title,
    text: m.text,
    at: 0,
    where: 'Мануалы vMemory',
    role: 'Справка',
    tags: tagList(m.tags)
  }));
}

function stepDocs(): VmDoc[] {
  return loadSteps().map((s) => {
    const head = [s.label, 'Инструмент: ' + s.tool, s.args ? 'Аргументы: ' + (typeof s.args === 'string' ? s.args : JSON.stringify(s.args)) : ''].filter(Boolean).join('\n');
    return {
      id: s.id,
      scope: 'steps' as const,
      title: s.label || s.tool,
      text: [head, s.summary].filter(Boolean).join('\n'),
      at: s.ts,
      where: 'Журнал шагов · ' + s.tool,
      role: 'Агент',
      editKind: 'step' as const,
      editText: s.summary,
      head
    };
  });
}

/* ---------------- задачи (менеджер задач vMemory) ---------------- */

const LS_TASKS = 'panel.vmemory.tasks.v1';
const MAX_TASKS = 200;

export interface VmTask {
  id: string;
  text: string;
  done: boolean;
  at: number;
  doneAt?: number;
}

/** Задачи из localStorage как хранятся (без сортировки): текст может быть многострочным. */
function readTasks(): VmTask[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_TASKS) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object')
      .map((x) => {
        const t = x as Record<string, unknown>;
        return {
          id: str(t.id) || 'vm_task_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          text: String(t.text ?? '')
            .replace(/\r/g, '')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .join('\n')
            .slice(0, 1200),
          done: t.done === true,
          at: Number(t.at) || 0,
          ...(Number(t.doneAt) ? { doneAt: Number(t.doneAt) } : {})
        };
      })
      .filter((t) => t.text);
  } catch {
    return [];
  }
}

/** Задачи из localStorage: свежие сверху, выполненные — в конце. */
export function vmTasks(): VmTask[] {
  const list = readTasks();
  return [...list.filter((t) => !t.done), ...list.filter((t) => t.done)];
}

function saveTasks(list: VmTask[]): void {
  try {
    localStorage.setItem(LS_TASKS, JSON.stringify(list.slice(0, MAX_TASKS)));
  } catch {
    /* хранилище недоступно */
  }
}

/** Добавить задачу; возвращает её или null, если текст пустой. */
export function vmAddTask(text: string): VmTask | null {
  const clean = oneLine(String(text ?? '')).slice(0, 240).trim();
  if (!clean) return null;
  const task: VmTask = {
    id: 'vm_task_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: clean,
    done: false,
    at: Date.now()
  };
  saveTasks([task, ...vmTasks()]);
  return task;
}

/** Переписать текст задачи (можно многострочно: первая строка — название, дальше шаги «[ ] шаг» / «[x] шаг»). */
export function vmUpdateTask(id: string, text: string): VmTask | null {
  const clean = String(text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 1200);
  if (!id || !clean) return null;
  let updated: VmTask | null = null;
  const list = vmTasks().map((t) => {
    if (t.id !== id) return t;
    updated = { ...t, text: clean };
    return updated;
  });
  if (!updated) return null;
  saveTasks(list);
  return updated;
}

/** Отметить задачу выполненной или снять отметку. */
export function vmToggleTask(id: string, done?: boolean): VmTask[] {
  const list = vmTasks().map((t) => {
    if (t.id !== id) return t;
    const next = typeof done === 'boolean' ? done : !t.done;
    return { ...t, done: next, ...(next ? { doneAt: Date.now() } : { doneAt: undefined }) };
  });
  saveTasks(list.map((t) => (t.doneAt === undefined ? { id: t.id, text: t.text, done: t.done, at: t.at } : t)));
  return vmTasks();
}

/** Удалить задачу (и выполненные разом, если id не указан). */
export function vmRemoveTask(id?: string): VmTask[] {
  const list = id ? vmTasks().filter((t) => t.id !== id) : vmTasks().filter((t) => !t.done);
  saveTasks(list);
  return vmTasks();
}

interface PlanTodoView {
  id?: string;
  text?: string;
  done?: boolean;
  due?: string;
  priority?: string;
  doneAt?: number;
  createdAt?: number;
}

async function planTodos(): Promise<PlanTodoView[]> {
  try {
    const r = await plannerRun('list_todos', { filter: 'all' }, 8000);
    return Array.isArray(r?.todos) ? (r.todos as PlanTodoView[]) : [];
  } catch {
    return [];
  }
}

async function taskDocs(): Promise<VmDoc[]> {
  const out: VmDoc[] = vmTasks().map((t) => ({
    id: t.id,
    scope: 'tasks' as const,
    title: clip(oneLine(t.text), 90),
    text: (t.done ? '[готово] ' : '[в работе] ') + t.text,
    at: Number(t.doneAt || t.at) || 0,
    where: 'Задачи · ' + (t.done ? 'сделано' : 'в работе'),
    tags: ['задача', t.done ? 'готово' : 'в работе'],
    editKind: 'task' as const,
    editText: t.text
  }));
  // Записи vMemory с kind=task считаются задачами, а не фактами.
  out.push(...factDocs(true));
  // Дела из календаря и списка дел (planner).
  for (const t of await planTodos()) {
    if (!t || !t.id || !t.text) continue;
    const due = t.due ? ' · срок ' + t.due : '';
    const pr = t.priority === 'high' ? ' · важно' : t.priority === 'low' ? ' · не срочно' : '';
    out.push({
      id: 'plan:' + t.id,
      scope: 'tasks',
      title: clip(oneLine(t.text), 90),
      text: String(t.text),
      at: Number(t.doneAt || t.createdAt) || 0,
      where: 'Дела planner · ' + (t.done ? 'сделано' : 'в работе') + due + pr,
      tags: ['задача', 'planner', t.done ? 'готово' : 'в работе'],
      editKind: 'plan',
      editText: String(t.text)
    });
  }
  return out;
}

/* ---------------- сбор контекста приложения ---------------- */

interface ScopeState {
  chats?: Chat[];
  activeId?: string;
}

const MAX_CHAT_DOCS = 5000;

async function collectChatDocs(): Promise<VmDoc[]> {
  const docs: VmDoc[] = [];
  const scopes = new Map<string, Chat[]>();
  // Текущая область из памяти — она свежее копии в базе.
  try {
    const cur = currentChatScope();
    const st = useChats.getState();
    if (st.chats?.length) scopes.set(cur, st.chats);
  } catch {
    /* стора чатов ещё нет */
  }
  try {
    const keys = (await dbKeys(STORE_CHATS)).filter((k) => k.startsWith('panel.chats.'));
    for (const k of keys) {
      const sc = k.slice('panel.chats.'.length);
      if (scopes.has(sc)) continue;
      let data: ScopeState | undefined;
      try {
        data = await dbGet<ScopeState>(STORE_CHATS, k);
      } catch {
        data = undefined;
      }
      if (data && Array.isArray(data.chats) && data.chats.length) scopes.set(sc, data.chats);
    }
  } catch {
    /* IndexedDB недоступен — работаем с тем, что в памяти */
  }
  const localMap = new Map(localProjects().map((p) => [p.id, p.title]));
  let total = 0;
  for (const [sc, chats] of scopes) {
    const project = sc.startsWith('lp:')
      ? localMap.get(sc.slice(3)) || 'локальный проект'
      : sc.startsWith('cl:')
        ? 'облачный проект'
        : 'черновик';
    for (const chat of chats) {
      const msgs: ChatMessage[] = Array.isArray(chat.messages) ? chat.messages : [];
      let prevUser = '';
      msgs.forEach((m, idx) => {
        const txt = String(m?.text ?? '').trim();
        if (!txt || total >= MAX_CHAT_DOCS) return;
        total++;
        const isUser = m.role === 'user';
        const role = isUser ? 'Пользователь' : 'Агент';
        const id = 'chat:' + sc + ':' + (chat.id || 'c') + ':' + (m.id || idx);
        if (isUser) prevUser = txt;
        docs.push({
          id,
          scope: 'chat',
          title: (chat.title || 'Чат') + ' · ' + project,
          text: txt.slice(0, 4000),
          at: Number(m.at) || 0,
          where: 'Основной чат «' + (chat.title || 'Чат') + '» · ' + project,
          role,
          ...(!isUser && prevUser ? { context: prevUser.slice(0, 300) } : {})
        });
      });
    }
  }
  return docs;
}

function collectMiniDocs(): VmDoc[] {
  try {
    const arr = JSON.parse(localStorage.getItem('panel.miniChat.v1') || '[]') as unknown;
    if (!Array.isArray(arr)) return [];
    const out: VmDoc[] = [];
    let prevUser = '';
    arr.forEach((raw, idx) => {
      const m = raw as { role?: string; text?: string; at?: number } | null;
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) return;
      const txt = String(m.text ?? '').trim();
      if (!txt) return;
      const isUser = m.role === 'user';
      if (isUser) prevUser = txt;
      out.push({
        id: 'mini:' + idx + ':' + (Number(m.at) || 0),
        scope: 'mini',
        title: 'Мини-чат',
        text: txt.slice(0, 4000),
        at: Number(m.at) || 0,
        where: 'Мини-чат',
        role: isUser ? 'Пользователь' : 'Агент',
        ...(!isUser && prevUser ? { context: prevUser.slice(0, 300) } : {})
      });
    });
    return out.slice(-600);
  } catch {
    return [];
  }
}

async function collectMemoryDocs(): Promise<VmDoc[]> {
  try {
    await loadKnowledge();
  } catch {
    /* работаем с кэшем */
  }
  const st = knowledgeNow();
  return (st.memory ?? []).map((m) => {
    const mt = tagList(m.tags);
    return {
      id: 'memory:' + m.id,
      scope: 'memory' as const,
      title: m.title || 'Знание',
      text: [m.body, mt.length ? 'Теги: ' + mt.join(', ') : ''].filter(Boolean).join('\n'),
      at: Number(m.updatedAt || m.createdAt) || 0,
      where: 'Хранилище знаний · ' + m.kind,
      role: m.author === 'user' ? 'Пользователь' : 'Агент',
      tags: mt,
      ...(m.source ? { context: m.source } : {})
    };
  });
}

async function collectProjectContext(): Promise<{ projects: VmDoc[] }> {
  const projOut: VmDoc[] = [];
  let refs: ProjectRef[] = [];
  try {
    const doc = useEditor.getState().doc;
    refs = await collectProjectRefs(doc, { withCloudDocs: false });
    const aid = localActiveId();
    if (doc && !refs.some((r) => r.current || (aid && r.id === aid))) {
      refs = [
        ...refs,
        { id: aid || 'current', title: 'Текущий проект', kind: 'local', updatedAt: Date.now(), current: true, doc } as ProjectRef
      ];
    }
  } catch {
    refs = [];
  }
  for (const ref of refs) {
    let brief = '';
    try {
      brief = projectBrief(ref);
    } catch {
      brief = '';
    }
    const tags = tagList(ref.tags);
    projOut.push({
      id: 'project:' + ref.id,
      scope: 'projects',
      title: ref.title || 'Проект',
      text: clip(brief || 'Проект «' + (ref.title || '') + '»' + (tags.length ? ' · теги: ' + tags.join(', ') : ''), 4000),
      at: Number(ref.updatedAt) || 0,
      where: 'Проекты · ' + (ref.kind === 'cloud' ? 'облачный' : 'локальный'),
      tags
    });
  }
  return { projects: projOut };
}

async function collectDocs(scope?: VmScope): Promise<VmDoc[]> {
  const want = (s: VmScope) => !scope || scope === s;
  const out: VmDoc[] = [];
  if (want('facts')) {
    const lay = vmLayer();
    if (lay.text.trim()) {
      out.push({
        id: 'layer:self',
        scope: 'facts',
        title: 'Слой памяти агента (инструкции в системном промте)',
        text: lay.text,
        at: lay.updatedAt,
        where: 'vMemory · слой памяти',
        tags: ['слой памяти', 'инструкции', 'системный промт']
      });
    }
    out.push(...factDocs());
  }
  if (want('steps')) out.push(...stepDocs());
  if (want('tasks')) out.push(...(await taskDocs()));
  if (want('manuals')) out.push(...manualDocs());
  if (want('chat')) out.push(...(await collectChatDocs()));
  if (want('mini')) out.push(...collectMiniDocs());
  if (want('memory')) out.push(...(await collectMemoryDocs()));
  if (want('projects')) out.push(...(await collectProjectContext()).projects);
  return out;
}

/* ---------------- действия инструмента ---------------- */

function docLine(d: VmDoc, qTokens: string[]): string {
  const head =
    '[' +
    SCOPE_LABEL[d.scope] +
    ' · ' +
    d.where +
    (d.role ? ' · ' + d.role : '') +
    (d.at ? ' · ' + fmtDate(d.at) : '') +
    ']';
  const ctx = d.context ? '\n   Контекст (вопрос): «' + clip(oneLine(d.context), 180) + '»' : '';
  return (
    d.title +
    ' — ' +
    head +
    '\n   «' +
    snippet(d.text, qTokens) +
    '»' +
    ctx +
    '\n   id: ' +
    d.id
  );
}

async function searchMemory(input: Record<string, unknown>): Promise<string> {
  const batchRaw = Array.isArray(input.queries)
    ? (input.queries as unknown[]).map((x) => oneLine(str(x))).filter(Boolean)
    : [];
  if (batchRaw.length) {
    const list = [...new Set(batchRaw)].slice(0, 6);
    const parts: string[] = ['Поиск по памяти батчем: запросов ' + list.length + '.'];
    for (let i = 0; i < list.length; i++) {
      const rest: Record<string, unknown> = { ...input, query: list[i] };
      delete rest.queries;
      const one = await searchMemory(rest);
      parts.push('\n=== ' + (i + 1) + '. «' + clip(list[i], 100) + '» ===\n' + one);
    }
    return clip(parts.join('\n'), 16000);
  }
  const query = str(input.query ?? input.q ?? input.text).trim();
  if (!query) return 'Напиши query — что вспомнить из памяти приложения (слова темы или вопроса). Можно queries: […] — несколько запросов батчем.';
  const scope = parseScope(input.scope);
  const limit = clamp(Number(input.limit) || 12, 1, 30);
  const qTokens = tokens(query);
  if (!qTokens.length) return await recentMemory({ ...input, limit });
  const since = parseSince(input.since);
  const docs = (await collectDocs(scope)).filter((d) => !(since && d.at && d.at < since));
  const ranked = rankDocs(qTokens, query, docs);
  const hits = ranked.hits;
  const top = hits.slice(0, limit);
  if (!top.length) {
    return (
      'В памяти приложения по запросу «' + clip(oneLine(query), 80) + '» ничего не нашлось' +
      (scope ? ' (область: ' + scope + ')' : '') +
      '. Попробуй 1–2 ключевых слова (редких или на английском), другие синонимы, либо scope: all | chat | mini | memory | notes | projects | facts | steps | tasks | manuals.'
    );
  }
  const dist: Record<string, number> = {};
  for (const h of top) {
    const k = SCOPE_LABEL[h.doc.scope];
    dist[k] = (dist[k] || 0) + 1;
  }
  const distLine = Object.entries(dist).map(([k, v]) => k + ' ' + v).join(', ');
  const lines = top.map((h, i) => i + 1 + '. ' + docLine(h.doc, ranked.qTokens));
  return clip(
    'Виртуальная память: найдено ' + hits.length + ' (показано ' + top.length + ' · ' + distLine + '):\n' +
    lines.join('\n') +
    '\nРедкие слова запроса весят больше общих; журнал шагов — в последнюю очередь (scope=steps — только он). Полный текст: vmemory action=get id="…". Фильтр по источнику — scope; несколько запросов сразу — queries: […].',
    8000
  );
}

async function recentMemory(input: Record<string, unknown>): Promise<string> {
  const scope = parseScope(input.scope);
  const limit = clamp(Number(input.limit) || 15, 1, 40);
  const since = parseSince(input.since);
  const docs = await collectDocs(scope);
  const list = docs
    .filter((d) => d.at && (!since || d.at >= since))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
  if (!list.length) return 'В виртуальной памяти пока нет записей' + (scope ? ' по области ' + scope : '') + '.';
  const lines = list.map(
    (d, i) =>
      i +
      1 +
      '. ' +
      fmtDate(d.at) +
      ' · ' +
      SCOPE_LABEL[d.scope] +
      ' · ' +
      (d.role || d.where) +
      ' — ' +
      d.title +
      '\n   «' +
      snippet(d.text, [], 160) +
      '»\n   id: ' +
      d.id
  );
  return clip('Последнее в памяти приложения (' + list.length + '):\n' + lines.join('\n') + '\nПолный текст: vmemory action=get id="…".', 7000);
}

async function getMemoryItem(input: Record<string, unknown>): Promise<string> {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи из результата search или recent.';
  if (id.startsWith('chat:') || id.startsWith('mini:')) {
    const docs = id.startsWith('chat:') ? await collectChatDocs() : collectMiniDocs();
    // Соседей берём из той же переписки (по where), а не из всей области проекта.
    const target = docs.find((x) => x.id === id);
    const same = target ? docs.filter((x) => x.where === target.where) : [];
    const pos = same.findIndex((x) => x.id === id);
    if (pos < 0) return 'Запись ' + id + ' не найдена (возможно, чат удалён или изменился). Поищи заново: vmemory action=search.';
    const part = same.slice(Math.max(0, pos - 2), pos + 3);
    const text = part
      .map((x, j) => (x.id === id ? '▶ ' : '  ') + fmtDate(x.at) + ' · ' + (x.role || '') + (j === 0 ? ' — ' + x.where : '') + ':\n' + clip(x.text, 2500))
      .join('\n\n');
    return clip('Фрагмент переписки (' + same[pos].where + '):\n' + text + '\n\nid записи: ' + id, 8000);
  }
  const docs = await collectDocs();
  const d = docs.find((x) => x.id === id);
  if (!d) return 'Запись ' + id + ' не найдена. Поищи заново: vmemory action=search.';
  const head =
    SCOPE_LABEL[d.scope] + ' · ' + d.where + (d.role ? ' · ' + d.role : '') + (d.at ? ' · ' + fmtDate(d.at) : '');
  return clip(
    d.title +
    '\n' +
    head +
    (d.context ? '\nКонтекст: ' + d.context : '') +
    '\n\n' +
    clip(d.text, 5000) +
    '\n\nid: ' +
    d.id,
    8000
  );
}

function parseTags(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.map((x) => String(x)) : str(v).split(/[,;]/);
  return [...new Set(raw.map((x) => oneLine(norm(x)).replace(/^#/, '')).filter(Boolean))].slice(0, 12);
}

function parseKind(v: unknown): string {
  const s = str(v).trim().toLowerCase();
  const known = ['fact', 'decision', 'preference', 'episode', 'link', 'task'];
  return known.includes(s) ? s : 'fact';
}

function similarText(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.length || !B.length) return 0;
  let hit = 0;
  for (const x of A) if (B.some((y) => matchWord(x, y))) hit++;
  return hit / Math.max(A.length, B.length);
}

function rememberFact(input: Record<string, unknown>): string {
  const text = str(input.text ?? input.note ?? input.content ?? input.details).trim();
  if (!text) return 'Напиши text — что запомнить (факт, договорённость, предпочтение).';
  if (text.length < 4) return 'Слишком коротко — опиши, что именно запомнить.';
  const title = clip(oneLine(str(input.title)) || oneLine(text), 90);
  const tags = parseTags(input.tags);
  const kind = parseKind(input.kind);
  const facts = loadFacts();
  const now = Date.now();
  const dup = facts.find((f) => norm(oneLine(f.text)) === norm(oneLine(text)) || similarText(f.text, text) >= 0.8);
  if (dup) {
    const next: VmFact = {
      ...dup,
      title: title || dup.title,
      text: clip(text, 8000),
      tags: [...new Set([...tagList(dup.tags), ...tags])].slice(0, 12),
      kind,
      updatedAt: now
    };
    saveFacts(facts.map((f) => (f.id === dup.id ? next : f)));
    return 'Обновил запись в vMemory (id: ' + dup.id + '): «' + next.title + '»' + (next.tags.length ? ' · теги: ' + next.tags.join(', ') : '') + '.';
  }
  if (facts.length >= MAX_FACTS) {
    facts.sort((a, b) => Number(a.updatedAt || a.at) - Number(b.updatedAt || b.at));
    facts.splice(0, facts.length - MAX_FACTS + 1);
  }
  const id = 'vm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fact: VmFact = {
    id,
    title,
    text: clip(text, 8000),
    tags,
    kind,
    at: now,
    updatedAt: now,
    ...(str(input.projectId) ? { projectId: str(input.projectId) } : {}),
    ...(str(input.source) ? { source: str(input.source).slice(0, 300) } : {})
  };
  facts.push(fact);
  saveFacts(facts);
  return (
    'Запомнил в vMemory (id: ' + id + '): «' + title + '»' +
    (tags.length ? ' · теги: ' + tags.join(', ') : '') +
    '. Найдёшь потом: vmemory action=search query="…" (scope=' + (kind === 'task' ? 'tasks' : 'facts') + ').'
  );
}

function forgetFact(input: Record<string, unknown>): string {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (начинается на vm_…).';
  const facts = loadFacts();
  const hit = facts.find((f) => f.id === id);
  if (!hit) {
    return (
      'Записи ' + id + ' в vMemory нет. Удалять можно только собственные записи (id vm_…) — чаты и знания не трогаем. ' +
      'Список записей: vmemory action=search query="…" scope=facts или action=recent scope=facts.'
    );
  }
  saveFacts(facts.filter((f) => f.id !== hit.id));
  return 'Удалил из vMemory: «' + hit.title + '» (' + hit.id + ').';
}


/* ---------------- построчное управление записями ---------------- */

const MAX_FACT_LINES = 200;

/** Строки записи: текст, разбитый по переводам строки, без пустых. */
function factLines(text: string): string[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Чем правится запись по id: факт, задача, шаг, заметка или дело planner. */
function editKindOf(id: string): EditKind | null {
  if (id.startsWith('vm_task_')) return 'task';
  if (id.startsWith('vm_step_')) return 'step';
  if (id.startsWith('plan:')) return 'plan';
  if (id.startsWith('vm_')) return 'fact';
  return null;
}

/** Выбрать строку для удаления: по тексту (line) или номеру (lineNo, с 1). */
function pickLine(
  lines: string[],
  input: Record<string, unknown>,
  who: string
): { pos: number; listed: string } | { error: string } {
  const listed = lines.map((l, i) => i + 1 + '. ' + clip(l, 160)).join('\n');
  const wanted = oneLine(str(input.line ?? input.text ?? input.value)).trim();
  const no = Number(input.lineNo ?? input.no ?? input.index);
  let pos = -1;
  if (wanted) {
    pos = lines.findIndex((l) => norm(l) === norm(wanted));
    if (pos < 0) pos = lines.findIndex((l) => norm(l).includes(norm(wanted)));
    if (pos < 0) pos = lines.findIndex((l) => norm(wanted).includes(norm(l)));
  } else if (Number.isFinite(no) && no > 0) {
    pos = Math.floor(no) - 1;
  } else {
    return {
      error: 'Скажи, какую строку удалить: line — текст или lineNo — номер (1 — первая). Строки' + who + ':\n' + listed
    };
  }
  if (pos < 0 || pos >= lines.length) return { error: 'Такой строки' + who + ' нет. Сейчас там:\n' + listed };
  return { pos, listed };
}

/* ---- заметки проекта: чтение и правка текста через документ проекта ---- */

function parseNoteId(id: string): { projectId: string; noteId: string } | null {
  const m = /^note:(.+):([^:]+)$/.exec(id);
  return m ? { projectId: m[1], noteId: m[2] } : null;
}

interface NoteAccess {
  text: string;
  save: (next: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
}

function currentNoteAccess(noteId: string): NoteAccess | null {
  const doc = useEditor.getState().doc;
  const n = (doc.notes ?? []).find((x) => x.id === noteId);
  if (!n) return null;
  return {
    text: n.text,
    save: async (next) => {
      const d0 = useEditor.getState().doc;
      const res = writeNote(d0.notes, { id: noteId, text: next });
      if (res.missing || !res.note) return false;
      useEditor.setState({ doc: { ...d0, notes: res.notes } });
      return true;
    },
    remove: async () => {
      const d0 = useEditor.getState().doc;
      const res = writeNote(d0.notes, { id: noteId, remove: true });
      if (res.missing) return false;
      useEditor.setState({ doc: { ...d0, notes: res.notes } });
      return true;
    }
  };
}

async function noteAccess(id: string): Promise<NoteAccess | null> {
  const p = parseNoteId(id);
  if (!p) return null;
  const { projectId, noteId } = p;
  const aid = localActiveId();
  const currentLike = projectId === 'current' || !projectId || (!!aid && projectId === aid);
  if (currentLike) {
    const a = currentNoteAccess(noteId);
    if (a) return a;
  }
  if (projectId && projectId !== 'current') {
    try {
      const saved = await loadLocalProjectDoc(projectId);
      const n = saved ? (saved.notes ?? []).find((x) => x.id === noteId) : null;
      if (saved && n) {
        return {
          text: n.text,
          save: async (next) => {
            const res = writeNote(saved.notes, { id: noteId, text: next });
            if (res.missing || !res.note) return false;
            await saveLocalProjectDoc(projectId, { ...saved, notes: res.notes });
            return true;
          },
          remove: async () => {
            const res = writeNote(saved.notes, { id: noteId, remove: true });
            if (res.missing) return false;
            await saveLocalProjectDoc(projectId, { ...saved, notes: res.notes });
            return true;
          }
        };
      }
    } catch {
      /* проект не сохранён в браузере — пробуем текущий документ */
    }
  }
  return currentNoteAccess(noteId);
}

/* ---- дела planner ---- */

function planIdOf(id: string): string {
  return id.startsWith('plan:') ? id.slice(5) : id;
}

async function planTodo(id: string): Promise<PlanTodoView | null> {
  const raw = planIdOf(id);
  const list = await planTodos();
  return list.find((t) => t.id === raw) ?? null;
}

/* ---- факты vMemory ---- */

/** Добавить строку в запись vMemory (addline). */
function addFactLine(input: Record<string, unknown>): string {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (начинается на vm_…).';
  const line = oneLine(str(input.line ?? input.text ?? input.value)).trim();
  if (!line) return 'Напиши line — какую строку добавить в запись.';
  const facts = loadFacts();
  const hit = facts.find((f) => f.id === id);
  if (!hit) return 'Записи ' + id + ' в vMemory нет. Список: vmemory action=search scope=facts.';
  const lines = factLines(hit.text);
  if (lines.some((l) => norm(l) === norm(line))) {
    return 'Такая строка в записи уже есть: «' + clip(line, 80) + '» (' + id + ').';
  }
  if (lines.length >= MAX_FACT_LINES) {
    return (
      'В записи уже ' + lines.length + ' строк — больше ' + MAX_FACT_LINES +
      ' не добавляю. Удали лишние: vmemory action=remline id=' + id + ' lineNo=…'
    );
  }
  const nextText = clip(lines.concat([line]).join('\n'), 8000);
  const now = Date.now();
  saveFacts(facts.map((f) => (f.id === id ? { ...f, text: nextText, updatedAt: now } : f)));
  return 'Добавил строку в «' + hit.title + '» (' + id + '). Строк стало ' + factLines(nextText).length + '.';
}

/** Удалить строку из записи vMemory (remline): по номеру lineNo или по тексту line. */
function removeFactLine(input: Record<string, unknown>): string {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (начинается на vm_…).';
  const facts = loadFacts();
  const hit = facts.find((f) => f.id === id);
  if (!hit) return 'Записи ' + id + ' в vMemory нет. Список: vmemory action=search scope=facts.';
  const lines = factLines(hit.text);
  if (!lines.length) return 'В записи «' + hit.title + '» нет строк для удаления.';
  const picked = pickLine(lines, input, ' в записи «' + hit.title + '»');
  if ('error' in picked) return picked.error;
  const listed = picked.listed;
  const removed = lines.splice(picked.pos, 1)[0];
  const nextText = clip(lines.join('\n'), 8000);
  const now = Date.now();
  saveFacts(facts.map((f) => (f.id === id ? { ...f, text: nextText, updatedAt: now } : f)));
  if (!lines.length) {
    return (
      'Удалил последнюю строку из «' + hit.title + '» (' + id + '): «' + clip(removed, 120) +
      '». Запись осталась пустой — если больше не нужна, удали её: vmemory action=forget id=' + id
    );
  }
  void listed;
  return 'Удалил строку из «' + hit.title + '» (' + id + '): «' + clip(removed, 120) + '». Осталось строк: ' + lines.length + '.';
}

/* ---- строки любых редактируемых записей ---- */

async function addRecordLine(input: Record<string, unknown>): Promise<string> {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (из search/get).';
  const line = oneLine(str(input.line ?? input.text ?? input.value)).trim();
  if (!line) return 'Напиши line — какую строку добавить в запись.';
  const kind = editKindOf(id);
  if (!kind) {
    return (
      'Запись ' + id + ' только для чтения (чат, мини-чат, знания, проекты, мануалы). ' +
      'Построчно правятся записи vMemory, задачи, шаги, заметки и дела planner.'
    );
  }
  if (kind === 'fact') return addFactLine(input);
  if (kind === 'task') {
    const raw = readTasks();
    const i = raw.findIndex((t) => t.id === id);
    if (i < 0) return 'Задачи ' + id + ' в vMemory нет. Список: vmemory action=search scope=tasks.';
    const lines = factLines(raw[i].text);
    if (lines.some((l) => norm(l) === norm(line))) return 'Такая строка в задаче уже есть: «' + clip(line, 80) + '» (' + id + ').';
    if (lines.length >= MAX_FACT_LINES) {
      return 'В задаче уже ' + lines.length + ' строк — больше ' + MAX_FACT_LINES + ' не добавляю. Удали лишние: vmemory action=remline id=' + id + ' lineNo=…';
    }
    lines.push(line);
    raw[i] = { ...raw[i], text: clip(lines.join('\n'), 1200) };
    saveTasks(raw);
    return 'Добавил строку в задачу «' + clip(oneLine(lines[0]), 60) + '» (' + id + '). Строк стало ' + lines.length + '.';
  }
  if (kind === 'step') {
    const steps = loadSteps();
    const i = steps.findIndex((s) => s.id === id);
    if (i < 0) return 'Шага ' + id + ' в журнале нет. Список: vmemory action=search scope=steps.';
    const lines = factLines(steps[i].summary);
    if (lines.some((l) => norm(l) === norm(line))) return 'Такая строка в итоге шага уже есть: «' + clip(line, 80) + '» (' + id + ').';
    if (lines.length >= MAX_FACT_LINES) return 'В итоге шага уже ' + lines.length + ' строк — больше ' + MAX_FACT_LINES + ' не добавляю.';
    lines.push(line);
    steps[i] = { ...steps[i], summary: clip(lines.join('\n'), 2400) };
    saveSteps(steps);
    return 'Добавил строку в шаг «' + clip(oneLine(steps[i].label || steps[i].tool), 60) + '» (' + id + '). Строк итога стало ' + lines.length + '.';
  }
  if (kind === 'note') {
    const acc = await noteAccess(id);
    if (!acc) return 'Заметка ' + id + ' не найдена или доступна только для чтения (облачный проект).';
    const lines = factLines(acc.text);
    if (lines.some((l) => norm(l) === norm(line))) return 'Такая строка в заметке уже есть: «' + clip(line, 80) + '» (' + id + ').';
    if (lines.length >= MAX_FACT_LINES) return 'В заметке уже ' + lines.length + ' строк — больше ' + MAX_FACT_LINES + ' не добавляю.';
    lines.push(line);
    const ok = await acc.save(lines.join('\n'));
    if (!ok) return 'Не получилось сохранить строку в заметке ' + id + '.';
    return 'Добавил строку в заметку (' + id + '). Строк стало ' + lines.length + '.';
  }
  const todo = await planTodo(id);
  if (!todo) return 'Дела ' + id + ' в planner нет (или сервер недоступен). Список: vmemory action=search scope=tasks.';
  const lines = factLines(todo.text ?? '');
  if (lines.some((l) => norm(l) === norm(line))) return 'Такая строка в деле уже есть: «' + clip(line, 80) + '» (' + id + ').';
  if (lines.length >= MAX_FACT_LINES) return 'В деле уже ' + lines.length + ' строк — больше ' + MAX_FACT_LINES + ' не добавляю.';
  lines.push(line);
  const r = await plannerRun('update_todo', { id: String(todo.id ?? ''), text: lines.join('\n') }, 10000);
  if (r?.ok === false) return 'planner не сохранил дело: ' + str(r?.error || 'ошибка');
  return 'Добавил строку в дело planner «' + clip(oneLine(lines[0]), 60) + '» (' + id + '). Строк стало ' + lines.length + '.';
}

async function removeRecordLine(input: Record<string, unknown>): Promise<string> {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (из search/get).';
  const kind = editKindOf(id);
  if (!kind) {
    return (
      'Запись ' + id + ' только для чтения (чат, мини-чат, знания, проекты, мануалы). ' +
      'Построчно правятся записи vMemory, задачи, шаги, заметки и дела planner.'
    );
  }
  if (kind === 'fact') return removeFactLine(input);
  if (kind === 'task') {
    const raw = readTasks();
    const i = raw.findIndex((t) => t.id === id);
    if (i < 0) return 'Задачи ' + id + ' в vMemory нет. Список: vmemory action=search scope=tasks.';
    const lines = factLines(raw[i].text);
    if (!lines.length) return 'В задаче нет строк для удаления.';
    const picked = pickLine(lines, input, ' в задаче');
    if ('error' in picked) return picked.error;
    const removed = lines.splice(picked.pos, 1)[0];
    if (!lines.length) {
      saveTasks(raw.filter((t) => t.id !== id));
      return 'Удалил последнюю строку задачи и саму задачу (' + id + '): «' + clip(removed, 120) + '».';
    }
    raw[i] = { ...raw[i], text: clip(lines.join('\n'), 1200) };
    saveTasks(raw);
    return 'Удалил строку из задачи (' + id + '): «' + clip(removed, 120) + '». Осталось строк: ' + lines.length + '.';
  }
  if (kind === 'step') {
    const steps = loadSteps();
    const i = steps.findIndex((s) => s.id === id);
    if (i < 0) return 'Шага ' + id + ' в журнале нет. Список: vmemory action=search scope=steps.';
    const lines = factLines(steps[i].summary);
    if (!lines.length) return 'В итоге шага нет строк для удаления.';
    const picked = pickLine(lines, input, ' в итоге шага');
    if ('error' in picked) return picked.error;
    const removed = lines.splice(picked.pos, 1)[0];
    steps[i] = { ...steps[i], summary: clip(lines.join('\n'), 2400) };
    saveSteps(steps);
    return 'Удалил строку из итога шага (' + id + '): «' + clip(removed, 120) + '». Осталось строк: ' + lines.length + '.';
  }
  if (kind === 'note') {
    const acc = await noteAccess(id);
    if (!acc) return 'Заметка ' + id + ' не найдена или доступна только для чтения (облачный проект).';
    const lines = factLines(acc.text);
    if (!lines.length) return 'В заметке нет строк для удаления.';
    const picked = pickLine(lines, input, ' в заметке');
    if ('error' in picked) return picked.error;
    const removed = lines.splice(picked.pos, 1)[0];
    if (!lines.length) {
      const ok = await acc.remove();
      return ok
        ? 'Удалил последнюю строку и саму заметку (' + id + '): «' + clip(removed, 120) + '».'
        : 'Не получилось удалить заметку ' + id + '.';
    }
    const ok = await acc.save(lines.join('\n'));
    if (!ok) return 'Не получилось сохранить заметку ' + id + '.';
    return 'Удалил строку из заметки (' + id + '): «' + clip(removed, 120) + '». Осталось строк: ' + lines.length + '.';
  }
  const todo = await planTodo(id);
  if (!todo) return 'Дела ' + id + ' в planner нет (или сервер недоступен). Список: vmemory action=search scope=tasks.';
  const lines = factLines(todo.text ?? '');
  if (!lines.length) return 'В деле нет строк для удаления.';
  const picked = pickLine(lines, input, ' в деле');
  if ('error' in picked) return picked.error;
  const removed = lines.splice(picked.pos, 1)[0];
  if (!lines.length) {
    const r = await plannerRun('delete_todo', { id: String(todo.id ?? '') }, 10000);
    if (r?.ok === false) return 'planner не удалил дело: ' + str(r?.error || 'ошибка');
    return 'Удалил последнюю строку дела и само дело planner (' + id + '): «' + clip(removed, 120) + '».';
  }
  const r = await plannerRun('update_todo', { id: String(todo.id ?? ''), text: lines.join('\n') }, 10000);
  if (r?.ok === false) return 'planner не сохранил дело: ' + str(r?.error || 'ошибка');
  return 'Удалил строку из дела planner (' + id + '): «' + clip(removed, 120) + '». Осталось строк: ' + lines.length + '.';
}

/** Удалить запись целиком (forget): факт, задачу, шаг, заметку или дело planner. */
async function forgetRecord(input: Record<string, unknown>): Promise<string> {
  const id = str(input.id).trim();
  if (!id) return 'Укажи id записи vMemory (из search/get).';
  const kind = editKindOf(id);
  if (!kind) {
    return (
      'Запись ' + id + ' только для чтения. Удалять можно только собственные записи (id vm_…), задачи, шаги, заметки и дела planner ' +
      '(vm_task_…, vm_step_…, note:…, plan:…); чаты, мини-чат, знания, проекты и мануалы не трогаем. Список: vmemory action=search.'
    );
  }
  if (kind === 'fact') return forgetFact(input);
  if (kind === 'task') {
    const raw = readTasks();
    const hit = raw.find((t) => t.id === id);
    if (!hit) return 'Задачи ' + id + ' в vMemory нет. Список: vmemory action=search scope=tasks.';
    saveTasks(raw.filter((t) => t.id !== id));
    return 'Удалил задачу: «' + clip(oneLine(hit.text), 80) + '» (' + id + ').';
  }
  if (kind === 'step') {
    const steps = loadSteps();
    const hit = steps.find((s) => s.id === id);
    if (!hit) return 'Шага ' + id + ' в журнале нет.';
    saveSteps(steps.filter((s) => s.id !== id));
    return 'Удалил шаг из журнала: «' + clip(oneLine(hit.label || hit.tool), 80) + '» (' + id + ').';
  }
  if (kind === 'note') {
    const acc = await noteAccess(id);
    if (!acc) return 'Заметка ' + id + ' не найдена или доступна только для чтения (облачный проект).';
    const ok = await acc.remove();
    return ok ? 'Удалил заметку (' + id + ').' : 'Не получилось удалить заметку ' + id + '.';
  }
  const todo = await planTodo(id);
  if (!todo) return 'Дела ' + id + ' в planner нет (или сервер недоступен).';
  const r = await plannerRun('delete_todo', { id: String(todo.id ?? '') }, 10000);
  if (r?.ok === false) return 'planner не удалил дело: ' + str(r?.error || 'ошибка');
  return 'Удалил дело planner: «' + clip(oneLine(todo.text ?? ''), 80) + '» (' + id + ').';
}

async function memoryStats(): Promise<string> {
  const docs = await collectDocs();
  const counts: Record<string, number> = {};
  for (const d of docs) counts[d.scope] = (counts[d.scope] || 0) + 1;
  const lines = SCOPES.map((s) => '- ' + SCOPE_LABEL[s] + ' (' + s + '): ' + (counts[s] || 0));
  const lay = vmLayer();
  return (
    'Виртуальная память приложения:\n' +
    lines.join('\n') +
    '\nСлой памяти агента: ' + lay.tokens + ' из ' + VM_LAYER_MAX_TOKENS + ' токенов' +
    (lay.text.trim() ? ' (заполнен)' : ' (пуст)') + '.\n' +
    'Области для search/recent: all, ' + SCOPES.join(', ') +
    '. Свои записи: action=remember (text, title, tags, kind); добавить строку: action=addline (id, line); ' +
    'удалить строку: action=remline (id, line | lineNo); удалить запись целиком: action=forget id. ' +
    'Свой слой памяти: action=layer | layer_set | layer_add | layer_clear.'
  );
}

/** Выполняет действие инструмента vmemory и возвращает текст для агента. */
/**
 * За один вызов собирает полный контекст задачи: правила и предпочтения, проект,
 * задачи, знания, прошлые обсуждения, нужные мануалы и журнал шагов.
 * Агент начинает с него большую задачу и не тратит шаги на отдельные поиски.
 */
async function briefMemory(input: Record<string, unknown>): Promise<string> {
  const raw = oneLine(str(input.query ?? input.task ?? input.goal ?? input.topic ?? input.q ?? input.text));
  const extra = Array.isArray(input.queries)
    ? (input.queries as unknown[]).map((x) => oneLine(str(x))).filter(Boolean)
    : [];
  const query = [raw, ...extra].filter(Boolean).join(' ');
  const limit = clamp(Number(input.limit) || 6, 1, 20);
  const all = await collectDocs();
  if (!all.length) return 'Виртуальная память пуста: сохранить факт — vmemory action=remember text="…".';
  const counts: Partial<Record<VmScope, number>> = {};
  for (const d of all) counts[d.scope] = (counts[d.scope] || 0) + 1;
  const qTokens = tokens(query);
  const hits = qTokens.length ? rankDocs(qTokens, query, all).hits : [];
  const used = new Set<string>(['layer:self']);
  const pick = (scopes: VmScope[], n: number): VmDoc[] => {
    const out: VmDoc[] = [];
    for (const h of hits) {
      if (out.length >= n) break;
      if (scopes.includes(h.doc.scope) && !used.has(h.doc.id)) {
        out.push(h.doc);
        used.add(h.doc.id);
      }
    }
    return out;
  };
  const fmt = (d: VmDoc, textMax: number, snip = false): string => {
    const body = snip
      ? snippet(d.text, qTokens, textMax)
      : clip(String(d.text ?? '').replace(/\n{3,}/g, '\n\n').trim(), textMax);
    const meta = [SCOPE_LABEL[d.scope], d.where, d.role, d.at ? fmtDate(d.at) : ''].filter(Boolean).join(' · ');
    const ctx = d.context ? '\n  Вопрос: «' + clip(oneLine(d.context), 160) + '»' : '';
    return '• ' + d.title + ' [' + meta + ']\n  ' + body.replace(/\n/g, '\n  ') + ctx + '\n  id: ' + d.id;
  };
  const sections: string[] = [];

  // 1. Правила, предпочтения и решения: сначала совпавшие, затем свежие.
  const rules = pick(['facts'], Math.min(limit, 5));
  if (rules.length < 3) {
    const more = all
      .filter((d) => d.scope === 'facts' && d.id !== 'layer:self' && !used.has(d.id))
      .filter((d) => /preference|decision|rule|предпоч|решени|правил/i.test(d.where + ' ' + tagList(d.tags).join(' ')))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 3 - rules.length);
    for (const d of more) {
      used.add(d.id);
      rules.push(d);
    }
  }
  if (rules.length) sections.push('## Правила, предпочтения и решения\n' + rules.map((d) => fmt(d, 450)).join('\n'));

  // 2. Проект: совпавший или текущий/последний (для задачи почти всегда важен).
  const projList = all.filter((d) => d.scope === 'projects').sort((a, b) => (b.at || 0) - (a.at || 0));
  const proj = pick(['projects'], 2);
  if (!proj.length && projList.length && !used.has(projList[0].id)) {
    proj.push(projList[0]);
    used.add(projList[0].id);
  }
  if (proj.length) sections.push('## Проект\n' + proj.map((d) => fmt(d, 900)).join('\n'));

  // 3. Задачи: совпавшие и незакрытые свежие.
  const tasks = pick(['tasks'], Math.min(limit, 5));
  if (tasks.length < 3) {
    const open = all
      .filter((d) => d.scope === 'tasks' && !used.has(d.id))
      .filter((d) => !/\[x\]/i.test(d.text) || /\[ \]/.test(d.text))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 3 - tasks.length);
    for (const d of open) {
      used.add(d.id);
      tasks.push(d);
    }
  }
  if (tasks.length) sections.push('## Задачи\n' + tasks.map((d) => fmt(d, 360, true)).join('\n'));

  // 4. Знания и заметки.
  const know = pick(['memory'], Math.min(limit, 4));
  if (!know.length && counts.memory) {
    const latest = all.filter((d) => d.scope === 'memory').sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    if (latest && !used.has(latest.id)) {
      know.push(latest);
      used.add(latest.id);
    }
  }
  if (know.length) sections.push('## Знания и заметки\n' + know.map((d) => fmt(d, 600)).join('\n'));

  // 5. Прошлые обсуждения (чат и мини-чат): совпавшие фрагменты; без запроса — последние.
  let talks = pick(['chat', 'mini'], 4);
  if (!qTokens.length && talks.length < 2) {
    const latest = all
      .filter((d) => (d.scope === 'chat' || d.scope === 'mini') && !used.has(d.id))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 2 - talks.length);
    for (const d of latest) {
      used.add(d.id);
      talks.push(d);
    }
  }
  if (talks.length) sections.push('## Прошлые обсуждения\n' + talks.map((d) => fmt(d, 420, true)).join('\n'));

  // 6. Мануалы по инструментам (полный текст — чтобы сразу знать, как работать).
  const manuals = pick(['manuals'], 4);
  if (manuals.length) {
    sections.push('## Мануалы по инструментам\n' + manuals.map((d) => fmt(d, 1200)).join('\n'));
  }

  // 7. Журнал шагов: только совпавшие, кратко.
  const steps = pick(['steps'], 3);
  if (steps.length) sections.push('## Журнал шагов\n' + steps.map((d) => fmt(d, 220, true)).join('\n'));

  const stats = SCOPES.filter((s) => counts[s]).map((s) => SCOPE_LABEL[s] + ' ' + counts[s]).join(', ');
  const head =
    'Полный контекст задачи из vMemory' +
    (query ? ' по запросу «' + clip(query, 120) + '»' : ' (обзор без запроса)') +
    '.\nВ памяти: ' +
    stats +
    '.';
  const tail =
    '\n\nДальше: полный текст любой записи — vmemory action=get id="…"; уточнить поиск — vmemory action=search query="…" scope=…; сохранить вывод — vmemory action=remember text="…".';
  const body = [head, ...sections].join('\n\n');
  return clip(body + tail, 9500);
}

export async function runVmAction(action: string, input: Record<string, unknown>): Promise<string> {
  const act = (action || 'search').trim().toLowerCase();
  try {
    if (act === 'brief' || act === 'briefing' || act === 'context' || act === 'immerse' || act === 'digest' || act === 'load' || act === 'start')
      return await briefMemory(input);
    if (act === 'search' || act === 'find' || act === 'recall') return await searchMemory(input);
    if (act === 'recent' || act === 'latest' || act === 'list') return await recentMemory(input);
    if (act === 'get' || act === 'open' || act === 'read') return await getMemoryItem(input);
    if (act === 'remember' || act === 'save' || act === 'add') return rememberFact(input);
    if (act === 'addline' || act === 'appendline') return await addRecordLine(input);
    if (act === 'remline' || act === 'delline' || act === 'deleteline' || act === 'removeline') return await removeRecordLine(input);
    if (act === 'forget' || act === 'delete' || act === 'remove') return await forgetRecord(input);
    if (act === 'stats' || act === 'status') return await memoryStats();
    if (act === 'layer' || act === 'self' || act === 'layer_get' || act === 'layer_read' || act === 'prompt')
      return vmLayerStatus();
    if (act === 'layer_set' || act === 'setlayer' || act === 'layer_write' || act === 'writelayer' || act === 'memory_set')
      return vmLayerSet(input);
    if (act === 'layer_add' || act === 'addlayer' || act === 'layer_append' || act === 'appendlayer' || act === 'memory_add')
      return vmLayerAdd(input);
    if (act === 'layer_clear' || act === 'clearlayer' || act === 'layer_reset' || act === 'memory_clear')
      return vmLayerClear();
    return (
      'Неизвестное действие vmemory: ' + act +
      ' (можно: search | recent | get | remember | addline | remline | forget | stats | layer | layer_set | layer_add | layer_clear).'
    );
  } catch (e) {
    return 'Виртуальная память не ответила: ' + String((e as Error)?.message || e);
  }
}

/* ---------------- API для вкладки vMemory ---------------- */

export interface VmItemView {
  id: string;
  scope: VmScope;
  scopeLabel: string;
  title: string;
  where: string;
  role?: string;
  at: number;
  snippet: string;
  text: string;
  tags?: string[];
  /** Запись правится построчно (факт, задача, шаг, заметка, дело planner). */
  editKind?: EditKind;
  /** Редактируемый текст записи. */
  editText?: string;
  /** Постоянная шапка записи (шаг: метка, инструмент, аргументы). */
  head?: string;
}

function viewOf(d: VmDoc, qTokens: string[]): VmItemView {
  return {
    id: d.id,
    scope: d.scope,
    scopeLabel: SCOPE_LABEL[d.scope],
    title: d.title,
    where: d.where,
    ...(d.role ? { role: d.role } : {}),
    at: d.at,
    snippet: snippet(d.text, qTokens, 220),
    text: d.text,
    ...(tagList(d.tags).length ? { tags: tagList(d.tags) } : {}),
    ...(d.editKind ? { editKind: d.editKind, editText: d.editText ?? d.text, ...(d.head ? { head: d.head } : {}) } : {})
  };
}

/** Что есть в памяти по областям. */
export async function vmCounts(): Promise<Record<VmScope, number>> {
  const docs = await collectDocs();
  const counts = {} as Record<VmScope, number>;
  for (const s of SCOPES) counts[s] = 0;
  for (const d of docs) counts[d.scope] = (counts[d.scope] || 0) + 1;
  return counts;
}

/** Поиск/список записей памяти для экрана. */
export async function vmBrowse(
  opts: { query?: string; scope?: string; since?: string; limit?: number } = {}
): Promise<{ total: number; items: VmItemView[] }> {
  const scope = parseScope(opts.scope);
  const limit = clamp(Number(opts.limit) || 60, 1, 300);
  const query = String(opts.query ?? '').trim();
  const since = parseSince(opts.since);
  const docs = await collectDocs(scope);
  const fresh = since ? docs.filter((d) => !d.at || d.at >= since) : docs.slice();
  if (query) {
    const qTokens = tokens(query);
    if (qTokens.length) {
      const ranked = rankDocs(qTokens, query, fresh);
      return { total: ranked.hits.length, items: ranked.hits.slice(0, limit).map((h) => viewOf(h.doc, ranked.qTokens)) };
    }
  }
  const list = fresh.sort((a, b) => (b.at || 0) - (a.at || 0));
  const qTokens = query ? tokens(query) : [];
  return { total: list.length, items: list.slice(0, limit).map((d) => viewOf(d, qTokens)) };
}

/** Запись целиком по id (для раскрытия карточки). */
export async function vmItem(id: string): Promise<VmItemView | null> {
  const docs = await collectDocs();
  const d = docs.find((x) => x.id === id);
  return d ? viewOf(d, []) : null;
}

/** Сохранить свою запись из интерфейса (remember). */
export function vmRemember(input: Record<string, unknown>): { ok: boolean; id: string; message: string } {
  const before = new Set(loadFacts().map((f) => f.id));
  const message = rememberFact(input);
  const ok = !/^Напиши text|^Слишком коротко/.test(message);
  let id = '';
  if (ok) {
    const after = loadFacts();
    const fresh = after.find((f) => !before.has(f.id));
    if (fresh) id = fresh.id;
    else {
      const text = String(input.text ?? input.note ?? input.content ?? input.details ?? '');
      const hit = after.filter((f) => similarText(f.text, text) >= 0.8).sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))[0];
      if (hit) id = hit.id;
    }
  }
  return { ok, id, message };
}

/** Удалить запись из интерфейса (forget): факт, задачу, шаг, заметку или дело planner. */
export async function vmForget(id: string): Promise<{ ok: boolean; message: string }> {
  const message = await forgetRecord({ id });
  return { ok: /^Удалил/.test(message), message };
}

/** Добавить строку в запись из интерфейса (addline). */
export async function vmAddLine(id: string, line: string): Promise<{ ok: boolean; message: string }> {
  const message = await addRecordLine({ id, line });
  return { ok: /^Добавил строку/.test(message), message };
}

/** Удалить строку из записи (remline): по номеру (с 1) или по тексту. */
export async function vmRemoveLine(
  id: string,
  target: string | number
): Promise<{ ok: boolean; message: string }> {
  const message = await removeRecordLine(typeof target === 'number' ? { id, lineNo: target } : { id, line: target });
  return { ok: /^Удалил/.test(message), message };
}

/** Очистить журнал шагов целиком; возвращает, сколько записей удалено. */
export function vmClearSteps(): number {
  const n = loadSteps().length;
  try {
    localStorage.removeItem(LS_STEPS);
  } catch {
    /* хранилище недоступно */
  }
  return n;
}
