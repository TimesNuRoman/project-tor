import type { BatchOp } from './batch';
import type { GenerateStep } from './generator';

/**
 * Плагины — расширения, которые агент пишет сам.
 *
 * Плагин не исполняет произвольный код: это набор операций доски плюс
 * подсказка «что доделать после скелета». Поэтому плагин безопасен,
 * воспроизводим и переносится между устройствами.
 *
 * Иконка — либо эмодзи, либо картинка (data URL или ссылка): агент может
 * сгенерировать её и положить в библиотеку.
 */

export interface PluginIcon {
  kind: 'emoji' | 'image';
  /** Эмодзи-символ или адрес картинки (data:image/... или https://...). */
  value: string;
}

/** Тип поля настройки плагина. */
export type PluginParamType = 'text' | 'range' | 'select' | 'toggle' | 'color';

export interface PluginParamOption {
  value: string;
  label: string;
}

/**
 * Настройка плагина: поле, которое пользователь (или агент через plugin use)
 * задаёт перед применением. В ops на него ссылаются как {{id}}.
 */
export interface PluginParam {
  /** Ключ: используется в ops как {{id}} и в значениях пресетов. */
  id: string;
  label: string;
  type: PluginParamType;
  /** Значение по умолчанию: строка, число или флаг. */
  default: string | number | boolean;
  /** Подсказка под полем. */
  hint?: string;
  /** Для text/color: подсказка в пустом поле. */
  placeholder?: string;
  /** Для text: максимальная длина значения (400 по умолчанию, до 4000). */
  maxLength?: number;
  /** Для range: границы и шаг. */
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Для select: варианты (value — то, что подставляется в {{id}}). */
  options?: PluginParamOption[];
  /** Показывать/активировать поле, только когда другой параметр входит в список. */
  dependsOn?: { id: string; in: string[] };
}

/** Пресет плагина: именованный набор значений настроек. */
export interface PluginPreset {
  id: string;
  label: string;
  hint?: string;
  values: Record<string, string | number | boolean>;
}

/** Значения настроек плагина. */
export type PluginValues = Record<string, string | number | boolean>;

export interface Plugin {
  id: string;
  /** Название плагина. */
  name: string;
  /** Короткое описание: что делает. */
  description: string;
  /** Когда применять — по этому тексту модель выбирает плагин. */
  when: string;
  icon: PluginIcon;
  /** Операции доски: готовый скелет. */
  ops: BatchOp[];
  /** Что доделать модели после скелета. */
  finish: string;
  tags: string[];
  /** Кто написал: встроенный, агент или пользователь. */
  author: 'builtin' | 'agent' | 'user';
  /** Для форка: id плагина-прототипа, с которого снята копия. */
  forkOf?: string;
  /** Версия прототипа на момент форка. */
  forkVersion?: number;
  /** Версия: плагин можно дорабатывать, история не теряется. */
  version: number;
  /** Заметка о последнем изменении. */
  changelog: string[];
  /** Настройки плагина: поля, подставляемые в ops как {{id}}. */
  params?: PluginParam[];
  /** Готовые наборы настроек (пресеты). */
  presets?: PluginPreset[];
  /** Короткая подсказка в окне инструмента (например, о размещении результата). */
  sheetHint?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Шаг плагина с фотографией: попиксельная правка картинки на доске.
 *
 * Обычные операции доски живут в ops как есть, а фото-шаги помечены
 * op: 'photo'. Их выполняет приложение (canvas), ядро только хранит.
 */
export interface PhotoStep {
  op: 'photo';
  /** Действие фото-инструмента: remove_bg | heal | clone | adjust | upscale | style | mask. */
  action: string;
  /** id узла-картинки. Если не задан — берётся картинка на доске (последняя по умолчанию). */
  id?: string;
  /** Кого обрабатывать без id: first | last | all | selected | auto. */
  target?: 'first' | 'last' | 'all' | 'selected' | 'auto';
  [key: string]: unknown;
}

export interface PluginFilters {
  tag?: string;
  query?: string;
  author?: string;
  limit?: number;
}

let seq = 0;

export function pluginId(): string {
  seq += 1;
  return 'plug_' + Date.now().toString(36).slice(-4) + seq.toString(36);
}

/** Иконка по умолчанию — по первому символу названия. */
export function defaultIcon(name: string): PluginIcon {
  const ch = [...name.trim()][0] ?? '*';
  return { kind: 'emoji', value: ch.toUpperCase() };
}

/** Похоже ли значение на картинку. */
export function isImageIcon(value: string): boolean {
  return /^(data:image\/|https?:\/\/)/i.test(value.trim());
}

/** Нормализация иконки: пустая строка — иконка по названию. */
export function normalizeIcon(icon: unknown, name: string): PluginIcon {
  if (typeof icon !== 'string' || !icon.trim()) return defaultIcon(name);
  const value = icon.trim();
  if (isImageIcon(value)) return { kind: 'image', value };
  return { kind: 'emoji', value: value.slice(0, 4) };
}

export interface PluginInput {
  id?: string;
  name: string;
  description?: string;
  when?: string;
  icon?: unknown;
  ops?: BatchOp[];
  finish?: string;
  tags?: string[];
  author?: 'builtin' | 'agent' | 'user';
  version?: number;
  changelog?: string[];
  params?: PluginParam[];
  presets?: PluginPreset[];
  sheetHint?: string;
}

const PARAM_TYPES: PluginParamType[] = ['text', 'range', 'select', 'toggle', 'color'];

function slugParam(v: unknown, i: number): string {
  const s = String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return s || 'p' + i;
}

function shortVal(v: unknown, fallback: string | number | boolean): string | number | boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : (fallback as number);
  if (typeof v === 'string') return v.slice(0, 400);
  return fallback;
}

/** Нормализация настроек: уникальные id, известные типы, корректные дефолты. */
export function sanitizeParams(raw: unknown): PluginParam[] {
  if (!Array.isArray(raw)) return [];
  const out: PluginParam[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && out.length < 24; i++) {
    const r = raw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') continue;
    let id = slugParam(r.id, i);
    if (seen.has(id)) id = id + '_' + (out.length + 1);
    seen.add(id);
    const type = PARAM_TYPES.includes(r.type as PluginParamType) ? (r.type as PluginParamType) : 'text';
    const p: PluginParam = {
      id,
      label: String(r.label ?? id).trim().slice(0, 80) || id,
      type,
      default: type === 'toggle' ? r.default === true || r.default === 'true' : shortVal(r.default, type === 'range' ? 0 : '')
    };
    if (typeof r.hint === 'string' && r.hint.trim()) p.hint = r.hint.trim().slice(0, 200);
    if (r.dependsOn && typeof r.dependsOn === 'object') {
      const dep = r.dependsOn as { id?: unknown; in?: unknown };
      const depId = slugParam(dep.id, 0);
      const depIn = Array.isArray(dep.in) ? dep.in.map((x) => String(x)).filter(Boolean).slice(0, 24) : [];
      if (depIn.length) p.dependsOn = { id: depId, in: depIn };
    }
    if (typeof r.placeholder === 'string' && r.placeholder) p.placeholder = r.placeholder.slice(0, 80);
    if (type === 'text' && typeof r.maxLength === 'number' && Number.isFinite(r.maxLength)) {
      p.maxLength = Math.min(4000, Math.max(200, Math.round(r.maxLength)));
    }
    if (typeof r.unit === 'string' && r.unit) p.unit = r.unit.slice(0, 16);
    if (type === 'range') {
      const min = typeof r.min === 'number' && Number.isFinite(r.min) ? r.min : undefined;
      const max = typeof r.max === 'number' && Number.isFinite(r.max) ? r.max : undefined;
      const step = typeof r.step === 'number' && Number.isFinite(r.step) && r.step > 0 ? r.step : undefined;
      if (min !== undefined) p.min = min;
      if (max !== undefined) p.max = max;
      if (min !== undefined && max !== undefined && max < min) {
        p.min = max;
        p.max = min;
      }
      if (step !== undefined) p.step = step;
      const lo = p.min ?? -Infinity;
      const hi = p.max ?? Infinity;
      let d = typeof p.default === 'number' ? p.default : Number.parseFloat(String(p.default));
      if (!Number.isFinite(d)) d = lo !== -Infinity ? lo : hi !== Infinity ? hi : 0;
      p.default = Math.min(hi, Math.max(lo, d));
    }
    if (type === 'toggle') p.default = p.default === true;
    if (type === 'select') {
      const opts: PluginParamOption[] = [];
      if (Array.isArray(r.options)) {
        for (const o of r.options) {
          if (o && typeof o === 'object') {
            const ov = (o as Record<string, unknown>).value;
            if (ov === undefined || ov === null || ov === '') continue;
            opts.push({
              value: String(ov),
              label: String((o as Record<string, unknown>).label ?? ov).slice(0, 80)
            });
          } else if (o !== undefined && o !== null && o !== '') {
            opts.push({ value: String(o), label: String(o).slice(0, 80) });
          }
          if (opts.length >= 24) break;
        }
      }
      if (opts.length) p.options = opts;
      const dv = String(p.default);
      if (p.options && !p.options.some((o) => o.value === dv)) p.default = p.options[0].value;
    }
    if (type === 'text' || type === 'color') {
      p.default = String(p.default ?? '').slice(0, type === 'text' ? (p.maxLength ?? 400) : 400);
    }
    out.push(p);
  }
  return out;
}

/** Нормализация пресетов: значения только по известным настройкам. */
export function sanitizePresets(raw: unknown, params: PluginParam[]): PluginPreset[] {
  if (!Array.isArray(raw) || !params.length) return [];
  const byId = new Map(params.map((p) => [p.id, p]));
  const out: PluginPreset[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && out.length < 12; i++) {
    const r = raw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') continue;
    let id = slugParam(r.id, i);
    if (seen.has(id)) id = id + '_' + (out.length + 1);
    seen.add(id);
    const values: PluginValues = {};
    const src = r.values && typeof r.values === 'object' ? (r.values as Record<string, unknown>) : {};
    for (const [k, v] of Object.entries(src)) {
      const p = byId.get(k);
      if (!p) continue;
      if (p.type === 'toggle') values[k] = v === true || v === 'true';
      else if (p.type === 'range') {
        const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
        if (Number.isFinite(n)) values[k] = Math.min(p.max ?? n, Math.max(p.min ?? n, n));
      } else values[k] = String(v);
    }
    const pr: PluginPreset = {
      id,
      label: String(r.label ?? id).trim().slice(0, 80) || id,
      values
    };
    if (typeof r.hint === 'string' && r.hint.trim()) pr.hint = r.hint.trim().slice(0, 200);
    out.push(pr);
  }
  return out;
}

/** Значения настроек по умолчанию (только для параметризованных плагинов). */
export function pluginDefaults(p: Plugin): PluginValues {
  const out: PluginValues = {};
  for (const param of p.params ?? []) out[param.id] = param.default;
  return out;
}

/** Значения настроек: дефолты плагина, поверх — переданные и проверенные. */
export function pluginValues(p: Plugin, overrides?: PluginValues): PluginValues {
  const out = pluginDefaults(p);
  if (!overrides) return out;
  for (const param of p.params ?? []) {
    if (!(param.id in overrides)) continue;
    const v = overrides[param.id];
    if (param.type === 'toggle') out[param.id] = v === true || v === 'true';
    else if (param.type === 'range') {
      const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
      if (Number.isFinite(n)) out[param.id] = Math.min(param.max ?? n, Math.max(param.min ?? n, n));
    } else if (param.type === 'select') {
      const s = String(v);
      if (!param.options || param.options.some((o) => o.value === s)) out[param.id] = s;
    } else out[param.id] = String(v).slice(0, param.type === 'text' ? (param.maxLength ?? 400) : 400);
  }
  return out;
}

const WHOLE_PLACEHOLDER = /^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/;
const ANY_PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

function substitute(value: unknown, values: PluginValues): unknown {
  if (typeof value === 'string') {
    const whole = value.match(WHOLE_PLACEHOLDER);
    if (whole && whole[1] in values) return values[whole[1]];
    if (!value.includes('{{')) return value;
    return value.replace(ANY_PLACEHOLDER, (m, k: string) => (k in values ? String(values[k]) : m));
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, values));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = substitute(v, values);
    return out;
  }
  return value;
}

/**
 * Подставляет значения настроек в операции плагина: строка «{{id}}» заменяется
 * значением (число/флаг сохраняют тип), внутри строки — подстрокой.
 * Плагин без params возвращается как есть (копией).
 */
export function resolvePluginOps(p: Plugin, overrides?: PluginValues): BatchOp[] {
  if (!p.params || !p.params.length) return (p.ops ?? []).map((o) => ({ ...o }));
  const values = pluginValues(p, overrides);
  return (p.ops ?? []).map((o) => substitute(o, values) as BatchOp);
}

/**
 * Форк плагина: своя копия для доработки (новый id, автор agent, версия 1).
 * Прототип не меняется; patch переопределяет любые поля копии.
 */
export function forkPlugin(base: Plugin, patch: Partial<PluginInput> = {}): Plugin {
  const now = Date.now();
  const rawName = typeof patch.name === 'string' ? patch.name.trim() : '';
  const name = (rawName || base.name + ' — своя').slice(0, 90);
  const params = patch.params !== undefined ? sanitizeParams(patch.params) : sanitizeParams(base.params);
  const presets =
    patch.presets !== undefined ? sanitizePresets(patch.presets, params) : sanitizePresets(base.presets, params);
  const srcOps = patch.ops !== undefined ? patch.ops : base.ops;
  const ops = (srcOps ?? []).slice(0, 200).map((o) => JSON.parse(JSON.stringify(o)) as BatchOp);
  const srcTags = patch.tags !== undefined ? patch.tags : base.tags;
  const tags = [...new Set((srcTags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  const hint = patch.sheetHint ?? base.sheetHint;
  return {
    id: patch.id ?? pluginId(),
    name,
    description: (patch.description ?? base.description ?? '').trim().slice(0, 300),
    when: (patch.when ?? base.when ?? '').trim().slice(0, 300),
    icon: patch.icon !== undefined ? normalizeIcon(patch.icon, name) : { ...base.icon },
    ops,
    finish: (patch.finish ?? base.finish ?? '').trim().slice(0, 600),
    tags,
    author: 'agent',
    version: 1,
    changelog: [now + ' — форк встроенного «' + base.name + '» (v' + (base.version ?? 1) + ')'],
    ...(params.length ? { params } : {}),
    ...(presets.length ? { presets } : {}),
    ...(hint ? { sheetHint: String(hint).trim().slice(0, 240) } : {}),
    forkOf: base.id,
    forkVersion: base.version ?? 1,
    createdAt: now,
    updatedAt: now
  };
}

/** Форки указанного плагина: копии, снятые с него для доработки. */
export function pluginForks(plugins: Plugin[], id: string): Plugin[] {
  return plugins.filter((p) => p.forkOf === id);
}

/** Создаёт или обновляет плагин. */
export function upsertPlugin(
  plugins: Plugin[],
  input: PluginInput
): { plugins: Plugin[]; plugin: Plugin; created: boolean } {
  const now = Date.now();
  const existing = input.id ? plugins.find((p) => p.id === input.id) : undefined;
  const name = (input.name ?? existing?.name ?? 'Плагин').trim().slice(0, 90);
  const ops = (input.ops ?? existing?.ops ?? []).slice(0, 200);
  const params = input.params !== undefined ? sanitizeParams(input.params) : (existing?.params ?? []);
  const presets =
    input.presets !== undefined ? sanitizePresets(input.presets, params) : sanitizePresets(existing?.presets, params);
  const changelog = [...(existing?.changelog ?? [])];
  const note =
    input.ops && existing
      ? 'Операции обновлены'
      : existing
        ? 'Плагин доработан'
        : 'Плагин создан';
  changelog.unshift(now + ' — ' + note);
  const plugin: Plugin = {
    id: existing?.id ?? input.id ?? pluginId(),
    name,
    description: (input.description ?? existing?.description ?? '').trim().slice(0, 300),
    when: (input.when ?? existing?.when ?? '').trim().slice(0, 300),
    icon: input.icon !== undefined ? normalizeIcon(input.icon, name) : (existing?.icon ?? defaultIcon(name)),
    ops,
    finish: (input.finish ?? existing?.finish ?? '').trim().slice(0, 600),
    tags: [...new Set((input.tags ?? existing?.tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10),
    author: input.author ?? existing?.author ?? 'agent',
    version: existing ? (existing.version ?? 1) + 1 : 1,
    changelog: changelog.slice(0, 20),
    ...(params.length ? { params } : {}),
    ...(presets.length ? { presets } : {}),
    ...((input.sheetHint ?? existing?.sheetHint) ? { sheetHint: String(input.sheetHint ?? existing?.sheetHint).trim().slice(0, 240) } : {}),
    ...(existing?.forkOf ? { forkOf: existing.forkOf, forkVersion: existing.forkVersion } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  const list = existing ? plugins.map((p) => (p.id === plugin.id ? plugin : p)) : [...plugins, plugin];
  return { plugins: list, plugin, created: !existing };
}

/** Фильтр плагинов. */
export function filterPlugins(plugins: Plugin[], f: PluginFilters = {}): Plugin[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const out = plugins.filter((p) => {
    if (f.tag && !p.tags.includes(f.tag.toLowerCase())) return false;
    if (f.author && p.author !== f.author) return false;
    if (q) {
      const hay = (p.name + ' ' + p.description + ' ' + p.when + ' ' + p.tags.join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return out.slice(0, Math.max(1, Math.min(100, f.limit ?? 30)));
}

/**
 * Слияние состояния хранилища: если плагины не переданы — берём из прошлого.
 *
 * Записи знаний (подходы, память) живут рядом с плагинами в одном хранилище.
 * Если такая запись не передаёт plugins, а прежнее состояние их содержит —
 * плагины сохраняются, иначе библиотека молча затиралась бы целиком.
 */
export function mergePluginState<T extends object>(
  prev: (T & { plugins?: Plugin[] }) | null | undefined,
  next: T
): T & { plugins: Plugin[] } {
  const plugins = (next as { plugins?: Plugin[] }).plugins ?? prev?.plugins ?? [];
  return { ...next, plugins };
}

/** Фото-шаги внутри скелета плагина. */
export function photoSteps(ops: BatchOp[]): PhotoStep[] {
  return ops.filter((o): o is PhotoStep => !!o && o.op === 'photo');
}

/** Делит скелет плагина на операции доски, фото-шаги и шаги-генераторы. */
export function splitPluginOps(ops: BatchOp[]): {
  board: BatchOp[];
  photo: PhotoStep[];
  generate: GenerateStep[];
} {
  const board: BatchOp[] = [];
  const photo: PhotoStep[] = [];
  const generate: GenerateStep[] = [];
  for (const op of ops) {
    if (op && op.op === 'photo') photo.push(op as unknown as PhotoStep);
    else if (op && op.op === 'generate') generate.push(op as unknown as GenerateStep);
    else board.push(op);
  }
  return { board, photo, generate };
}

/** Короткая строка о плагине. */
export function pluginBrief(p: Plugin): string {
  return (
    p.id +
    ' | ' +
    p.name +
    ' | ' +
    p.when +
    ' | операций: ' +
    p.ops.length +
    ' | фото-шагов: ' +
    photoSteps(p.ops).length +
    ' | версия ' +
    p.version +
    (p.author !== 'builtin' ? ' | написал: ' + p.author : '') +
    (p.forkOf ? ' | форк ' + p.forkOf : '')
  );
}

/** Полное описание плагина. */
export function pluginFull(p: Plugin): string {
  const lines: string[] = [];
  lines.push('Плагин: ' + p.name + ' (' + p.id + ')');
  if (p.description) lines.push('Что делает: ' + p.description);
  lines.push('Когда применять: ' + (p.when || '—'));
  lines.push('Иконка: ' + p.icon.value);
  lines.push('Операций в скелете: ' + p.ops.length);
  const photos = photoSteps(p.ops);
  lines.push('Фото-шагов в скелете: ' + photos.length);
  if (photos.length) {
    lines.push('Фото-шаги: ' + photos.map((s) => s.action + (s.target ? ' (' + s.target + ')' : '')).join(', '));
  }
  if (p.params?.length) {
    lines.push(
      'Настройки (plugin use key=значение): ' +
        p.params
          .map((pr) => {
            const opts = pr.type === 'select' && pr.options ? ' [' + pr.options.map((o) => o.value).join('|') + ']' : '';
            return pr.id + ' (' + pr.type + opts + ', по умолчанию ' + String(pr.default) + ')';
          })
          .join(', ')
    );
  }
  if (p.presets?.length) {
    lines.push('Пресеты: ' + p.presets.map((pr) => pr.id + ' — ' + pr.label).join(' | '));
  }
  if (p.finish) lines.push('Доделать после скелета: ' + p.finish);
  if (p.tags.length) lines.push('Теги: ' + p.tags.join(', '));
  if (p.forkOf) {
    lines.push('Форк встроенного: ' + p.forkOf + ' (версия прототипа ' + (p.forkVersion ?? 1) + ')');
  }
  lines.push('Версия: ' + p.version + ', автор: ' + p.author);
  if (p.changelog.length) lines.push('История: ' + p.changelog.slice(0, 5).join(' | '));
  return lines.join('\n');
}

/** Плагины, написанные агентом или пользователем, — их можно дорабатывать. */
export function isEditable(p: Plugin): boolean {
  return p.author !== 'builtin';
}

/** Все теги плагинов — для фильтров. */
export function pluginTags(plugins: Plugin[]): string[] {
  const set = new Set<string>();
  for (const p of plugins) p.tags.forEach((t) => set.add(t));
  return [...set].sort();
}
