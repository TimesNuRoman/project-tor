/**
 * Бренд-бук: настройки, страницы-листы и автономный HTML для печати.
 *
 * Настройки живут в doc.brandbook; страницы строятся параметрически от формата
 * (A4, слайд, квадрат) потоком по курсору, чтобы ничего не вылезало за поле.
 * Узлы — только rect, ellipse, line и text: exportSvg рисует именно их.
 */
import type { Document, SceneNode, Sheet, TextNode } from './types';
import { findNode, newId } from './ops';
import { ensureSheets, syncActiveSheet } from './sheets';
import { exportSvg } from './export/svg';

export type BrandStyleId = 'minimal' | 'dark' | 'tech' | 'editorial' | 'warm' | 'bright';
export type BrandFormat = 'a4' | 'slide' | 'square';
export type BrandSection = 'logo' | 'colors' | 'typography' | 'space' | 'components' | 'rules';

export interface BrandColor {
  role: string;
  label: string;
  hex: string;
  usage: string;
}

export interface BrandBookSettings {
  /** Название бренда, до 60 символов. */
  brand: string;
  /** Слоган или позиционирование, до 200 символов. */
  tagline: string;
  style: BrandStyleId;
  format: BrandFormat;
  /** 7 ролей в порядке: primary, accent, bg, surface, text, muted, line. */
  colors: BrandColor[];
  fonts: { heading: string; body: string };
  /** Внутренние страницы (кроме обложки) в фиксированном порядке. */
  sections: BrandSection[];
  version: string;
}

export interface BrandStyle {
  id: BrandStyleId;
  label: string;
  hint: string;
  colors: BrandColor[];
  fonts: { heading: string; body: string };
}

export interface BrandFontOption {
  label: string;
  css: string;
}

export interface BrandPage {
  id: string;
  title: string;
  w: number;
  h: number;
  background: string;
  nodes: SceneNode[];
}

export const BRAND_SHEET_PREFIX = 'Бренд-бук · ';

/** Роли палитры в фиксированном порядке. */
const ROLE_DEFS: { role: string; label: string; usage: string }[] = [
  { role: 'primary', label: 'Основной цвет', usage: 'Логотип, кнопки, ключевые акценты' },
  { role: 'accent', label: 'Дополнительный', usage: 'Второй акцент, ссылки, метки' },
  { role: 'bg', label: 'Фон', usage: 'Основной фон страниц и макетов' },
  { role: 'surface', label: 'Поверхность', usage: 'Карточки, поля, панели' },
  { role: 'text', label: 'Текст', usage: 'Заголовки и основной текст' },
  { role: 'muted', label: 'Вторичный текст', usage: 'Подписи и пояснения' },
  { role: 'line', label: 'Линии', usage: 'Границы, разделители, декор' }
];

const ROLE_IDS = ROLE_DEFS.map((r) => r.role);

function paintColors(primary: string, accent: string, bg: string, surface: string, text: string, muted: string, line: string): BrandColor[] {
  const hex = [primary, accent, bg, surface, text, muted, line];
  return ROLE_DEFS.map((d, i) => ({ role: d.role, label: d.label, hex: hex[i], usage: d.usage }));
}

export const BRAND_FONT_OPTIONS: { heading: BrandFontOption[]; body: BrandFontOption[] } = {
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

const MANROPE_H = 'Manrope, system-ui, sans-serif';
const PLAYFAIR = 'Playfair Display, Georgia, serif';
const UNBOUNDED = 'Unbounded, system-ui, sans-serif';
const OSWALD = 'Oswald, system-ui, sans-serif';
const YESEVA = 'Yeseva One, Georgia, serif';
const RUSSO = 'Russo One, sans-serif';
const GOLOS = 'Golos Text, system-ui, sans-serif';

export const BRAND_STYLES: BrandStyle[] = [
  {
    id: 'minimal',
    label: 'Минимализм',
    hint: 'Белый фон, чёрный текст, один тёплый акцент',
    colors: paintColors('#111111', '#E4572E', '#FFFFFF', '#F5F5F7', '#111111', '#6B6B76', '#E6E6EA'),
    fonts: { heading: MANROPE_H, body: GOLOS }
  },
  {
    id: 'dark',
    label: 'Тёмный премиум',
    hint: 'Глубокий тёмный фон и золото',
    colors: paintColors('#D6B26F', '#F2F0EB', '#0F1115', '#1A1D24', '#F2F0EB', '#9A9488', '#2A2E38'),
    fonts: { heading: PLAYFAIR, body: GOLOS }
  },
  {
    id: 'tech',
    label: 'Техно',
    hint: 'Тёмная тема, кислотный акцент и синий',
    colors: paintColors('#EDE82B', '#3B6EF5', '#0B0D10', '#14171D', '#F4F6FA', '#8E94A3', '#232833'),
    fonts: { heading: UNBOUNDED, body: GOLOS }
  },
  {
    id: 'editorial',
    label: 'Редакционный',
    hint: 'Тёплая бумага, терракота, крупная типографика',
    colors: paintColors('#C86B33', '#1C1C1E', '#F6F1E9', '#FFFFFF', '#1C1A17', '#7A6F63', '#E2D8C8'),
    fonts: { heading: OSWALD, body: GOLOS }
  },
  {
    id: 'warm',
    label: 'Тёплый',
    hint: 'Мягкий светлый фон и оранжевый акцент',
    colors: paintColors('#E4572E', '#2E7D6B', '#FBF7F0', '#FFFFFF', '#2E282A', '#8A7B70', '#EDE2D2'),
    fonts: { heading: YESEVA, body: GOLOS }
  },
  {
    id: 'bright',
    label: 'Яркий',
    hint: 'Чистый белый, синий и коралловый',
    colors: paintColors('#1C40FF', '#FF6B4A', '#FFFFFF', '#F4F6FB', '#101322', '#667085', '#E4E7EC'),
    fonts: { heading: RUSSO, body: GOLOS }
  }
];

export const BRAND_FORMATS: { id: BrandFormat; label: string; w: number; h: number }[] = [
  { id: 'a4', label: 'A4 портрет', w: 900, h: 1273 },
  { id: 'slide', label: 'Слайд 16:9', w: 1280, h: 720 },
  { id: 'square', label: 'Квадрат', w: 1080, h: 1080 }
];

export const BRAND_SECTIONS: { id: BrandSection; label: string }[] = [
  { id: 'logo', label: 'Логотип и знак' },
  { id: 'colors', label: 'Палитра' },
  { id: 'typography', label: 'Типографика' },
  { id: 'space', label: 'Сетка и отступы' },
  { id: 'components', label: 'Компоненты' },
  { id: 'rules', label: 'Правила и тон' }
];

// ---------- утилиты ----------

function r2(v: number): number {
  return Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
}

function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const t = v.replace(/\s+/g, ' ').trim();
  return t.slice(0, max).trim();
}

/** '#rgb'/'#rrggbb' (без # тоже принимается) → '#rrggbb' в нижнем регистре; иначе null. */
export function normalizeColorHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let s = v.trim().toLowerCase();
  if (s.startsWith('#')) s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (/^[0-9a-f]{6}$/.test(s)) return '#' + s;
  return null;
}

function hexRgb(hex: string): [number, number, number] {
  const h = normalizeColorHex(hex) ?? '#000000';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

/** Относительная яркость sRGB (0..1). */
function luminance(hex: string): number {
  const [r, g, b] = hexRgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Контрастный цвет текста поверх плашки: белый или почти чёрный. */
function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onWhite >= onBlack ? '#FFFFFF' : '#111111';
}

/** Оценка ширины строки: 0.55 кегля на символ. */
function estWidth(text: string, fs: number): number {
  let m = 0;
  for (const l of String(text).split('\n')) m = Math.max(m, l.length);
  return 0.55 * fs * m;
}

/** Перенос по словам с ограничением символов в строке. */
function splitLines(text: string, maxChars: number): string[] {
  const max = Math.max(1, Math.floor(maxChars));
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const word = w.length > max ? w.slice(0, max) : w;
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= max) cur += ' ' + word;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Обрезает строку под ширину одной строки (с многоточием). */
function fitOneLine(text: string, fs: number, maxW: number): string {
  const max = Math.max(1, Math.floor(maxW / (0.55 * Math.max(1, fs))));
  if (text.length <= max) return text;
  return text.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

function withAlpha(hex: string, alpha: string): string {
  const h = normalizeColorHex(hex) ?? '#000000';
  return h + alpha;
}

function initialsOf(brand: string): string {
  const words = String(brand).trim().split(/\s+/).filter(Boolean);
  const first = words.map((w) => [...w][0] ?? '').join('');
  return (first || 'Б').toUpperCase().slice(0, 2);
}

function formatOf(fmt: BrandFormat): { id: BrandFormat; label: string; w: number; h: number } {
  return BRAND_FORMATS.find((f) => f.id === fmt) ?? BRAND_FORMATS[0];
}

function colorMap(st: BrandBookSettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of st.colors) out[c.role] = c.hex;
  const st0 = BRAND_STYLES[0];
  for (const c of st0.colors) if (!out[c.role]) out[c.role] = c.hex;
  return out;
}

export function brandStyle(id?: string): BrandStyle {
  const found = BRAND_STYLES.find((s) => s.id === id) ?? BRAND_STYLES[0];
  return { ...found, colors: found.colors.map((c) => ({ ...c })), fonts: { ...found.fonts } };
}

function allSections(): BrandSection[] {
  return BRAND_SECTIONS.map((s) => s.id);
}

export function brandBookDefaults(doc?: Document): BrandBookSettings {
  const st = brandStyle('minimal');
  let colors = st.colors.map((c) => ({ ...c }));
  let fonts = { ...st.fonts };
  const dc = (doc as { designCode?: unknown } | undefined)?.designCode;
  if (dc && typeof dc === 'object') {
    const src = dc as { colors?: unknown; fonts?: unknown };
    // цвета дизайн-кода → роли бренд-бука
    const map: Record<string, string> = {
      accent: 'primary',
      accent2: 'accent',
      bg: 'bg',
      surface: 'surface',
      text: 'text',
      muted: 'muted',
      line: 'line'
    };
    if (Array.isArray(src.colors)) {
      const byRole: Record<string, string> = {};
      for (const c of src.colors) {
        if (!c || typeof c !== 'object') continue;
        const id = (c as { id?: unknown }).id;
        const hx = normalizeColorHex((c as { hex?: unknown }).hex);
        if (typeof id === 'string' && hx) byRole[id] = hx;
      }
      colors = colors.map((c) => {
        const from = Object.keys(map).find((k) => map[k] === c.role);
        const hx = from ? byRole[from] : undefined;
        return hx ? { ...c, hex: hx } : c;
      });
    }
    if (src.fonts && typeof src.fonts === 'object') {
      const df = src.fonts as { heading?: unknown; body?: unknown };
      const head = typeof df.heading === 'string' ? df.heading.trim() : '';
      const body = typeof df.body === 'string' ? df.body.trim() : '';
      fonts = {
        heading: head && head.length <= 120 ? head : fonts.heading,
        body: body && body.length <= 120 ? body : fonts.body
      };
    }
  }
  colors = colors.map((c) => ({ ...c, hex: normalizeColorHex(c.hex) ?? c.hex }));
  const title = (doc as { cms?: { title?: unknown } } | undefined)?.cms?.title;
  return {
    brand: cleanText(title, 60),
    tagline: '',
    style: 'minimal',
    format: 'a4',
    colors,
    fonts,
    sections: allSections(),
    version: '1.0'
  };
}

export function normalizeBrandBook(raw: unknown, doc?: Document): BrandBookSettings {
  const dflt = brandBookDefaults(doc);
  const src: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const rawHasStyle = typeof src.style === 'string' && BRAND_STYLES.some((s) => s.id === src.style);
  const styleId = (rawHasStyle ? src.style : dflt.style) as BrandStyleId;
  const st = brandStyle(styleId);
  // при явном стиле цвета-заглушки берём из него, иначе из дефолтов (там учтён дизайн-код)
  const colorBase = (rawHasStyle ? st.colors : dflt.colors).map((c) => ({
    ...c,
    hex: normalizeColorHex(c.hex) ?? c.hex
  }));

  const given = new Map<string, string>();
  if (Array.isArray(src.colors)) {
    src.colors.forEach((c, i) => {
      if (typeof c === 'string') {
        const hx = normalizeColorHex(c);
        if (hx && ROLE_IDS[i]) given.set(ROLE_IDS[i], hx);
        return;
      }
      if (!c || typeof c !== 'object') return;
      const role = (c as { role?: unknown }).role;
      const hx = normalizeColorHex((c as { hex?: unknown }).hex);
      if (typeof role === 'string' && hx) given.set(role, hx);
    });
  }
  const colors: BrandColor[] = colorBase.map((base) => ({
    ...base,
    hex: given.get(base.role) ?? base.hex
  }));

  const rawFonts =
    src.fonts && typeof src.fonts === 'object' ? (src.fonts as { heading?: unknown; body?: unknown }) : {};
  const fontVal = (v: unknown, fb: string): string => {
    if (typeof v !== 'string') return fb;
    const t = v.trim();
    return t && t.length <= 120 ? t : fb;
  };
  const fonts = {
    heading: fontVal(rawFonts.heading, st.fonts.heading),
    body: fontVal(rawFonts.body, st.fonts.body)
  };

  let sections: BrandSection[] = allSections();
  if (Array.isArray(src.sections)) {
    const want = new Set(src.sections.filter((x): x is string => typeof x === 'string'));
    const picked = BRAND_SECTIONS.map((s) => s.id).filter((id) => want.has(id));
    sections = picked.length ? picked : allSections();
  }

  const format: BrandFormat =
    typeof src.format === 'string' && BRAND_FORMATS.some((f) => f.id === src.format)
      ? (src.format as BrandFormat)
      : dflt.format;

  const brand = typeof src.brand === 'string' ? cleanText(src.brand, 60) : dflt.brand;
  const tagline = typeof src.tagline === 'string' ? cleanText(src.tagline, 200) : dflt.tagline;

  let version = dflt.version;
  const rv = src.version;
  if (typeof rv === 'string') version = rv.trim().slice(0, 16) || '1.0';
  else if (typeof rv === 'number' && Number.isFinite(rv)) version = String(rv).slice(0, 16);

  return { brand, tagline, style: styleId, format, colors, fonts, sections, version };
}

// ---------- узлы и геометрия ----------

type NodeBase = {
  id: string;
  type: SceneNode['type'];
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  radius: number;
};

function baseNode(type: SceneNode['type'], name: string, x: number, y: number, w: number, h: number): NodeBase {
  return {
    id: newId('bb'),
    type,
    name,
    x: r2(x),
    y: r2(y),
    w: r2(Math.max(0, w)),
    h: r2(Math.max(0, h)),
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: null,
    stroke: null,
    strokeWidth: 1,
    radius: 0
  };
}

interface RectOpts {
  radius?: number;
  stroke?: string | null;
  strokeWidth?: number;
  shadow?: string;
  rotation?: number;
  opacity?: number;
  name?: string;
}

interface TextOpts {
  size: number;
  family: string;
  fill: string;
  weight?: number;
  align?: 'left' | 'center' | 'right';
  lh?: number;
  ls?: number;
  rotation?: number;
  name?: string;
}

interface Kit {
  W: number;
  H: number;
  M: number;
  C: number;
  s: number;
  cols: Record<string, string>;
  nodes: SceneNode[];
  rect(x: number, y: number, w: number, h: number, fill: string | null, o?: RectOpts): SceneNode;
  ell(x: number, y: number, w: number, h: number, fill: string | null, o?: RectOpts): SceneNode;
  line(x: number, y: number, w: number, h: number, stroke: string, sw: number, o?: { rotation?: number; name?: string }): SceneNode;
  rotLine(cx: number, cy: number, len: number, deg: number, stroke: string, sw: number, name?: string): SceneNode;
  text(x: number, y: number, w: number, str: string, o: TextOpts): TextNode;
}

function makeKit(W: number, H: number, M: number, C: number, s: number, st: BrandBookSettings): Kit {
  const cols = colorMap(st);
  const nodes: SceneNode[] = [];

  const rect = (x: number, y: number, w: number, h: number, fill: string | null, o: RectOpts = {}): SceneNode => {
    const n = {
      ...baseNode('rect', o.name ?? 'Прямоугольник', x, y, w, h),
      fill,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.strokeWidth ?? 1),
      radius: r2(Math.max(0, o.radius ?? 0)),
      rotation: r2(o.rotation ?? 0),
      opacity: o.opacity ?? 1,
      ...(o.shadow ? { shadow: o.shadow } : {})
    };
    nodes.push(n as unknown as SceneNode);
    return n as unknown as SceneNode;
  };

  const ell = (x: number, y: number, w: number, h: number, fill: string | null, o: RectOpts = {}): SceneNode => {
    const n = {
      ...baseNode('ellipse', o.name ?? 'Эллипс', x, y, w, h),
      fill,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.strokeWidth ?? 1),
      rotation: r2(o.rotation ?? 0),
      opacity: o.opacity ?? 1
    };
    nodes.push(n as unknown as SceneNode);
    return n as unknown as SceneNode;
  };

  const line = (x: number, y: number, w: number, h: number, stroke: string, sw: number, o: { rotation?: number; name?: string } = {}): SceneNode => {
    const n = {
      ...baseNode('line', o.name ?? 'Линия', x, y, w, h),
      fill: null,
      stroke,
      strokeWidth: r2(Math.max(0.5, sw)),
      rotation: r2(o.rotation ?? 0)
    };
    nodes.push(n as unknown as SceneNode);
    return n as unknown as SceneNode;
  };

  const rotLine = (cx: number, cy: number, len: number, deg: number, stroke: string, sw: number, name?: string): SceneNode =>
    line(cx - len / 2, cy, len, 0, stroke, sw, { rotation: deg, name: name ?? 'Линия под углом' });

  const text = (x: number, y: number, w: number, str: string, o: TextOpts): TextNode => {
    const size = r2(Math.max(1, o.size));
    const lh = o.lh ?? 1.25;
    const lines = String(str).split('\n').length;
    const n = {
      ...baseNode('text', o.name ?? 'Текст', x, y, w, lines * size * lh),
      type: 'text' as const,
      fill: o.fill,
      stroke: null,
      strokeWidth: 1,
      text: String(str),
      fontSize: size,
      fontWeight: o.weight ?? 400,
      fontFamily: o.family,
      align: o.align ?? 'left',
      lineHeight: lh,
      rotation: r2(o.rotation ?? 0),
      ...(o.ls ? { letterSpacing: r2(o.ls) } : {})
    };
    nodes.push(n as unknown as SceneNode);
    return n as unknown as TextNode;
  };

  return { W, H, M, C, s, cols, nodes, rect, ell, line, rotLine, text };
}

type Box = { x: number; y: number; w: number; h: number };

function rotateBox(b: Box, deg: number): Box {
  if (!deg) return b;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h]
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of pts) {
    const dx = px - cx;
    const dy = py - cy;
    const x = cx + dx * cos - dy * sin;
    const y = cy + dx * sin + dy * cos;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function nodeBox(n: SceneNode): Box {
  if (n.type === 'line') {
    const x = Math.min(n.x, n.x + n.w);
    const y = Math.min(n.y, n.y + n.h);
    const b = { x, y, w: Math.abs(n.w), h: Math.abs(n.h) };
    return rotateBox(b, n.rotation);
  }
  let h = n.h;
  let w = n.w;
  if (n.type === 'text') {
    const t = n as TextNode;
    const lines = String(t.text ?? '').split('\n');
    h = lines.length * (Number.isFinite(t.fontSize) ? t.fontSize : 0) * (Number.isFinite(t.lineHeight) ? t.lineHeight : 1);
    w = Math.max(w, estWidth(String(t.text ?? ''), Number.isFinite(t.fontSize) ? t.fontSize : 0) * 1.06);
  }
  return rotateBox({ x: n.x, y: n.y, w, h }, n.rotation);
}

/** Габарит группы узлов (с учётом вложенности и поворота). */
function boundsOf(nodes: SceneNode[]): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (n: SceneNode): void => {
    if (!n || typeof n !== 'object' || n.visible === false) return;
    const b = nodeBox(n);
    if (Number.isFinite(b.x) && Number.isFinite(b.y)) {
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    const kids = (n as { children?: unknown }).children;
    if (Array.isArray(kids)) for (const c of kids) walk(c as SceneNode);
  };
  for (const n of nodes) walk(n);
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Копия узлов логотипа: новые id, без anim/cms/layerId, с масштабом. */
function cloneLogo(nodes: SceneNode[], dx: number, dy: number, scale = 1): SceneNode[] {
  const sc = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const dd = { x: Number.isFinite(dx) ? dx : 0, y: Number.isFinite(dy) ? dy : 0 };
  const walk = (n: SceneNode): SceneNode => {
    const copy: Record<string, unknown> = { ...n };
    delete copy.anim;
    delete copy.cms;
    delete copy.layerId;
    copy.id = newId('bb');
    copy.x = r2(n.x * sc + dd.x);
    copy.y = r2(n.y * sc + dd.y);
    copy.w = r2(Math.max(0, n.w * sc));
    copy.h = r2(Math.max(0, n.h * sc));
    copy.rotation = Number.isFinite(n.rotation) ? n.rotation : 0;
    copy.opacity = Number.isFinite(n.opacity) ? n.opacity : 1;
    copy.visible = n.visible !== false;
    copy.locked = false;
    copy.fill = typeof n.fill === 'string' ? n.fill : null;
    copy.stroke = typeof n.stroke === 'string' ? n.stroke : null;
    copy.strokeWidth = r2(Math.max(0, (Number.isFinite(n.strokeWidth) ? n.strokeWidth : 1) * sc));
    copy.radius = r2(Math.max(0, (Number.isFinite(n.radius) ? n.radius : 0) * sc));
    if (typeof n.letterSpacing === 'number' && Number.isFinite(n.letterSpacing)) {
      copy.letterSpacing = r2(n.letterSpacing * sc);
    }
    if (n.type === 'text') {
      const t = n as TextNode;
      copy.fontSize = r2(Math.max(1, (Number.isFinite(t.fontSize) ? t.fontSize : 16) * sc));
      copy.lineHeight = Number.isFinite(t.lineHeight) ? t.lineHeight : 1.25;
    }
    const kids = (n as { children?: unknown }).children;
    if (Array.isArray(kids)) copy.children = (kids as SceneNode[]).map(walk);
    return copy as unknown as SceneNode;
  };
  // path с локальными координатами exportSvg рисует без сдвига — в логотип не берём
  const keep = (n: SceneNode): boolean => {
    if (!n || typeof n !== 'object' || n.visible === false) return false;
    if (n.type === 'path' && (n as { pathLocal?: boolean }).pathLocal !== false) return false;
    return true;
  };
  return nodes.filter(keep).map(walk);
}

/** Вписывает логотип в прямоугольник и добавляет клоны на страницу. */
function placeLogo(k: Kit, logo: SceneNode[], boxX: number, boxY: number, boxW: number, boxH: number): void {
  const b = boundsOf(logo);
  if (!b || b.w <= 0 || b.h <= 0) return;
  const raw = Math.min((boxW * 0.98) / b.w, (boxH * 0.98) / b.h);
  const scale = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 4) : 1;
  const w = b.w * scale;
  const h = b.h * scale;
  const dx = boxX + (boxW - w) / 2 - b.x * scale;
  const dy = boxY + (boxH - h) / 2 - b.y * scale;
  for (const n of cloneLogo(logo, dx, dy, scale)) k.nodes.push(n);
}

// ---------- каркас внутренних страниц ----------

interface Chrome {
  workTop: number;
  workBottom: number;
}

function buildChrome(k: Kit, title: string, pageNum: number, st: BrandBookSettings): Chrome {
  const { W, H, M, C, s, cols } = k;
  const brand = st.brand || 'Бренд';
  const headFs = Math.max(1, 12 * s);
  const headY = M;
  const headLeft = fitOneLine('БРЕНД-БУК · ' + brand.toUpperCase(), headFs, C * 0.46);
  k.text(M, headY, C * 0.46, headLeft, {
    size: headFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.2,
    ls: 1.2 * s,
    name: 'Шапка · бренд-бук'
  });
  k.text(M + C * 0.5, headY, C * 0.5, fitOneLine(title, headFs, C * 0.5), {
    size: headFs,
    family: st.fonts.body,
    fill: cols.muted,
    align: 'right',
    lh: 1.2,
    name: 'Шапка · раздел'
  });
  const lineY = headY + headFs * 1.2 + 8 * s;
  k.rect(M, lineY, C, Math.max(1, 1 * s), cols.line, { name: 'Шапка · линия' });

  const titleFs = 48 * s;
  const titleY = M + 34 * s;
  k.text(M, titleY, C, fitOneLine(title, titleFs, C), {
    size: titleFs,
    weight: 800,
    family: st.fonts.heading,
    fill: cols.text,
    lh: 1.1,
    name: 'Заголовок страницы'
  });
  const workTop = titleY + titleFs * 1.1 + 22 * s;

  const footFs = Math.max(1, 11 * s);
  const footY = H - M - footFs * 1.15;
  k.text(M, footY, C * 0.46, fitOneLine(brand + ' · версия ' + st.version, footFs, C * 0.46), {
    size: footFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.15,
    name: 'Подвал · бренд'
  });
  k.text(M + C * 0.5, footY, C * 0.5, String(pageNum).padStart(2, '0'), {
    size: footFs,
    family: st.fonts.body,
    fill: cols.muted,
    align: 'right',
    lh: 1.15,
    name: 'Подвал · номер'
  });
  return { workTop, workBottom: footY - 16 * s };
}

// ---------- страница «Палитра» ----------

function pageColors(k: Kit, y: number, st: BrandBookSettings): number {
  const { M, C, s, cols } = k;
  const g = 24 * s;
  const rowW = (C - g) / 2;
  const cardH = 128 * s;
  const pad = 18 * s;
  const capH = 12.5 * s * 1.2;
  const capGap = 10 * s;
  const rowGap = 20 * s;
  const list = st.colors;
  const rows = Math.max(1, Math.ceil(list.length / 2));
  for (let i = 0; i < list.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = M + col * (rowW + g);
    const cy = y + row * (cardH + capGap + capH + rowGap);
    const item = list[i];
    const on = textOn(item.hex);
    k.rect(cx, cy, rowW, cardH, item.hex, { radius: 20 * s, name: 'Свотч · ' + item.role });
    const hexH = 13 * s * 1.2;
    const labH = 15 * s * 1.25;
    const hexY = cy + cardH - pad - hexH;
    const labY = hexY - 4 * s - labH;
    k.text(cx + pad, labY, rowW - pad * 2, item.label, {
      size: 15 * s,
      weight: 700,
      family: st.fonts.body,
      fill: on,
      lh: 1.25,
      name: 'Свотч · роль'
    });
    k.text(cx + pad, hexY, rowW - pad * 2, item.hex.toUpperCase(), {
      size: 13 * s,
      family: st.fonts.body,
      fill: on,
      lh: 1.2,
      name: 'Свотч · hex'
    });
    k.text(cx, cy + cardH + capGap, rowW, item.usage, {
      size: 12.5 * s,
      family: st.fonts.body,
      fill: cols.muted,
      lh: 1.2,
      name: 'Свотч · назначение'
    });
  }
  y += rows * (cardH + capGap + capH + rowGap) - rowGap;
  y += 14 * s;
  k.text(M, y, C, 'Цвета используются только из этой палитры', {
    size: 12.5 * s,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.3,
    name: 'Палитра · примечание'
  });
  return y + 12.5 * s * 1.3;
}

// ---------- страница «Типографика» ----------

function firstName(stack: string): string {
  const first = String(stack).split(',')[0]?.trim() ?? '';
  return first.replace(/^['"]|['"]$/g, '') || 'Шрифт';
}

function pageTypography(k: Kit, y: number, st: BrandBookSettings): number {
  const { M, C, s, cols } = k;
  const pad = 28 * s;

  // образец заголовка
  const sampleFs = 84 * s;
  const sampleH = sampleFs * 1.15;
  const capFs = 13 * s;
  const capH = capFs * 1.3;
  const card1H = pad + sampleH + 10 * s + capH + pad;
  k.rect(M, y, C, card1H, cols.surface, { radius: 24 * s, name: 'Карточка · заголовочный шрифт' });
  k.text(M + pad, y + pad, C - pad * 2, 'Аа Бб Вв', {
    size: sampleFs,
    weight: 800,
    family: st.fonts.heading,
    fill: cols.text,
    lh: 1.15,
    name: 'Образец · заголовок'
  });
  k.text(M + pad, y + pad + sampleH + 10 * s, C - pad * 2, 'Заголовочный шрифт: ' + firstName(st.fonts.heading) + ' · вес 800', {
    size: capFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.3,
    name: 'Подпись · заголовочный шрифт'
  });
  y += card1H + 18 * s;

  // образец абзаца
  const paraFs = 17 * s;
  const paraLh = 1.55;
  const paraText =
    'Съешь ещё этих мягких французских булок, да выпей чаю. Бренд говорит с аудиторией спокойно и по делу.';
  const paraChars = Math.max(8, Math.floor((C - pad * 2) / (0.55 * paraFs)));
  const paraLines = splitLines(paraText, paraChars);
  const paraH = paraLines.length * paraFs * paraLh;
  const card2H = pad + paraH + 10 * s + capH + pad;
  k.rect(M, y, C, card2H, cols.surface, { radius: 24 * s, name: 'Карточка · текстовый шрифт' });
  k.text(M + pad, y + pad, C - pad * 2, paraLines.join('\n'), {
    size: paraFs,
    family: st.fonts.body,
    fill: cols.text,
    lh: paraLh,
    name: 'Образец · абзац'
  });
  k.text(M + pad, y + pad + paraH + 10 * s, C - pad * 2, 'Текстовый шрифт: ' + firstName(st.fonts.body) + ' · вес 400', {
    size: capFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.3,
    name: 'Подпись · текстовый шрифт'
  });
  y += card2H + 22 * s;

  // шкала кеглей
  const labFs = 16 * s;
  k.text(M, y, C, 'Шкала кеглей', {
    size: labFs,
    weight: 700,
    family: st.fonts.heading,
    fill: cols.text,
    lh: 1.25,
    name: 'Шкала · заголовок'
  });
  y += labFs * 1.25 + 10 * s;

  const scale: { text: string; fs: number; weight: number; head: boolean; lh: number; spec: string; muted?: boolean }[] = [
    { text: 'Заголовок первого уровня', fs: 40, weight: 800, head: true, lh: 1.1, spec: '40 / 1.1' },
    { text: 'Заголовок второго уровня', fs: 28, weight: 700, head: true, lh: 1.15, spec: '28 / 1.15' },
    { text: 'Заголовок третьего уровня', fs: 22, weight: 700, head: true, lh: 1.2, spec: '22 / 1.2' },
    { text: 'Лид-абзац: коротко о главном', fs: 19, weight: 500, head: false, lh: 1.45, spec: '19 / 1.45' },
    { text: 'Основной текст и описания', fs: 16, weight: 400, head: false, lh: 1.5, spec: '16 / 1.5' },
    { text: 'Подписи и сноски', fs: 13, weight: 500, head: false, lh: 1.4, spec: '13 / 1.4', muted: true }
  ];
  const specW = 92 * s;
  for (const row of scale) {
    const fs = row.fs * s;
    const rowH = fs * row.lh;
    k.text(M, y, C - specW - 8 * s, fitOneLine(row.text, fs, C - specW - 8 * s), {
      size: fs,
      weight: row.weight,
      family: row.head ? st.fonts.heading : st.fonts.body,
      fill: row.muted ? cols.muted : cols.text,
      lh: row.lh,
      name: 'Шкала · ' + row.spec
    });
    k.text(M + C - specW, y, specW, row.spec, {
      size: 12 * s,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'right',
      lh: 1.25,
      name: 'Шкала · спецификация'
    });
    y += rowH + 10 * s;
  }
  return y - 10 * s;
}

// ---------- страница «Сетка и отступы» ----------

function pageSpace(k: Kit, y: number, st: BrandBookSettings, u: number): number {
  const { M, C, s, cols } = k;
  const labelFs = 18 * s;
  const labelH = labelFs * 1.25;
  const label = (txt: string): void => {
    k.text(M, y, C, txt, {
      size: labelFs,
      weight: 700,
      family: st.fonts.heading,
      fill: cols.text,
      lh: 1.25,
      name: 'Блок · ' + txt
    });
    y += labelH + 10 * s;
  };
  const capFs = 12 * s;
  const capH = capFs * 1.2;

  // Шаг 8 px: квадраты реальных размеров (на слайде сжимаются вместе с макетом)
  label('Шаг 8 px');
  const kSq = Math.min(1, s / u);
  const sizes = [8, 16, 24, 32, 48, 64, 96];
  const baseY = y + 96 * kSq;
  const gapSq = 28 * s;
  let sx = M;
  for (const px of sizes) {
    const d = px * kSq;
    const cellW = Math.max(d, 40 * s);
    k.rect(sx, baseY - d, d, d, cols.primary, { radius: Math.min(8, d / 2), name: 'Шаг · ' + px + ' px' });
    k.text(sx, baseY + 8 * s, cellW, String(px), {
      size: capFs,
      family: st.fonts.body,
      fill: cols.muted,
      lh: 1.2,
      name: 'Шаг · подпись'
    });
    sx += cellW + gapSq;
  }
  y += 96 * kSq + 8 * s + capH + 22 * s;

  // Радиусы скругления
  label('Радиусы скругления');
  const rg = 16 * s;
  const rw = (C - 4 * rg) / 5;
  const rh = 64 * s;
  const radii: { r: number; label: string }[] = [
    { r: 0, label: 'r=0' },
    { r: 8, label: 'r=8' },
    { r: 16, label: 'r=16' },
    { r: 24, label: 'r=24' },
    { r: 999, label: 'r=999/2' }
  ];
  radii.forEach((item, i) => {
    const rx = M + i * (rw + rg);
    k.rect(rx, y, rw, rh, cols.surface, {
      radius: item.r === 999 ? 999 : item.r * s,
      stroke: cols.line,
      strokeWidth: Math.max(1, 1.5 * s),
      name: 'Радиус · ' + item.label
    });
    k.text(rx, y + rh + 8 * s, rw, item.label, {
      size: capFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.2,
      name: 'Радиус · подпись'
    });
  });
  y += rh + 8 * s + capH + 22 * s;

  // Сетка 12 колонок
  label('Сетка 12 колонок');
  const gut = 8 * s;
  const colW = (C - 11 * gut) / 12;
  const gh = 96 * s;
  const alphaFill = withAlpha(cols.primary, '24');
  for (let i = 0; i < 12; i++) {
    k.rect(M + i * (colW + gut), y, colW, gh, alphaFill, { radius: 4 * s, name: 'Колонка ' + (i + 1) });
  }
  y += gh + 8 * s;
  k.text(M, y, C, '12 колонок · желоб ' + Math.round(gut) + ' px · поле ' + M + ' px', {
    size: capFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Сетка · подпись'
  });
  y += capH + 22 * s;

  // Тени
  label('Тени');
  const tg = 24 * s;
  const tw = (C - 2 * tg) / 3;
  const th = 72 * s;
  const shadows = [
    { label: 'Карточка', css: '0 8px 24px rgba(16,18,24,0.08)' },
    { label: 'Всплывающая', css: '0 16px 40px rgba(16,18,24,0.16)' },
    { label: 'Жёсткая', css: '4px 4px 0 rgba(11,11,11,0.9)' }
  ];
  shadows.forEach((item, i) => {
    const tx = M + i * (tw + tg);
    k.rect(tx, y, tw, th, cols.surface, { radius: 16 * s, shadow: item.css, name: 'Тень · ' + item.label });
    k.text(tx, y + th + 8 * s, tw, item.label, {
      size: capFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.2,
      name: 'Тень · подпись'
    });
  });
  y += th + 8 * s + capH;
  return y;
}

// ---------- страница «Компоненты» ----------

function pageComponents(k: Kit, y: number, st: BrandBookSettings): number {
  const { M, C, s, cols } = k;
  const pad = 28 * s;
  const btnH = 48 * s;
  const btnFs = 15 * s;
  const btnTextH = btnFs * 1.25;
  const gap1 = 26 * s;
  const fieldLabFs = 12 * s;
  const fieldLabH = fieldLabFs * 1.25;
  const fieldH = 46 * s;
  const fieldFs = 14 * s;
  const chipH = 32 * s;
  const chipFs = 13 * s;
  const togH = 28 * s;
  const chkSize = 20 * s;
  const chkFs = 13 * s;
  const innerH =
    btnH +
    gap1 +
    (fieldLabH + 8 * s) +
    fieldH +
    gap1 +
    chipH +
    22 * s +
    togH +
    22 * s +
    chkSize;
  const cardH = pad + innerH + pad;

  k.rect(M, y, C, cardH, cols.surface, {
    radius: 24 * s,
    shadow: '0 8px 24px rgba(16,18,24,0.08)',
    name: 'Карточка · компоненты'
  });

  const bx = M + pad;
  const innerW = C - pad * 2;
  let cy = y + pad;

  // кнопки
  const bw1 = 190 * s;
  const bw2 = 150 * s;
  const bTy = cy + (btnH - btnTextH) / 2;
  k.rect(bx, cy, bw1, btnH, cols.primary, { radius: 999, name: 'Кнопка · основная' });
  k.text(bx, bTy, bw1, 'Основная кнопка', {
    size: btnFs,
    weight: 600,
    family: st.fonts.body,
    fill: textOn(cols.primary),
    align: 'center',
    lh: 1.25,
    name: 'Кнопка · подпись'
  });
  k.rect(bx + bw1 + 16 * s, cy, bw2, btnH, 'transparent', {
    radius: 999,
    stroke: cols.text,
    strokeWidth: Math.max(1, 1.5 * s),
    name: 'Кнопка · вторичная'
  });
  k.text(bx + bw1 + 16 * s, bTy, bw2, 'Вторичная', {
    size: btnFs,
    weight: 600,
    family: st.fonts.body,
    fill: cols.text,
    align: 'center',
    lh: 1.25,
    name: 'Кнопка · вторичная подпись'
  });
  k.text(bx + bw1 + 16 * s + bw2 + 20 * s, bTy, Math.max(40 * s, 120 * s), 'Ссылка →', {
    size: btnFs,
    weight: 600,
    family: st.fonts.body,
    fill: cols.accent,
    lh: 1.25,
    name: 'Ссылка'
  });
  cy += btnH + gap1;

  // поле ввода
  k.text(bx, cy, innerW, 'Поле ввода', {
    size: fieldLabFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Поле · подпись'
  });
  cy += fieldLabH + 8 * s;
  const fw = Math.min(320 * s, innerW);
  k.rect(bx, cy, fw, fieldH, cols.bg, {
    radius: 12 * s,
    stroke: cols.line,
    strokeWidth: Math.max(1, 1.5 * s),
    name: 'Поле ввода'
  });
  k.text(bx + 14 * s, cy + (fieldH - fieldFs * 1.25) / 2, fw - 28 * s, 'Введите имя', {
    size: fieldFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Поле · плейсхолдер'
  });
  cy += fieldH + gap1;

  // чип
  const chipW = 112 * s;
  k.rect(bx, cy, chipW, chipH, cols.bg, {
    radius: 999,
    stroke: cols.line,
    strokeWidth: Math.max(1, 1.5 * s),
    name: 'Чип'
  });
  k.text(bx, cy + (chipH - chipFs * 1.25) / 2, chipW, 'Чип', {
    size: chipFs,
    weight: 600,
    family: st.fonts.body,
    fill: cols.text,
    align: 'center',
    lh: 1.25,
    name: 'Чип · подпись'
  });
  cy += chipH + 22 * s;

  // переключатель
  const togW = 48 * s;
  k.rect(bx, cy, togW, togH, cols.primary, { radius: 999, name: 'Переключатель' });
  k.ell(bx + togW - 4 * s - 20 * s, cy + 4 * s, 20 * s, 20 * s, textOn(cols.primary), {
    name: 'Переключатель · бегунок'
  });
  k.text(bx + togW + 14 * s, cy + (togH - chipFs * 1.25) / 2, 240 * s, 'Включено', {
    size: chipFs,
    family: st.fonts.body,
    fill: cols.text,
    lh: 1.25,
    name: 'Переключатель · подпись'
  });
  cy += togH + 22 * s;

  // чекбокс
  const chkColor = textOn(cols.primary);
  k.rect(bx, cy, chkSize, chkSize, cols.primary, { radius: 6 * s, name: 'Чекбокс' });
  k.line(bx + 4 * s, cy + 10 * s, 4.5 * s, 4.5 * s, chkColor, Math.max(1, 2.5 * s), {
    name: 'Чекбокс · галочка'
  });
  k.rotLine(bx + 12.25 * s, cy + 9.75 * s, 12.1 * s, -51.7, chkColor, Math.max(1, 2.5 * s), 'Чекбокс · галочка');
  k.text(bx + chkSize + 12 * s, cy + (chkSize - chkFs * 1.25) / 2, Math.max(40 * s, innerW - chkSize - 12 * s), 'Согласен с условиями', {
    size: chkFs,
    family: st.fonts.body,
    fill: cols.text,
    lh: 1.25,
    name: 'Чекбокс · подпись'
  });
  return y + cardH;
}

// ---------- страница «Правила и тон» ----------

function pageRules(k: Kit, y: number, st: BrandBookSettings): number {
  const { M, C, s, cols } = k;
  const g = 28 * s;
  const colW = (C - g) / 2;
  const dot = 8 * s;
  const itemFs = 15 * s;
  const itemLh = 1.4;
  const itemH = itemFs * itemLh;
  const headFs = 18 * s;
  const headH = headFs * 1.25;

  const say = ['Ясно и по делу', 'Помогаем выбрать', 'Уважаем время', 'Говорим о пользе'];
  const dont = ['Воды и общих слов', 'Давим и торопим', 'Растягиваем текст', 'Хвалим себя'];

  const column = (x: number, head: string, items: string[], dotFill: string, textFill: string): number => {
    let cy = y;
    k.text(x, cy, colW, head, {
      size: headFs,
      weight: 700,
      family: st.fonts.heading,
      fill: textFill,
      lh: 1.25,
      name: 'Колонка · ' + head
    });
    cy += headH + 14 * s;
    for (const it of items) {
      k.ell(x, cy + (itemH - dot) / 2, dot, dot, dotFill, { name: 'Точка' });
      k.text(x + dot + 12 * s, cy, colW - dot - 12 * s, it, {
        size: itemFs,
        family: st.fonts.body,
        fill: textFill,
        lh: itemLh,
        name: 'Пункт · ' + head
      });
      cy += itemH + 12 * s;
    }
    return cy;
  };

  const c1 = column(M, 'Говорим', say, cols.primary, cols.text);
  column(M + colW + g, 'Не говорим', dont, cols.line, cols.muted);
  y = c1 + 8 * s;

  const cg = 20 * s;
  const cardW = (C - 2 * cg) / 3;
  const pad = 20 * s;
  const innerW = cardW - pad * 2;
  const numFs = 26 * s;
  const numH = numFs * 1.15;
  const tFs = 17 * s;
  const tLh = 1.2;
  const dFs = 12.5 * s;
  const dLh = 1.4;
  const rules = [
    { n: '01', t: 'Цвета — только из палитры', d: 'Основной, акцент и фон — всё с этой страницы.' },
    { n: '02', t: 'Два шрифта и чистая шкала', d: 'Заголовки и текст — по шкале кеглей, без самодеятельности.' },
    { n: '03', t: 'Воздух и шаг 8 px', d: 'Отступы и размеры кратны восьми, вокруг блоков — поле.' }
  ];
  const titleChars = Math.max(6, Math.floor(innerW / (0.55 * tFs)));
  const descChars = Math.max(8, Math.floor(innerW / (0.55 * dFs)));
  let cardH = 0;
  const laid = rules.map((r) => {
    const tl = splitLines(r.t, titleChars);
    const dl = splitLines(r.d, descChars);
    const h = pad + numH + 8 * s + tl.length * tFs * tLh + 8 * s + dl.length * dFs * dLh + pad;
    if (h > cardH) cardH = h;
    return { ...r, tl, dl };
  });
  laid.forEach((r, i) => {
    const cx = M + i * (cardW + cg);
    k.rect(cx, y, cardW, cardH, cols.surface, { radius: 20 * s, name: 'Правило ' + r.n });
    let cy = y + pad;
    k.text(cx + pad, cy, innerW, r.n, {
      size: numFs,
      weight: 800,
      family: st.fonts.heading,
      fill: cols.primary,
      lh: 1.15,
      name: 'Правило · номер'
    });
    cy += numH + 8 * s;
    k.text(cx + pad, cy, innerW, r.tl.join('\n'), {
      size: tFs,
      weight: 700,
      family: st.fonts.heading,
      fill: cols.text,
      lh: tLh,
      name: 'Правило · заголовок'
    });
    cy += r.tl.length * tFs * tLh + 8 * s;
    k.text(cx + pad, cy, innerW, r.dl.join('\n'), {
      size: dFs,
      family: st.fonts.body,
      fill: cols.muted,
      lh: dLh,
      name: 'Правило · пояснение'
    });
  });
  y += cardH + 20 * s;
  k.text(M, y, C, 'Этот бренд-бук собран в Project Tor · версия ' + st.version, {
    size: 12 * s,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.3,
    name: 'Правила · подпись'
  });
  return y + 12 * s * 1.3;
}

// ---------- страница «Логотип и знак» ----------

function monogram(k: Kit, st: BrandBookSettings, x: number, y: number, size: number, textHex?: string): void {
  const brand = st.brand || 'Бренд';
  k.rect(x, y, size, size, k.cols.primary, { radius: size * 0.24, name: 'Монограмма' });
  const fs = size * 0.4;
  k.text(x, y + (size - fs * 1.15) / 2, size, initialsOf(brand), {
    size: fs,
    weight: 800,
    family: st.fonts.heading,
    fill: textHex ?? textOn(k.cols.primary),
    align: 'center',
    lh: 1.15,
    name: 'Монограмма · буквы'
  });
}

function pageLogo(k: Kit, y: number, st: BrandBookSettings, logo: SceneNode[]): number {
  const { M, C, s, cols } = k;
  const brand = st.brand || 'Бренд';
  const labelFs = 18 * s;
  const labelH = labelFs * 1.25;
  const label = (txt: string): void => {
    k.text(M, y, C, txt, {
      size: labelFs,
      weight: 700,
      family: st.fonts.heading,
      fill: cols.text,
      lh: 1.25,
      name: 'Блок · ' + txt
    });
    y += labelH + 10 * s;
  };
  const capFs = 13 * s;
  const capH = capFs * 1.25;
  const hasLogo = logo.length > 0;
  const monoSize = 96 * s;

  // Блок 1 — основной логотип
  label('Основной логотип');
  const card1H = hasLogo ? 220 * s : 176 * s;
  k.rect(M, y, C, card1H, cols.surface, { radius: 24 * s, name: 'Карточка · основной логотип' });
  if (hasLogo) {
    placeLogo(k, logo, M + C * 0.15, y + card1H * 0.2, C * 0.7, card1H * 0.6);
  } else {
    const pad = 32 * s;
    const gap = 26 * s;
    const avail = Math.max(60 * s, C - pad * 2 - monoSize - gap);
    const fs = Math.max(16 * s, Math.min(44 * s, (avail * 0.92) / (0.55 * Math.max(1, brand.length))));
    const textW = Math.min(avail, estWidth(brand, fs) * 1.05 + 4);
    const groupW = monoSize + gap + textW;
    const gx = M + Math.max(pad, (C - groupW) / 2);
    const monoY = y + (card1H - monoSize) / 2;
    monogram(k, st, gx, monoY, monoSize);
    k.text(gx + monoSize + gap, y + (card1H - fs * 1.15) / 2, textW, brand, {
      size: fs,
      weight: 800,
      family: st.fonts.heading,
      fill: cols.text,
      lh: 1.15,
      name: 'Логотип · название'
    });
  }
  y += card1H + 18 * s;

  // Блок 2 — охранное поле
  label('Охранное поле');
  const card2H = 150 * s;
  k.rect(M, y, C, card2H, cols.surface, { radius: 24 * s, name: 'Карточка · охранное поле' });
  {
    const cx = M + C / 2;
    const cy = y + card2H / 2;
    const markH = hasLogo ? 52 * s : 56 * s;
    const markW = hasLogo ? Math.min(C * 0.4, 300 * s) : 56 * s;
    const clear = markH / 2;
    const frameW = markW + 2 * clear;
    const frameH = markH + 2 * clear;
    const frameX = cx - frameW / 2;
    const frameY = cy - frameH / 2;
    k.rect(frameX, frameY, frameW, frameH, 'transparent', {
      radius: 12 * s,
      stroke: cols.line,
      strokeWidth: Math.max(1, 1.5 * s),
      name: 'Охранное поле · рамка'
    });
    if (hasLogo) placeLogo(k, logo, cx - markW / 2, cy - markH / 2, markW, markH);
    else monogram(k, st, cx - markW / 2, cy - markH / 2, markW);
    const xFs = 12 * s;
    const xH = xFs * 1.25;
    k.text(cx - 20 * s, frameY - xH - 2 * s, 40 * s, '×', {
      size: xFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.25,
      name: 'Охранное поле · ×'
    });
    k.text(cx - 20 * s, frameY + frameH + 2 * s, 40 * s, '×', {
      size: xFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.25,
      name: 'Охранное поле · ×'
    });
    k.text(frameX - 30 * s, cy - xH / 2, 24 * s, '×', {
      size: xFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.25,
      name: 'Охранное поле · ×'
    });
    k.text(frameX + frameW + 6 * s, cy - xH / 2, 24 * s, '×', {
      size: xFs,
      family: st.fonts.body,
      fill: cols.muted,
      align: 'center',
      lh: 1.25,
      name: 'Охранное поле · ×'
    });
  }
  y += card2H + 10 * s;
  k.text(M, y, C, 'Минимальное охранное поле — половина высоты знака', {
    size: capFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Охранное поле · подпись'
  });
  y += capH + 20 * s;

  // Блок 3 — минимальный размер
  label('Минимальный размер');
  {
    const maxS = 64 * s;
    const items = [64, 40, 24];
    const gapI = 36 * s;
    let ix = M;
    for (const px of items) {
      const d = px * s;
      const cellW = Math.max(d, 44 * s);
      const ty = y + maxS - d;
      if (hasLogo) placeLogo(k, logo, ix + (cellW - d) / 2, ty, d, d);
      else monogram(k, st, ix + (cellW - d) / 2, ty, d);
      k.text(ix, y + maxS + 10 * s, cellW, px + ' px', {
        size: 12 * s,
        family: st.fonts.body,
        fill: cols.muted,
        lh: 1.2,
        name: 'Размер · подпись'
      });
      ix += cellW + gapI;
    }
  }
  y += 64 * s + 10 * s + 12 * s * 1.2 + 10 * s;
  k.text(M, y, C, 'Не меньше 24 px по высоте', {
    size: capFs,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Размер · подпись'
  });
  y += capH + 20 * s;

  // Блок 4 — так нельзя
  label('Так нельзя');
  {
    const tg = 16 * s;
    const tw = (C - 3 * tg) / 4;
    const th = 120 * s;
    const tiles = ['Не растягивать', 'Не наклонять', 'Не менять цвет', 'Не на пёстром фоне'];
    const crossStroke = '#E5484D';
    for (let i = 0; i < 4; i++) {
      const tx = M + i * (tw + tg);
      k.rect(tx, y, tw, th, cols.surface, { radius: 16 * s, name: 'Плитка · ' + tiles[i] });
      const cx = tx + tw / 2;
      const cy = y + th / 2;
      if (i === 0) {
        const w = Math.min(tw - 24 * s, 120 * s);
        const h = Math.min(40 * s, th - 48 * s);
        const mx = cx - w / 2;
        const my = cy - h / 2;
        k.rect(mx, my, w, h, cols.primary, { radius: 8 * s, name: 'Искажение · растянуто' });
        const fs = Math.min(h * 0.5, w * 0.2);
        k.text(mx, my + (h - fs * 1.15) / 2, w, initialsOf(brand), {
          size: fs,
          weight: 800,
          family: st.fonts.heading,
          fill: textOn(cols.primary),
          align: 'center',
          lh: 1.15,
          name: 'Искажение · буквы'
        });
      } else if (i === 1 || i === 2) {
        const d = Math.min(56 * s, tw - 48 * s, th - 48 * s);
        const fill = i === 1 ? cols.primary : cols.accent;
        const fs = d * 0.4;
        k.rect(cx - d / 2, cy - d / 2, d, d, fill, {
          radius: d * 0.24,
          rotation: i === 1 ? 16 : 0,
          name: i === 1 ? 'Искажение · наклон' : 'Искажение · цвет'
        });
        k.text(cx - d / 2, cy - (fs * 1.15) / 2, d, initialsOf(brand), {
          size: fs,
          weight: 800,
          family: st.fonts.heading,
          fill: i === 1 ? textOn(fill) : fill,
          align: 'center',
          rotation: i === 1 ? 16 : 0,
          lh: 1.15,
          name: 'Искажение · буквы'
        });
      } else {
        const bx0 = tx + 14 * s;
        const by0 = y + 14 * s;
        const bw0 = tw - 28 * s;
        const bh0 = th - 28 * s;
        const bands = [cols.accent, cols.primary, cols.text, cols.line];
        for (let b = 0; b < 4; b++) {
          k.rect(bx0 + (bw0 * b) / 4, by0, bw0 / 4, bh0, bands[b], { name: 'Искажение · пёстрый фон' });
        }
        const d = Math.min(56 * s, bh0 - 16 * s);
        k.rect(cx - d / 2, cy - d / 2, d, d, cols.surface, { radius: d * 0.24, name: 'Искажение · знак' });
        k.text(cx - d / 2, cy - (d * 0.4 * 1.15) / 2, d, initialsOf(brand), {
          size: d * 0.4,
          weight: 800,
          family: st.fonts.heading,
          fill: textOn(cols.surface),
          align: 'center',
          lh: 1.15,
          name: 'Искажение · буквы'
        });
      }
      // крест поверх плитки
      const len = Math.min(tw, th) * 0.46;
      const sw = Math.max(2, 4 * s);
      k.rotLine(cx, cy, len, 45, crossStroke, sw, 'Нельзя · крест');
      k.rotLine(cx, cy, len, -45, crossStroke, sw, 'Нельзя · крест');
      k.text(tx, y + th + 10 * s, tw, tiles[i], {
        size: 12.5 * s,
        family: st.fonts.body,
        fill: cols.muted,
        align: 'center',
        lh: 1.2,
        name: 'Плитка · подпись'
      });
    }
    y += th + 10 * s + 12.5 * s * 1.2;
  }
  return y;
}

// ---------- сборка страниц ----------

export function brandBookPages(settings: BrandBookSettings, opts?: { logo?: SceneNode[] }): BrandPage[] {
  const st = normalizeBrandBook(settings);
  const fm = formatOf(st.format);
  const logo = Array.isArray(opts?.logo) ? opts.logo.filter((n) => !!n && typeof n === 'object') : [];
  const bg = colorMap(st).bg;
  const pages: BrandPage[] = [];

  pages.push({ id: 'cover', title: 'Обложка', w: fm.w, h: fm.h, background: bg, nodes: coverNodes(fm, st, logo) });

  for (const sec of BRAND_SECTIONS) {
    if (!st.sections.includes(sec.id)) continue;
    pages.push({
      id: sec.id,
      title: sec.label,
      w: fm.w,
      h: fm.h,
      background: bg,
      nodes: internalNodes(sec.id, sec.label, st, fm, logo)
    });
  }
  return pages;
}

function internalNodes(id: BrandSection, title: string, st: BrandBookSettings, fm: { w: number; h: number }, logo: SceneNode[]): SceneNode[] {
  const u = Math.min(fm.w / 900, fm.h / 1273);
  const build = (s: number): { nodes: SceneNode[]; endY: number; workTop: number; workBottom: number } => {
    const W = fm.w;
    const H = fm.h;
    const M = Math.round(W * 0.07);
    const C = W - 2 * M;
    const k = makeKit(W, H, M, C, s, st);
    const secIdx = BRAND_SECTIONS.findIndex((x) => x.id === id);
    const pageNum = secIdx + 2;
    const chrome = buildChrome(k, title, pageNum, st);
    let y = chrome.workTop;
    if (id === 'logo') y = pageLogo(k, y, st, logo);
    else if (id === 'colors') y = pageColors(k, y, st);
    else if (id === 'typography') y = pageTypography(k, y, st);
    else if (id === 'space') y = pageSpace(k, y, st, u);
    else if (id === 'components') y = pageComponents(k, y, st);
    else if (id === 'rules') y = pageRules(k, y, st);
    return { nodes: k.nodes, endY: y, workTop: chrome.workTop, workBottom: chrome.workBottom };
  };
  let s = u;
  let res = build(s);
  for (let i = 0; i < 6 && res.endY > res.workBottom + 0.5; i++) {
    const avail = Math.max(1, res.workBottom - res.workTop);
    const need = Math.max(1, res.endY - res.workTop);
    const next = Math.max(0.12 * u, s * (avail / need) * 0.995);
    if (!(next < s - 0.0005)) break;
    s = next;
    res = build(s);
  }
  return res.nodes;
}

function coverNodes(fm: { w: number; h: number }, st: BrandBookSettings, logo: SceneNode[]): SceneNode[] {
  const W = fm.w;
  const H = fm.h;
  const u = Math.min(W / 900, H / 1273);
  const M = Math.round(W * 0.07);
  const C = W - 2 * M;
  const k = makeKit(W, H, M, C, u, st);
  const cols = k.cols;
  const brand = st.brand || 'Бренд';

  // декоративный круг в правом верхнем углу — выходит за холст намеренно
  const d = W * 0.38;
  k.ell(W - d * 0.62, -d * 0.28, d, d, cols.accent, { name: 'Декоративный круг' });

  const labelFs = 13 * u;
  let topBottom = M + 76 * u;
  if (logo.length) {
    const logoBoxH = H * 0.34;
    placeLogo(k, logo, M, M, C, logoBoxH);
    const labelY = M + logoBoxH + 14 * u;
    k.text(M, labelY, Math.min(C, 320 * u), 'БРЕНД-БУК', {
      size: labelFs,
      family: st.fonts.body,
      fill: cols.muted,
      lh: 1.3,
      ls: 1.5 * u,
      name: 'Обложка · подпись'
    });
    topBottom = labelY + labelFs * 1.3;
  } else {
    const mono = 76 * u;
    k.rect(M, M, mono, mono, cols.primary, { radius: 18 * u, name: 'Монограмма' });
    k.text(M, M + (mono - 30 * u * 1.15) / 2, mono, initialsOf(brand), {
      size: 30 * u,
      weight: 800,
      family: st.fonts.heading,
      fill: textOn(cols.primary),
      align: 'center',
      lh: 1.15,
      name: 'Монограмма · буквы'
    });
    k.text(M + mono + 18 * u, M + (mono - labelFs * 1.3) / 2, Math.min(C - mono - 18 * u, 320 * u), 'БРЕНД-БУК', {
      size: labelFs,
      family: st.fonts.body,
      fill: cols.muted,
      lh: 1.3,
      ls: 1.5 * u,
      name: 'Обложка · подпись'
    });
    topBottom = M + mono;
  }

  // название: максимум 2 строки, кегль уменьшается под длину
  let brandFs = 96 * u;
  const minBrandFs = 22 * u;
  const words = brand.split(/\s+/).filter(Boolean);
  const longest = words.reduce((m, w) => Math.max(m, w.length), 1);
  for (let i = 0; i < 30; i++) {
    const mc = Math.max(1, Math.floor(C / (0.55 * brandFs)));
    if (splitLines(brand, mc).length <= 2 && longest <= mc) break;
    if (brandFs <= minBrandFs) break;
    brandFs = Math.max(minBrandFs, brandFs * 0.93);
  }
  brandFs = r2(brandFs);
  const brandChars = Math.max(1, Math.floor(C / (0.55 * brandFs)));
  const brandLines = splitLines(brand, brandChars);
  const brandH = brandLines.length * brandFs * 1.05;

  const tagFs = 22 * u;
  let tagLines: string[] = [];
  if (st.tagline) {
    const tagChars = Math.max(8, Math.floor(C / (0.55 * tagFs)));
    tagLines = splitLines(st.tagline, tagChars);
  }
  const tagH = tagLines.length * tagFs * 1.35;
  const blockH = brandH + (tagLines.length ? 24 * u + tagH : 0);

  const bottomLineY = H - M - 44 * u;
  let brandY = Math.min(H * 0.52, bottomLineY - 26 * u - blockH);
  brandY = Math.max(brandY, topBottom + 26 * u);

  k.text(M, brandY, C, brandLines.join('\n'), {
    size: brandFs,
    weight: 900,
    family: st.fonts.heading,
    fill: cols.text,
    lh: 1.05,
    name: 'Обложка · название'
  });

  if (tagLines.length) {
    k.text(M, brandY + brandH + 24 * u, C, tagLines.join('\n'), {
      size: tagFs,
      family: st.fonts.body,
      fill: cols.muted,
      lh: 1.35,
      name: 'Обложка · слоган'
    });
  }

  const lineW = Math.min(C * 0.16, 140 * u);
  k.rect(M, bottomLineY, lineW, Math.max(1, 2 * u), cols.line, { name: 'Обложка · линия' });
  k.text(M, bottomLineY + 12 * u, C, 'Версия ' + st.version, {
    size: 13 * u,
    family: st.fonts.body,
    fill: cols.muted,
    lh: 1.25,
    name: 'Обложка · версия'
  });
  return k.nodes;
}

// ---------- применение к документу ----------

function logoNodesFrom(doc: Document, logoIds: unknown): SceneNode[] {
  const out: SceneNode[] = [];
  if (!Array.isArray(logoIds)) return out;
  for (const id of logoIds) {
    if (typeof id !== 'string' || !id) continue;
    if (out.some((n) => n.id === id)) continue;
    const n = findNode(doc, id);
    if (n) out.push(n);
  }
  return out;
}

function stripUndefined(v: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) if (val !== undefined) out[k] = val;
  return out;
}

export function applyBrandBook(
  doc: Document,
  opts?: Partial<BrandBookSettings> & { logoIds?: string[] }
): { doc: Document; pages: string[]; log: string[] } {
  const o = opts && typeof opts === 'object' ? (opts as Record<string, unknown>) : {};
  const base = doc.brandbook && typeof doc.brandbook === 'object' ? (doc.brandbook as Record<string, unknown>) : {};
  const settings = normalizeBrandBook({ ...base, ...stripUndefined(o) }, doc);
  const logo = logoNodesFrom(doc, o.logoIds);
  const pages = brandBookPages(settings, { logo });

  const synced = syncActiveSheet(ensureSheets(doc));
  const list: Sheet[] = Array.isArray(synced.sheets) ? synced.sheets.slice() : [];
  const isBB = (name: string): boolean => typeof name === 'string' && name.startsWith(BRAND_SHEET_PREFIX);
  // активный лист бренд-бука при пересборке уходит — активность переедет на обложку
  const kept = list.filter((s) => !isBB(s.name));
  const added: Sheet[] = [];
  for (const p of pages) {
    const used = new Set<string>([...kept.map((s) => s.id), ...added.map((s) => s.id)]);
    let n = kept.length + added.length + 1;
    while (used.has('sheet_' + n)) n += 1;
    added.push({
      id: 'sheet_' + n,
      name: BRAND_SHEET_PREFIX + p.title,
      w: p.w,
      h: p.h,
      background: p.background,
      nodes: p.nodes
    });
  }
  const cover = added[0];
  const sheets = [...kept, ...added];
  const next: Document = {
    ...synced,
    sheets,
    activeSheetId: cover.id,
    nodes: cover.nodes,
    size: { w: cover.w, h: cover.h },
    background: cover.background,
    brandbook: settings
  };
  const log = [
    'Бренд-бук «' + (settings.brand || 'Бренд') + '»: ' + pages.length + ' стр. — ' + pages.map((p) => p.title).join(', ')
  ];
  return { doc: next, pages: pages.map((p) => p.id), log };
}

export function applyBrandBookStep(
  doc: Document,
  step: Record<string, unknown>,
  ids?: string[]
): { doc: Document; log: string[] } {
  const st: Record<string, unknown> = step && typeof step === 'object' ? step : {};
  const toBool = (v: unknown, fb: boolean): boolean => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return v.trim() === 'true' || v === '1';
    return fb;
  };
  const raw: Record<string, unknown> = {};
  const brand = typeof st.brand === 'string' ? cleanText(st.brand, 60) : '';
  if (brand) raw.brand = brand;
  if (typeof st.tagline === 'string') raw.tagline = cleanText(st.tagline, 200);
  if (typeof st.style === 'string' && BRAND_STYLES.some((x) => x.id === st.style)) raw.style = st.style;
  if (typeof st.format === 'string' && BRAND_FORMATS.some((f) => f.id === st.format)) raw.format = st.format;

  const colors: { role: string; hex: string }[] = [];
  for (const role of ROLE_IDS) {
    const hx = normalizeColorHex(st['color_' + role]);
    if (hx) colors.push({ role, hex: hx });
  }
  if (colors.length) raw.colors = colors;

  const fonts: Record<string, string> = {};
  const fh = typeof st.font_heading === 'string' ? st.font_heading.trim() : '';
  if (fh && fh !== 'auto') fonts.heading = fh.slice(0, 120);
  const fb = typeof st.font_body === 'string' ? st.font_body.trim() : '';
  if (fb && fb !== 'auto') fonts.body = fb.slice(0, 120);
  if (Object.keys(fonts).length) raw.fonts = fonts;

  const parts: [BrandSection, string][] = [
    ['logo', 'parts_logo'],
    ['colors', 'parts_colors'],
    ['typography', 'parts_type'],
    ['space', 'parts_space'],
    ['components', 'parts_components'],
    ['rules', 'parts_rules']
  ];
  raw.sections = parts.filter(([, key]) => toBool(st[key], true)).map(([id]) => id);

  const logo = typeof st.logo === 'string' ? st.logo.trim() : 'auto';
  const logoIds = logo === 'none' ? [] : Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];

  const settings = normalizeBrandBook(raw, doc);
  const res = applyBrandBook(doc, { ...settings, logoIds });
  return { doc: res.doc, log: res.log };
}

// ---------- HTML-экспорт ----------

function escHtml(v: string): string {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function brandBookHtml(
  doc: Document,
  opts?: { settings?: Partial<BrandBookSettings>; logoIds?: string[]; title?: string }
): string {
  const base = doc.brandbook && typeof doc.brandbook === 'object' ? (doc.brandbook as Record<string, unknown>) : {};
  const over = opts?.settings && typeof opts.settings === 'object' ? (opts.settings as Record<string, unknown>) : {};
  const settings = normalizeBrandBook({ ...base, ...stripUndefined(over) }, doc);
  const logo = logoNodesFrom(doc, opts?.logoIds);
  const pages = brandBookPages(settings, { logo });
  const bg = colorMap(settings).bg;
  const w = pages[0]?.w ?? 900;
  const h = pages[0]?.h ?? 1273;
  const title =
    typeof opts?.title === 'string' && opts.title.trim()
      ? opts.title.trim()
      : (settings.brand || 'Бренд') + ' — бренд-бук';

  const sections: string[] = [];
  for (const p of pages) {
    const svg = exportSvg({ version: 1, size: { w: p.w, h: p.h }, background: p.background, nodes: p.nodes } as Document);
    sections.push('<section class="bb-page" data-page="' + escHtml(p.id) + '">' + svg + '</section>');
  }

  const css = [
    'body{margin:0;background:#E9E9EE}',
    '.bb-page{width:min(100%, ' + w + 'px);aspect-ratio: ' + w + ' / ' + h + ';margin:24px auto;box-shadow:0 12px 40px rgba(0,0,0,.14);overflow:hidden;background:' + bg + ';break-after:page}',
    '.bb-page svg{display:block;width:100%;height:100%}',
    '@media print{body{background:#fff}.bb-page{margin:0;box-shadow:none;break-after:page}}'
  ].join('\n');

  return (
    '<!DOCTYPE html>\n' +
    '<html lang="ru">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + escHtml(title) + '</title>\n' +
    '<style>\n' + css + '\n</style>\n' +
    '</head>\n' +
    '<body>\n' +
    sections.join('\n') + '\n' +
    '</body>\n' +
    '</html>\n'
  );
}
