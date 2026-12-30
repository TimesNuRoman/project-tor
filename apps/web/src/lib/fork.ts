/**
 * Ветвление контекста: подзадача уходит в отдельную короткую сессию.
 *
 * Ветка получает системный промпт-роль, те же схемы инструментов и короткий бриф
 * (без копии переписки основного агента), работает в своём малом окне и возвращает
 * только итог — поэтому шаги ветки не раздувают контекст основного агента.
 * Здесь только чистые функции (без браузера и сети), исполнение — в agent.ts.
 */

/** Максимальная вложенность веток: 0 — основной агент, 1 — ветка, 2 — ветка ветки. */
export const FORK_MAX_DEPTH = 2;
/** Сколько шагов по умолчанию живёт ветка. */
export const FORK_MAX_STEPS = 16;
/** Верхняя граница шагов, даже если ветка просит больше. */
export const FORK_MAX_STEPS_CAP = 40;
/** Сколько веток можно открыть за один ответ пользователя. */
export const FORK_MAX_PER_TURN = 6;
/** Общий бюджет токенов веток за один ответ пользователя. */
export const FORK_TURN_BUDGET_TOKENS = 120000;
/** Сколько знаков итога ветки возвращается основному агенту (~1200 токенов). */
export const FORK_RESULT_CHARS = 5000;
/** Окно контекста ветки: своё, независимое от окна основного агента. */
export const FORK_CONTEXT_TOKENS = 80000;
/** Предел шагов research-ветки: сбор фактов (обычно несколько вопросов одной сессией). */
export const FORK_RESEARCH_MAX_STEPS = 8;
/** Окно research-ветки: только бриф, найденные факты и итог. */
export const FORK_RESEARCH_CONTEXT_TOKENS = 40000;
/** Инструменты research-ветки: только поиск и чтение, без правок и компьютера. */
export const FORK_RESEARCH_TOOLS: readonly string[] = ['search', 'web_search', 'read_page', 'weather', 'dev', 'batch'];

export type BranchMode = 'general' | 'research';
/** Настройка ветвления контекста: выкл | линейно | линейно + веер research. */
export type BranchingMode = 'off' | 'linear' | 'fanout' | 'strict';

/** Событие ветки для карточки в чате (старт — с кнопкой «остановить», финиш — с итогом и логом). */
export interface BranchEvent {
  phase: 'start' | 'done';
  id: string;
  label: string;
  goal: string;
  depth: number;
  mode: BranchMode;
  steps?: number;
  tokens?: number;
  ok?: boolean;
  summary?: string;
  log?: string;
  /** Только у старта: прервать именно эту ветку. */
  stop?: () => void;
  /** Ветка остановлена пользователем (финиш). */
  stopped?: boolean;
}

/** Полный лог ветки для карточки: её шаги, итог и патч. */
export function buildBranchLog(input: {
  steps: { tool: string; summary: string }[];
  summary: string;
  patch?: string;
  maxChars?: number;
}): string {
  const lines = (input.steps ?? []).map(
    (s, i) => i + 1 + '. ' + s.tool + ': ' + String(s.summary || '').replace(/\s+/g, ' ').slice(0, 260)
  );
  const tail = String(input.summary ?? '').trim();
  const text = [
    lines.join('\n'),
    tail ? '\nИтог ветки:\n' + tail : '',
    input.patch ? '\n' + input.patch : ''
  ]
    .filter(Boolean)
    .join('\n')
    .trim();
  const max = Math.max(500, Number(input.maxChars) || 6000);
  return text.length > max ? text.slice(0, max) + '\n… (лог сокращён)' : text;
}

export interface BranchSpec {
  /** Задача ветке: что сделать и с какими фактами. */
  goal: string;
  /** Короткое имя ветки для человека и учёта токенов. */
  label: string;
  /** Кем быть в этой ветке (дизайнер, инженер, критик…). */
  role: string;
  /** Что вернуть в итоге. */
  expects: string;
  /** Файлы / папки / листы, с которыми можно работать. */
  scope: string;
  /** research — только чтение и сбор фактов, ничего не менять. */
  mode: BranchMode;
  /** Предел шагов ветки. */
  maxSteps: number;
}

export interface BranchUsage {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface BranchState {
  spentTokens: number;
  calls: number;
  limitTokens: number;
  maxCalls: number;
}

export interface BranchResult {
  ok: boolean;
  label: string;
  summary: string;
  steps: number;
  usage: BranchUsage;
  depth: number;
  elapsedMs: number;
  docChanged?: boolean;
  error?: string;
  /** Режим ветки: research — только факты, к итогу добавляется список источников. */
  mode?: BranchMode;
  /** Изменения файлов ветки (если задан scope): компактный патч для родителя. */
  patch?: BranchPatch;
}

/** Патч изменений файлов ветки. */
export interface BranchPatch {
  /** Текст в стиле unified diff (сокращён до лимита). */
  text: string;
  files: number;
  added: number;
  removed: number;
}

function clean(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

function clampSteps(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return FORK_MAX_STEPS;
  return Math.max(2, Math.min(FORK_MAX_STEPS_CAP, Math.round(n)));
}

/** Приводит вход инструмента branch к понятному виду; метка и задача обязательны для человека. */
export function normalizeBranchSpec(input: Record<string, unknown> | null | undefined): BranchSpec {
  const src = input ?? {};
  const goal = String(src.goal ?? src.task ?? '').trim().slice(0, 8000);
  const rawLabel = clean(src.label ?? src.name, 60);
  const label = rawLabel || labelFromGoal(goal);
  const expects = clean(src.expects ?? src.expect ?? src.result, 400);
  const scope = clean(src.scope ?? src.files, 400);
  const role = clean(src.role, 120);
  const mode: BranchMode = /^(research|research_only|read|чтение|поиск|исследование)$/i.test(String(src.mode ?? ''))
    ? 'research'
    : 'general';
  return { goal, label, role, expects, scope, mode, maxSteps: clampSteps(src.maxSteps) };
}

/** Имя ветки из задачи, если человек/модель не дали короткую метку. */
export function labelFromGoal(goal: string): string {
  const t = String(goal ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[«»"']/g, '')
    .trim();
  if (!t) return 'подзадача';
  const words = t.split(/\s+/).slice(0, 4).join(' ');
  return words.length > 40 ? words.slice(0, 39) + '…' : words;
}

/** Имя агента ветки: по нему токены ветки видны отдельной строкой в статистике ИИ. */
export function branchPersonaName(label: string): string {
  return 'Ветка «' + clean(label, 40) + '»';
}

export interface BranchSystemInput {
  /** Роль агента и правила среды (как у основного агента, без его отчётов). */
  base: string;
  spec: BranchSpec;
  /** Глубина самой ветки: 1 — первая, 2 — вложенная. */
  depth: number;
  /** Факты о среде: лист, инструменты. */
  facts?: string;
  /** Вложенные ветки на этой глубине уже нельзя открывать. */
  noNested?: boolean;
}

/**
 * Системный промпт ветки: роль основного агента + устройство ветки + правила режима.
 * Никакой переписки основного агента здесь нет — только бриф, поэтому окно ветки
 * начинается с малого и растёт лишь от её собственных шагов.
 */
export function buildBranchSystem(input: BranchSystemInput): string {
  const { spec, depth, base } = input;
  const fixed = String(base ?? '').trim();
  const lines = [
    'Ты — ветка контекста (отдельная короткая сессия) агента в редакторе Project Tor.',
    'Ты не видишь переписку основного агента: у тебя есть только бриф из первого сообщения, доска и инструменты.',
    depth >= FORK_MAX_DEPTH
      ? 'Это вложенная ветка последней глубины: свои ветки не открывай, выполни задачу сам.'
      : 'Свои ветки открывай только если внутри задачи есть отдельный крупный кусок, иначе сделай сам.'
  ];
  if (spec.mode === 'research') {
    lines.push(
      'Режим ветки: ТОЛЬКО чтение и поиск. Ничего не меняй на доске, в файлах и на компьютере — собери факты и верни их с источниками (ссылки, пути файлов, имена функций).',
      'Работай коротко: обычно хватает 1–3 запросов на вопрос (web_search, read_page или чтение файла); не повторяй похожие запросы и не перепроверяй факт без причины — как только собрал факты, сразу верни итог. Если в брифе несколько вопросов — обработай их одной сессией и верни общий итог.',
      'Каждый факт пиши строкой: утверждение — источник (URL или путь файла) — уверенность (высокая / средняя / низкая).',
      'Один источник упоминай один раз: повторы URL не дублируй, в конце дай список источников без повторов.',
      'Если факт проверить нельзя или источники противоречат друг другу — так и напиши, не выдумывай и не сглаживай противоречие.'
    );
  } else {
    lines.push('Режим ветки: можно действовать инструментами, но только в рамках задачи брифа.');
  }
  if (spec.scope) lines.push('Работай только с тем, что указано в ограничениях брифа: ' + spec.scope + '.');
  lines.push(
    'Итог ветки — одно короткое сообщение без вызовов инструментов (до ~800 слов): результат, ключевые факты, пути файлов и ссылки, что осталось или не вышло. Основной агент узнает о твоей работе только из этого итога.',
    'Не повторяй задачу дословно и не пересказывай свои шаги — пиши результат.'
  );
  const tail = lines.join('\n');
  const facts = String(input.facts ?? '').trim();
  return (fixed ? fixed + '\n\n' : '') + tail + (facts ? '\n' + facts : '');
}

export interface BranchMessage {
  role: 'user';
  content: string;
}

/** Сообщения ветки: один бриф — задача, ограничения и формат итога. */
export function buildBranchMessages(spec: BranchSpec): BranchMessage[] {
  const parts: string[] = ['Задача ветки «' + spec.label + '»:\n' + spec.goal.trim()];
  if (spec.role) parts.push('Роль: ' + spec.role + '.');
  if (spec.mode === 'research') {
    parts.push('Ничего не меняй — только чтение и поиск фактов.');
    parts.push('Уложись в 1–3 запроса на вопрос и не превышай ' + Math.min(spec.maxSteps, FORK_RESEARCH_MAX_STEPS) + ' шагов.');
  }
  if (spec.scope) parts.push('Ограничения: ' + spec.scope + '.');
  parts.push(
    'Что вернуть в итоге: ' +
      (spec.expects || 'результат, ключевые факты, пути файлов или ссылки, что осталось или не вышло') +
      '.'
  );
  return [{ role: 'user', content: parts.join('\n') }];
}

/** Итог ветки для основного агента: обрезаем до бюджета знаков, чтобы не топить его контекст. */
export function capBranchResult(text: string, limit: number = FORK_RESULT_CHARS): string {
  const t = String(text ?? '').trim();
  if (t.length <= limit) return t;
  const head = Math.max(200, Math.floor(limit * 0.75));
  const tail = Math.max(120, limit - head - 60);
  return t.slice(0, head) + '\n… (итог ветки сокращён: было ' + t.length + ' симв.)\n…' + t.slice(-tail);
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function fmtTokens(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace('.', ',') + ' млн';
  if (v >= 1000) return Math.round(v / 1000) + ' тыс.';
  return String(v);
}

/** Короткая строка-итог о ветке для основного агента и для лента заметок. */
export function branchResultSummary(res: BranchResult): string {
  const head = branchPersonaName(res.label) + ': ';
  if (!res.ok) {
    return head + 'не справилась' + (res.error ? ' — ' + res.error : '') + '. ' + capBranchResult(res.summary, 1200);
  }
  const steps = res.steps + ' ' + plural(res.steps, 'шаг', 'шага', 'шагов');
  const usage = res.usage && res.usage.totalTokens > 0 ? ', ' + fmtTokens(res.usage.totalTokens) + ' ток' : '';
  const doc = res.docChanged ? ', доска обновлена' : '';
  const body = capBranchResult(res.summary);
  const src = res.mode === 'research' ? uniqueSourceList(res.summary) : [];
  const tail = src.length ? '\nИсточники без повторов: ' + src.join(', ') : '';
  const patch = res.patch && res.patch.files > 0
    ? '\nПатч (' + res.patch.files + ' ' + plural(res.patch.files, 'файл', 'файла', 'файлов') + ', +' + res.patch.added + ' −' + res.patch.removed + '):\n' + res.patch.text
    : '';
  return head + steps + usage + doc + '.\nИтог:\n' + (body || '(ветка не написала итог)') + patch + tail;
}

/** Файлы проекта, попадающие в ограничение scope (файлы и папки через запятую/пробел). */
export function scopeFilePaths(scope: string, entries: { path: string; dir: boolean }[], limit = 24): string[] {
  const tokens = String(scope ?? '')
    .split(/[\s,;]+/)
    .map((t) => t.replace(/^\.\/+/, '').replace(/\/+$/, ''))
    .filter((t) => t && !t.includes('..') && !t.startsWith('/'));
  if (!tokens.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.dir) continue;
    const p = String(e.path ?? '').replace(/^\.\/+/, '');
    const hit = tokens.some((t) => p === t || p.startsWith(t + '/'));
    if (hit && !seen.has(p)) {
      seen.add(p);
      out.push(p);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Короткий патч изменений файлов: общий префикс/суффикс и изменённый кусок. */
export function buildBranchPatch(
  changes: { path: string; before: string; after: string }[],
  maxChars = 4000
): BranchPatch {
  let files = 0;
  let added = 0;
  let removed = 0;
  const parts: string[] = [];
  for (const ch of changes) {
    const a = String(ch.before ?? '').replace(/\r\n?/g, '\n').split('\n');
    const b = String(ch.after ?? '').replace(/\r\n?/g, '\n').split('\n');
    if (a.join('\n') === b.join('\n')) continue;
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
    }
    const ctxFrom = Math.max(0, start - 1);
    const ctxToA = Math.min(a.length, endA + 1);
    const ctxToB = Math.min(b.length, endB + 1);
    const lines: string[] = ['--- a/' + ch.path, '+++ b/' + ch.path, '@@ -' + (ctxFrom + 1) + ',' + (ctxToA - ctxFrom) + ' +' + (ctxFrom + 1) + ',' + (ctxToB - ctxFrom) + ' @@'];
    for (let i = ctxFrom; i < start; i++) lines.push(' ' + a[i].slice(0, 200));
    for (let i = start; i < endA; i++) {
      lines.push('-' + a[i].slice(0, 200));
      removed++;
    }
    for (let i = start; i < endB; i++) {
      lines.push('+' + b[i].slice(0, 200));
      added++;
    }
    for (let i = endA; i < ctxToA; i++) lines.push(' ' + a[i].slice(0, 200));
    files++;
    parts.push(lines.join('\n'));
  }
  let text = parts.join('\n');
  if (text.length > maxChars) {
    text = text.slice(0, maxChars) + '\n… (патч сокращён: было ' + text.length + ' знаков — смотри файлы через dev read)';
  }
  return { text, files, added, removed };
}

/** Ссылки и пути из текста ветки без повторов — короткий список источников для родителя. */
export function uniqueSourceList(text: string, limit = 20): string[] {
  const t = String(text ?? '');
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string): void => {
    const url = raw.replace(/[.,;:)\]}»]+$/g, '').trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    if (out.length < limit) out.push(url);
  };
  // Сначала полные ссылки, потом пути файлов (src/a.ts, docs/x.md и т.п.).
  const urls = t.match(/https?:\/\/[^\s<>"'`]+/g) ?? [];
  for (const u of urls) push(u);
  const paths = t.match(/(?:^|[\s(«"'`])((?:[\w.-]+\/)+[\w.-]+\.[A-Za-z0-9]{1,8}|[\w.-]+\.[A-Za-z0-9]{1,8})(?=$|[\s.,;:!?)»"'`])/g) ?? [];
  for (const p of paths) {
    const clean = p.trim().replace(/^[\s(«"'`]+/, '');
    // Имена пакетов и версии вида 1.2.3 не считаем путями-источниками.
    if (/^\d+(\.\d+)+$/.test(clean)) continue;
    push(clean);
  }
  return out;
}

export interface TurnLite {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

function n(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/** Разница накопителей токенов до и после ветки — сколько потратила именно она. */
export function diffBranchUsage(before: TurnLite | null | undefined, after: TurnLite | null | undefined): BranchUsage {
  const b = before ?? null;
  const a = after ?? null;
  const d = (k: keyof TurnLite): number => Math.max(0, n(a?.[k]) - n(b?.[k]));
  const promptTokens = d('promptTokens');
  const completionTokens = d('completionTokens');
  return {
    requests: d('requests'),
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    cacheReadTokens: d('cacheReadTokens'),
    cacheWriteTokens: d('cacheWriteTokens')
  };
}

/** Резерв ветки до её запуска: проверяет лимиты и сразу занимает слот (важно для веера). */
export function reserveBranch(state: BranchState | null | undefined): { ok: boolean; reason: string } {
  const gate = canOpenBranch(state);
  if (gate.ok && state) state.calls += 1;
  return gate;
}

/** Новое состояние бюджета веток на один ответ пользователя. */
export function newBranchState(input?: Partial<BranchState>): BranchState {
  const limit = Number(input?.limitTokens);
  const maxCalls = Number(input?.maxCalls);
  return {
    spentTokens: Math.max(0, Number(input?.spentTokens) || 0),
    calls: Math.max(0, Number(input?.calls) || 0),
    limitTokens: Number.isFinite(limit) && limit > 0 ? Math.round(limit) : FORK_TURN_BUDGET_TOKENS,
    maxCalls: Number.isFinite(maxCalls) && maxCalls > 0 ? Math.round(maxCalls) : FORK_MAX_PER_TURN
  };
}

/** Можно ли открыть ещё одну ветку: не упёрлись ни в число веток, ни в бюджет токенов. */
export function canOpenBranch(state: BranchState | null | undefined): { ok: boolean; reason: string } {
  if (!state) return { ok: true, reason: '' };
  if (state.calls >= state.maxCalls) {
    return { ok: false, reason: 'за этот ответ уже открыто ' + state.maxCalls + ' ' + plural(state.maxCalls, 'ветка', 'ветки', 'веток') + ' — закрой задачу сам' };
  }
  if (state.spentTokens >= state.limitTokens) {
    return {
      ok: false,
      reason: 'бюджет веток на этот ответ исчерпан (' + fmtTokens(state.spentTokens) + ' токенов) — продолжай сам'
    };
  }
  return { ok: true, reason: '' };
}

/** Записать расход токенов ветки в общий бюджет ответа (слот ветки уже занят reserveBranch). */
export function chargeBranch(state: BranchState | null | undefined, res: Pick<BranchResult, 'usage'>): void {
  if (!state) return;
  state.spentTokens += Math.max(0, Math.round(res.usage?.totalTokens ?? 0));
}
