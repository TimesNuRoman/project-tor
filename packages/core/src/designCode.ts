/**
 * Дизайн-код проекта: палитра ролей, шрифты, веса, шкалы кеглей, отступов,
 * радиусов и тени. Чистые функции над документом: вход не мутируется,
 * мусорные значения не ломают расчёт.
 */
import type { Document, SceneNode } from './types';
import { updateNode } from './ops';

export interface CodeColor {
  id: string;
  label: string;
  hex: string;
  usage: string;
}

export interface CodeShadow {
  label: string;
  css: string;
}

export interface DesignCode {
  name: string;
  /** 7 ролей в порядке: bg, surface, text, muted, line, accent, accent2. */
  colors: CodeColor[];
  fonts: { heading: string; body: string };
  weights: { heading: number; body: number };
  typeScale: number[];
  spacing: number[];
  radii: number[];
  shadows: CodeShadow[];
}

export interface CodeIssue {
  nodeId: string;
  nodeName: string;
  kind: 'color' | 'font' | 'size' | 'weight' | 'radius' | 'contrast';
  severity: 'error' | 'warn';
  value: string;
  expected: string;
  message: string;
}

/** Роли цветов дизайн-кода — шаблоны подписей (hex — заглушка). */
export const DESIGN_CODE_ROLES: CodeColor[] = [
  { id: 'bg', label: 'Фон страницы', hex: '#FFFFFF', usage: 'Основной фон макетов и страниц' },
  { id: 'surface', label: 'Карточки и панели', hex: '#F5F5F7', usage: 'Поверхности, поля, подложки' },
  { id: 'text', label: 'Основной текст', hex: '#0B0B0B', usage: 'Заголовки и текст' },
  { id: 'muted', label: 'Вторичный текст', hex: '#6B6B76', usage: 'Подписи, пояснения, плейсхолдеры' },
  { id: 'line', label: 'Границы', hex: '#E4E4EA', usage: 'Разделители, рамки, линии' },
  { id: 'accent', label: 'Акцент', hex: '#1C40FF', usage: 'Кнопки, ссылки, главные акценты' },
  { id: 'accent2', label: 'Второй акцент', hex: '#EDE82B', usage: 'Метки, бейджи, выделение' }
];

/** Собирает палитру из 7 hex в порядке ролей. */
function mkColors(hexes: string[]): CodeColor[] {
  return DESIGN_CODE_ROLES.map((role, i) => ({
    id: role.id,
    label: role.label,
    hex: normalizeColorHex(hexes[i]) ?? role.hex,
    usage: role.usage
  }));
}

export const DESIGN_CODE_PRESETS: { id: string; label: string; hint: string; code: DesignCode }[] = [
  {
    id: 'strict',
    label: 'Строгий минимализм',
    hint: 'Белый фон, чёрный текст, синий акцент',
    code: {
      name: 'Строгий минимализм',
      colors: mkColors(['#FFFFFF', '#F5F5F7', '#0B0B0B', '#6B6B76', '#E4E4EA', '#1C40FF', '#EDE82B']),
      fonts: { heading: 'Manrope, system-ui, sans-serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 800, body: 400 },
      typeScale: [12, 14, 16, 20, 24, 32, 40, 48, 64],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 8, 16, 24, 999],
      shadows: [
        { label: 'Карточка', css: '0 8px 24px rgba(16,18,24,0.08)' },
        { label: 'Всплывающая', css: '0 16px 40px rgba(16,18,24,0.16)' },
        { label: 'Жёсткая', css: '4px 4px 0 rgba(11,11,11,0.9)' }
      ]
    }
  },
  {
    id: 'warm',
    label: 'Тёплый редакционный',
    hint: 'Тёплая бумага, терракота, заголовки с засечками',
    code: {
      name: 'Тёплый редакционный',
      colors: mkColors(['#F6F1E9', '#FFFFFF', '#1C1A17', '#7A6F63', '#E2D8C8', '#C86B33', '#1C1C1E']),
      fonts: { heading: 'Playfair Display, Georgia, serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 800, body: 400 },
      typeScale: [13, 15, 17, 20, 26, 34, 44, 56],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 4, 12, 20, 999],
      shadows: [
        { label: 'Карточка', css: '0 6px 20px rgba(60,40,20,0.10)' },
        { label: 'Всплывающая', css: '0 18px 44px rgba(60,40,20,0.18)' },
        { label: 'Жёсткая', css: '3px 3px 0 rgba(28,26,23,0.85)' }
      ]
    }
  },
  {
    id: 'tech',
    label: 'Тёмное техно',
    hint: 'Тёмная тема, кислотный акцент и синий',
    code: {
      name: 'Тёмное техно',
      colors: mkColors(['#0B0D10', '#14171D', '#F4F6FA', '#8E94A3', '#232833', '#EDE82B', '#3B6EF5']),
      fonts: { heading: 'Unbounded, system-ui, sans-serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 800, body: 400 },
      typeScale: [12, 14, 16, 20, 24, 32, 44, 56, 72],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 10, 18, 28, 999],
      shadows: [
        { label: 'Карточка', css: '0 8px 28px rgba(0,0,0,0.45)' },
        { label: 'Всплывающая', css: '0 20px 60px rgba(0,0,0,0.55)' },
        { label: 'Неон', css: '0 0 32px rgba(237,232,43,0.35)' }
      ]
    }
  },
  {
    id: 'pastel',
    label: 'Мягкий пастельный',
    hint: 'Светлый розовый фон, мягкие акценты',
    code: {
      name: 'Мягкий пастельный',
      colors: mkColors(['#FDF6F8', '#FFFFFF', '#2E282A', '#8A7B80', '#F1DDE3', '#FF6B8A', '#6B7CFF']),
      fonts: { heading: 'Manrope, system-ui, sans-serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 800, body: 400 },
      typeScale: [12, 14, 16, 20, 24, 32, 40, 52],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 12, 20, 28, 999],
      shadows: [
        { label: 'Карточка', css: '0 10px 28px rgba(180,90,120,0.14)' },
        { label: 'Всплывающая', css: '0 18px 44px rgba(180,90,120,0.22)' },
        { label: 'Жёсткая', css: '4px 4px 0 rgba(46,40,42,0.85)' }
      ]
    }
  },
  {
    id: 'contrast',
    label: 'Чёрно-белый контраст',
    hint: 'Чёрное на белом, жёсткие тени, оранжевый акцент',
    code: {
      name: 'Чёрно-белый контраст',
      colors: mkColors(['#FFFFFF', '#F2F2F2', '#000000', '#555555', '#D4D4D4', '#FF4D2E', '#111111']),
      fonts: { heading: 'Oswald, system-ui, sans-serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 700, body: 500 },
      typeScale: [12, 14, 16, 20, 26, 34, 44, 60],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 4, 12, 24, 999],
      shadows: [
        { label: 'Карточка', css: '0 4px 0 rgba(0,0,0,0.14)' },
        { label: 'Всплывающая', css: '8px 8px 0 rgba(0,0,0,0.9)' },
        { label: 'Жёсткая', css: '4px 4px 0 #000000' }
      ]
    }
  },
  {
    id: 'premium',
    label: 'Премиум',
    hint: 'Тёмный фон, золото, заголовки с засечками',
    code: {
      name: 'Премиум',
      colors: mkColors(['#0F1115', '#1A1D24', '#F2F0EB', '#9A9488', '#2A2E38', '#D6B26F', '#F2F0EB']),
      fonts: { heading: 'Yeseva One, Georgia, serif', body: 'Golos Text, system-ui, sans-serif' },
      weights: { heading: 400, body: 400 },
      typeScale: [12, 14, 16, 20, 24, 32, 42, 54],
      spacing: [4, 8, 12, 16, 24, 32, 48, 64],
      radii: [0, 6, 14, 24, 999],
      shadows: [
        { label: 'Карточка', css: '0 10px 30px rgba(0,0,0,0.5)' },
        { label: 'Всплывающая', css: '0 22px 60px rgba(0,0,0,0.6)' },
        { label: 'Золотая', css: '0 0 28px rgba(214,178,111,0.35)' }
      ]
    }
  }
];

/** Шрифтовые стеки из доступных шрифтов проекта. */
export const DESIGN_CODE_FONT_OPTIONS: { heading: { label: string; css: string }[]; body: { label: string; css: string }[] } = {
  heading: [
    { label: 'Manrope', css: 'Manrope, system-ui, sans-serif' },
    { label: 'Unbounded', css: 'Unbounded, system-ui, sans-serif' },
    { label: 'Oswald', css: 'Oswald, system-ui, sans-serif' },
    { label: 'Playfair Display', css: 'Playfair Display, Georgia, serif' },
    { label: 'Yeseva One', css: 'Yeseva One, Georgia, serif' },
    { label: 'Russo One', css: 'Russo One, sans-serif' },
    { label: 'Golos Text', css: 'Golos Text, system-ui, sans-serif' }
  ],
  body: [
    { label: 'Golos Text', css: 'Golos Text, system-ui, sans-serif' },
    { label: 'Manrope', css: 'Manrope, system-ui, sans-serif' },
    { label: 'Inter', css: 'Inter, system-ui, sans-serif' },
    { label: 'Oswald', css: 'Oswald, system-ui, sans-serif' },
    { label: 'Georgia', css: 'Georgia, serif' },
    { label: 'Monospace', css: 'ui-monospace, monospace' }
  ]
};

export const DESIGN_CODE_WEIGHTS: { value: number; label: string }[] = [
  { value: 400, label: 'Regular 400' },
  { value: 500, label: 'Medium 500' },
  { value: 600, label: 'Semibold 600' },
  { value: 700, label: 'Bold 700' },
  { value: 800, label: 'ExtraBold 800' },
  { value: 900, label: 'Black 900' }
];

// ---------- общие помощники ----------

const MAX_COLOR_DISTANCE = Math.sqrt(255 * 255 * 3);

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function cloneCode(c: DesignCode): DesignCode {
  return {
    name: c.name,
    colors: c.colors.map((x) => ({ ...x })),
    fonts: { ...c.fonts },
    weights: { ...c.weights },
    typeScale: [...c.typeScale],
    spacing: [...c.spacing],
    radii: [...c.radii],
    shadows: c.shadows.map((s) => ({ ...s }))
  };
}

/** Базовый (строгий) код — копия первого пресета. */
function strictBase(): DesignCode {
  return cloneCode(DESIGN_CODE_PRESETS[0].code);
}

function cleanScale(raw: unknown, min: number, max: number, limit: number, fallback: number[]): number[] {
  if (!Array.isArray(raw)) return [...fallback];
  const out: number[] = [];
  for (const v of raw) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const n = Math.round(v);
    if (n < min || n > max) continue;
    if (!out.includes(n)) out.push(n);
  }
  out.sort((a, b) => a - b);
  return out.length ? out.slice(0, limit) : [...fallback];
}

function cleanWeight(v: unknown, fallback: number): number {
  const n = num(v);
  if (n === null) return fallback;
  return Math.min(900, Math.max(100, Math.round(n)));
}

function cleanStack(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (!s) return fallback;
  return s.slice(0, 120);
}

function cleanShadows(raw: unknown, fallback: CodeShadow[]): CodeShadow[] {
  const out: CodeShadow[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (out.length >= 6) break;
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const css = typeof o.css === 'string' ? o.css.trim() : '';
      if (!css) continue;
      const labelRaw = typeof o.label === 'string' ? o.label.trim() : '';
      out.push({
        label: (labelRaw || 'Тень ' + (out.length + 1)).slice(0, 40),
        css: css.slice(0, 160)
      });
    }
  }
  if (out.length) return out;
  return fallback.map((s) => ({ ...s }));
}

/** Первичное семейство шрифта из CSS-стека. */
function primaryFamily(stack: unknown): string {
  if (typeof stack !== 'string') return '';
  const first = stack.split(',')[0] ?? '';
  return first.trim().replace(/^['"]|['"]$/g, '').trim();
}

function nearestValue(v: number, scale: number[]): number | null {
  let best: number | null = null;
  let bd = Infinity;
  for (const s of scale) {
    const d = Math.abs(s - v);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function hasNear(scale: number[], v: number): boolean {
  return scale.some((s) => Math.abs(s - v) <= 0.5);
}

// ---------- цвета ----------

export function normalizeColorHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return null;
  const h = m[1].toLowerCase();
  if (h.length === 3) return '#' + h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return '#' + h;
}

/** RGB из hex (#rgb/#rgba/#rrggbb/#rrggbbaa) или rgb()/rgba(); null — не цвет. */
function toRgb(color: unknown): [number, number, number] | null {
  if (typeof color !== 'string') return null;
  const s = color.trim();
  const m = s.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (m) {
    const h = m[1];
    if (h.length === 3 || h.length === 4) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const r = s.match(/^rgba?\(([^)]+)\)$/i);
  if (r) {
    const parts = r[1].split(/[\s,/]+/).filter(Boolean);
    const ch = (p: string | undefined): number => {
      if (p === undefined) return 0;
      const n = parseFloat(p);
      return Number.isFinite(n) ? Math.max(0, Math.min(255, Math.round(n))) : 0;
    };
    return [ch(parts[0]), ch(parts[1]), ch(parts[2])];
  }
  return null;
}

interface HexToken {
  start: number;
  end: number;
  /** '#rrggbb' в нижнем регистре. */
  base: string;
  /** Альфа-суффикс ('' или 2 hex-цифры). */
  alpha: string;
}

/** Все hex-вхождения в строке (#rgb/#rgba/#rrggbb/#rrggbbaa). */
function hexTokens(s: unknown): HexToken[] {
  if (typeof s !== 'string') return [];
  const out: HexToken[] = [];
  const re = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const raw = m[0].slice(1);
    let base: string;
    let alpha = '';
    if (raw.length === 3 || raw.length === 4) {
      base = '#' + raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
      if (raw.length === 4) alpha = raw[3] + raw[3];
    } else {
      base = '#' + raw.slice(0, 6);
      if (raw.length === 8) alpha = raw.slice(6, 8);
    }
    out.push({ start: m.index, end: m.index + m[0].length, base: base.toLowerCase(), alpha: alpha.toLowerCase() });
  }
  return out;
}

function isSolidHex(s: unknown): boolean {
  return typeof s === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s.trim());
}

/** Евклидово расстояние по RGB (0..441.7). Для не-цвета — максимальное. */
export function colorDistance(a: string, b: string): number {
  const ra = toRgb(a);
  const rb = toRgb(b);
  if (!ra || !rb) return MAX_COLOR_DISTANCE;
  return Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2]);
}

/** Ближайший цвет палитры кода; null — если hex не распознан или палитра пуста. */
export function nearestColor(hex: string, code: DesignCode): { id: string; hex: string; distance: number } | null {
  if (!toRgb(hex)) return null;
  const list = code && Array.isArray(code.colors) ? code.colors : [];
  let best: { id: string; hex: string; distance: number } | null = null;
  for (const c of list) {
    if (!c || typeof c.hex !== 'string') continue;
    const d = colorDistance(hex, c.hex);
    if (!best || d < best.distance) best = { id: c.id, hex: c.hex, distance: d };
  }
  return best;
}

// ---------- нормализация ----------

export function normalizeDesignCode(raw: unknown): DesignCode {
  const base = strictBase();
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const nameRaw = typeof src.name === 'string' ? src.name.trim() : '';
  const name = (nameRaw || base.name || 'Дизайн-код').slice(0, 80);

  // цвета: только известные роли, подписи — из DESIGN_CODE_ROLES
  const baseHex = new Map(base.colors.map((c) => [c.id, c.hex]));
  const found = new Map<string, string>();
  if (Array.isArray(src.colors)) {
    for (const item of src.colors) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const id = typeof o.id === 'string' ? o.id.trim() : '';
      if (!id || !baseHex.has(id) || found.has(id)) continue;
      const hex = normalizeColorHex(o.hex);
      if (hex) found.set(id, hex);
    }
  }
  const colors: CodeColor[] = DESIGN_CODE_ROLES.map((role) => ({
    id: role.id,
    label: role.label,
    hex: found.get(role.id) ?? baseHex.get(role.id) ?? role.hex,
    usage: role.usage
  }));

  const fRaw = src.fonts && typeof src.fonts === 'object' ? (src.fonts as Record<string, unknown>) : {};
  const wRaw = src.weights && typeof src.weights === 'object' ? (src.weights as Record<string, unknown>) : {};

  return {
    name,
    colors,
    fonts: {
      heading: cleanStack(fRaw.heading, base.fonts.heading),
      body: cleanStack(fRaw.body, base.fonts.body)
    },
    weights: {
      heading: cleanWeight(wRaw.heading, base.weights.heading),
      body: cleanWeight(wRaw.body, base.weights.body)
    },
    typeScale: cleanScale(src.typeScale, 8, 400, 16, base.typeScale),
    spacing: cleanScale(src.spacing, 1, 400, 16, base.spacing),
    radii: cleanScale(src.radii, 0, 999, 12, base.radii),
    shadows: cleanShadows(src.shadows, base.shadows)
  };
}

/** Код пресета по id (неизвестный → strict). Всегда копия. */
export function designCodePreset(id?: string): DesignCode {
  const found = typeof id === 'string' ? DESIGN_CODE_PRESETS.find((p) => p.id === id.trim()) : undefined;
  const preset = found ?? DESIGN_CODE_PRESETS[0];
  return cloneCode(preset.code);
}

/** Код по умолчанию для документа: из doc.designCode, иначе strict. */
export function designCodeDefaults(doc?: Document): DesignCode {
  const raw = doc ? doc.designCode : undefined;
  if (raw) return normalizeDesignCode(raw);
  return designCodePreset('strict');
}

// ---------- обход дерева ----------

function walkTree(
  nodes: SceneNode[],
  cb: (node: SceneNode, ancestors: SceneNode[]) => void,
  ancestors: SceneNode[] = []
): void {
  if (!Array.isArray(nodes)) return;
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    cb(n, ancestors);
    const kids = (n as { children?: unknown }).children;
    if (Array.isArray(kids) && kids.length) walkTree(kids as SceneNode[], cb, [...ancestors, n]);
  }
}

/** Все id узлов и их потомков. */
function collectSubtree(node: SceneNode, set: Set<string>): void {
  if (!node || typeof node.id !== 'string') return;
  set.add(node.id);
  const kids = (node as { children?: unknown }).children;
  if (Array.isArray(kids)) for (const k of kids) collectSubtree(k as SceneNode, set);
}

/** Множество id-целей; null — все узлы документа. */
function targetSet(doc: Document, ids: string[], target: 'auto' | 'selected' | 'all'): Set<string> | null {
  if (target === 'selected') return new Set(ids);
  if (target === 'all' || ids.length === 0) return null;
  // auto с выделением: сами узлы и их потомки
  const set = new Set<string>();
  const mark = (list: SceneNode[]): void => {
    if (!Array.isArray(list)) return;
    for (const n of list) {
      if (!n || typeof n !== 'object') continue;
      if (ids.includes(n.id)) collectSubtree(n, set);
      const kids = (n as { children?: unknown }).children;
      if (Array.isArray(kids)) mark(kids as SceneNode[]);
    }
  };
  mark(doc.nodes);
  return set;
}

// ---------- извлечение кода из доски ----------

interface ColorStat {
  /** Яркость HSV (value) 0..1. */
  v: number;
  /** Насыщенность HSV 0..1. */
  s: number;
}

function colorStats(hex: string): ColorStat | null {
  const rgb = toRgb(hex);
  if (!rgb) return null;
  const max = Math.max(rgb[0], rgb[1], rgb[2]);
  const min = Math.min(rgb[0], rgb[1], rgb[2]);
  return { v: max / 255, s: max === 0 ? 0 : (max - min) / max };
}

export function extractDesignCode(doc: Document, base?: DesignCode): DesignCode {
  const b = normalizeDesignCode(base ?? designCodePreset('strict'));
  const colorFreq = new Map<string, number>();
  const sizeFreq = new Map<number, number>();
  const radiusFreq = new Map<number, number>();
  const weightHeading = new Map<number, number>();
  const weightBody = new Map<number, number>();
  const textNodes: { size: number | null; stack: string }[] = [];
  let radiusZero = false;

  const addColor = (hex: string, w: number): void => {
    colorFreq.set(hex, (colorFreq.get(hex) ?? 0) + w);
  };

  walkTree(doc?.nodes ?? [], (node) => {
    const rec = node as unknown as Record<string, unknown>;
    // заливка: сплошной цвет весит 3, цвет внутри градиента — 1
    if (typeof rec.fill === 'string') {
      const t = rec.fill.trim();
      if (t && t !== 'none' && t !== 'transparent') {
        const toks = hexTokens(rec.fill);
        if (isSolidHex(t)) {
          if (toks.length) addColor(toks[0].base, 3);
        } else {
          for (const tok of toks) addColor(tok.base, 1);
        }
      }
    }
    if (typeof rec.stroke === 'string') {
      const t = rec.stroke.trim();
      if (t && t !== 'none' && t !== 'transparent') {
        for (const tok of hexTokens(rec.stroke)) addColor(tok.base, 1);
      }
    }
    if (node.type === 'rect' || node.type === 'frame' || node.type === 'image') {
      const r = num(rec.radius);
      if (r !== null) {
        const rr = Math.round(r);
        if (rr <= 0) radiusZero = true;
        else if (rr <= 999) radiusFreq.set(rr, (radiusFreq.get(rr) ?? 0) + 1);
      }
    }
    if (node.type === 'text') {
      const fs = num(rec.fontSize);
      const stack = typeof rec.fontFamily === 'string' ? rec.fontFamily.trim().slice(0, 120) : '';
      textNodes.push({ size: fs, stack });
      if (fs !== null) {
        const n = Math.round(fs);
        if (n >= 8 && n <= 400) sizeFreq.set(n, (sizeFreq.get(n) ?? 0) + 1);
      }
      const fw = num(rec.fontWeight);
      if (fw !== null) {
        const w = Math.min(900, Math.max(100, Math.round(fw)));
        if (w >= 600) weightHeading.set(w, (weightHeading.get(w) ?? 0) + 1);
        else weightBody.set(w, (weightBody.get(w) ?? 0) + 1);
      }
    }
  });

  // --- цвета по эвристикам ---
  const freq = [...colorFreq.entries()].sort((a, c) => c[1] - a[1] || (a[0] < c[0] ? -1 : a[0] > c[0] ? 1 : 0));
  const stat = (hex: string): ColorStat => colorStats(hex) ?? { v: 0, s: 0 };
  const used = new Set<string>();
  const pick = (pred: (hex: string) => boolean): string | null => {
    for (const [hex] of freq) {
      if (used.has(hex)) continue;
      if (pred(hex)) return hex;
    }
    return null;
  };

  // фон: самый частый светлый, предпочитаем почти белый
  const bg =
    pick((h) => stat(h).v > 0.62 && stat(h).s < 0.3 && stat(h).v >= 0.985) ??
    pick((h) => stat(h).v > 0.62 && stat(h).s < 0.3) ??
    pick((h) => stat(h).v > 0.62 && stat(h).s < 0.45);
  if (bg) used.add(bg);
  // линия: очень светлый нейтральный, но не белый
  const line =
    pick((h) => stat(h).v > 0.82 && stat(h).s < 0.15 && stat(h).v < 0.97) ??
    pick((h) => stat(h).v > 0.82 && stat(h).s < 0.15);
  if (line) used.add(line);
  // поверхность: следующий по частоте светлый
  const surface =
    pick((h) => stat(h).v > 0.62 && stat(h).s < 0.3) ?? pick((h) => stat(h).v > 0.62 && stat(h).s < 0.45);
  if (surface) used.add(surface);
  // текст: самый частый тёмный
  const text = pick((h) => stat(h).v < 0.3);
  if (text) used.add(text);
  // вторичный: средне-серый
  const muted = pick((h) => stat(h).v >= 0.25 && stat(h).v <= 0.62 && stat(h).s < 0.35);
  if (muted) used.add(muted);
  // акценты: самые частые цветные
  const accent = pick((h) => stat(h).s > 0.35 && stat(h).v >= 0.2);
  if (accent) used.add(accent);
  const accent2 = pick((h) => stat(h).s > 0.35 && stat(h).v >= 0.2);
  if (accent2) used.add(accent2);

  const picked: Record<string, string | null> = { bg, surface, text, muted, line, accent, accent2 };
  const baseHex = new Map(b.colors.map((c) => [c.id, c.hex]));
  const colors: CodeColor[] = DESIGN_CODE_ROLES.map((role) => ({
    id: role.id,
    label: role.label,
    hex: picked[role.id] ?? baseHex.get(role.id) ?? role.hex,
    usage: role.usage
  }));

  // --- шрифты ---
  let headingText: { size: number | null; stack: string } | null = null;
  for (const tn of textNodes) {
    const sz = tn.size ?? -1;
    if (!headingText || sz >= (headingText.size ?? -1)) headingText = tn;
  }
  const fontsHeading = headingText && headingText.stack ? headingText.stack : b.fonts.heading;
  const bodyCounts = new Map<string, number>();
  for (const tn of textNodes) {
    if (tn === headingText || !tn.stack) continue;
    bodyCounts.set(tn.stack, (bodyCounts.get(tn.stack) ?? 0) + 1);
  }
  let fontsBody = '';
  let bestCount = 0;
  for (const [stack, cnt] of bodyCounts) {
    if (cnt > bestCount) {
      bestCount = cnt;
      fontsBody = stack;
    }
  }
  if (!fontsBody) fontsBody = b.fonts.body;

  // --- шкала кеглей ---
  const sizes = [...sizeFreq.keys()].sort((a, c) => a - c);
  let typeScale = b.typeScale;
  if (sizes.length >= 4) {
    typeScale =
      sizes.length > 16
        ? [...sizeFreq.entries()]
            .sort((a, c) => c[1] - a[1] || a[0] - c[0])
            .slice(0, 16)
            .map((e) => e[0])
            .sort((a, c) => a - c)
        : sizes;
  }

  // --- радиусы ---
  const rKeys = [...radiusFreq.keys()].sort((a, c) => a - c);
  let radii = b.radii;
  if (rKeys.length >= 3) {
    const list: number[] = [];
    let pill = false;
    for (const r of rKeys) {
      if (r >= 100) pill = true;
      else list.push(r);
    }
    if (pill) list.push(999);
    if (radiusZero) list.push(0);
    list.sort((a, c) => a - c);
    radii = [...new Set(list)].slice(0, 12);
  }

  // --- веса ---
  const topWeight = (m: Map<number, number>, fallback: number): number => {
    let best: number | null = null;
    let cnt = 0;
    for (const [k, c] of m) {
      if (c > cnt) {
        cnt = c;
        best = k;
      }
    }
    const w = best ?? fallback;
    return Math.min(900, Math.max(100, Math.round(w)));
  };

  return normalizeDesignCode({
    name: b.name,
    colors,
    fonts: { heading: fontsHeading, body: fontsBody },
    weights: { heading: topWeight(weightHeading, b.weights.heading), body: topWeight(weightBody, b.weights.body) },
    typeScale,
    spacing: b.spacing,
    radii,
    shadows: b.shadows
  });
}

// ---------- приведение доски к коду ----------

interface ApplyOptions {
  ids?: string[];
  target?: 'auto' | 'selected' | 'all';
  colors?: boolean;
  type?: boolean;
  radii?: boolean;
  maxDistance?: number;
}

/** Заменяет hex-вхождения на ближайшие цвета палитры (альфа сохраняется). */
function snapColorString(value: unknown, palette: CodeColor[], maxDistance: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  if (!t || t === 'none' || t === 'transparent') return null;
  const toks = hexTokens(value);
  if (!toks.length) return null;
  let out = '';
  let last = 0;
  let changed = false;
  for (const tok of toks) {
    let bestHex = tok.base;
    let bestD = Infinity;
    for (const c of palette) {
      const d = colorDistance(tok.base, c.hex);
      if (d < bestD) {
        bestD = d;
        bestHex = c.hex;
      }
    }
    out += value.slice(last, tok.start);
    if (bestHex !== tok.base && bestD <= maxDistance) {
      out += bestHex + tok.alpha;
      changed = true;
    } else {
      out += value.slice(tok.start, tok.end);
    }
    last = tok.end;
  }
  out += value.slice(last);
  return changed ? out : null;
}

export function applyDesignCode(
  doc: Document,
  code: DesignCode,
  opts: ApplyOptions = {}
): { doc: Document; changed: number; log: string[] } {
  const c = normalizeDesignCode(code);
  const o: ApplyOptions = opts && typeof opts === 'object' ? opts : {};
  const ids = Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string') : [];
  const target: 'auto' | 'selected' | 'all' =
    o.target === 'selected' || o.target === 'all' ? o.target : 'auto';
  if (target === 'selected' && ids.length === 0) {
    return {
      doc,
      changed: 0,
      log: ['Ничего не выделено — выделите слои или примените код ко всем слоям доски']
    };
  }
  const wantColors = o.colors !== false;
  const wantType = o.type !== false;
  const wantRadii = o.radii !== false;
  const maxDistance = num(o.maxDistance) !== null ? Math.max(0, num(o.maxDistance) as number) : 90;
  const targets = targetSet(doc, ids, target);
  const maxScale = c.typeScale.length ? Math.max(...c.typeScale) : 0;
  const palette = c.colors;

  let next = doc;
  let changed = 0;
  let colorNodes = 0;
  let typeNodes = 0;
  let radiusNodes = 0;

  walkTree(doc?.nodes ?? [], (node) => {
    if (targets && !targets.has(node.id)) return;
    const rec = node as unknown as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    let didColor = false;
    let didType = false;
    let didRadius = false;

    if (wantColors) {
      for (const field of ['fill', 'stroke'] as const) {
        const cur = rec[field];
        const replaced = snapColorString(cur, palette, maxDistance);
        if (replaced !== null && replaced !== cur) {
          patch[field] = replaced;
          didColor = true;
        }
      }
    }

    if (wantType && node.type === 'text') {
      const fs = num(rec.fontSize);
      const fw = num(rec.fontWeight);
      const role: 'heading' | 'body' =
        (fw !== null && fw >= 600) || (fs !== null && maxScale > 0 && fs >= 0.75 * maxScale) ? 'heading' : 'body';
      const stack = c.fonts[role];
      const weight = c.weights[role];
      if (rec.fontFamily !== stack) {
        patch.fontFamily = stack;
        didType = true;
      }
      if (fw !== weight) {
        patch.fontWeight = weight;
        didType = true;
      }
      if (fs !== null && c.typeScale.length) {
        const near = nearestValue(fs, c.typeScale);
        if (near !== null && Math.abs(fs - near) > 0.5) {
          patch.fontSize = near;
          didType = true;
        }
      }
    }

    if (wantRadii) {
      const rs = num(rec.radius);
      if (rs !== null && rs > 0 && !hasNear(c.radii, rs)) {
        const near = nearestValue(rs, c.radii);
        if (near !== null && Math.abs(near - rs) > 0.5) {
          patch.radius = near;
          didRadius = true;
        }
      }
    }

    if (!Object.keys(patch).length) return;
    next = updateNode(next, node.id, patch as Partial<SceneNode>);
    changed += 1;
    if (didColor) colorNodes += 1;
    if (didType) typeNodes += 1;
    if (didRadius) radiusNodes += 1;
  });

  const log =
    changed === 0
      ? [`Дизайн-код «${c.name}»: доска уже соответствует (изменений нет)`]
      : [
          `Дизайн-код «${c.name}»: обновлено узлов — ${changed} (цвета: ${colorNodes}, шрифты: ${typeNodes}, радиусы: ${radiusNodes})`
        ];
  return { doc: next, changed, log };
}

// ---------- линт ----------

function relLuminance(rgb: [number, number, number]): number {
  const f = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}

/** Контраст WCAG 2.x между двумя цветами; null — если цвет не распознан. */
function contrastBetween(a: string, b: string): number | null {
  const ra = toRgb(a);
  const rb = toRgb(b);
  if (!ra || !rb) return null;
  const la = relLuminance(ra);
  const lb = relLuminance(rb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Фон под текстом: ближайший предок-контейнер со сплошной заливкой, иначе фон документа. */
function backgroundUnder(ancestors: SceneNode[], doc: Document): string | null {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type !== 'frame' && a.type !== 'group') continue;
    const fill = (a as unknown as Record<string, unknown>).fill;
    if (isSolidHex(fill)) {
      const toks = hexTokens(fill);
      if (toks.length) return toks[0].base;
    }
  }
  const bg = doc ? doc.background : null;
  if (isSolidHex(bg)) {
    const toks = hexTokens(bg);
    if (toks.length) return toks[0].base;
  }
  return null;
}

export function lintDesignCode(doc: Document, code: DesignCode): CodeIssue[] {
  const c = normalizeDesignCode(code);
  const issues: CodeIssue[] = [];
  const headingFamily = primaryFamily(c.fonts.heading);
  const bodyFamily = primaryFamily(c.fonts.body);
  const maxScale = c.typeScale.length ? Math.max(...c.typeScale) : 0;

  walkTree(doc?.nodes ?? [], (node, ancestors) => {
    const rec = node as unknown as Record<string, unknown>;
    const nodeName = node.name || node.id;
    const push = (kind: CodeIssue['kind'], severity: CodeIssue['severity'], value: string, expected: string, message: string): void => {
      issues.push({ nodeId: node.id, nodeName, kind, severity, value, expected, message });
    };

    // 1. цвета: fill и stroke
    for (const field of ['fill', 'stroke'] as const) {
      const val = rec[field];
      if (typeof val !== 'string') continue;
      const t = val.trim();
      if (!t || t === 'none' || t === 'transparent') continue;
      const seen = new Set<string>();
      for (const tok of hexTokens(val)) {
        if (seen.has(tok.base)) continue;
        seen.add(tok.base);
        if (c.colors.some((p) => p.hex === tok.base)) continue;
        const near = nearestColor(tok.base, c);
        if (!near) continue;
        push('color', 'warn', tok.base, near.hex, `Цвет ${tok.base} вне палитры — ближайший ${near.hex}`);
      }
    }

    // 2–4. шрифт, кегль, насыщенность (только текст)
    if (node.type === 'text') {
      const family = primaryFamily(rec.fontFamily);
      const famLow = family.toLowerCase();
      if (
        family &&
        famLow !== headingFamily.toLowerCase() &&
        famLow !== bodyFamily.toLowerCase()
      ) {
        push('font', 'warn', family, `${headingFamily} / ${bodyFamily}`, `Шрифт «${family}» не из дизайн-кода`);
      }
      const fs = num(rec.fontSize);
      if (fs !== null && c.typeScale.length && !hasNear(c.typeScale, fs)) {
        const near = nearestValue(fs, c.typeScale);
        if (near !== null) {
          push('size', 'warn', `${fs} px`, `${near} px`, `Кегль ${fs} px вне шкалы — ближайший ${near} px`);
        }
      }
      const fw = num(rec.fontWeight);
      if (fw !== null) {
        const heading = fw >= 600 || (fs !== null && maxScale > 0 && fs >= 0.75 * maxScale);
        const role: 'heading' | 'body' = heading ? 'heading' : 'body';
        const expectedW = c.weights[role];
        if (fw !== expectedW) {
          push(
            'weight',
            'warn',
            String(fw),
            String(expectedW),
            `Насыщенность ${fw} — в коде ${expectedW} для ${role === 'heading' ? 'заголовков' : 'текста'}`
          );
        }
      }
    }

    // 5. радиус
    if (node.type === 'rect' || node.type === 'frame' || node.type === 'image') {
      const rs = num(rec.radius);
      if (rs !== null && rs > 0 && !hasNear(c.radii, rs)) {
        const near = nearestValue(rs, c.radii);
        if (near !== null) {
          push('radius', 'warn', `${rs} px`, `${near} px`, `Радиус ${rs} px вне шкалы — ближайший ${near} px`);
        }
      }
    }

    // 6. контраст текста с фоном
    if (node.type === 'text') {
      const fill = rec.fill;
      let textHex: string | null = '#000000';
      if (typeof fill === 'string') {
        const toks = hexTokens(fill);
        // градиент/без hex — пару не определить
        textHex = toks.length ? toks[0].base : null;
      }
      if (textHex) {
        const bgHex = backgroundUnder(ancestors, doc);
        if (bgHex) {
          const ratio = contrastBetween(textHex, bgHex);
          if (ratio !== null) {
            const fs = num(rec.fontSize) ?? 16;
            const fw = num(rec.fontWeight) ?? 400;
            const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
            const threshold = large ? 3 : 4.5;
            if (ratio < threshold - 0.05) {
              const r = ratio.toFixed(1);
              push(
                'contrast',
                'error',
                `${r}:1`,
                `≥ ${threshold}:1`,
                `Низкий контраст текста ${r}:1 — нужно не меньше ${threshold}:1`
              );
            }
          }
        }
      }
    }
  });

  return issues;
}

// ---------- исправление ----------

export function fixDesignCode(
  doc: Document,
  code: DesignCode,
  opts: { ids?: string[]; target?: 'auto' | 'selected' | 'all' } = {}
): { doc: Document; fixed: number; remaining: number; log: string[] } {
  const c = normalizeDesignCode(code);
  const o = opts && typeof opts === 'object' ? opts : {};
  const before = lintDesignCode(doc, c).length;
  const applied = applyDesignCode(doc, c, { ids: o.ids, target: o.target, colors: true, type: true, radii: true });
  const after = lintDesignCode(applied.doc, c);
  const fixed = Math.max(0, before - after.length);
  const log = [`Дизайн-код «${c.name}»: исправлено ${fixed}, осталось нарушений ${after.length}`];
  if (after.some((i) => i.kind === 'contrast')) {
    log.push('Контраст текста правится вручную — поменяйте цвет текста или фона');
  }
  return { doc: applied.doc, fixed, remaining: after.length, log };
}

// ---------- экспорт ----------

export function designCodeCss(code: DesignCode): string {
  const c = normalizeDesignCode(code);
  const lines: string[] = [':root {'];
  for (const col of c.colors) lines.push(`  --dc-${col.id}: ${col.hex};`);
  lines.push(`  --dc-font-heading: ${c.fonts.heading};`);
  lines.push(`  --dc-font-body: ${c.fonts.body};`);
  lines.push(`  --dc-weight-heading: ${c.weights.heading};`);
  lines.push(`  --dc-weight-body: ${c.weights.body};`);
  for (const n of c.typeScale) lines.push(`  --dc-text-${n}: ${n}px;`);
  for (const n of c.spacing) lines.push(`  --dc-space-${n}: ${n}px;`);
  for (const n of c.radii) lines.push(`  --dc-radius-${n}: ${n}px;`);
  c.shadows.forEach((s, i) => lines.push(`  --dc-shadow-${i}: ${s.css};`));
  lines.push('}');
  return lines.join('\n') + '\n';
}

export function designCodeJson(code: DesignCode): string {
  const c = normalizeDesignCode(code);
  const colors: Record<string, string> = {};
  for (const col of c.colors) colors[col.id] = col.hex;
  return (
    JSON.stringify(
      {
        name: c.name,
        colors,
        fonts: c.fonts,
        weights: c.weights,
        typeScale: c.typeScale,
        spacing: c.spacing,
        radii: c.radii,
        shadows: c.shadows
      },
      null,
      2
    ) + '\n'
  );
}

export function designCodeSummary(code: DesignCode): string[] {
  const c = normalizeDesignCode(code);
  return [
    `Палитра: ${c.colors.length} цветов · шрифты: ${primaryFamily(c.fonts.heading)} / ${primaryFamily(c.fonts.body)}`,
    `Кегли: ${c.typeScale.join(', ')} px`,
    `Отступы: ${c.spacing.join(', ')} px`,
    `Радиусы: ${c.radii.join(', ')} px`,
    `Тени: ${c.shadows.length}`
  ];
}

// ---------- шаг плагина ----------

function flag(v: unknown, fallback: boolean): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v !== 0 : fallback;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'on' || s === 'yes' || s === 'да') return true;
    if (s === 'false' || s === '0' || s === 'off' || s === 'no' || s === 'нет') return false;
  }
  return fallback;
}

function parseTarget(v: unknown): 'auto' | 'selected' | 'all' {
  return v === 'selected' || v === 'all' || v === 'auto' ? v : 'auto';
}

export function setDesignCode(doc: Document, code: DesignCode): Document {
  return { ...doc, designCode: normalizeDesignCode(code) };
}

export function applyDesignCodeStep(
  doc: Document,
  step: Record<string, unknown>,
  ids?: string[]
): { doc: Document; log: string[] } {
  const s = step && typeof step === 'object' ? step : {};
  const presetRaw = typeof s.preset === 'string' ? s.preset.trim() : '';
  const actionRaw = typeof s.action === 'string' ? s.action.trim().toLowerCase() : 'apply';
  const action: 'apply' | 'save' | 'extract' | 'fix' =
    actionRaw === 'save' || actionRaw === 'extract' || actionRaw === 'fix' ? actionRaw : 'apply';
  const idsArr = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  const target = parseTarget(s.target);
  const withColors = flag(s.snap_colors, true);
  const withType = flag(s.snap_type, true);
  const withRadii = flag(s.snap_radius, true);

  // «auto» — код из документа, иначе пресет (по умолчанию строгий)
  const base =
    presetRaw && presetRaw !== 'auto'
      ? designCodePreset(presetRaw)
      : doc && doc.designCode
        ? normalizeDesignCode(doc.designCode)
        : designCodePreset('strict');
  const nameRaw = typeof s.name === 'string' ? s.name.trim() : '';
  if (nameRaw) base.name = nameRaw.slice(0, 80);

  if (action === 'extract') {
    const code = extractDesignCode(doc, base);
    const next = setDesignCode(doc, code);
    return {
      doc: next,
      log: [
        `Дизайн-код собран из доски: «${code.name}» · кегли ${code.typeScale.join(', ')} px · радиусы ${code.radii.join(', ')} px`
      ]
    };
  }
  if (action === 'save') {
    const next = setDesignCode(doc, base);
    return { doc: next, log: [`Дизайн-код «${base.name}» сохранён в документе`] };
  }
  if (action === 'fix') {
    const res = fixDesignCode(doc, base, { ids: idsArr, target });
    const next = setDesignCode(res.doc, base);
    return { doc: next, log: res.log };
  }
  const withCode = setDesignCode(doc, base);
  const applied = applyDesignCode(withCode, base, {
    ids: idsArr,
    target,
    colors: withColors,
    type: withType,
    radii: withRadii
  });
  return {
    doc: applied.doc,
    log: [`Дизайн-код «${base.name}» сохранён в документе`, ...applied.log]
  };
}
