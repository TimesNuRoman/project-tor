/**
 * Подложки для фото: декоративные основы под фотографию для блоков сайта.
 * 12 стилей × 14 цветовых схем × 6 форматов. Узлы — rect, ellipse и image
 * (exportSvg рисует именно их). Всё детерминировано: вход не мутируется,
 * id через newId('bd'), без Math.random/Date.now. Геометрия построена так,
 * что декор либо не пересекается с фото, либо полностью его содержит —
 * тогда inspect_layout не выдаёт ложных «наложений».
 */
import type { Document, ImageNode, SceneNode } from './types';
import { addNode, findNode, newId } from './ops';
import { nodeBounds } from './geometry';
import { exportSvg } from './export/svg';

/** Префикс имени фрейма, в который кладётся подложка. */
export const BACKDROP_SHEET_PREFIX = 'Подложка · ';

export type BackdropStyleId =
  | 'plate'
  | 'capsule'
  | 'circle'
  | 'frame'
  | 'split'
  | 'blob'
  | 'dots'
  | 'corner'
  | 'stack'
  | 'ribbon'
  | 'tilt'
  | 'outline';

export type BackdropFormatId = 'wide' | 'landscape' | 'square' | 'card' | 'portrait' | 'story';

export interface BackdropStyle {
  id: BackdropStyleId;
  label: string;
  hint: string;
  /** Фото по умолчанию для стиля. */
  photo: string;
}

export interface BackdropScheme {
  id: string;
  label: string;
  hint: string;
  bg: string;
  surface: string;
  accent: string;
  accent2: string;
  ink: string;
  line: string;
  onAccent: string;
  dark?: boolean;
}

export interface BackdropFormat {
  id: BackdropFormatId;
  label: string;
  hint: string;
  w: number;
  h: number;
}

export interface BackdropPhoto {
  id: string;
  label: string;
  src: string;
}

/** Настройки подложки (плагин, окно-студия, шаг генератора). */
export interface BackdropSettings {
  style: BackdropStyleId;
  scheme: string;
  format: BackdropFormatId;
  photo: string;
  accent: string;
}

/** Готовая подложка: холст W×H и узлы в локальных координатах (0..w, 0..h). */
export interface BackdropArt {
  style: BackdropStyleId;
  scheme: string;
  format: BackdropFormatId;
  title: string;
  w: number;
  h: number;
  background: string;
  nodes: SceneNode[];
  photoSrc: string;
}

// ---------- каталог ----------

export const BACKDROP_STYLES: BackdropStyle[] = [
  { id: 'plate', label: 'Плашка', hint: 'Цветная плашка со сдвигом за фото', photo: 'product' },
  { id: 'capsule', label: 'Капсула', hint: 'Фото в капсуле на цветном контуре', photo: 'portrait' },
  { id: 'circle', label: 'Круг', hint: 'Круглое фото в двух кольцах', photo: 'portrait2' },
  { id: 'frame', label: 'Паспарту', hint: 'Фотокарточка в широкой рамке', photo: 'landscape' },
  { id: 'split', label: 'Сплит', hint: 'Два блока: цветной и фото', photo: 'interior' },
  { id: 'blob', label: 'Пятно', hint: 'Мягкое пятно за округлым фото', photo: 'coffee' },
  { id: 'dots', label: 'Точки', hint: 'Сетка точек и полоса рядом с фото', photo: 'arch' },
  { id: 'corner', label: 'Угол', hint: 'Уголок-скобка и крупное фото', photo: 'headphones' },
  { id: 'stack', label: 'Стопка', hint: 'Две плашки друг на друге', photo: 'interior2' },
  { id: 'ribbon', label: 'Лента', hint: 'Широкая цветная лента с фото', photo: 'food' },
  { id: 'tilt', label: 'Под углом', hint: 'Фото-карточка под наклоном на плашке', photo: 'city' },
  { id: 'outline', label: 'Контур', hint: 'Рамка-контур и фото внутри', photo: 'tech' }
];

export const BACKDROP_SCHEMES: BackdropScheme[] = [
  {
    id: 'lemon',
    label: 'Лимон и графит',
    hint: 'Кремовый фон, кислотный жёлтый',
    bg: '#F4F1E8',
    surface: '#FFFFFF',
    accent: '#EDE82B',
    accent2: '#17181B',
    ink: '#141518',
    line: '#DCD8CB',
    onAccent: '#111111'
  },
  {
    id: 'clay',
    label: 'Крем и терракота',
    hint: 'Тёплый крем, обожжённая глина',
    bg: '#FBF6EE',
    surface: '#FFFFFF',
    accent: '#E4572E',
    accent2: '#2E282A',
    ink: '#2E282A',
    line: '#E8DCCB',
    onAccent: '#FFFFFF'
  },
  {
    id: 'violet',
    label: 'Сирень и фиолет',
    hint: 'Нежный сиреневый, насыщенный акцент',
    bg: '#F5F3FF',
    surface: '#FFFFFF',
    accent: '#7C3AED',
    accent2: '#1E1B4B',
    ink: '#1E1B4B',
    line: '#E2DCF7',
    onAccent: '#FFFFFF'
  },
  {
    id: 'mint',
    label: 'Мята и изумруд',
    hint: 'Свежий зелёный, тёмная хвоя',
    bg: '#F0FBF7',
    surface: '#FFFFFF',
    accent: '#10B981',
    accent2: '#064E3B',
    ink: '#0B3B2E',
    line: '#D2EEE3',
    onAccent: '#FFFFFF'
  },
  {
    id: 'sky',
    label: 'Небо и кобальт',
    hint: 'Холодный фон, синий акцент',
    bg: '#F2F6FF',
    surface: '#FFFFFF',
    accent: '#2F6BFF',
    accent2: '#0F1E3D',
    ink: '#101C36',
    line: '#D7E2FA',
    onAccent: '#FFFFFF'
  },
  {
    id: 'coral',
    label: 'Пудра и коралл',
    hint: 'Розовее пудры, тёплый коралл',
    bg: '#FFF5F3',
    surface: '#FFFFFF',
    accent: '#FF6B4A',
    accent2: '#3A2A2E',
    ink: '#3A2A2E',
    line: '#F6DDD6',
    onAccent: '#FFFFFF'
  },
  {
    id: 'sand',
    label: 'Песок и шоколад',
    hint: 'Бежевый фон, цвет какао',
    bg: '#F7F1E6',
    surface: '#FFFDF8',
    accent: '#8B5E3C',
    accent2: '#2B2118',
    ink: '#2B2118',
    line: '#E6DAC5',
    onAccent: '#FFFFFF'
  },
  {
    id: 'olive',
    label: 'Хаки и олива',
    hint: 'Спокойный хаки, оливковый акцент',
    bg: '#F3F4EC',
    surface: '#FFFFFF',
    accent: '#6B7C32',
    accent2: '#1F2416',
    ink: '#1F2416',
    line: '#DEE2CF',
    onAccent: '#FFFFFF'
  },
  {
    id: 'steel',
    label: 'Графит и сталь',
    hint: 'Монохром: графит и серый',
    bg: '#ECEEF2',
    surface: '#FFFFFF',
    accent: '#23262D',
    accent2: '#8B93A1',
    ink: '#17191D',
    line: '#D8DCE3',
    onAccent: '#FFFFFF'
  },
  {
    id: 'sunset',
    label: 'Закат и слива',
    hint: 'Оранжевый закат и фиолетовый',
    bg: '#FFF1E6',
    surface: '#FFFFFF',
    accent: '#FF7A45',
    accent2: '#6C2BD9',
    ink: '#2A1A3A',
    line: '#F5DAC6',
    onAccent: '#FFFFFF'
  },
  {
    id: 'lagoon',
    label: 'Бирюза и глубина',
    hint: 'Бирюзовый акцент, глубокий синий',
    bg: '#EEF9FB',
    surface: '#FFFFFF',
    accent: '#0EA5B7',
    accent2: '#0B2545',
    ink: '#0B2545',
    line: '#CFE9EF',
    onAccent: '#FFFFFF'
  },
  {
    id: 'berry',
    label: 'Вишня и сливки',
    hint: 'Ягодный акцент, нежный фон',
    bg: '#FDF2F4',
    surface: '#FFFFFF',
    accent: '#C2185B',
    accent2: '#3B0A1E',
    ink: '#3B0A1E',
    line: '#F2D6DD',
    onAccent: '#FFFFFF'
  },
  {
    id: 'midnight',
    label: 'Ночь и лимон',
    hint: 'Тёмный фон, кислотный акцент',
    bg: '#101216',
    surface: '#1B1F27',
    accent: '#EDE82B',
    accent2: '#2F6BFF',
    ink: '#F5F5F7',
    line: '#2A2F3A',
    onAccent: '#111111',
    dark: true
  },
  {
    id: 'carbon',
    label: 'Графит и медь',
    hint: 'Тёмный графит, медь и тёплый белый',
    bg: '#14161A',
    surface: '#1E222A',
    accent: '#C98A5B',
    accent2: '#F2EDE4',
    ink: '#F2EDE4',
    line: '#2B303A',
    onAccent: '#14161A',
    dark: true
  }
];

export const BACKDROP_FORMATS: BackdropFormat[] = [
  { id: 'wide', label: 'Широкий', hint: '16:10 для первого экрана', w: 1440, h: 900 },
  { id: 'landscape', label: 'Пейзаж', hint: '4:3 для обложек и блогов', w: 1280, h: 960 },
  { id: 'square', label: 'Квадрат', hint: '1:1 для соцсетей и карточек', w: 1080, h: 1080 },
  { id: 'card', label: 'Карточка', hint: '4:5 для карточек товаров', w: 960, h: 1200 },
  { id: 'portrait', label: 'Портрет', hint: '3:4 для раздела «о нас»', w: 900, h: 1200 },
  { id: 'story', label: 'Сторис', hint: '9:16 для вертикальных баннеров', w: 810, h: 1440 }
];

export const BACKDROP_PHOTOS: BackdropPhoto[] = [
  { id: 'portrait', label: 'Портрет', src: '/photos/portrait.jpg' },
  { id: 'portrait2', label: 'Портрет в профиль', src: '/photos/portrait2.jpg' },
  { id: 'product', label: 'Товар', src: '/photos/product.jpg' },
  { id: 'headphones', label: 'Наушники', src: '/photos/headphones.jpg' },
  { id: 'coffee', label: 'Кофе', src: '/photos/coffee.jpg' },
  { id: 'food', label: 'Еда', src: '/photos/food.jpg' },
  { id: 'camera', label: 'Камера', src: '/photos/camera.jpg' },
  { id: 'interior', label: 'Комната', src: '/photos/interior.jpg' },
  { id: 'interior2', label: 'Интерьер', src: '/photos/interior2.jpg' },
  { id: 'arch', label: 'Архитектура', src: '/photos/arch.jpg' },
  { id: 'city', label: 'Город', src: '/photos/city.jpg' },
  { id: 'landscape', label: 'Пейзаж', src: '/photos/landscape.jpg' },
  { id: 'mountains', label: 'Горы', src: '/photos/mountains.jpg' },
  { id: 'nature', label: 'Природа', src: '/photos/nature.jpg' },
  { id: 'code', label: 'Код', src: '/photos/code.jpg' },
  { id: 'tech', label: 'Технологии', src: '/photos/tech.jpg' }
];

// ---------- служебные помощники ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toRecord(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}

function withDefinedValues(v: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    if (v[k] !== undefined) out[k] = v[k];
  }
  return out;
}

function r2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** '#rgb' / '#rrggbb' (решётка необязательна) → '#rrggbb'; иначе ''. */
function normalizeHex(v: unknown): string {
  if (typeof v !== 'string') return '';
  let s = v.trim().toLowerCase();
  if (s.startsWith('#')) s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (/^[0-9a-f]{6}$/.test(s)) return '#' + s;
  return '';
}

function luminance(hex: string): number {
  const h = normalizeHex(hex) || '#000000';
  const channel = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Контрастный цвет текста/декора поверх плашки: белый или почти чёрный. */
function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onWhite >= onBlack ? '#FFFFFF' : '#111111';
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------- поиск по каталогу ----------

export function backdropStyle(id: unknown): BackdropStyle {
  const s = typeof id === 'string' ? id.trim() : '';
  return BACKDROP_STYLES.find((x) => x.id === s) ?? BACKDROP_STYLES[0];
}

export function backdropScheme(id: unknown): BackdropScheme {
  const s = typeof id === 'string' ? id.trim() : '';
  return BACKDROP_SCHEMES.find((x) => x.id === s) ?? BACKDROP_SCHEMES[0];
}

export function backdropFormat(id: unknown): BackdropFormat {
  const s = typeof id === 'string' ? id.trim() : '';
  return BACKDROP_FORMATS.find((x) => x.id === s) ?? BACKDROP_FORMATS[0];
}

function styleIdOf(v: unknown): BackdropStyleId | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const found = BACKDROP_STYLES.find((x) => x.id === s);
  return found ? found.id : null;
}

function schemeIdOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const found = BACKDROP_SCHEMES.find((x) => x.id === s);
  return found ? found.id : null;
}

function formatIdOf(v: unknown): BackdropFormatId | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const found = BACKDROP_FORMATS.find((x) => x.id === s);
  return found ? found.id : null;
}

function photoOfId(v: string): BackdropPhoto | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  return BACKDROP_PHOTOS.find((p) => p.id === s || p.src.toLowerCase() === s) ?? null;
}

/** Значение photo из настроек: 'auto' | id из каталога | 'node:<id>' (фото с доски). */
function photoValueOf(v: unknown, doc?: Document): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  if (s === 'auto') return 'auto';
  if (s.startsWith('node:')) {
    const id = s.slice(5);
    if (!id) return null;
    const n = doc ? findNode(doc, id) : null;
    const im = n as { type?: string; src?: unknown } | null;
    if (im && im.type === 'image' && typeof im.src === 'string' && im.src.trim()) return 'node:' + id;
    return null;
  }
  const found = photoOfId(s);
  return found ? found.id : null;
}

/** Фото для подложки: из каталога, с доски (node:<id>), иначе — фото стиля по умолчанию. */
export function resolveBackdropPhoto(
  photo: string,
  styleId: BackdropStyleId,
  doc?: Document
): { id: string; src: string } {
  const raw = typeof photo === 'string' ? photo.trim() : '';
  if (raw.startsWith('node:')) {
    const id = raw.slice(5);
    const n = doc ? findNode(doc, id) : null;
    const im = n as { type?: string; src?: unknown } | null;
    if (im && im.type === 'image' && typeof im.src === 'string' && im.src.trim()) {
      return { id: raw, src: im.src.trim() };
    }
  }
  const found = photoOfId(raw);
  if (found) return { id: found.id, src: found.src };
  const st = backdropStyle(styleId);
  const def = photoOfId(st.photo) ?? BACKDROP_PHOTOS[0];
  return { id: def.id, src: def.src };
}

// ---------- настройки ----------

/** Дефолтные настройки подложки. */
export function backdropDefaults(_doc?: Document): BackdropSettings {
  return { style: 'plate', scheme: 'lemon', format: 'card', photo: 'auto', accent: '' };
}

/** Приводит настройки из любого источника к безопасному виду. */
export function normalizeBackdrop(raw: unknown, doc?: Document): BackdropSettings {
  const d = backdropDefaults(doc);
  const r = toRecord(raw);
  return {
    style: styleIdOf(r.style) ?? d.style,
    scheme: schemeIdOf(r.scheme) ?? d.scheme,
    format: formatIdOf(r.format) ?? d.format,
    photo: photoValueOf(r.photo, doc) ?? d.photo,
    accent: normalizeHex(r.accent) || ''
  };
}

/** Идентификатор варианта «стиль:схема». */
export function backdropVariantId(style: BackdropStyleId, scheme: string): string {
  return (
    (typeof style === 'string' ? style : 'plate') + ':' + (typeof scheme === 'string' ? scheme : 'lemon')
  );
}

/** Сколько всего вариантов подложек: стили × цветовые схемы. */
export function backdropCount(): number {
  return BACKDROP_STYLES.length * BACKDROP_SCHEMES.length;
}

// ---------- построение узлов ----------

interface ShapeOpts {
  radius?: number;
  stroke?: string | null;
  strokeWidth?: number;
  opacity?: number;
  rotation?: number;
  name?: string;
}

class Builder {
  readonly nodes: SceneNode[] = [];

  rect(x: number, y: number, w: number, h: number, fill: string | null, o: ShapeOpts = {}): SceneNode {
    const node: SceneNode = {
      id: newId('bd'),
      type: 'rect',
      name: o.name ?? 'Прямоугольник',
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: r2(o.rotation ?? 0),
      opacity: clampNum(o.opacity ?? 1, 0, 1),
      visible: true,
      locked: false,
      radius: r2(Math.max(0, o.radius ?? 0)),
      fill: fill ?? null,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.stroke ? Math.max(0, o.strokeWidth ?? 1) : 0)
    };
    this.nodes.push(node);
    return node;
  }

  ell(x: number, y: number, w: number, h: number, fill: string | null, o: ShapeOpts = {}): SceneNode {
    const node: SceneNode = {
      id: newId('bd'),
      type: 'ellipse',
      name: o.name ?? 'Эллипс',
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: r2(o.rotation ?? 0),
      opacity: clampNum(o.opacity ?? 1, 0, 1),
      visible: true,
      locked: false,
      radius: 0,
      fill: fill ?? null,
      stroke: o.stroke ?? null,
      strokeWidth: r2(o.stroke ? Math.max(0, o.strokeWidth ?? 1) : 0)
    };
    this.nodes.push(node);
    return node;
  }

  img(x: number, y: number, w: number, h: number, radius: number, src: string, name: string, rotation = 0): SceneNode {
    const node: ImageNode = {
      id: newId('bd'),
      type: 'image',
      name,
      x: r2(x),
      y: r2(y),
      w: r2(Math.max(1, w)),
      h: r2(Math.max(1, h)),
      rotation: r2(rotation),
      opacity: 1,
      visible: true,
      locked: false,
      radius: r2(Math.max(0, radius)),
      fill: null,
      stroke: null,
      strokeWidth: 0,
      src,
      fit: 'cover'
    };
    this.nodes.push(node);
    return node;
  }
}

function buildBackdropNodes(
  style: BackdropStyleId,
  W: number,
  H: number,
  sc: BackdropScheme,
  src: string
): SceneNode[] {
  const b = new Builder();
  const m = Math.min(W, H);
  const pad = Math.round(m * 0.08);
  const ix = pad;
  const iy = pad;
  const iw = W - 2 * pad;
  const ih = H - 2 * pad;
  const r0 = Math.round(m * 0.05);
  const r1 = Math.round(m * 0.032);

  switch (style) {
    case 'plate': {
      const pw = Math.round(iw * 0.76);
      const ph = Math.round(ih * 0.76);
      const shift = Math.round(m * 0.055);
      b.rect(ix, iy, pw + shift, ph + shift, sc.accent2, { radius: r0, name: 'Плашка' });
      b.img(ix, iy, pw, ph, r0, src, 'Фото');
      const bd = Math.round(m * 0.13);
      const gap = Math.round(m * 0.045);
      b.ell(ix + pw - bd - gap, iy + ph - bd - gap, bd, bd, sc.accent, { name: 'Знак' });
      break;
    }
    case 'capsule': {
      const pw = Math.round(iw * 0.50);
      const ph = Math.round(ih * 0.84);
      const shift = Math.round(m * 0.045);
      const px = ix + Math.round((iw - pw) / 2);
      const py = iy + Math.round((ih - ph) * 0.40);
      const plateW = pw + shift * 2;
      const plateH = ph + shift;
      const plateX = px - shift;
      const plateY = py - Math.round(shift * 0.5);
      b.rect(plateX, plateY, plateW, plateH, sc.accent, {
        radius: Math.round(Math.min(plateW, plateH) / 2),
        name: 'Капсула'
      });
      b.img(px, py, pw, ph, Math.round(Math.min(pw, ph) / 2), src, 'Фото');
      const dd = Math.round(m * 0.075);
      const dx = ix + Math.round(iw * 0.045);
      const dy = iy + Math.round(ih * 0.10);
      const s2 = Math.round(dd * 0.55);
      b.ell(dx, dy, dd, dd, sc.accent2, { name: 'Точка' });
      b.ell(dx + Math.round((dd - s2) / 2), dy + dd + Math.round(m * 0.035), s2, s2, sc.accent2, {
        name: 'Точка'
      });
      break;
    }
    case 'circle': {
      const d = Math.round(m * 0.60);
      const cx = Math.round(W / 2);
      const cy = Math.round(H / 2);
      const px = cx - Math.round(d / 2);
      const py = cy - Math.round(d / 2);
      const g1 = Math.round(m * 0.032);
      const g2 = Math.round(m * 0.088);
      const ring2 = d + g2 * 2;
      const ring1 = d + g1 * 2;
      b.ell(cx - ring2 / 2, cy - ring2 / 2, ring2, ring2, null, {
        stroke: sc.accent2,
        strokeWidth: Math.max(2, Math.round(m * 0.009)),
        name: 'Внешнее кольцо'
      });
      b.ell(cx - ring1 / 2, cy - ring1 / 2, ring1, ring1, null, {
        stroke: sc.accent,
        strokeWidth: Math.max(3, Math.round(m * 0.022)),
        name: 'Кольцо'
      });
      b.img(px, py, d, d, Math.round(d / 2), src, 'Фото');
      const bd = Math.round(m * 0.12);
      const bx = cx + Math.round(d * 0.10);
      const by = cy - Math.round(d * 0.36);
      b.ell(bx, by, bd, bd, sc.accent, { name: 'Знак' });
      const core = Math.round(bd * 0.44);
      b.ell(bx + Math.round((bd - core) / 2), by + Math.round((bd - core) / 2), core, core, sc.surface, {
        name: 'Сердцевина'
      });
      break;
    }
    case 'frame': {
      const cw = Math.round(iw * 0.80);
      const ch = Math.round(ih * 0.82);
      const cardX = ix + Math.round((iw - cw) / 2);
      const cardY = iy + Math.round((ih - ch) / 2);
      b.rect(cardX, cardY, cw, ch, sc.surface, {
        radius: r1,
        stroke: sc.line,
        strokeWidth: Math.max(1, Math.round(m * 0.004)),
        name: 'Паспарту'
      });
      const mx = Math.round(cw * 0.07);
      const mt = mx;
      const mb = Math.round(ch * 0.22);
      b.img(cardX + mx, cardY + mt, cw - 2 * mx, ch - mt - mb, Math.round(m * 0.025), src, 'Фото');
      const barX = cardX + mx;
      const bar1H = Math.max(4, Math.round(mb * 0.13));
      const bar1W = Math.round((cw - 2 * mx) * 0.34);
      const bar1Y = cardY + ch - mb + Math.round(mb * 0.28);
      b.rect(barX, bar1Y, bar1W, bar1H, sc.accent, { radius: Math.round(bar1H / 2), name: 'Полоса' });
      const bar2H = Math.max(3, Math.round(mb * 0.09));
      const bar2W = Math.round((cw - 2 * mx) * 0.58);
      const bar2Y = bar1Y + bar1H + Math.round(mb * 0.12);
      b.rect(barX, bar2Y, bar2W, bar2H, sc.ink, {
        radius: Math.round(bar2H / 2),
        opacity: 0.42,
        name: 'Строка'
      });
      const bd = Math.round(m * 0.075);
      b.ell(cardX + cw - mx - bd, cardY + mt + Math.round(m * 0.022), bd, bd, sc.accent2, { name: 'Точка' });
      break;
    }
    case 'split': {
      const gap = Math.round(iw * 0.03);
      const colW = Math.round((iw - gap) * 0.40);
      b.rect(ix, iy, colW, ih, sc.accent, { radius: r0, name: 'Блок' });
      const rx = ix + colW + gap;
      const rw = iw - colW - gap;
      b.rect(rx, iy, rw, ih, sc.surface, {
        radius: r0,
        stroke: sc.line,
        strokeWidth: Math.max(1, Math.round(m * 0.004)),
        name: 'Панель'
      });
      const g = Math.round(m * 0.036);
      b.img(rx + g, iy + g, rw - 2 * g, ih - 2 * g, r1, src, 'Фото');
      const d = Math.round(colW * 0.52);
      const cxx = ix + Math.round((colW - d) / 2);
      const cyy = iy + Math.round(ih * 0.14);
      b.ell(cxx, cyy, d, d, sc.onAccent, { opacity: 0.2, name: 'Круг' });
      const bx1 = ix + Math.round(colW * 0.16);
      const bw1 = Math.round(colW * 0.56);
      const bh1 = Math.max(4, Math.round(m * 0.032));
      const by1 = iy + Math.round(ih * 0.72);
      b.rect(bx1, by1, bw1, bh1, sc.onAccent, { radius: Math.round(bh1 / 2), opacity: 0.95, name: 'Строка' });
      const by2 = by1 + bh1 + Math.round(m * 0.022);
      const bh2 = Math.max(3, Math.round(bh1 * 0.6));
      b.rect(bx1, by2, Math.round(bw1 * 0.62), bh2, sc.onAccent, {
        radius: Math.round(bh2 / 2),
        opacity: 0.6,
        name: 'Строка'
      });
      break;
    }
    case 'blob': {
      const bw = Math.round(iw * 0.84);
      const bh = Math.round(ih * 0.84);
      const bx = ix + Math.round(iw * 0.04);
      const by = iy + Math.round(ih * 0.14);
      b.ell(bx, by, bw, bh, sc.accent, { name: 'Пятно' });
      const pw = Math.round(bw * 0.68);
      const ph = Math.round(bh * 0.68);
      const px = bx + Math.round((bw - pw) / 2);
      const py = by + Math.round((bh - ph) / 2);
      b.img(px, py, pw, ph, r0, src, 'Фото');
      const d = Math.round(Math.min(iw, ih) * 0.07);
      b.ell(ix + iw - d, iy, d, d, sc.accent2, { name: 'Точка' });
      const bd = Math.round(m * 0.095);
      b.ell(px + Math.round(pw * 0.72), py + ph - bd - Math.round(m * 0.055), bd, bd, sc.accent2, {
        name: 'Знак'
      });
      break;
    }
    case 'dots': {
      const s = Math.round(m * 0.062);
      const d = Math.round(m * 0.03);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          b.ell(ix + col * s, iy + row * s, d, d, (row + col) % 2 === 0 ? sc.accent : sc.accent2, {
            name: 'Точка'
          });
        }
      }
      const pw = Math.round(iw * 0.70);
      const ph = Math.round(ih * 0.72);
      b.img(ix + iw - pw, iy + ih - ph, pw, ph, r0, src, 'Фото');
      const bh2 = Math.round(m * 0.05);
      const bw2 = Math.round(iw * 0.12);
      b.rect(ix, iy + ih - bh2, bw2, bh2, sc.accent2, { radius: Math.round(bh2 / 2), name: 'Полоса' });
      break;
    }
    case 'corner': {
      const t = Math.round(m * 0.034);
      const L1 = Math.round(iw * 0.34);
      const L2 = Math.round(ih * 0.34);
      b.rect(ix, iy, L1, t, sc.accent, { radius: Math.round(t / 2), name: 'Угол' });
      b.rect(ix, iy + t, t, Math.max(1, L2 - t), sc.accent, { name: 'Угол' });
      const pw = Math.round(iw * 0.74);
      const ph = Math.round(ih * 0.74);
      const px = ix + iw - pw;
      const py = iy + ih - ph;
      b.img(px, py, pw, ph, r0, src, 'Фото');
      const bw2 = Math.round(pw * 0.26);
      const bh2 = Math.max(4, Math.round(m * 0.03));
      b.rect(px + pw - bw2 - Math.round(pw * 0.06), py + Math.round(ph * 0.06), bw2, bh2, sc.accent, {
        radius: Math.round(bh2 / 2),
        name: 'Полоса'
      });
      const d2 = Math.round(m * 0.06);
      b.ell(ix + Math.round(iw * 0.06), iy + ih - d2, d2, d2, sc.accent2, { name: 'Точка' });
      break;
    }
    case 'stack': {
      const s = Math.round(m * 0.06);
      const g = Math.round(m * 0.032);
      const pw = Math.round(iw * 0.70);
      const ph = Math.round(ih * 0.70);
      const backW = pw + 2 * s;
      const backH = ph + 2 * s;
      const backX = ix + Math.round((iw - backW) / 2);
      const backY = iy + Math.round((ih - backH) / 2);
      b.rect(backX, backY, backW, backH, sc.accent2, { radius: r0, name: 'Задняя плашка' });
      b.rect(backX + s, backY + s, pw, ph, sc.accent, {
        radius: Math.max(0, r0 - Math.round(s / 2)),
        name: 'Плашка'
      });
      const qx = backX + s + g;
      const qy = backY + s + g;
      b.img(qx, qy, pw - 2 * g, ph - 2 * g, r1, src, 'Фото');
      const bd = Math.round(m * 0.10);
      const ins = Math.round(m * 0.035);
      b.ell(qx + pw - 2 * g - bd - ins, qy + ph - 2 * g - bd - ins, bd, bd, sc.accent2, {
        name: 'Знак'
      });
      break;
    }
    case 'ribbon': {
      const bandY = iy + Math.round(ih * 0.16);
      const bandH = Math.round(ih * 0.68);
      b.rect(ix, bandY, iw, bandH, sc.accent, { radius: r0, name: 'Лента' });
      const gy = Math.round(m * 0.05);
      const ph = bandH - 2 * gy;
      const pw = Math.round(iw * 0.66);
      const px = ix + Math.round((iw - pw) / 2);
      b.img(px, bandY + gy, pw, ph, r1, src, 'Фото');
      const dd = Math.round(m * 0.032);
      const sp = Math.round(dd * 2);
      const side = px - ix;
      const leftCx = ix + Math.round(side / 2);
      const rightCx = ix + iw - Math.round(side / 2);
      const bandCy = bandY + Math.round(bandH / 2);
      for (let k = -1; k <= 1; k++) {
        const dy = bandCy - Math.round(dd / 2) + k * sp;
        b.ell(leftCx - Math.round(dd / 2), dy, dd, dd, sc.accent2, { name: 'Точка' });
        b.ell(rightCx - Math.round(dd / 2), dy, dd, dd, sc.accent2, { name: 'Точка' });
      }
      break;
    }
    case 'tilt': {
      const g = Math.round(m * 0.038);
      const pw = Math.round(iw * 0.72);
      const ph = Math.round(ih * 0.72);
      const plateW = pw + 2 * g;
      const plateH = ph + 2 * g;
      const plateX = ix + Math.round((iw - plateW) / 2);
      const plateY = iy + Math.round((ih - plateH) / 2);
      b.rect(plateX, plateY, plateW, plateH, sc.accent, { radius: r0, name: 'Плашка' });
      b.img(plateX + g, plateY + g, pw, ph, r1, src, 'Фото', -4);
      const bd = Math.round(m * 0.11);
      b.ell(plateX + g + Math.round(pw * 0.08), plateY + g + ph - bd - Math.round(ph * 0.07), bd, bd, sc.accent2, {
        name: 'Точка'
      });
      const d = Math.round(m * 0.05);
      b.ell(ix + iw - d, iy + ih - d, d, d, sc.accent2, { name: 'Точка' });
      break;
    }
    case 'outline': {
      const fw = Math.round(iw * 0.84);
      const fh = Math.round(ih * 0.84);
      const fx = ix;
      const fy = iy;
      const lw = Math.max(2, Math.round(m * 0.013));
      b.rect(fx, fy, fw, fh, null, { stroke: sc.accent, strokeWidth: lw, radius: r0, name: 'Контур' });
      const o = Math.round(m * 0.058);
      b.img(fx + o, fy + o, fw - 2 * o, fh - 2 * o, Math.max(0, r0 - Math.round(o / 2)), src, 'Фото');
      const q = Math.round(m * 0.07);
      b.rect(ix + iw - q, iy + ih - q, q, q, sc.accent2, { radius: Math.round(m * 0.022), name: 'Квадрат' });
      const bd = Math.round(m * 0.075);
      b.ell(fx + o + Math.round(m * 0.05), fy + o + Math.round(m * 0.05), bd, bd, sc.accent, { name: 'Точка' });
      break;
    }
    default: {
      const pw = Math.round(iw * 0.76);
      const ph = Math.round(ih * 0.76);
      const shift = Math.round(m * 0.055);
      b.rect(ix, iy, pw + shift, ph + shift, sc.accent2, { radius: r0, name: 'Плашка' });
      b.img(ix, iy, pw, ph, r0, src, 'Фото');
      break;
    }
  }
  return b.nodes;
}

// ---------- готовая подложка ----------

/** Собирает подложку: стиль, схема (с возможным своим акцентом), формат и фото → узлы. */
export function backdropArt(settings: BackdropSettings, doc?: Document): BackdropArt {
  const st = normalizeBackdrop(settings, doc);
  const style = backdropStyle(st.style);
  const base = backdropScheme(st.scheme);
  const scheme: BackdropScheme = st.accent
    ? { ...base, accent: st.accent, onAccent: textOn(st.accent) }
    : base;
  const fmt = backdropFormat(st.format);
  const ph = resolveBackdropPhoto(st.photo, style.id, doc);
  const nodes = buildBackdropNodes(style.id, fmt.w, fmt.h, scheme, ph.src);
  return {
    style: style.id,
    scheme: scheme.id,
    format: fmt.id,
    title: style.label + ' · ' + scheme.label,
    w: fmt.w,
    h: fmt.h,
    background: scheme.bg,
    nodes,
    photoSrc: ph.src
  };
}

// ---------- применение к доске ----------

function shiftNode(node: SceneNode, dx: number, dy: number): SceneNode {
  return { ...node, x: finite(node.x) + dx, y: finite(node.y) + dy } as SceneNode;
}

/** Позиция нового фрейма: явные opts.x/y или под существующим содержимым. */
function placeAt(doc: Document, opts?: { x?: number; y?: number }): { x: number; y: number } {
  const wantX = opts && typeof opts.x === 'number' && Number.isFinite(opts.x) ? opts.x : null;
  const wantY = opts && typeof opts.y === 'number' && Number.isFinite(opts.y) ? opts.y : null;
  if (wantX !== null && wantY !== null) return { x: wantX, y: wantY };
  const list: SceneNode[] = doc && Array.isArray(doc.nodes) ? doc.nodes : [];
  let minX = Infinity;
  let maxBottom = -Infinity;
  for (const n of list) {
    if (!n || n.visible === false) continue;
    const b = nodeBounds(n);
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.w) || !Number.isFinite(b.h)) continue;
    minX = Math.min(minX, b.x);
    maxBottom = Math.max(maxBottom, b.y + b.h);
  }
  const hasContent = Number.isFinite(minX) && Number.isFinite(maxBottom);
  return {
    x: wantX ?? (hasContent ? minX : 0),
    y: wantY ?? (hasContent ? maxBottom + 120 : 0)
  };
}

/** Кладёт подложку на доску фреймом: настройки → фрейм → узлы со сдвигом. */
export function applyBackdrop(
  doc: Document,
  settings?: Partial<BackdropSettings>,
  opts?: { x?: number; y?: number }
): { doc: Document; frameId: string; log: string[] } {
  const base = toRecord((doc as { backdrop?: unknown }).backdrop);
  const over = withDefinedValues(toRecord(settings));
  const st = normalizeBackdrop({ ...base, ...over }, doc);
  const art = backdropArt(st, doc);
  const style = backdropStyle(st.style);
  const scheme = backdropScheme(st.scheme);
  const pos = placeAt(doc, opts);

  const frame: SceneNode = {
    id: newId('fr'),
    type: 'frame',
    name: BACKDROP_SHEET_PREFIX + style.label + ' · ' + scheme.label,
    x: pos.x,
    y: pos.y,
    w: art.w,
    h: art.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: art.background,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    children: []
  } as unknown as SceneNode;

  let next = addNode(doc, frame);
  for (const node of art.nodes) {
    next = addNode(next, shiftNode(node, pos.x, pos.y), frame.id);
  }

  const out: Document = { ...next, backdrop: st };
  return {
    doc: out,
    frameId: frame.id,
    log: ['Подложка: ' + style.label + ' · ' + scheme.label + ' (' + art.w + '×' + art.h + ')']
  };
}

/** Шаг генератора: берёт поля из step и применяет подложку. */
export function applyBackdropStep(
  doc: Document,
  step: Record<string, unknown>,
  _ids?: string[]
): { doc: Document; log: string[] } {
  const s = toRecord(step);
  const patch: Partial<BackdropSettings> = {};
  if (typeof s.style === 'string') patch.style = s.style as BackdropStyleId;
  if (typeof s.scheme === 'string') patch.scheme = s.scheme;
  if (typeof s.format === 'string') patch.format = s.format as BackdropFormatId;
  if (typeof s.photo === 'string') patch.photo = s.photo;
  if (typeof s.accent === 'string') patch.accent = s.accent;
  const opts: { x?: number; y?: number } = {};
  if (typeof s.x === 'number' && Number.isFinite(s.x)) opts.x = s.x;
  if (typeof s.y === 'number' && Number.isFinite(s.y)) opts.y = s.y;
  const res = applyBackdrop(doc, patch, opts);
  return { doc: res.doc, log: res.log };
}

// ---------- экспорт ----------

/** Автономный HTML5 с встроенным SVG подложки. */
export function backdropHtml(settings: BackdropSettings, doc?: Document, opts?: { title?: string }): string {
  const art = backdropArt(settings, doc);
  const svg = exportSvg({
    version: 1,
    size: { w: art.w, h: art.h },
    background: art.background,
    nodes: art.nodes
  } as Document);
  const own = opts && typeof opts.title === 'string' ? opts.title.trim() : '';
  const title = own || 'Подложка · ' + art.title;
  const w = Math.round(art.w);
  const css = [
    'body{margin:0;background:#E9E9EE;display:grid;place-items:center;min-height:100vh}',
    '.backdrop{width:min(100%, ' + w + 'px);box-shadow:0 12px 40px rgba(0,0,0,.14);background:' + art.background + '}',
    '.backdrop svg{display:block;width:100%;height:auto}'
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
    '<main class="backdrop">' + svg + '</main>\n' +
    '</body>\n' +
    '</html>\n'
  );
}
