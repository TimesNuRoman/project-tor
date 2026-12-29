/**
 * Дизайнерские композиции: раскладки 8 типов (hero, split, catalog, portfolio,
 * pricing, about, app, promo) по референсу (палитра, шрифты, радиусы, характер).
 *
 * Узлы — только rect, ellipse, text и image: exportSvg рисует именно их.
 * Всё детерминировано: вход не мутируется, id через newId('cp'), никаких
 * Math.random/Date.now. Координаты локальные, в пределах холста W×H
 * (за край может выходить только декор с opacity ≤ 0.25).
 */
import type { ImageNode, SceneNode, TextNode } from './types';
import { COMP_LAYOUTS, type CompContent, type CompLayoutId, type CompPalette, type CompReference } from './comp-types';
import { newId } from './ops';

// ---------- базовые утилиты ----------

function r2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

// ---------- цвета и контраст ----------

function normHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let s = v.trim().toLowerCase();
  if (s.startsWith('#')) s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (/^[0-9a-f]{6}$/.test(s)) return '#' + s;
  return null;
}

function hexRgb(hex: string): [number, number, number] {
  const h = normHex(hex) ?? '#000000';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

/** Относительная яркость sRGB (0..1). */
function luminance(hex: string): number {
  const rgb = hexRgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Коэффициент контраста двух цветов (WCAG). */
function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Контрастный цвет текста поверх плашки: белый или почти чёрный. */
function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onWhite >= onBlack ? '#FFFFFF' : '#111111';
}

/** Предпочитаемый цвет, если он читается на фоне; иначе — контрастный по яркости. */
function readableOn(bg: string, preferred: unknown): string {
  const bgHex = normHex(bg);
  const pref = typeof preferred === 'string' && normHex(preferred) ? preferred.trim() : '';
  if (bgHex && pref && contrast(pref, bgHex) >= 2.6) return pref;
  return textOn(bgHex ?? bg);
}

/** Цвет из палитры как есть, если это валидный hex; иначе — запасной. */
function colorOr(v: unknown, fallback: string): string {
  if (typeof v === 'string' && normHex(v)) return v.trim();
  return fallback;
}

// ---------- текст: переносы и метрики ----------

function charK(family: string, upper: boolean): number {
  const f = String(family ?? '');
  if (/oswald/i.test(f)) return upper ? 0.55 : 0.5;
  if (/unbounded|russo/i.test(f)) return 0.62;
  return upper ? 0.62 : 0.55;
}

/** Перенос по словам с ограничением символов в строке; существующие '\n' уважает. */
function wrap(text: string, maxChars: number): string[] {
  const max = Math.max(1, Math.floor(Number.isFinite(maxChars) ? maxChars : 1));
  const out: string[] = [];
  const parts = String(text ?? '').split('\n');
  for (const part of parts) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let cur = '';
    for (const rawWord of words) {
      let word = rawWord;
      while (word.length > max) {
        if (cur) {
          out.push(cur);
          cur = '';
        }
        out.push(word.slice(0, max));
        word = word.slice(max);
      }
      if (!cur) cur = word;
      else if (cur.length + 1 + word.length <= max) cur += ' ' + word;
      else {
        out.push(cur);
        cur = word;
      }
    }
    if (cur) out.push(cur);
  }
  return out.length ? out : [''];
}

function wrapClamp(text: string, maxChars: number, maxLines: number): string[] {
  const lines = wrap(text, maxChars);
  if (maxLines <= 0 || lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  const last = cut[maxLines - 1] ?? '';
  const max = Math.max(1, Math.floor(maxChars));
  cut[maxLines - 1] = last.length >= max ? last.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : last + '…';
  return cut;
}

/** Оценка ширины строки (одна строка, без переносов). */
function measureLine(line: string, size: number, family: string, upper: boolean, ls: number): number {
  const len = String(line ?? '').length;
  const k = charK(family, upper);
  return len * size * k + Math.max(0, len - 1) * Math.max(0, ls);
}

// ---------- контент и референс: безопасные значения ----------

const DEFAULT_GALLERY = [
  '/photos/landscape.jpg',
  '/photos/interior2.jpg',
  '/photos/product.jpg',
  '/photos/coffee.jpg',
  '/photos/headphones.jpg',
  '/photos/arch.jpg'
];

const DEFAULT_NAV = ['Продукт', 'Решения', 'Цены', 'Контакты'];

const CONTENT_DEFAULTS: Record<CompLayoutId, { title: string; subtitle: string; cta: string }> = {
  hero: {
    title: 'Создаём сайты, которые продают',
    subtitle: 'Дизайн, вёрстка и запуск под ключ — от идеи до первых заявок.',
    cta: 'Оставить заявку'
  },
  split: {
    title: 'Студия цифрового дизайна',
    subtitle: 'Исследуем, проектируем и запускаем продукты, к которым хочется возвращаться.',
    cta: 'Обсудить проект'
  },
  catalog: {
    title: 'Популярные решения',
    subtitle: 'Готовые форматы для быстрого старта — с дизайном и поддержкой.',
    cta: 'Выбрать'
  },
  portfolio: {
    title: 'Избранные проекты',
    subtitle: 'Сайты, бренды и интерфейсы, которые мы сделали за последние годы.',
    cta: 'Смотреть кейс'
  },
  pricing: {
    title: 'Простые тарифы',
    subtitle: 'Прозрачные условия без скрытых платежей — выберите свой темп.',
    cta: 'Выбрать план'
  },
  about: {
    title: 'Дизайн, который работает на бизнес',
    subtitle: 'Мы небольшая студия и делаем сайты, которые «Яндекс» и люди любят за скорость и понятность.',
    cta: 'Познакомиться'
  },
  app: {
    title: 'Приложение всегда под рукой',
    subtitle: 'Заказы, статусы и уведомления в одном месте — удобно на телефоне и на компьютере.',
    cta: 'Скачать'
  },
  promo: {
    title: 'Открытая студия',
    subtitle: 'Показываем, как из идеи рождается сайт: от первого наброска до запуска.',
    cta: 'Прийти'
  }
};

interface ResolvedContent {
  brand: string;
  title: string;
  subtitle: string;
  cta: string;
  cta2: string;
  nav: string[];
  photo: string;
  gallery: string[];
}

function cleanText(v: unknown, fallback: string, max: number): string {
  if (typeof v !== 'string') return fallback;
  const parts = v.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const part of parts) {
    const line = part
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (line) out.push(line);
  }
  let s = out.join('\n');
  if (!s) return fallback;
  if (s.length > max) {
    s = s.slice(0, max).replace(/\s+$/, '');
    if (!s) return fallback;
  }
  return s;
}

function resolveContent(content: CompContent | null | undefined, layout: CompLayoutId): ResolvedContent {
  const src: Record<string, unknown> =
    content && typeof content === 'object' ? (content as unknown as Record<string, unknown>) : {};
  const d = CONTENT_DEFAULTS[layout] ?? CONTENT_DEFAULTS.hero;
  const brand = cleanText(src.brand, 'НОРД', 24);
  const title = cleanText(src.title, d.title, 90);
  const subtitle = cleanText(src.subtitle, d.subtitle, 220);
  const cta = cleanText(src.cta, d.cta, 24);
  const cta2 = cleanText(src.cta2, layout === 'catalog' ? 'Все работы' : 'Смотреть работы', 24);

  let nav: string[] = [];
  if (Array.isArray(src.nav)) {
    for (const item of src.nav) {
      const t = cleanText(item, '', 16);
      if (t) nav.push(t);
      if (nav.length >= 4) break;
    }
  }
  if (!nav.length) nav = DEFAULT_NAV.slice();

  let gallery: string[] = [];
  if (Array.isArray(src.gallery)) {
    for (const g of src.gallery) {
      if (typeof g !== 'string') continue;
      const s = g.trim();
      if (s && s.length <= 300) gallery.push(s);
      if (gallery.length >= 6) break;
    }
  }
  if (!gallery.length) gallery = DEFAULT_GALLERY.slice();

  const photoRaw = typeof src.photo === 'string' ? src.photo.trim() : '';
  const photo = photoRaw && photoRaw.length <= 300 ? photoRaw : gallery[0];

  if (photo && gallery[0] !== photo) {
    gallery = [photo, ...gallery.filter((g) => g !== photo)].slice(0, 6);
  }
  for (const g of DEFAULT_GALLERY) {
    if (gallery.length >= 6) break;
    if (!gallery.includes(g)) gallery.push(g);
  }
  while (gallery.length < 6) gallery.push(DEFAULT_GALLERY[gallery.length % DEFAULT_GALLERY.length]);

  return { brand, title, subtitle, cta, cta2, nav, photo, gallery };
}

function normalizeRef(ref: CompReference | null | undefined): CompReference {
  const src: Record<string, unknown> =
    ref && typeof ref === 'object' ? (ref as unknown as Record<string, unknown>) : {};
  const palSrc: Record<string, unknown> =
    src.palette && typeof src.palette === 'object' ? (src.palette as Record<string, unknown>) : {};
  const accent = colorOr(palSrc.accent, '#2563EB');
  const bg = colorOr(palSrc.bg, '#FFFFFF');
  const palette: CompPalette = {
    bg,
    surface: colorOr(palSrc.surface, '#F5F5F5'),
    text: colorOr(palSrc.text, '#111111'),
    muted: colorOr(palSrc.muted, '#666666'),
    line: colorOr(palSrc.line, '#E5E5E5'),
    accent,
    accent2: colorOr(palSrc.accent2, '#0EA5E9'),
    onAccent: colorOr(palSrc.onAccent, textOn(accent))
  };
  const num = (v: unknown, fb: number, lo: number, hi: number): number => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    if (!Number.isFinite(n)) return fb;
    return Math.min(hi, Math.max(lo, n));
  };
  const pick = <T extends string>(v: unknown, list: readonly T[], fb: T): T =>
    typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fb;
  const theme: CompReference['theme'] =
    src.theme === 'dark' || src.theme === 'light' ? src.theme : luminance(bg) < 0.4 ? 'dark' : 'light';
  return {
    id: typeof src.id === 'string' ? src.id : '',
    brand: typeof src.brand === 'string' ? src.brand : '',
    site: typeof src.site === 'string' ? src.site : '',
    label: typeof src.label === 'string' ? src.label : '',
    hint: typeof src.hint === 'string' ? src.hint : '',
    tags: Array.isArray(src.tags) ? src.tags.filter((t): t is string => typeof t === 'string') : [],
    theme,
    palette,
    headingFont:
      typeof src.headingFont === 'string' && src.headingFont.trim()
        ? src.headingFont.trim()
        : 'Manrope, system-ui, sans-serif',
    bodyFont:
      typeof src.bodyFont === 'string' && src.bodyFont.trim()
        ? src.bodyFont.trim()
        : 'Golos Text, system-ui, sans-serif',
    headingWeight: Math.round(num(src.headingWeight, 700, 100, 900)),
    headingCase: src.headingCase === 'upper' ? 'upper' : 'none',
    headingTracking: r2(num(src.headingTracking, 0, -0.2, 0.5)),
    radius: r2(num(src.radius, 12, 0, 200)),
    button: pick(src.button, ['solid', 'outline', 'pill'] as const, 'solid'),
    hero: pick(src.hero, ['split', 'center', 'cover', 'stack'] as const, 'split'),
    media: pick(src.media, ['photo', 'abstract', 'ui'] as const, 'photo'),
    density: pick(src.density, ['airy', 'compact', 'bold'] as const, 'airy')
  };
}

// ---------- типы узлов-хелперов ----------

type Align = 'left' | 'center' | 'right';
type BtnTone = 'primary' | 'outline' | 'ghost' | 'light' | 'dark' | 'bg';

interface ShapeOpts {
  radius?: number;
  stroke?: string | null;
  strokeWidth?: number;
  opacity?: number;
  name?: string;
}

interface TxtOpts {
  size: number;
  color: string;
  family?: string;
  weight?: number;
  align?: Align;
  lh?: number;
  ls?: number;
  upper?: boolean;
  maxLines?: number;
  name?: string;
}

interface TxtRes {
  node: TextNode;
  x: number;
  y: number;
  w: number;
  h: number;
  bottom: number;
  lines: string[];
}

interface BtnOpts {
  tone?: BtnTone;
  h?: number;
  size?: number;
  w?: number;
  minW?: number;
  pad?: number;
  onMedia?: boolean;
  name?: string;
}

interface BtnRes {
  x: number;
  y: number;
  w: number;
  h: number;
  right: number;
  bottom: number;
}

interface BtnItem {
  label: string;
  tone: BtnTone;
  onMedia?: boolean;
}

const EYEBROW_DEFAULT = 'ЦИФРОВАЯ СТУДИЯ';

// ---------- построитель композиции ----------

class Composer {
  readonly nodes: SceneNode[];
  private readonly W: number;
  private readonly H: number;
  private readonly M: number;
  private readonly ref: CompReference;
  private readonly p: CompPalette;
  private readonly c: ResolvedContent;
  private readonly upper: boolean;
  private readonly hf: string;
  private readonly bf: string;
  private readonly onAccent: string;
  private readonly accentBg: string;
  private readonly radius: number;

  constructor(W: number, H: number, M: number, ref: CompReference, content: ResolvedContent) {
    this.W = W;
    this.H = H;
    this.M = M;
    this.ref = ref;
    this.p = ref.palette;
    this.c = content;
    this.nodes = [];
    this.upper = ref.headingCase === 'upper';
    this.hf = ref.headingFont;
    this.bf = ref.bodyFont;
    this.onAccent = readableOn(ref.palette.accent, ref.palette.onAccent);
    this.accentBg = this.accentOn(ref.palette.bg);
    this.radius = Math.max(0, Math.round(Number.isFinite(ref.radius) ? ref.radius : 0));
  }

  /** Акцентный цвет, читаемый на фоне bg (иначе — основной текст). */
  private accentOn(bg: string): string {
    if (contrast(this.p.accent, bg) >= 2.2) return this.p.accent;
    if (contrast(this.p.text, bg) >= 2.2) return this.p.text;
    return textOn(bg);
  }

  private secondaryTone(): BtnTone {
    return this.ref.button === 'outline' ? 'ghost' : 'outline';
  }

  // ----- примитивы -----

  private rect(x: number, y: number, w: number, h: number, fill: string | null, o: ShapeOpts = {}): SceneNode {
    const node: SceneNode = {
      id: newId('cp'),
      type: 'rect',
      name: o.name ?? 'Прямоугольник',
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: 0,
      opacity: clampNum(o.opacity ?? 1, 0, 1),
      visible: true,
      locked: false,
      radius: r2(Math.max(0, o.radius ?? 0)),
      fill,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.stroke ? Math.max(0, o.strokeWidth ?? 1) : 0)
    };
    this.nodes.push(node);
    return node;
  }

  private ell(x: number, y: number, w: number, h: number, fill: string | null, o: ShapeOpts = {}): SceneNode {
    const node: SceneNode = {
      id: newId('cp'),
      type: 'ellipse',
      name: o.name ?? 'Эллипс',
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: 0,
      opacity: clampNum(o.opacity ?? 1, 0, 1),
      visible: true,
      locked: false,
      radius: 0,
      fill,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.stroke ? Math.max(0, o.strokeWidth ?? 1) : 0)
    };
    this.nodes.push(node);
    return node;
  }

  private img(x: number, y: number, w: number, h: number, radius: number, src: string, name: string): SceneNode {
    const clean = typeof src === 'string' ? src.trim() : '';
    if (!clean) {
      return this.rect(x, y, w, h, this.p.surface, {
        radius: Math.max(0, radius),
        stroke: this.p.line,
        strokeWidth: 1,
        name: name + ' — подложка'
      });
    }
    const node: ImageNode = {
      id: newId('cp'),
      type: 'image',
      name,
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      radius: r2(Math.max(0, radius)),
      fill: null,
      stroke: null,
      strokeWidth: 0,
      src: clean,
      fit: 'cover'
    };
    this.nodes.push(node);
    return node;
  }

  private textWidth(raw: string, size: number, family: string, upper: boolean, ls = 0): number {
    let m = 0;
    for (const part of String(raw ?? '').split('\n')) {
      m = Math.max(m, measureLine(part, size, family, upper, ls));
    }
    return m;
  }

  private txt(x: number, y: number, boxW: number, raw: string, o: TxtOpts): TxtRes {
    const fam = o.family ?? this.bf;
    const upper = !!o.upper;
    const str = upper ? String(raw ?? '').toUpperCase() : String(raw ?? '');
    const size = Math.max(1, Number.isFinite(o.size) ? o.size : 14);
    const lh = Number.isFinite(o.lh) && (o.lh as number) > 0 ? (o.lh as number) : 1.4;
    const ls = Number.isFinite(o.ls) ? (o.ls as number) : 0;
    const align: Align = o.align ?? 'left';
    const bw = Math.max(1, boxW);
    const k = charK(fam, upper);
    const maxChars = Math.max(1, Math.floor(bw / (size * k)));
    const lines = o.maxLines ? wrapClamp(str, maxChars, o.maxLines) : wrap(str, maxChars);
    let maxLen = 0;
    for (const l of lines) maxLen = Math.max(maxLen, l.length);
    const measured = Math.ceil(measureLine('x'.repeat(maxLen), size, fam, upper, ls));
    const w = Math.max(1, Math.min(bw, measured));
    const h = lines.length * size * lh;
    const nx = align === 'center' ? x + (bw - w) / 2 : align === 'right' ? x + bw - w : x;
    const node: TextNode = {
      id: newId('cp'),
      type: 'text',
      name: o.name ?? 'Текст',
      x: r2(nx),
      y: r2(y),
      w: r2(w),
      h: r2(h),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      radius: 0,
      fill: o.color,
      stroke: null,
      strokeWidth: 0,
      text: lines.join('\n'),
      fontSize: r2(size),
      fontWeight: o.weight ?? 400,
      fontFamily: fam,
      align,
      lineHeight: lh,
      ...(ls ? { letterSpacing: r2(ls) } : {})
    };
    this.nodes.push(node);
    return { node, x: r2(nx), y: r2(y), w: r2(w), h: r2(h), bottom: r2(y) + r2(h), lines };
  }

  private photoAt(i: number): string {
    const g = this.c.gallery;
    if (!g.length) return this.c.photo;
    const idx = ((i % g.length) + g.length) % g.length;
    return g[idx] || this.c.photo;
  }

  /** Подобрать кегль заголовка так, чтобы уложиться в maxLines по ширине width. */
  private fitSize(text: string, width: number, base: number, min: number, maxLines: number): number {
    const start = Math.max(min, Math.round(base));
    const k = charK(this.hf, this.upper);
    for (let s = start; s >= min; s -= 2) {
      const maxChars = Math.max(1, Math.floor(width / (s * k)));
      if (wrap(text, maxChars).length <= maxLines) return s;
    }
    return min;
  }

  private softSpot(x: number, y: number, d: number, opacity: number): void {
    this.ell(x, y, d, d, this.p.accent2, { opacity, name: 'Мягкое пятно' });
  }

  // ----- кнопки, чипы, надзаголовки -----

  private btnWidth(label: string, o: { size?: number; minW?: number; pad?: number } = {}): number {
    const text = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Подробнее';
    const size = o.size ?? 16;
    return Math.max(o.minW ?? 160, Math.round(text.length * size * 0.62) + (o.pad ?? 32) * 2);
  }

  private button(label: string, x: number, y: number, o: BtnOpts = {}): BtnRes {
    const p = this.p;
    const raw = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Подробнее';
    const h = Math.max(32, o.h ?? 52);
    let size = o.size ?? (h >= 56 ? 17 : h <= 38 ? 14 : 16);
    const pad = o.pad ?? 32;
    const minW = o.minW ?? 160;
    const w = Math.max(48, o.w ?? Math.max(minW, Math.round(raw.length * size * 0.62) + pad * 2));
    const inner = Math.max(16, w - 16);
    if (raw.length > 0 && raw.length * size * 0.6 > inner) {
      size = Math.max(10, Math.floor(inner / (raw.length * 0.62)));
    }
    const tone: BtnTone = o.tone ?? 'primary';
    let fill: string | null = p.accent;
    let stroke: string | null = null;
    let sw = 0;
    let color = this.onAccent;
    let radius = this.ref.button === 'pill' ? h / 2 : this.radius;

    if (tone === 'light') {
      fill = '#FFFFFF';
      color = '#111111';
    } else if (tone === 'dark') {
      fill = '#111111';
      color = '#FFFFFF';
    } else if (tone === 'bg') {
      fill = p.bg;
      color = textOn(p.bg);
    } else if (tone === 'ghost') {
      if (o.onMedia) {
        fill = 'rgba(255,255,255,0.16)';
        stroke = 'rgba(255,255,255,0.62)';
        sw = 1.5;
        color = '#FFFFFF';
      } else {
        fill = p.surface;
        stroke = p.line;
        sw = 1.5;
        color = p.text;
      }
    } else if (tone === 'outline') {
      const ac = this.accentOn(p.bg);
      fill = p.bg;
      stroke = ac;
      sw = 2;
      color = ac;
    } else if (this.ref.button === 'outline') {
      const ac = this.accentOn(p.bg);
      fill = p.bg;
      stroke = ac;
      sw = 2;
      color = ac;
      radius = this.radius;
    }

    this.rect(x, y, w, h, fill, { radius, stroke, strokeWidth: sw, name: o.name ?? 'Кнопка' });
    const textY = y + (h - size * 1.2) / 2;
    this.txt(x + 8, textY, w - 16, raw, {
      size,
      family: this.bf,
      weight: 700,
      color,
      align: 'center',
      lh: 1.2,
      maxLines: 1,
      name: (o.name ?? 'Кнопка') + ' — текст'
    });
    return { x, y, w, h, right: x + w, bottom: y + h };
  }

  private buttonRow(
    items: BtnItem[],
    x: number,
    y: number,
    maxW: number,
    o: { h?: number; size?: number; gap?: number; align?: 'left' | 'center' } = {}
  ): { bottom: number; right: number; totalW: number } {
    const h = o.h ?? 52;
    const size = o.size ?? 16;
    const gap = o.gap ?? 14;
    const n = items.length;
    if (!n) return { bottom: y, right: x, totalW: 0 };
    let widths = items.map((it) => this.btnWidth(it.label, { size }));
    let total = widths.reduce((a, b) => a + b, 0) + gap * (n - 1);
    if (total > maxW) {
      widths = items.map((it) => this.btnWidth(it.label, { size, minW: 120, pad: 20 }));
      total = widths.reduce((a, b) => a + b, 0) + gap * (n - 1);
    }
    if (total > maxW) {
      const each = Math.max(64, Math.floor((maxW - gap * (n - 1)) / n));
      widths = widths.map(() => each);
      total = each * n + gap * (n - 1);
    }
    let cursor = o.align === 'center' ? x + (maxW - total) / 2 : x;
    const startX = cursor;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      this.button(it.label, cursor, y, { tone: it.tone, onMedia: it.onMedia, h, size, w: widths[i] });
      cursor += widths[i] + gap;
    }
    return { bottom: y + h, right: startX + total, totalW: total };
  }

  private chip(label: string, x: number, y: number, o: { active?: boolean; h?: number; size?: number } = {}): BtnRes {
    const p = this.p;
    const text = String(label ?? '').trim().slice(0, 20) || 'Все';
    const h = Math.max(28, o.h ?? 40);
    const size = o.size ?? 15;
    const w = Math.max(48, Math.round(text.length * size * 0.62) + 40);
    const radius = this.ref.button === 'pill' ? h / 2 : this.radius;
    if (o.active) this.rect(x, y, w, h, p.accent, { radius, name: 'Фильтр — активный' });
    else this.rect(x, y, w, h, p.surface, { radius, stroke: p.line, strokeWidth: 1.5, name: 'Фильтр' });
    this.txt(x + 8, y + (h - size * 1.25) / 2, w - 16, text, {
      size,
      family: this.bf,
      weight: 600,
      color: o.active ? this.onAccent : p.text,
      align: 'center',
      lh: 1.25,
      maxLines: 1,
      name: 'Фильтр — текст'
    });
    return { x, y, w, h, right: x + w, bottom: y + h };
  }

  private eyebrow(x: number, y: number, boxW: number, text: string, color: string, align: Align = 'left', dash = true): TxtRes {
    if (dash) {
      const dw = 40;
      const dx = align === 'center' ? x + (boxW - dw) / 2 : align === 'right' ? x + boxW - dw : x;
      this.rect(dx, y - 18, dw, 4, color, { radius: 2, name: 'Акцентная черта' });
    }
    return this.txt(x, y, boxW, text, {
      size: 13,
      color,
      family: this.bf,
      weight: 600,
      lh: 1.35,
      ls: 1.4,
      upper: true,
      maxLines: 1,
      align,
      name: 'Надзаголовок'
    });
  }

  /** Шапка: бренд слева, пункты меню и кнопка cta справа. Возвращает нижнюю границу. */
  private header(onMedia = false): number {
    const W = this.W;
    const M = this.M;
    const p = this.p;
    const brandColor = onMedia ? '#FFFFFF' : p.text;
    const navColor = onMedia ? 'rgba(255,255,255,0.78)' : p.muted;
    const brandRes = this.txt(M, 38, Math.min(420, W - 2 * M - 220), this.c.brand, {
      size: 24,
      family: this.hf,
      weight: 700,
      color: brandColor,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 1,
      name: 'Бренд'
    });
    const btnH = 44;
    const btnY = 30;
    const btnSize = 15;
    const btnW = Math.max(120, Math.round(this.c.cta.length * btnSize * 0.62) + 48);
    const btnX = W - M - btnW;
    const navY = 43;
    const navSize = 15;
    const navGap = 26;
    const leftLimit = brandRes.x + brandRes.w + 24;
    let cursor = btnX - 22;
    const placed: { x: number; w: number; label: string }[] = [];
    for (let i = this.c.nav.length - 1; i >= 0; i--) {
      const label = this.c.nav[i];
      const w = Math.ceil(this.textWidth(label, navSize, this.bf, false, 0));
      if (cursor - w < leftLimit) break;
      placed.unshift({ x: cursor - w, w, label });
      cursor -= w + navGap;
    }
    for (const it of placed) {
      this.txt(it.x, navY, it.w + 8, it.label, {
        size: navSize,
        family: this.bf,
        color: navColor,
        lh: 1.3,
        maxLines: 1,
        name: 'Пункт меню'
      });
    }
    this.button(this.c.cta, btnX, btnY, {
      tone: onMedia ? 'light' : 'primary',
      h: btnH,
      size: btnSize,
      w: btnW,
      name: 'Кнопка в шапке'
    });
    return 66.8;
  }

  // ----- медиа-хелперы -----

  private media(x: number, y: number, w: number, h: number, radius: number, index = 0): void {
    if (this.ref.media === 'ui') {
      this.mediaUi(x, y, w, h, radius, { index });
      return;
    }
    if (this.ref.media === 'abstract') {
      this.mediaAbs(x, y, w, h, radius, { index });
      return;
    }
    this.img(x, y, w, h, radius, this.photoAt(index), 'Фото');
  }

  /** Медиа-карточка: surface-подложка, внутри — мокап/абстракция; для фото — просто image. */
  private mediaCard(x: number, y: number, w: number, h: number, radius: number, index: number): void {
    if (this.ref.media === 'photo') {
      this.img(x, y, w, h, radius, this.photoAt(index), 'Фото');
      return;
    }
    const p = this.p;
    this.rect(x, y, w, h, p.surface, { radius, stroke: p.line, strokeWidth: 1, name: 'Медиа-карточка' });
    const pad = Math.min(24, Math.max(12, Math.round(Math.min(w, h) * 0.04)));
    const ix = x + pad;
    const iy = y + pad;
    const iw = w - pad * 2;
    const ih = h - pad * 2;
    if (iw < 120 || ih < 100) return;
    if (this.ref.media === 'ui') this.mediaUi(ix, iy, iw, ih, Math.max(0, radius - 8), { index, bg: p.bg });
    else this.mediaAbs(ix, iy, iw, ih, Math.max(0, radius - 8), { index, backdrop: p.bg });
  }

  /** Компактный медиа-блок для карточек каталога (мини-окно или абстракция). */
  private mediaMini(x: number, y: number, w: number, h: number, radius: number, i: number): void {
    const p = this.p;
    const r = Math.max(0, radius);
    if (this.ref.media !== 'ui') {
      const leads = [p.accent, p.accent2, p.line];
      this.mediaAbs(x, y, w, h, r, { index: i, lead: leads[i % 3], backdrop: p.bg });
      return;
    }
    this.rect(x, y, w, h, p.bg, { radius: r, stroke: p.line, strokeWidth: 1, name: 'Мини-окно' });
    if (w < 100 || h < 60) return;
    const hh = Math.max(18, Math.min(26, Math.round(h * 0.16)));
    const d = Math.max(5, Math.min(7, Math.round(hh * 0.3)));
    this.ell(x + 10, y + hh / 2 - d / 2, d, d, p.accent, { name: 'Мини-окно — точка 1' });
    this.ell(x + 10 + d + 5, y + hh / 2 - d / 2, d, d, p.accent2, { name: 'Мини-окно — точка 2' });
    this.ell(x + 10 + (d + 5) * 2, y + hh / 2 - d / 2, d, d, p.muted, { name: 'Мини-окно — точка 3' });
    this.rect(x + 1, y + hh, Math.max(0, w - 2), 1, p.line, { name: 'Мини-окно — линия' });
    const addrX = x + 10 + (d + 5) * 3 + 2;
    const addrW = Math.min(Math.round(w * 0.22), x + w - 12 - addrX);
    if (addrW >= 16) this.rect(addrX, y + hh / 2 - 4, addrW, 8, p.line, { radius: 4, name: 'Мини-окно — адрес' });
    const lh1 = 7;
    const lh2 = 7;
    const bodyTop = y + hh + 12;
    const bh = Math.max(8, Math.min(34, Math.round(h * 0.18)));
    const blockH = bh + 8 + lh1 + 10 + lh2;
    const avail = y + h - 10 - bodyTop;
    if (blockH > avail) return;
    const by = bodyTop + Math.round((avail - blockH) / 2);
    this.rect(x + 14, by, Math.max(28, Math.round(w * 0.34)), bh, p.accent, {
      radius: Math.min(5, Math.round(bh / 2)),
      opacity: 0.92,
      name: 'Мини-окно — блок'
    });
    this.rect(x + 14, by + bh + 8, Math.max(24, Math.round(w * 0.56)), lh1, p.line, { radius: 4, name: 'Мини-окно — строка 1' });
    this.rect(x + 14, by + bh + 8 + lh1 + 10, Math.max(20, Math.round(w * 0.4)), lh2, p.line, {
      radius: 4,
      opacity: 0.75,
      name: 'Мини-окно — строка 2'
    });
  }

  /** Мокап интерфейса: окно с шапкой, боковой колонкой, показателем, графиком и строками. */
  private mediaUi(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    o: { index?: number; bg?: string } = {}
  ): void {
    const p = this.p;
    const r = Math.max(0, Math.min(Math.round(radius), Math.round(w / 4), Math.round(h / 4)));
    const winFill = o.bg ?? p.surface;
    this.rect(x, y, w, h, winFill, { radius: r, stroke: p.line, strokeWidth: 1.2, name: 'Окно' });
    if (w < 80 || h < 90) return;

    const hh = Math.max(26, Math.min(46, Math.round(h * 0.085)));
    const dot = Math.max(7, Math.min(9, Math.round(hh * 0.2)));
    const dotY = y + hh / 2 - dot / 2;
    this.ell(x + 14, dotY, dot, dot, p.accent, { name: 'Окно — точка 1' });
    this.ell(x + 14 + dot + 5, dotY, dot, dot, p.accent2, { name: 'Окно — точка 2' });
    this.ell(x + 14 + (dot + 5) * 2, dotY, dot, dot, p.muted, { name: 'Окно — точка 3' });
    const addrX = x + 14 + (dot + 5) * 3 + 4;
    const addrW = Math.min(Math.round(w * 0.32), x + w - 18 - addrX);
    if (addrW >= 24) {
      this.rect(addrX, y + hh / 2 - 7, addrW, 14, p.line, { radius: 7, opacity: 0.9, name: 'Окно — адрес' });
    }
    this.rect(x + 1, y + hh, Math.max(0, w - 2), 1, p.line, { name: 'Окно — разделитель' });

    const pad = Math.max(12, Math.min(18, Math.round(w * 0.03)));
    const bodyX = x + pad;
    const bodyY = y + hh + Math.round(pad * 0.8);
    const bodyW = w - pad * 2;
    const bodyH = h - hh - Math.round(pad * 0.8) - pad;
    const bottom = bodyY + bodyH;
    if (bodyW < 80 || bodyH < 40) return;

    const hasSide = bodyH > 90 && bodyW >= 250;
    const sideW = hasSide ? Math.max(68, Math.min(150, Math.round(bodyW * 0.24))) : 0;
    const mainX = hasSide ? bodyX + sideW + pad : bodyX;
    const mainW = bodyX + bodyW - mainX;
    if (mainW < 60) return;

    if (hasSide) {
      const logo = Math.max(12, Math.min(18, Math.round(hh * 0.36)));
      this.ell(bodyX, bodyY, logo, logo, p.accent, { name: 'Окно — логотип' });
      const itemH = 10;
      const itemW = Math.max(24, sideW - 22);
      let iy = bodyY + logo + 14;
      if (iy + itemH <= bottom) {
        this.rect(bodyX, iy, itemW, itemH, p.accent, { radius: 5, opacity: 0.9, name: 'Окно — пункт 1' });
        iy += itemH + 8;
      }
      if (iy + itemH <= bottom) {
        this.rect(bodyX, iy, Math.max(16, Math.round(itemW * 0.78)), itemH, p.line, { radius: 5, name: 'Окно — пункт 2' });
        iy += itemH + 8;
      }
      if (iy + itemH <= bottom) {
        this.rect(bodyX, iy, Math.max(16, Math.round(itemW * 0.88)), itemH, p.line, { radius: 5, name: 'Окно — пункт 3' });
      }
    }

    const numSize = Math.max(13, Math.min(30, Math.round(w * 0.05), Math.round(h * 0.12)));
    const nums = ['84%', '1 240', '98%', '240+', '512', '76%'];
    const numStr = nums[(((o.index ?? 0) % 6) + 6) % 6];
    const numRes = this.txt(mainX, bodyY - 2, mainW, numStr, {
      size: numSize,
      family: this.hf,
      weight: 700,
      color: this.accentOn(winFill),
      lh: 1.15,
      maxLines: 1,
      name: 'Окно — показатель'
    });
    const capY = numRes.bottom + 10;
    this.rect(mainX, capY, Math.max(24, Math.round(mainW * 0.42)), 8, p.line, { radius: 4, name: 'Окно — подпись' });
    const chartTop = capY + 8 + 16;

    const rowH = 14;
    const rowGap = 10;
    let rowsN = 2;
    let rowsBlockH = rowsN * rowH + rowGap;
    let chartBottom = bottom - rowsBlockH - 14;
    let chartH = chartBottom - chartTop;
    if (chartH < 16) {
      rowsN = 0;
      rowsBlockH = 0;
      chartBottom = bottom;
      chartH = chartBottom - chartTop;
    }

    if (chartH >= 16) {
      const n = 5;
      const gapB = Math.max(6, Math.round(mainW * 0.028));
      const bw = (mainW - gapB * (n - 1)) / n;
      if (bw >= 5) {
        const fracs = [0.5, 0.8, 0.42, 1, 0.64];
        const hMax = Math.min(chartH, 160);
        for (let i = 0; i < n; i++) {
          const bh = Math.max(6, Math.round(hMax * fracs[i]));
          const bx = mainX + i * (bw + gapB);
          const by = chartBottom - bh;
          const col = i === 3 ? p.accent : i % 2 === 0 ? p.accent : p.accent2;
          this.rect(bx, by, Math.max(4, Math.floor(bw)), bh, col, {
            radius: Math.min(6, Math.round(bw / 2)),
            opacity: 0.9,
            name: 'Окно — столбик'
          });
        }
      }
    }

    if (rowsN > 0) {
      const rowY0 = bottom - rowsBlockH;
      for (let i = 0; i < rowsN; i++) {
        const ry = rowY0 + i * (rowH + rowGap);
        this.rect(mainX, ry, Math.round(mainW * (i === 0 ? 0.92 : 0.66)), rowH, p.line, {
          radius: 7,
          opacity: i === 0 ? 0.9 : 0.7,
          name: 'Окно — строка'
        });
      }
    }
  }

  /** Абстрактная графика из фигур; все элементы внутри блока. */
  private mediaAbs(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    o: { index?: number; lead?: string; backdrop?: string } = {}
  ): void {
    const p = this.p;
    const idx = (((o.index ?? 0) % 3) + 3) % 3;
    const r = Math.max(0, radius);
    const backdrop = o.backdrop ?? p.surface;
    this.rect(x, y, w, h, backdrop, { radius: r, name: 'Абстрактный фон' });
    const m = Math.min(w, h);
    if (m < 40) return;

    if (this.ref.id === 'figma') {
      const bw = Math.max(8, Math.round(w * 0.42));
      const bh = Math.max(8, Math.round(h * 0.42));
      const rad = Math.max(4, Math.min(20, Math.round(bw * 0.14)));
      const fills = [p.accent, p.accent2, p.line];
      const ox = [0.09, 0.24, 0.39];
      const oy = [0.15, 0.27, 0.39];
      for (let i = 0; i < 3; i++) {
        this.rect(x + Math.round(w * ox[i]), y + Math.round(h * oy[i]), bw, bh, fills[i], {
          radius: rad,
          opacity: 0.95,
          name: 'Слой ' + (i + 1)
        });
      }
      return;
    }

    const lead = o.lead ?? p.accent;
    const lead2 = o.lead && o.lead !== p.accent ? p.accent : p.accent2;
    const flip = idx === 1;
    const d1 = Math.round(m * 0.62);
    const d2 = Math.round(m * 0.34);

    if (m >= 60) {
      const bigX = flip ? x + Math.round(w * 0.06) : x + w - d1 - Math.round(w * 0.06);
      const bigY = flip ? y + h - d1 - Math.round(h * 0.1) : y + Math.round(h * 0.08);
      this.ell(bigX, bigY, d1, d1, lead, { opacity: 0.95, name: 'Абстракт — круг' });
    }
    if (m >= 100) {
      const smallX = flip ? x + w - d2 - Math.round(w * 0.1) : x + Math.round(w * 0.08);
      const smallY = flip ? y + Math.round(h * 0.1) : y + h - d2 - Math.round(h * 0.1);
      this.ell(smallX, smallY, d2, d2, lead2, { opacity: 0.9, name: 'Абстракт — круг 2' });
    }
    if (h >= 120 && w >= 160) {
      const sw = Math.round(w * 0.36);
      const sh = Math.max(10, Math.min(22, Math.round(h * 0.045)));
      this.rect(x + Math.round(w * 0.12), y + Math.round(h * 0.68), sw, sh, p.line, {
        radius: sh / 2,
        opacity: 0.9,
        name: 'Абстракт — полоса'
      });
    }
    if (m >= 120) {
      const dotD = Math.max(10, Math.min(20, Math.round(m * 0.035))) * 2;
      this.ell(x + w - dotD - Math.round(w * 0.08), y + h - dotD - Math.round(h * 0.1), dotD, dotD, p.line, {
        opacity: 0.9,
        name: 'Абстракт — точка'
      });
    }
  }

  /** Небольшая плашка с подписью поверх фото. */
  private mediaBadge(x: number, y: number): void {
    const p = this.p;
    const label = 'Под ключ · от 450 BYN';
    const h = 40;
    const size = 14;
    const w = Math.max(120, Math.round(label.length * size * 0.62) + 40);
    const radius = this.ref.button === 'pill' ? h / 2 : Math.max(8, this.radius);
    this.rect(x, y, w, h, p.surface, {
      radius,
      stroke: p.line,
      strokeWidth: 1,
      opacity: 0.96,
      name: 'Плашка на фото'
    });
    this.txt(x + 10, y + (h - size * 1.25) / 2, w - 20, label, {
      size,
      family: this.bf,
      weight: 600,
      color: p.text,
      align: 'center',
      lh: 1.25,
      maxLines: 1,
      name: 'Плашка — текст'
    });
  }

  // ----- 1. HERO -----

  layoutHero(): void {
    const variant = this.ref.hero;
    if (variant === 'cover') {
      this.heroCover();
      return;
    }
    if (variant === 'split') this.softSpot(this.W - 260, -200, 460, 0.14);
    else this.softSpot(this.W - 320, -140, 460, 0.1);
    this.header(false);
    this.rect(this.M, 92, this.W - 2 * this.M, 1, this.p.line, { opacity: 0.9, name: 'Линия шапки' });
    if (variant === 'split') this.heroSplit();
    else if (variant === 'stack') this.heroStack();
    else this.heroCenter();
  }

  private heroCenter(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const base = this.ref.density === 'bold' ? 92 : this.ref.density === 'compact' ? 66 : 80;
    const titleBoxW = Math.min(1050, W - 2 * M);
    const tBoxX = (W - titleBoxW) / 2;
    const subSize = 21;
    const subBoxW = Math.min(760, W - 2 * M);
    const sBoxX = (W - subBoxW) / 2;
    const tk = charK(this.hf, this.upper);
    const subMax = Math.max(1, Math.floor(subBoxW / (subSize * charK(this.bf, false))));
    const subH = wrapClamp(this.c.subtitle, subMax, 3).length * subSize * 1.42;

    let tSize = Math.max(44, base);
    for (let s = Math.max(44, base); s >= 44; s -= 2) {
      const maxChars = Math.max(1, Math.floor(titleBoxW / (s * tk)));
      const full = wrap(this.c.title, maxChars).length <= 3;
      const lines = wrapClamp(this.c.title, maxChars, 3);
      const tH = lines.length * s * 1.02;
      const blockBottom = 200 + tH + 18 + subH + 28 + 52;
      tSize = s;
      if (blockBottom <= 660 && (full || s <= 48)) break;
    }

    this.eyebrow(M, 168, W - 2 * M, EYEBROW_DEFAULT, this.accentBg, 'center');
    const titleRes = this.txt(tBoxX, 200, titleBoxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      align: 'center',
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 3,
      name: 'Заголовок'
    });
    const subRes = this.txt(sBoxX, titleRes.bottom + 18, subBoxW, this.c.subtitle, {
      size: subSize,
      family: this.bf,
      color: p.muted,
      align: 'center',
      lh: 1.42,
      maxLines: 3,
      name: 'Подзаголовок'
    });
    const row = this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: this.secondaryTone() }
      ],
      M,
      subRes.bottom + 28,
      W - 2 * M,
      { h: 52, align: 'center' }
    );
    const mediaY = Math.max(520, row.bottom + 36);
    const mediaH = Math.max(120, H - mediaY);
    if (this.ref.media === 'photo') {
      this.img(M, mediaY, W - 2 * M, mediaH, this.radius, this.photoAt(0), 'Фото');
      this.mediaBadge(M + 28, mediaY + mediaH - 88);
    } else {
      this.mediaCard(M, mediaY, W - 2 * M, mediaH, this.radius, 0);
    }
  }

  private heroSplit(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const x = M;
    const boxW = 620;
    const subW = 540;
    this.eyebrow(x, 190, boxW, EYEBROW_DEFAULT, this.accentBg, 'left');
    const tSize = this.fitSize(this.c.title, boxW, 74, 40, 3);
    const titleRes = this.txt(x, 225, boxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 3,
      name: 'Заголовок'
    });
    const subRes = this.txt(x, titleRes.bottom + 22, subW, this.c.subtitle, {
      size: 20,
      family: this.bf,
      color: p.muted,
      lh: 1.45,
      maxLines: 3,
      name: 'Подзаголовок'
    });
    this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: this.secondaryTone() }
      ],
      x,
      subRes.bottom + 34,
      boxW,
      { h: 52 }
    );
    const mx = W - M - 600;
    const my = 110;
    const mw = 600;
    const mh = H - my - 60;
    this.media(mx, my, mw, mh, this.radius, 0);
    if (this.ref.media === 'photo') this.mediaBadge(mx + 22, my + mh - 84);
  }

  private heroStack(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const boxW = Math.min(1000, W - 2 * M);
    const boxX = (W - boxW) / 2;
    const subW = Math.min(660, W - 2 * M);
    const subX = (W - subW) / 2;
    this.eyebrow(M, 126, W - 2 * M, EYEBROW_DEFAULT, this.accentBg, 'center');
    const tSize = this.fitSize(this.c.title, boxW, 78, 40, 2);
    const titleRes = this.txt(boxX, 156, boxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      align: 'center',
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    const subRes = this.txt(subX, titleRes.bottom + 18, subW, this.c.subtitle, {
      size: 21,
      family: this.bf,
      color: p.muted,
      align: 'center',
      lh: 1.45,
      maxLines: 2,
      name: 'Подзаголовок'
    });
    const row = this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: this.secondaryTone() }
      ],
      M,
      subRes.bottom + 26,
      W - 2 * M,
      { h: 52, align: 'center' }
    );
    const mediaY = row.bottom + 40;
    const mediaH = Math.max(120, H - mediaY);
    if (this.ref.media === 'photo') {
      this.img(M, mediaY, W - 2 * M, mediaH, this.radius, this.photoAt(0), 'Фото');
      this.mediaBadge(M + 22, mediaY + mediaH - 84);
    } else {
      this.media(M, mediaY, W - 2 * M, mediaH, this.radius, 0);
    }
  }

  private heroCover(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    if (this.ref.media === 'photo') {
      this.img(0, 0, W, H, 0, this.photoAt(0), 'Фон — фото');
    } else {
      this.mediaAbs(0, 0, W, H, 0, { index: 0 });
    }
    this.rect(0, 0, W, H, '#000000', { opacity: 0.42, name: 'Затемнение' });
    const coverAccent = contrast(p.accent, '#000000') >= 2.6 ? p.accent : '#FFFFFF';
    this.softSpot(W - 420, -160, 520, 0.14);
    this.header(true);

    // индикаторы слайдов внизу справа
    const indW = 40;
    const indH = 4;
    const indGap = 12;
    const indX = W - M - (3 * indW + 2 * indGap);
    const indY = H - 96;
    for (let i = 0; i < 3; i++) {
      this.rect(indX + i * (indW + indGap), indY, indW, indH, i === 0 ? coverAccent : '#FFFFFF', {
        radius: 2,
        opacity: i === 0 ? 1 : 0.45,
        name: 'Индикатор слайда'
      });
    }

    const btnH = 56;
    const btnY = H - 130;
    const subSize = 22;
    const subBoxW = Math.min(720, W - 2 * M);
    const subMax = Math.max(1, Math.floor(subBoxW / (subSize * charK(this.bf, false))));
    const subH = wrapClamp(this.c.subtitle, subMax, 2).length * subSize * 1.4;
    const subY = btnY - 26 - subH;
    const titleBottomLimit = subY - 18;
    const titleBoxW = W - 2 * M;
    const base = this.ref.density === 'compact' ? 88 : 104;
    const tSize = this.fitSize(this.c.title, titleBoxW, base, 40, 2);
    const tMax = Math.max(1, Math.floor(titleBoxW / (tSize * charK(this.hf, this.upper))));
    const tH = wrapClamp(this.c.title, tMax, 2).length * tSize * 0.98;
    const titleY = Math.max(120, titleBottomLimit - tH);

    this.eyebrow(M, titleY - 32, titleBoxW, EYEBROW_DEFAULT, coverAccent, 'left');
    this.txt(M, titleY, titleBoxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: '#FFFFFF',
      lh: 0.98,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    this.txt(M, subY, subBoxW, this.c.subtitle, {
      size: subSize,
      family: this.bf,
      color: 'rgba(255,255,255,0.82)',
      lh: 1.4,
      maxLines: 2,
      name: 'Подзаголовок'
    });
    const maxBtnW = indX - M - 24;
    this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: 'ghost', onMedia: true }
      ],
      M,
      btnY,
      maxBtnW,
      { h: btnH, size: 17 }
    );
  }

  // ----- 2. SPLIT -----

  layoutSplit(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const x = M;
    const boxW = 600;
    const subW = 520;
    this.softSpot(W - 380, 20, 420, 0.12);
    this.eyebrow(x, 150, boxW, 'СТУДИЯ ДИЗАЙНА', this.accentBg, 'left');
    const base = this.ref.density === 'compact' ? 62 : this.ref.density === 'bold' ? 82 : 72;
    const tSize = this.fitSize(this.c.title, boxW, base, 40, 3);
    const titleRes = this.txt(x, 185, boxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 3,
      name: 'Заголовок'
    });
    const subSize = this.ref.density === 'compact' ? 19 : 20;
    const subRes = this.txt(x, titleRes.bottom + 24, subW, this.c.subtitle, {
      size: subSize,
      family: this.bf,
      color: p.muted,
      lh: 1.5,
      maxLines: 3,
      name: 'Подзаголовок'
    });

    const bullets = ['Дизайн, вёрстка и запуск под ключ', 'Адаптив под телефон и планшет', 'Поддержка после запуска сайта'];
    let cursor = subRes.bottom + 30;
    for (const item of bullets) {
      this.ell(x, cursor + 7, 10, 10, this.accentBg, { name: 'Пункт — маркер' });
      const bRes = this.txt(x + 26, cursor, subW, item, {
        size: 17,
        family: this.bf,
        color: p.text,
        lh: 1.38,
        maxLines: 2,
        name: 'Пункт списка'
      });
      cursor += Math.max(40, bRes.h + 14);
    }
    this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: this.secondaryTone() }
      ],
      x,
      cursor + 6,
      boxW,
      { h: 52 }
    );

    // мини-статистика внизу слева
    const statY = 770;
    const stats = [
      { v: '12', l: 'лет на рынке' },
      { v: '240+', l: 'проектов сдано' },
      { v: '98%', l: 'клиентов возвращаются' }
    ];
    for (let i = 0; i < stats.length; i++) {
      const sx = M + i * 204;
      const vRes = this.txt(sx, statY, 180, stats[i].v, {
        size: 30,
        family: this.hf,
        weight: 700,
        color: i === 0 ? this.accentBg : p.text,
        lh: 1.1,
        maxLines: 1,
        name: 'Цифра'
      });
      this.txt(sx, vRes.bottom + 4, 180, stats[i].l, {
        size: 13,
        family: this.bf,
        color: p.muted,
        lh: 1.35,
        maxLines: 1,
        name: 'Подпись цифры'
      });
    }

    // медиа справа
    const mx = 740;
    const my = 90;
    const mw = W - 740 - M;
    const mh = H - 180;
    this.media(mx, my, mw, mh, this.radius, 0);

    // плавающая карточка поверх нижнего левого угла медиа
    const cw = 300;
    const ch = 120;
    const cx = 700;
    const cy = my + mh - ch - 28;
    this.rect(cx, cy, cw, ch, p.surface, { radius: this.radius, stroke: p.line, strokeWidth: 1, name: 'Карточка поверх фото' });
    this.txt(cx + 24, cy + 22, cw - 48, 'О СТУДИИ В ЦИФРАХ', {
      size: 12,
      family: this.bf,
      weight: 600,
      color: p.muted,
      lh: 1.3,
      ls: 0.8,
      upper: true,
      maxLines: 1,
      name: 'Карточка — подпись'
    });
    this.txt(cx + 24, cy + 48, cw - 48, '12 лет на рынке', {
      size: 20,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      upper: this.upper,
      maxLines: 1,
      name: 'Карточка — значение'
    });
    this.rect(cx + 24, cy + 84, 40, 4, this.accentBg, { radius: 2, name: 'Карточка — акцент' });
  }

  // ----- 3. CATALOG -----

  layoutCatalog(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const gap = 24;
    this.softSpot(W - 320, -160, 460, 0.1);
    this.txt(M, 32, 420, this.c.brand, {
      size: 18,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 1,
      name: 'Бренд'
    });
    this.eyebrow(M, M, 520, 'КАТАЛОГ', this.accentBg, 'left');

    const titleBoxW = 900;
    const tSize = this.fitSize(this.c.title, titleBoxW, 54, 34, 2);
    const titleRes = this.txt(M, 100, titleBoxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.05,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    const linkBoxW = 260;
    const linkY = titleRes.y + Math.max(0, (tSize * 1.05 - 16 * 1.2) / 2);
    this.txt(W - M - linkBoxW, linkY, linkBoxW, this.c.cta2, {
      size: 16,
      family: this.bf,
      weight: 700,
      color: this.accentBg,
      align: 'right',
      lh: 1.2,
      maxLines: 1,
      name: 'Ссылка'
    });

    const filterY = titleRes.bottom + 26;
    const chips = ['Все', 'Хиты', 'Новинки'];
    let chipX = M;
    for (let i = 0; i < chips.length; i++) {
      const res = this.chip(chips[i], chipX, filterY, { active: i === 0, h: 40 });
      chipX = res.right + 12;
    }

    const gridTop = filterY + 40 + 24;
    const cw = (W - 2 * M - 2 * gap) / 3;
    const ch = Math.floor((H - gridTop - M - gap) / 2);
    const items = [
      { t: 'Стартовый сайт', d: 'Под ключ за 2 недели', p: 'от 450 BYN' },
      { t: 'Лендинг под запуск', d: 'Дизайн и вёрстка', p: 'от 900 BYN' },
      { t: 'Интернет-магазин', d: 'Каталог и оплата', p: 'от 1 200 BYN' },
      { t: 'Фирменный стиль', d: 'Логотип и гайдлайн', p: 'от 600 BYN' },
      { t: 'Дизайн-система', d: 'Компоненты и токены', p: 'от 1 500 BYN' },
      { t: 'Реклама и трафик', d: 'Настройка и ведение', p: 'от 300 BYN' }
    ];
    const cardR = this.radius > 0 ? Math.round(this.radius * 1.1) : 4;
    const priceColor = this.accentOn(p.surface);
    const btnLabel = this.c.cta.length <= 14 ? this.c.cta : this.c.cta.slice(0, 13) + '…';
    const btnW = this.btnWidth(btnLabel, { size: 14, minW: 96, pad: 20 });

    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const cx = M + col * (cw + gap);
      const cy = gridTop + row * (ch + gap);
      const item = items[i];
      this.rect(cx, cy, cw, ch, p.surface, { radius: cardR, stroke: p.line, strokeWidth: 1, name: 'Карточка' });

      const padI = 12;
      const iw = cw - padI * 2;
      const ih = Math.min(Math.round(ch * 0.55), ch - 96);
      const ix = cx + padI;
      const iy = cy + padI;
      const imgR = Math.min(this.radius, Math.round(ih / 2));
      if (this.ref.media === 'photo') this.img(ix, iy, iw, ih, imgR, this.photoAt(i), 'Фото карточки');
      else this.mediaMini(ix, iy, iw, ih, imgR, i);

      const tRes = this.txt(cx + 16, iy + ih + 14, cw - 32, item.t, {
        size: 19,
        family: this.hf,
        weight: 700,
        color: p.text,
        lh: 1.2,
        ls: this.ref.headingTracking,
        upper: this.upper,
        maxLines: 1,
        name: 'Название'
      });
      this.txt(cx + 16, tRes.bottom + 4, cw - 32, item.d, {
        size: 14,
        family: this.bf,
        color: p.muted,
        lh: 1.35,
        maxLines: 1,
        name: 'Описание'
      });

      const priceSize = 22;
      const priceY = cy + ch - 14 - priceSize * 1.2;
      this.txt(cx + 16, priceY, cw - 32 - btnW - 20, item.p, {
        size: priceSize,
        family: this.hf,
        weight: 700,
        color: priceColor,
        lh: 1.2,
        upper: this.upper,
        maxLines: 1,
        name: 'Цена'
      });
      this.button(btnLabel, cx + cw - 16 - btnW, cy + ch - 14 - 36, {
        tone: 'primary',
        h: 36,
        size: 14,
        w: btnW,
        minW: 96,
        pad: 20,
        name: 'Кнопка карточки'
      });
    }
  }

  // ----- 4. PORTFOLIO -----

  layoutPortfolio(): void {
    const W = this.W;
    const H = this.H;
    const M = this.M;
    const p = this.p;
    const gap = 24;
    this.softSpot(W - 360, -160, 440, 0.1);
    this.txt(M, 32, 420, this.c.brand, {
      size: 18,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 1,
      name: 'Бренд'
    });
    this.eyebrow(M, M, 520, 'ПОРТФОЛИО', this.accentBg, 'left');

    const titleBoxW = 940;
    const tSize = this.fitSize(this.c.title, titleBoxW, 54, 34, 2);
    const titleRes = this.txt(M, M + 28, titleBoxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.05,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    this.txt(W - M - 320, M + 46, 320, '120 работ · 2019—2026', {
      size: 16,
      family: this.bf,
      color: p.muted,
      align: 'right',
      lh: 1.3,
      maxLines: 1,
      name: 'Счётчик работ'
    });

    const gridTop = Math.max(230, titleRes.bottom + 24);
    const C = W - 2 * M;
    const fw = 620;
    const fh = 400;
    const rx = M + fw + gap;
    const rw = C - fw - gap;
    const ry1 = gridTop;
    const ry2 = gridTop + 188 + gap;
    const by = gridTop + fh + gap;
    const bh = H - M - by;
    const bw = (C - 2 * gap) / 3;
    const cards: { x: number; y: number; w: number; h: number; i: number; titleSize: number }[] = [
      { x: M, y: gridTop, w: fw, h: fh, i: 0, titleSize: 22 },
      { x: rx, y: ry1, w: rw, h: 188, i: 1, titleSize: 18 },
      { x: rx, y: ry2, w: rw, h: 188, i: 2, titleSize: 18 },
      { x: M, y: by, w: bw, h: bh, i: 3, titleSize: 18 },
      { x: M + bw + gap, y: by, w: bw, h: bh, i: 4, titleSize: 18 },
      { x: M + 2 * (bw + gap), y: by, w: bw, h: bh, i: 5, titleSize: 18 }
    ];
    const names = [
      'Северный дом — сайт',
      'Кофейня «Пар» — бренд',
      'Онлайн-курс — лендинг',
      'Архитектура — портфолио',
      'Пекарня — упаковка',
      'Студия йоги — сайт'
    ];
    const metas = ['Сайт · 2026', 'Бренд · 2025', 'Лендинг · 2026', 'Портфолио · 2025', 'Упаковка · 2026', 'Сайт · 2026'];

    for (const card of cards) {
      const { x, y, w, h, i, titleSize } = card;
      if (this.ref.media === 'photo') {
        this.img(x, y, w, h, this.radius, this.photoAt(i), 'Фото работы');
        const ph = 64;
        const inset = this.radius > 0;
        const px = inset ? x + 10 : x;
        const pw = inset ? w - 20 : w;
        const py = inset ? y + h - 10 - ph : y + h - ph;
        this.rect(px, py, pw, ph, '#000000', {
          radius: inset ? Math.round(this.radius / 2) : 0,
          opacity: 0.45,
          name: 'Подложка подписи'
        });
        const estTitleH = titleSize * 1.18;
        const estMetaH = 13 * 1.3;
        const off = Math.max(6, Math.round((ph - (estTitleH + 2 + estMetaH)) / 2));
        const tRes = this.txt(px + 14, py + off, pw - 28, names[i], {
          size: titleSize,
          family: this.hf,
          weight: 700,
          color: '#FFFFFF',
          lh: 1.18,
          ls: this.ref.headingTracking,
          upper: this.upper,
          maxLines: 1,
          name: 'Название работы'
        });
        this.txt(px + 14, tRes.bottom + 2, pw - 28, metas[i], {
          size: 13,
          family: this.bf,
          color: 'rgba(255,255,255,0.78)',
          lh: 1.3,
          maxLines: 1,
          name: 'Мета работы'
        });
      } else {
        const ih = h - 60;
        if (this.ref.media === 'ui') this.mediaUi(x, y, w, ih, this.radius, { index: i });
        else this.mediaAbs(x, y, w, ih, this.radius, { index: i });
        const tRes = this.txt(x, y + ih + 10, w, names[i], {
          size: titleSize,
          family: this.hf,
          weight: 700,
          color: p.text,
          lh: 1.18,
          ls: this.ref.headingTracking,
          upper: this.upper,
          maxLines: 1,
          name: 'Название работы'
        });
        this.txt(x, tRes.bottom + 2, w, metas[i], {
          size: 13,
          family: this.bf,
          color: p.muted,
          lh: 1.3,
          maxLines: 1,
          name: 'Мета работы'
        });
      }
    }
  }

  // ----- 5. PRICING -----

  layoutPricing(): void {
    const W = this.W;
    const M = this.M;
    const p = this.p;
    const gap = 24;
    this.softSpot(W - 360, -180, 480, 0.1);
    this.txt(M, 38, 420, this.c.brand, {
      size: 18,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 1,
      name: 'Бренд'
    });
    this.eyebrow(M, 84, W - 2 * M, 'ТАРИФЫ', this.accentBg, 'center');

    const tSize = this.fitSize(this.c.title, W - 2 * M, 54, 40, 2);
    const titleRes = this.txt(M, 112, W - 2 * M, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      align: 'center',
      lh: 1.05,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    const subW = Math.min(720, W - 2 * M);
    const subRes = this.txt((W - subW) / 2, titleRes.bottom + 14, subW, this.c.subtitle, {
      size: 19,
      family: this.bf,
      color: p.muted,
      align: 'center',
      lh: 1.45,
      maxLines: 2,
      name: 'Подзаголовок'
    });

    const cardsY = Math.max(320, subRes.bottom + 28);
    const cardsH = Math.min(560, 894 - cardsY);
    const cw = (W - 2 * M - 2 * gap) / 3;
    const cardR = Math.max(8, Math.round(this.radius * 1.3));
    const plans = [
      {
        name: 'Старт',
        price: '0',
        desc: 'Для личного проекта или визитки',
        feats: ['Одностраничный сайт', 'Базовое SEO', 'Поддержка 1 месяц'],
        cta: this.c.cta
      },
      {
        name: 'Студия',
        price: '49',
        desc: 'Для растущего бизнеса и лендингов',
        feats: ['Одностраничный сайт', 'Дизайн под клиента', 'Мультиязычность', 'Поддержка 3 месяца'],
        cta: this.c.cta
      },
      {
        name: 'Премиум',
        price: '99',
        desc: 'Для магазинов и крупных сервисов',
        feats: ['Магазин или портал', 'Индивидуальный дизайн', 'Мультиязычность', 'Приоритетная поддержка'],
        cta: this.c.cta
      }
    ];

    for (let i = 0; i < 3; i++) {
      const mid = i === 1;
      const plan = plans[i];
      const cx = M + i * (cw + gap);
      const cy = cardsY;
      const innerX = cx + 32;
      const innerW = cw - 64;
      const softInk = mid ? this.onAccent : p.muted;
      const markerColor = mid ? this.onAccent : this.accentOn(p.surface);

      this.rect(cx, cy, cw, cardsH, mid ? p.accent : p.surface, {
        radius: cardR,
        stroke: mid ? null : p.line,
        strokeWidth: 1,
        name: mid ? 'Тариф — выделенный' : 'Тариф'
      });
      const nameRes = this.txt(innerX, cy + 32, innerW, plan.name, {
        size: 15,
        family: this.bf,
        weight: 700,
        color: softInk,
        lh: 1.3,
        maxLines: 1,
        name: 'Название тарифа'
      });
      const priceRes = this.txt(innerX, nameRes.bottom + 14, innerW, plan.price, {
        size: 56,
        family: this.hf,
        weight: 800,
        color: mid ? this.onAccent : p.text,
        lh: 1.1,
        maxLines: 1,
        name: 'Цена'
      });
      const unitX = priceRes.x + priceRes.w + 10;
      this.txt(unitX, priceRes.bottom - 15 * 1.2, Math.max(40, innerX + innerW - unitX), 'BYN / мес', {
        size: 15,
        family: this.bf,
        color: softInk,
        lh: 1.2,
        maxLines: 1,
        name: 'Цена — единица'
      });
      const descRes = this.txt(innerX, priceRes.bottom + 8, innerW, plan.desc, {
        size: 15,
        family: this.bf,
        color: softInk,
        lh: 1.4,
        maxLines: 2,
        name: 'Описание тарифа'
      });
      const divY = descRes.bottom + 22;
      this.rect(innerX, divY, innerW, 1, mid ? this.onAccent : p.line, {
        opacity: mid ? 0.3 : 1,
        name: 'Разделитель тарифа'
      });
      let fy = divY + 24;
      for (const feat of plan.feats) {
        this.ell(innerX, fy + 2, 18, 18, markerColor, { name: 'Пункт — маркер' });
        const fRes = this.txt(innerX + 30, fy, innerW - 30, feat, {
          size: 16,
          family: this.bf,
          color: mid ? this.onAccent : p.text,
          lh: 1.35,
          maxLines: 1,
          name: 'Пункт тарифа'
        });
        fy += Math.max(42, fRes.h + 18);
      }
      this.button(plan.cta, innerX, cy + cardsH - 32 - 52, {
        tone: mid ? 'bg' : 'outline',
        h: 52,
        w: innerW,
        name: 'Кнопка тарифа'
      });
    }

    // плашка «Хит» над средней карточкой
    const badgeLabel = 'Хит';
    const bSize = 12;
    const bH = 28;
    const bW = Math.max(64, Math.round(badgeLabel.length * bSize * 0.62) + 32);
    const bx = M + (cw + gap) + cw / 2 - bW / 2;
    const byy = cardsY - 14;
    this.rect(bx, byy, bW, bH, p.accent2, {
      radius: this.ref.button === 'pill' ? bH / 2 : Math.max(6, this.radius),
      name: 'Плашка «Хит»'
    });
    this.txt(bx + 6, byy + (bH - bSize * 1.2) / 2, bW - 12, badgeLabel, {
      size: bSize,
      family: this.bf,
      weight: 700,
      color: textOn(p.accent2),
      align: 'center',
      lh: 1.2,
      upper: this.upper,
      maxLines: 1,
      name: 'Плашка — текст'
    });

    this.txt(M, 920, W - 2 * M, 'Цены без НДС · Скидка 10% при оплате за год', {
      size: 14,
      family: this.bf,
      color: p.muted,
      align: 'center',
      lh: 1.35,
      maxLines: 1,
      name: 'Сноска'
    });
  }

  // ----- 6. ABOUT -----

  layoutAbout(): void {
    const W = this.W;
    const M = this.M;
    const p = this.p;
    this.softSpot(W - 340, -170, 460, 0.1);
    this.txt(M, 32, 420, this.c.brand, {
      size: 18,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 1,
      name: 'Бренд'
    });
    this.eyebrow(M, M, 520, 'О СТУДИИ', this.accentBg, 'left');
    const tSize = this.fitSize(this.c.title, W - 2 * M, 60, 40, 2);
    const titleRes = this.txt(M, M + 28, W - 2 * M, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 2,
      name: 'Заголовок'
    });
    const lineY = Math.max(250, titleRes.bottom + 30);
    this.rect(M, lineY, W - 2 * M, 1, p.line, { name: 'Разделитель' });

    const mediaY = lineY + 40;
    const mediaW = 640;
    const mediaH = 420;
    this.media(M, mediaY, mediaW, mediaH, this.radius, 0);

    const rx = M + mediaW + 56;
    const rw = W - M - rx;
    const paraRes = this.txt(rx, lineY + 50, rw, this.c.subtitle, {
      size: 20,
      family: this.bf,
      color: p.text,
      lh: 1.55,
      maxLines: 4,
      name: 'Абзац'
    });

    const statsY = Math.max(500, paraRes.bottom + 36);
    const stats = [
      { v: '12', l: 'лет на рынке' },
      { v: '240+', l: 'проектов сдано' },
      { v: '98%', l: 'клиентов возвращаются' }
    ];
    const colW = (rw - 2 * 24) / 3;
    for (let i = 0; i < stats.length; i++) {
      const sx = rx + i * (colW + 24);
      const vRes = this.txt(sx, statsY, colW, stats[i].v, {
        size: 52,
        family: this.hf,
        weight: 800,
        color: i === 0 ? this.accentBg : p.text,
        lh: 1.05,
        maxLines: 1,
        name: 'Цифра'
      });
      this.txt(sx, vRes.bottom + 6, colW, stats[i].l, {
        size: 14,
        family: this.bf,
        color: p.muted,
        lh: 1.35,
        maxLines: 2,
        name: 'Подпись цифры'
      });
    }

    const line2Y = 744;
    this.rect(M, line2Y, W - 2 * M, 1, p.line, { name: 'Разделитель' });
    const principles = [
      'Сначала бриф и цели, потом дизайн',
      'Чистый код без конструкторов',
      'Сроки и смета фиксируются в договоре',
      'Поддержка после запуска'
    ];
    const pColW = (W - 2 * M - 3 * 24) / 4;
    for (let i = 0; i < 4; i++) {
      const px = M + i * (pColW + 24);
      this.txt(px, 760, pColW, '0' + (i + 1), {
        size: 14,
        family: this.hf,
        weight: 700,
        color: this.accentBg,
        lh: 1.3,
        maxLines: 1,
        name: 'Номер принципа'
      });
      this.txt(px, 784, pColW, principles[i], {
        size: 16,
        family: this.bf,
        color: p.text,
        lh: 1.45,
        maxLines: 2,
        name: 'Принцип'
      });
    }
  }

  // ----- 7. APP -----

  layoutApp(): void {
    const W = this.W;
    const M = this.M;
    const p = this.p;
    const x = M;
    const boxW = 580;
    const subW = 520;
    this.softSpot(W - 560, 100, 520, 0.14);
    this.eyebrow(x, 150, boxW, 'ПРИЛОЖЕНИЕ', this.accentBg, 'left');
    const tSize = this.fitSize(this.c.title, boxW, 68, 40, 3);
    const titleRes = this.txt(x, 185, boxW, this.c.title, {
      size: tSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 1.02,
      ls: this.ref.headingTracking,
      upper: this.upper,
      maxLines: 3,
      name: 'Заголовок'
    });
    const subRes = this.txt(x, titleRes.bottom + 24, subW, this.c.subtitle, {
      size: 19,
      family: this.bf,
      color: p.muted,
      lh: 1.5,
      maxLines: 2,
      name: 'Подзаголовок'
    });

    const feats = [
      { t: 'Уведомления вовремя', d: 'Заявки и статусы приходят сразу' },
      { t: 'Работает офлайн', d: 'Доступ к данным без интернета' },
      { t: 'Синхронизация между устройствами', d: 'Одно приложение на всех экранах' }
    ];
    const iconR = Math.max(8, Math.min(22, this.radius));
    let fy = subRes.bottom + 32;
    for (let i = 0; i < feats.length; i++) {
      const sqFill = i === 0 ? p.accent : i === 1 ? p.accent2 : p.surface;
      const hasStroke = i === 2;
      this.rect(x, fy, 44, 44, sqFill, {
        radius: iconR,
        stroke: hasStroke ? p.line : null,
        strokeWidth: hasStroke ? 1.5 : 0,
        name: 'Фича — знак'
      });
      if (i === 0) this.rect(x + 14, fy + 14, 16, 16, this.onAccent, { radius: 4, opacity: 0.95, name: 'Фича — символ' });
      else if (i === 1) this.ell(x + 15, fy + 15, 14, 14, textOn(p.accent2), { name: 'Фича — символ' });
      else this.rect(x + 13, fy + 20, 18, 4, this.accentOn(p.surface), { radius: 2, name: 'Фича — символ' });
      this.txt(x + 60, fy, boxW - 60, feats[i].t, {
        size: 17,
        family: this.bf,
        weight: 700,
        color: p.text,
        lh: 1.3,
        maxLines: 1,
        name: 'Фича — название'
      });
      this.txt(x + 60, fy + 24, boxW - 60, feats[i].d, {
        size: 14,
        family: this.bf,
        color: p.muted,
        lh: 1.38,
        maxLines: 2,
        name: 'Фича — описание'
      });
      fy += 64;
    }
    const row = this.buttonRow(
      [
        { label: this.c.cta, tone: 'primary' },
        { label: this.c.cta2, tone: this.secondaryTone() }
      ],
      x,
      fy + 24,
      boxW,
      { h: 52 }
    );
    this.txt(x, row.bottom + 16, boxW, 'Бесплатно · iOS и Android', {
      size: 13,
      family: this.bf,
      color: p.muted,
      lh: 1.35,
      maxLines: 1,
      name: 'Подпись'
    });

    // окно-мокап справа
    const wx = 780;
    const wy = 110;
    const ww = 560;
    const wh = 520;
    const winR = Math.max(12, Math.round(this.radius * 1.2));
    this.mediaUi(wx, wy, ww, wh, winR, { index: 0 });

    // плавающая карточка поверх нижнего левого угла окна
    const cardW = 250;
    const cardH = 130;
    const cardX = 700;
    const cardY = 540;
    this.rect(cardX, cardY, cardW, cardH, p.bg, { radius: winR, stroke: p.line, strokeWidth: 1.2, name: 'Плавающая карточка' });
    this.txt(cardX + 22, cardY + 20, cardW - 44, 'Сегодня', {
      size: 13,
      family: this.bf,
      color: p.muted,
      lh: 1.3,
      maxLines: 1,
      name: 'Карточка — подпись'
    });
    this.txt(cardX + 22, cardY + 42, cardW - 44, '128', {
      size: 34,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.15,
      maxLines: 1,
      name: 'Карточка — число'
    });
    this.rect(cardX + 22, cardY + 96, 132, 6, p.accent2, { radius: 3, name: 'Карточка — индикатор' });
  }

  // ----- 8. PROMO -----

  layoutPromo(): void {
    const W = this.W;
    const H = this.H;
    const P = 56;
    const p = this.p;
    const upper = this.upper;

    // декор первыми слоями
    this.softSpot(-160, H - 440, 560, 0.14);
    this.softSpot(640, -60, 520, 0.16);
    this.ell(660, 96, 420, 420, p.accent, { opacity: 0.95, name: 'Акцентный круг' });
    this.rect(P, 932, W - 2 * P, 1, p.line, { opacity: 0.9, name: 'Линия' });

    const photoX = 684;
    const photoY = 110;
    const photoW = 340;
    const photoH = 420;

    // верх: бренд и подписи
    const brandRes = this.txt(P, P, 560, this.c.brand, {
      size: 22,
      family: this.hf,
      weight: 700,
      color: p.text,
      lh: 1.2,
      ls: this.ref.headingTracking,
      upper,
      maxLines: 1,
      name: 'Бренд'
    });
    this.txt(P, brandRes.bottom + 6, 560, 'СТУДИЯ ДИЗАЙНА · 2026', {
      size: 12,
      family: this.bf,
      weight: 500,
      color: p.muted,
      lh: 1.35,
      ls: 1.2,
      upper: true,
      maxLines: 1,
      name: 'Подпись бренда'
    });
    this.txt(W - P - 220, P, 220, 'ОТКРЫТ НАБОР\nНА ПРОЕКТЫ', {
      size: 12,
      family: this.bf,
      weight: 500,
      color: p.muted,
      align: 'right',
      lh: 1.45,
      ls: 1.2,
      upper: true,
      maxLines: 2,
      name: 'Верхняя подпись'
    });

    // медиа справа сверху
    if (this.ref.media === 'photo') {
      this.img(photoX, photoY, photoW, photoH, this.radius, this.photoAt(0), 'Фото постера');
    } else {
      this.media(photoX, photoY, photoW, photoH, this.radius, 0);
    }
    this.ell(photoX - 16, photoY - 16, 32, 32, p.accent2, {
      stroke: p.bg,
      strokeWidth: 4,
      name: 'Акцентная точка'
    });

    // заголовок: кегль по длине строки
    const titleBoxW = W - 2 * P;
    const titleStr = upper ? this.c.title.toUpperCase() : this.c.title;
    const visibleLen = titleStr.replace(/\s+/g, ' ').trim().length;
    const baseSize = visibleLen <= 12 ? 150 : visibleLen <= 24 ? 120 : visibleLen <= 40 ? 88 : visibleLen <= 70 ? 64 : 48;
    const tk = charK(this.hf, upper);
    const tMaxChars = Math.max(1, Math.floor(titleBoxW / (baseSize * tk)));
    const tLines = wrapClamp(titleStr, tMaxChars, 4);
    let maxLen = 0;
    for (const l of tLines) maxLen = Math.max(maxLen, l.length);
    const ls = this.ref.headingTracking;
    const lineW = Math.ceil(maxLen * baseSize * tk + Math.max(0, maxLen - 1) * Math.max(0, ls));
    const tH = tLines.length * baseSize * 0.96;
    const wide = lineW > 616;

    const subSize = 21;
    const subBoxW = 620;
    const subMax = Math.max(1, Math.floor(subBoxW / (subSize * charK(this.bf, false))));
    const subH = wrapClamp(this.c.subtitle, subMax, 2).length * subSize * 1.45;
    const maxTitleBottom = 922 - subH - 20;
    const prefY = tLines.length <= 2 ? 360 : tLines.length === 3 ? 300 : 280;
    let titleY = prefY;
    if (wide && titleY < 546) titleY = 546;
    if (titleY + tH > maxTitleBottom) titleY = Math.max(130, maxTitleBottom - tH);
    if (wide && titleY < 546) titleY = 546;

    const titleRes = this.txt(P, titleY, titleBoxW, this.c.title, {
      size: baseSize,
      family: this.hf,
      weight: this.ref.headingWeight,
      color: p.text,
      lh: 0.96,
      ls,
      upper,
      maxLines: 4,
      name: 'Заголовок'
    });
    this.txt(P, titleRes.bottom + 20, subBoxW, this.c.subtitle, {
      size: subSize,
      family: this.bf,
      color: p.muted,
      lh: 1.45,
      maxLines: 2,
      name: 'Подзаголовок'
    });

    // кнопка и текст-ссылка внизу слева
    const btnY = H - P - 56;
    const btnH = 56;
    const btn = this.button(this.c.cta, P, btnY, { tone: 'primary', h: btnH, size: 17 });
    const linkColor = this.accentBg;
    const linkX = btn.right + 30;
    const linkMaxW = Math.max(80, W - P - linkX);
    const linkRes = this.txt(linkX, btnY + (btnH - 16 * 1.25) / 2, Math.min(linkMaxW, 420), this.c.cta2, {
      size: 16,
      family: this.bf,
      weight: 700,
      color: linkColor,
      lh: 1.25,
      maxLines: 1,
      name: 'Ссылка'
    });
    this.rect(linkRes.x, linkRes.bottom + 5, linkRes.w, 2, linkColor, { radius: 1, name: 'Подчёркивание' });

    // штрих-код справа внизу
    const barWs = [4, 2, 6, 3, 5, 2, 4, 6, 3, 5];
    const barStep = 8;
    const barH = 54;
    let total = 0;
    for (let i = 0; i < barWs.length; i++) total = Math.max(total, i * barStep + barWs[i]);
    const barX = W - P - total;
    const barY = H - P - 26 - barH;
    for (let i = 0; i < barWs.length; i++) {
      this.rect(barX + i * barStep, barY, barWs[i], barH, p.text, {
        opacity: 0.55,
        name: 'Штрих-код'
      });
    }
    this.txt(W - P - 220, barY + barH + 6, 220, '№ 01 · 2026', {
      size: 12,
      family: this.bf,
      color: p.muted,
      align: 'right',
      lh: 1.3,
      ls: 1.0,
      maxLines: 1,
      name: 'Штрих-код — подпись'
    });
  }
}

// ---------- финальная страховка границ ----------

function containNodes(nodes: SceneNode[], W: number, H: number): SceneNode[] {
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue;
    n.x = Number.isFinite(n.x) ? n.x : 0;
    n.y = Number.isFinite(n.y) ? n.y : 0;
    n.w = Number.isFinite(n.w) ? n.w : 0;
    n.h = Number.isFinite(n.h) ? n.h : 0;
    n.opacity = Number.isFinite(n.opacity) ? Math.min(1, Math.max(0, n.opacity)) : 1;
    n.radius = Number.isFinite(n.radius) ? Math.max(0, n.radius) : 0;
    if (n.opacity > 0.25) {
      if (n.type === 'text') {
        if (n.w > W) n.w = W;
        if (n.x < 0) n.x = 0;
        if (n.x + n.w > W) n.x = Math.max(0, W - n.w);
        if (n.h > H) {
          const f = H / n.h;
          n.fontSize = Math.max(1, n.fontSize * f);
          n.h = H;
        }
        if (n.y < 0) n.y = 0;
        if (n.y + n.h > H) n.y = Math.max(0, H - n.h);
      } else {
        if (n.x < 0) {
          n.w += n.x;
          n.x = 0;
        }
        if (n.y < 0) {
          n.h += n.y;
          n.y = 0;
        }
        if (n.w < 0) n.w = 0;
        if (n.h < 0) n.h = 0;
        if (n.x > W) {
          n.x = W;
          n.w = 0;
        }
        if (n.y > H) {
          n.y = H;
          n.h = 0;
        }
        if (n.x + n.w > W) n.w = Math.max(0, W - n.x);
        if (n.y + n.h > H) n.h = Math.max(0, H - n.y);
      }
    }
  }
  return nodes;
}

// ---------- экспорт ----------

export function buildCompLayout(
  layout: CompLayoutId,
  ref: CompReference,
  content: CompContent
): { w: number; h: number; background: string; nodes: SceneNode[] } {
  const wanted = typeof layout === 'string' ? layout : '';
  const info = COMP_LAYOUTS.find((l) => l.id === wanted) ?? COMP_LAYOUTS[0];
  const R = normalizeRef(ref);
  const C = resolveContent(content, info.id);
  const W = info.w;
  const H = info.h;
  const M = Math.round(W * 0.05);
  const cp = new Composer(W, H, M, R, C);
  switch (info.id) {
    case 'split':
      cp.layoutSplit();
      break;
    case 'catalog':
      cp.layoutCatalog();
      break;
    case 'portfolio':
      cp.layoutPortfolio();
      break;
    case 'pricing':
      cp.layoutPricing();
      break;
    case 'about':
      cp.layoutAbout();
      break;
    case 'app':
      cp.layoutApp();
      break;
    case 'promo':
      cp.layoutPromo();
      break;
    case 'hero':
    default:
      cp.layoutHero();
      break;
  }
  return { w: W, h: H, background: R.palette.bg, nodes: containNodes(cp.nodes, W, H) };
}
