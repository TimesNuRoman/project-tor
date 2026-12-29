/**
 * Мягкое приведение аргументов инструментов агента: модели часто присылают
 * числа строками ("100"), булевы — строками ("false"), а id — списком через
 * запятую. Здесь всё приводится к ожидаемому типу, а мусор — к дефолту.
 */

/** Число из числа или числовой строки («96», «96px», «12.5»); иначе fallback. */
export function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (typeof v === 'string') {
    const s = v
      .trim()
      .replace(/\u00a0/g, '')
      .replace(/,/g, '.')
      .replace(/\s*(px|deg|°)$/i, '');
    if (!s) return fallback;
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

/** Строка из строки, числа или булева значения; объекты и массивы — fallback. */
export function toStr(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return fallback;
}

/** Булево из true/false, 1/0, «true»/«false», «да»/«нет», «вкл»/«выкл». */
export function toBool(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'да', 'on', 'вкл'].includes(s)) return true;
    if (['false', '0', 'no', 'нет', 'off', 'выкл', ''].includes(s)) return false;
  }
  return fallback;
}

/** Список id: массив, JSON-массив строкой или перечисление через запятую/пробел. */
export function toIds(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) =>
        typeof x === 'string' ? x.trim() : typeof x === 'number' && Number.isFinite(x) ? String(x) : ''
      )
      .filter(Boolean);
  }
  if (typeof v === 'number' && Number.isFinite(v)) return [String(v)];
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return [];
    if (t.startsWith('[')) {
      try {
        const parsed = JSON.parse(t) as unknown;
        if (Array.isArray(parsed)) return toIds(parsed);
      } catch {
        /* не JSON — разберём как список */
      }
    }
    return t
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/** Числовые и булевы свойства узла — приводятся к типу, мусор отбрасывается. */
const PATCH_NUM = [
  'x', 'y', 'w', 'h', 'rotation', 'opacity', 'radius', 'fontSize', 'fontWeight',
  'lineHeight', 'letterSpacing', 'glass', 'skewX', 'skewY', 'strokeWidth',
  'sides', 'points', 'innerRatio', 'zoom'
];
const PATCH_BOOL = ['visible', 'locked', 'flipX', 'flipY', 'uppercase', 'pathLocal'];
const PATCH_PROTECTED = ['id', 'type', 'children', 'parentId'];

/** Чистит патч свойств узла: без id/type/children, числа и булевы — к типу. */
export function sanitizeNodePatch(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (PATCH_PROTECTED.includes(k)) continue;
    if (PATCH_NUM.includes(k)) {
      const n = toNum(v, NaN);
      if (!Number.isFinite(n)) continue;
      out[k] = k === 'opacity' ? Math.max(0, Math.min(1, n)) : n;
    } else if (PATCH_BOOL.includes(k)) {
      out[k] = toBool(v);
    } else if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (Array.isArray(v) || (typeof v === 'object' && v !== null)) {
      out[k] = v;
    }
  }
  return out;
}
