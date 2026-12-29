/**
 * Пайплайны для агента: именованные цепочки вызовов инструментов,
 * которые выполняются за один заход — без лишних обращений к модели.
 *
 * Пайплайн — это «быстрый путь» под типовую задачу: шаги {tool, args}
 * с подстановками {{param}}, {{canvas.w}}, {{last.ops}}, {{last.id}}.
 * Ядро не знает про хранилище: здесь чистые функции и встроенные примеры,
 * свои пайплайны собирает приложение (как свои скиллы и плагины).
 */
import { skillSlug } from './skills';

export interface PipelineStep {
  /** Имя инструмента (read_canvas, add_rect, apply_ops, skill, plugin…). */
  tool: string;
  /** Аргументы шага; в строках работают подстановки {{param}} и {{last.*}}. */
  args?: Record<string, unknown>;
  /** Короткая подпись шага для человека. */
  note?: string;
  /** true — ошибка шага не останавливает пайплайн. */
  optional?: boolean;
}

export interface PipelineParam {
  name: string;
  label?: string;
  /** Значение по умолчанию (если не передано при запуске). */
  default?: string | number | boolean;
  required?: boolean;
  hint?: string;
}

export interface Pipeline {
  id: string;
  title: string;
  /** Когда применять — модель выбирает по смыслу задачи. */
  when: string;
  description?: string;
  steps: PipelineStep[];
  params?: PipelineParam[];
  tags?: string[];
  /** Кто добавил: встроенный (по умолчанию), агент или пользователь. */
  author?: 'builtin' | 'agent' | 'user';
  version?: number;
  forkOf?: string;
  createdAt?: number;
  updatedAt?: number;
}

/** Поля, которые передают при сохранении или форке пайплайна. */
export interface PipelineInput {
  id?: string;
  title?: string;
  /** Синоним title — как в plugin/skill save. */
  name?: string;
  when?: string;
  description?: string;
  /** Шаги: JSON-массив или строка с ним. */
  steps?: unknown;
  /** Параметры: JSON-массив или строка «имя=по умолчанию, …». */
  params?: unknown;
  tags?: unknown;
  author?: 'builtin' | 'agent' | 'user';
}

const STEP_LIMIT = 40;
const PARAM_LIMIT = 12;

/** Встроенные пайплайны: примеры «быстрого пути» под типовые задачи. */
export const PIPELINES: Pipeline[] = [
  {
    id: 'pipe_audit',
    title: 'Аудит макета',
    when: 'проверить готовый макет перед сдачей: структура, выходы за лист, наложения, текст',
    description: 'Три проверки одним вызовом: дерево доски, замечания вёрстки, карта элементов.',
    steps: [
      { tool: 'read_canvas', args: {}, note: 'структура и id' },
      { tool: 'inspect_layout', args: {}, note: 'замечания вёрстки' },
      { tool: 'render_preview', args: { mode: 'map' }, note: 'карта элементов' }
    ],
    tags: ['аудит', 'проверка', 'быстро']
  },
  {
    id: 'pipe_landing',
    title: 'Каркас лендинга за один вызов',
    when: 'нужен готовый каркас лендинга 1440×900 быстро: взять скилл landing и применить его операции',
    description: 'Берёт встроенный скилл лендинга, применяет операции и сразу проверяет макет.',
    steps: [
      { tool: 'skill', args: { action: 'use', id: 'landing' }, note: 'план и операции' },
      { tool: 'apply_ops', args: { ops: '{{last.ops}}' }, note: 'собрать каркас' },
      { tool: 'inspect_layout', args: {}, note: 'проверить' }
    ],
    tags: ['лендинг', 'скилл', 'быстро']
  },
  {
    id: 'pipe_social_post',
    title: 'Пост в соцсети за один вызов',
    when: 'нужен квадратный пост 1080×1080 из встроенного скилла social_post и проверка макета',
    description: 'Берёт скилл поста, применяет операции и проверяет макет.',
    steps: [
      { tool: 'skill', args: { action: 'use', id: 'social_post' }, note: 'план и операции' },
      { tool: 'apply_ops', args: { ops: '{{last.ops}}' }, note: 'собрать пост' },
      { tool: 'inspect_layout', args: {}, note: 'проверить' }
    ],
    tags: ['пост', 'соцсети', 'быстро']
  }
];

export function isBuiltinPipeline(p: Pipeline): boolean {
  return (p.author ?? 'builtin') === 'builtin';
}

export function isEditablePipeline(p: Pipeline): boolean {
  return !isBuiltinPipeline(p);
}

function cloneJson<T>(value: T): T | null {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return null;
  }
}

function normalizeTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;]/g) : [];
  return [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
}

function cleanStep(raw: unknown): PipelineStep | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const tool = typeof o.tool === 'string' ? o.tool.trim().slice(0, 40) : '';
  if (!tool) return null;
  const step: PipelineStep = { tool };
  if (o.args && typeof o.args === 'object' && !Array.isArray(o.args)) {
    const args = cloneJson(o.args as Record<string, unknown>);
    if (args) step.args = args;
  }
  if (typeof o.note === 'string' && o.note.trim()) step.note = o.note.trim().slice(0, 120);
  if (o.optional === true || o.optional === 'true') step.optional = true;
  return step;
}

/** Чистит шаги пайплайна: только объекты с непустым tool; вход не мутируется. */
export function sanitizePipelineSteps(raw: unknown): PipelineStep[] {
  let src: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    try {
      src = JSON.parse(text) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(src)) return [];
  const out: PipelineStep[] = [];
  for (const item of src) {
    const step = cleanStep(item);
    if (step) out.push(step);
    if (out.length >= STEP_LIMIT) break;
  }
  return out;
}

/** Разбирает шаги из JSON-строки или массива; null — не массив / битый JSON. */
export function parsePipelineSteps(raw: unknown): PipelineStep[] | null {
  if (raw === undefined || raw === null) return [];
  let src: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    try {
      src = JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(src)) return null;
  return sanitizePipelineSteps(src);
}

function cleanParamName(raw: string): string {
  const name = raw.trim().replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_.-]+$/gu, '');
  return name.slice(0, 40);
}

/** Чистит параметры пайплайна: массив объектов или строка «имя=умолчание, …». */
export function sanitizePipelineParams(raw: unknown): PipelineParam[] {
  let src: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        src = JSON.parse(text) as unknown;
      } catch {
        src = text.split(/[,;]/g);
      }
    } else {
      src = text.split(/[,;]/g);
    }
  }
  if (src && typeof src === 'object' && !Array.isArray(src)) {
    // объект {имя: умолчание} тоже понимаем
    src = Object.entries(src as Record<string, unknown>).map(([name, def]) => ({ name, default: def }));
  }
  const items = Array.isArray(src) ? src : [];
  const out: PipelineParam[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    let name = '';
    let def: string | number | boolean | undefined;
    let label: string | undefined;
    let hint: string | undefined;
    let required = false;
    if (typeof item === 'string') {
      const eq = item.indexOf('=');
      name = cleanParamName(eq >= 0 ? item.slice(0, eq) : item);
      if (eq >= 0) def = item.slice(eq + 1).trim();
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>;
      name = cleanParamName(String(o.name ?? ''));
      if (typeof o.default === 'string' || typeof o.default === 'number' || typeof o.default === 'boolean') def = o.default;
      if (typeof o.label === 'string' && o.label.trim()) label = o.label.trim().slice(0, 60);
      if (typeof o.hint === 'string' && o.hint.trim()) hint = o.hint.trim().slice(0, 120);
      required = o.required === true || o.required === 'true';
    }
    if (!name || /^\d+$/.test(name) || seen.has(name)) continue;
    seen.add(name);
    const param: PipelineParam = { name };
    if (label) param.label = label;
    if (def !== undefined && def !== '') param.default = def;
    if (required) param.required = true;
    if (hint) param.hint = hint;
    out.push(param);
    if (out.length >= PARAM_LIMIT) break;
  }
  return out;
}

/** Разбирает параметры: JSON-массив/строка «a=1, b»; null — битый JSON-массив. */
export function parsePipelineParams(raw: unknown): PipelineParam[] | null {
  if (raw === undefined || raw === null) return [];
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    if (text.startsWith('[') || text.startsWith('{')) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        return null;
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        // объект {имя: умолчание} тоже понимаем
        return sanitizePipelineParams(
          Object.entries(parsed as Record<string, unknown>).map(([name, def]) => ({ name, default: def }))
        );
      }
      if (!Array.isArray(parsed)) return null;
      return sanitizePipelineParams(parsed);
    }
    return sanitizePipelineParams(text);
  }
  if (Array.isArray(raw)) return sanitizePipelineParams(raw);
  if (raw && typeof raw === 'object') {
    return sanitizePipelineParams(
      Object.entries(raw as Record<string, unknown>).map(([name, def]) => ({ name, default: def }))
    );
  }
  return null;
}

/** id пайплайна из названия (транслит, при совпадении — _2, _3…). */
export function pipelineSlug(title: string, taken: string[] = []): string {
  return skillSlug(title, taken, 'pipeline');
}

/** Находит пайплайн в списке: по id, названию или «когда». */
export function findPipelineIn(pipelines: Pipeline[], key: string): Pipeline | null {
  const k = (key ?? '').trim().toLowerCase();
  if (!k) return null;
  return (
    pipelines.find((p) => p.id.toLowerCase() === k) ??
    pipelines.find((p) => p.title.toLowerCase().includes(k)) ??
    pipelines.find((p) => (p.when ?? '').toLowerCase().includes(k)) ??
    null
  );
}

/** Создаёт или дорабатывает свой пайплайн (встроенные сюда не передают). */
export function upsertPipeline(
  pipelines: Pipeline[],
  input: PipelineInput,
  now: number = Date.now()
): { pipelines: Pipeline[]; pipeline: Pipeline; created: boolean } {
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const existing = id ? pipelines.find((p) => p.id === id) : undefined;
  const title = String(input.title ?? input.name ?? existing?.title ?? 'Свой пайплайн').trim().slice(0, 90) || 'Свой пайплайн';
  const when = String(input.when ?? existing?.when ?? '').trim().slice(0, 300);
  const description = String(input.description ?? existing?.description ?? '').trim().slice(0, 400);
  const steps = input.steps !== undefined ? sanitizePipelineSteps(input.steps) : sanitizePipelineSteps(existing?.steps ?? []);
  const params = input.params !== undefined ? sanitizePipelineParams(input.params) : sanitizePipelineParams(existing?.params ?? []);
  const tags = input.tags !== undefined ? normalizeTags(input.tags) : [...(existing?.tags ?? [])];
  const pipeline: Pipeline = {
    id: existing?.id ?? (id || pipelineSlug(title, pipelines.map((p) => p.id))),
    title,
    when,
    ...(description ? { description } : {}),
    steps,
    ...(params.length ? { params } : {}),
    tags,
    author: input.author ?? existing?.author ?? 'agent',
    version: existing ? (existing.version ?? 1) + 1 : 1,
    ...(existing?.forkOf ? { forkOf: existing.forkOf } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  const list = existing ? pipelines.map((p) => (p.id === pipeline.id ? pipeline : p)) : [...pipelines, pipeline];
  return { pipelines: list, pipeline, created: !existing };
}

/**
 * Форк пайплайна: своя копия для доработки (новый id, автор agent).
 * Прототип не меняется; patch переопределяет любые поля копии.
 */
export function forkPipeline(
  base: Pipeline,
  patch: Partial<PipelineInput> = {},
  existing: Pipeline[] = [],
  now: number = Date.now()
): Pipeline {
  const rawTitle = String(patch.title ?? patch.name ?? '').trim();
  const title = (rawTitle || base.title + ' — своя').slice(0, 90);
  const taken = new Set([...existing.map((p) => p.id), base.id]);
  let id = (patch.id ?? '').trim();
  if (!id) {
    let n = 2;
    while (taken.has(base.id + '_v' + n)) n += 1;
    id = base.id + '_v' + n;
  }
  const description = String(patch.description ?? base.description ?? '').trim().slice(0, 400);
  const steps = patch.steps !== undefined ? sanitizePipelineSteps(patch.steps) : sanitizePipelineSteps(base.steps);
  const params = patch.params !== undefined ? sanitizePipelineParams(patch.params) : sanitizePipelineParams(base.params ?? []);
  return {
    id,
    title,
    when: String(patch.when ?? base.when ?? '').trim().slice(0, 300),
    ...(description ? { description } : {}),
    steps,
    ...(params.length ? { params } : {}),
    tags: patch.tags !== undefined ? normalizeTags(patch.tags) : [...(base.tags ?? [])],
    author: patch.author ?? 'agent',
    version: 1,
    forkOf: base.id,
    createdAt: now,
    updatedAt: now
  };
}

/** Короткая строка пайплайна для списка. */
export function pipelineBrief(p: Pipeline): string {
  const tags = p.tags?.length ? ' [' + p.tags.join(', ') + ']' : '';
  const params = p.params?.length ? ', параметры: ' + p.params.map((x) => x.name).join(', ') : '';
  return (
    p.id +
    (isEditablePipeline(p) ? ' [свой]' : '') +
    ' — ' +
    p.title +
    ' (' +
    (p.when || 'без описания') +
    '), шагов ' +
    p.steps.length +
    params +
    tags
  );
}

/** Значение по пути «canvas.w» / «last.ops» из словаря переменных. */
export function getVarPath(vars: Record<string, unknown>, path: string): unknown {
  let cur: unknown = vars;
  for (const part of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function varText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

const VAR_RE = /\{\{\s*([\p{L}\p{N}_.-]+)\s*\}\}/gu;
const VAR_WHOLE_RE = /^\{\{\s*([\p{L}\p{N}_.-]+)\s*\}\}$/u;

/**
 * Подставляет переменные в аргументы шага (рекурсивно по строкам/массивам/объектам).
 * Если вся строка — один {{путь}}: число/булево возвращается как есть, массив/объект —
 * JSON-строкой (так ops и params понимают инструменты), строка — строкой.
 */
export function applyPipelineVars(value: unknown, vars: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    const whole = value.match(VAR_WHOLE_RE);
    if (whole) {
      const v = getVarPath(vars, whole[1]);
      if (v === undefined) return value;
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
      return varText(v);
    }
    return value.replace(VAR_RE, (m, name: string) => {
      const v = getVarPath(vars, name);
      return v === undefined ? m : varText(v);
    });
  }
  if (Array.isArray(value)) return value.map((v) => applyPipelineVars(v, vars));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = applyPipelineVars(v, vars);
    return out;
  }
  return value;
}

/** Значения параметров запуска: дефолты → переданные; missing — обязательные без значения. */
export function resolvePipelineParams(
  pipeline: Pipeline,
  rawInput: unknown
): { values: Record<string, unknown>; missing: string[] } {
  const values: Record<string, unknown> = {};
  for (const p of pipeline.params ?? []) {
    if (p.default !== undefined) values[p.name] = p.default;
  }
  let given: Record<string, unknown> = {};
  let src: unknown = rawInput;
  if (typeof rawInput === 'string' && rawInput.trim()) {
    try {
      src = JSON.parse(rawInput) as unknown;
    } catch {
      src = null;
    }
  }
  if (src && typeof src === 'object' && !Array.isArray(src)) given = src as Record<string, unknown>;
  for (const [k, v] of Object.entries(given)) {
    if (v !== undefined && v !== null && v !== '') values[k] = v;
  }
  const missing = (pipeline.params ?? [])
    .filter((p) => p.required && (values[p.name] === undefined || values[p.name] === ''))
    .map((p) => p.name);
  return { values, missing };
}

/** План пайплайна текстом для агента. */
export function pipelinePlan(pipeline: Pipeline): string {
  const lines = [
    'ПАЙПЛАЙН: ' + pipeline.title + ' (' + pipeline.id + ')',
    'Когда: ' + pipeline.when
  ];
  if (pipeline.description) lines.push('Суть: ' + pipeline.description);
  if (pipeline.params?.length) {
    lines.push(
      'Параметры: ' +
        pipeline.params
          .map(
            (p) =>
              p.name +
              (p.required ? ' (обязателен)' : '') +
              (p.default !== undefined ? ' = ' + String(p.default) : '') +
              (p.hint ? ' — ' + p.hint : '')
          )
          .join('; ')
    );
  }
  lines.push('Шаги (' + pipeline.steps.length + '):');
  pipeline.steps.forEach((s, i) => {
    const args = s.args && Object.keys(s.args).length ? ' ' + JSON.stringify(s.args).slice(0, 200) : '';
    lines.push('  ' + (i + 1) + '. ' + s.tool + args + (s.note ? ' — ' + s.note : '') + (s.optional ? ' (необязательный)' : ''));
  });
  return lines.join('\n');
}
