import type { Document, SceneNode } from './types';
import {
  COMP_LAYOUTS,
  type CompArt,
  type CompContent,
  type CompLayoutId,
  type CompLayoutInfo,
  type CompReference,
  type CompositionSettings
} from './comp-types';
import { COMP_REFERENCES, compReference } from './comp-references';
import { buildCompLayout } from './comp-layouts';
import { addNode, newId } from './ops';
import { nodeBounds } from './geometry';
import { exportSvg } from './export/svg';

/** Префикс имени фрейма, в который кладётся композиция. */
export const COMP_SHEET_PREFIX = 'Композиция · ';

/** Фото из /photos/, которые можно подставить в композицию. */
export const COMP_PHOTOS: { id: string; label: string; src: string }[] = [
  { id: 'landscape', label: 'Пейзаж', src: '/photos/landscape.jpg' },
  { id: 'interior2', label: 'Интерьер', src: '/photos/interior2.jpg' },
  { id: 'interior', label: 'Комната', src: '/photos/interior.jpg' },
  { id: 'product', label: 'Товар', src: '/photos/product.jpg' },
  { id: 'coffee', label: 'Кофе', src: '/photos/coffee.jpg' },
  { id: 'headphones', label: 'Наушники', src: '/photos/headphones.jpg' },
  { id: 'arch', label: 'Архитектура', src: '/photos/arch.jpg' },
  { id: 'city', label: 'Город', src: '/photos/city.jpg' },
  { id: 'nature', label: 'Природа', src: '/photos/nature.jpg' },
  { id: 'mountains', label: 'Горы', src: '/photos/mountains.jpg' },
  { id: 'portrait', label: 'Портрет', src: '/photos/portrait.jpg' },
  { id: 'tech', label: 'Технологии', src: '/photos/tech.jpg' }
];

const DEFAULT_BRAND = 'НОРД';
const DEFAULT_CTA2 = 'Смотреть работы';
const CATALOG_CTA2 = 'Все работы';
const NAV = ['Продукт', 'Решения', 'Цены', 'Контакты'];
const GALLERY_SIZE = 6;

/** Дефолтные тексты и фото для каждого типа композиции. */
const LAYOUT_DEFAULTS: Record<CompLayoutId, { title: string; subtitle: string; cta: string; photo: string }> = {
  hero: {
    title: 'Создаём сайты, которые продают',
    subtitle: 'Дизайн, вёрстка и запуск под ключ — от идеи до первых заявок.',
    cta: 'Оставить заявку',
    photo: 'landscape'
  },
  split: {
    title: 'Студия цифрового дизайна',
    subtitle: 'Исследуем, проектируем и запускаем продукты, к которым хочется возвращаться.',
    cta: 'Обсудить проект',
    photo: 'landscape'
  },
  catalog: {
    title: 'Популярные решения',
    subtitle: 'Готовые форматы для быстрого старта — с дизайном и поддержкой.',
    cta: 'Выбрать',
    photo: 'product'
  },
  portfolio: {
    title: 'Избранные проекты',
    subtitle: 'Сайты, бренды и интерфейсы, которые мы сделали за последние годы.',
    cta: 'Смотреть кейс',
    photo: 'arch'
  },
  pricing: {
    title: 'Простые тарифы',
    subtitle: 'Прозрачные условия без скрытых платежей — выберите свой темп.',
    cta: 'Выбрать план',
    photo: 'city'
  },
  about: {
    title: 'Дизайн, который работает на бизнес',
    subtitle:
      'Мы небольшая студия и делаем сайты, которые «Яндекс» и люди любят за скорость и понятность.',
    cta: 'Познакомиться',
    photo: 'interior'
  },
  app: {
    title: 'Приложение всегда под рукой',
    subtitle:
      'Заказы, статусы и уведомления в одном месте — удобно на телефоне и на компьютере.',
    cta: 'Скачать',
    photo: 'tech'
  },
  promo: {
    title: 'Открытая студия',
    subtitle: 'Показываем, как из идеи рождается сайт: от первого наброска до запуска.',
    cta: 'Прийти',
    photo: 'coffee'
  }
};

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

function clip(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max).trim();
}

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** '#rgb' / '#rrggbb' (решётка необязательна) → '#rrggbb' в нижнем регистре; иначе ''. */
function normalizeHex(v: unknown): string {
  if (typeof v !== 'string') return '';
  let s = v.trim().toLowerCase();
  if (s.startsWith('#')) s = s.slice(1);
  if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (/^[0-9a-f]{6}$/.test(s)) return '#' + s;
  return '';
}

/** Относительная яркость sRGB (0..1). */
function luminance(hex: string): number {
  const h = normalizeHex(hex) || '#000000';
  const channel = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Контрастный цвет текста поверх плашки: белый или почти чёрный. */
function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onBlack = (l + 0.05) / 0.05;
  return onWhite >= onBlack ? '#FFFFFF' : '#111111';
}

function layoutInfo(id: CompLayoutId): CompLayoutInfo {
  return COMP_LAYOUTS.find((l) => l.id === id) ?? COMP_LAYOUTS[0];
}

function layoutIdOf(v: unknown): CompLayoutId | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const found = COMP_LAYOUTS.find((l) => l.id === s);
  return found ? found.id : null;
}

function referenceIdOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const found = COMP_REFERENCES.find((r) => r.id === s);
  return found ? found.id : null;
}

function findPhoto(v: string): { id: string; label: string; src: string } | null {
  const s = v.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  return COMP_PHOTOS.find((p) => p.id === low || p.src === s) ?? null;
}

function photoSrc(id: string): string {
  const found = COMP_PHOTOS.find((p) => p.id === id);
  return found ? found.src : '/photos/' + id + '.jpg';
}

function cssColor(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\([0-9\s.,%]+\)$/.test(s)) return s;
  return fallback;
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Сдвигает копию узла в координаты доски (входной узел не мутируется). */
function shiftNode(node: SceneNode, dx: number, dy: number): SceneNode {
  return { ...node, x: finite(node.x) + dx, y: finite(node.y) + dy } as SceneNode;
}

/** Позиция нового фрейма: явные opts.x/y или под существующим содержимым. */
function placeAt(doc: Document, opts?: { x?: number; y?: number }): { x: number; y: number } {
  const wantX =
    opts && typeof opts.x === 'number' && Number.isFinite(opts.x) ? opts.x : null;
  const wantY =
    opts && typeof opts.y === 'number' && Number.isFinite(opts.y) ? opts.y : null;
  if (wantX !== null && wantY !== null) return { x: wantX, y: wantY };
  const list: SceneNode[] = doc && Array.isArray(doc.nodes) ? doc.nodes : [];
  let minX = Infinity;
  let maxBottom = -Infinity;
  for (const n of list) {
    if (!n || n.visible === false) continue;
    const b = nodeBounds(n);
    if (
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(b.w) ||
      !Number.isFinite(b.h)
    ) {
      continue;
    }
    minX = Math.min(minX, b.x);
    maxBottom = Math.max(maxBottom, b.y + b.h);
  }
  const hasContent = Number.isFinite(minX) && Number.isFinite(maxBottom);
  return {
    x: wantX ?? (hasContent ? minX : 0),
    y: wantY ?? (hasContent ? maxBottom + 120 : 0)
  };
}

// ---------- настройки ----------

/** Дефолтные настройки композиции; бренд подсказывает название сайта из CMS. */
export function compositionDefaults(doc?: Document): CompositionSettings {
  const cms: unknown = doc && typeof doc === 'object' ? doc.cms : undefined;
  const title =
    isRecord(cms) && typeof cms.title === 'string' ? cms.title.trim().slice(0, 40) : '';
  return {
    layout: 'hero',
    reference: 'apple',
    brand: title || '',
    title: '',
    subtitle: '',
    cta: '',
    photo: 'auto',
    accent: ''
  };
}

/** Приводит настройки из любого источника к безопасному виду: дефолты + валидные поля. */
export function normalizeComposition(raw: unknown, doc?: Document): CompositionSettings {
  const d = compositionDefaults(doc);
  const r = toRecord(raw);
  const layout = layoutIdOf(r.layout) ?? d.layout;
  const reference = referenceIdOf(r.reference) ?? d.reference;
  const brand = typeof r.brand === 'string' ? clip(r.brand, 40) : d.brand;
  const title = typeof r.title === 'string' ? clip(r.title, 120) : d.title;
  const subtitle = typeof r.subtitle === 'string' ? clip(r.subtitle, 200) : d.subtitle;
  const cta = typeof r.cta === 'string' ? clip(r.cta, 28) : d.cta;
  let photo = d.photo;
  const rawPhoto = r.photo;
  if (typeof rawPhoto === 'string') {
    const s = rawPhoto.trim();
    if (s === 'auto') photo = 'auto';
    else {
      const found = findPhoto(s);
      if (found) photo = found.id;
    }
  }
  const accent = typeof r.accent === 'string' ? normalizeHex(r.accent) : d.accent;
  return { layout, reference, brand, title, subtitle, cta, photo, accent };
}

// ---------- контент ----------

/** Тексты, навигация и галерея для раскладки: пустые поля получают дефолты по типу. */
export function compContent(settings: CompositionSettings): CompContent {
  const s = toRecord(settings);
  const layout = layoutIdOf(s.layout) ?? 'hero';
  const def = LAYOUT_DEFAULTS[layout];
  const brand = clip(s.brand, 40) || DEFAULT_BRAND;
  const title = clip(s.title, 120) || def.title;
  const subtitle = clip(s.subtitle, 200) || def.subtitle;
  const cta = clip(s.cta, 28) || def.cta;

  let photoId = '';
  const photoValue = s.photo;
  const rawPhoto = typeof photoValue === 'string' ? photoValue.trim() : '';
  if (rawPhoto && rawPhoto !== 'auto') {
    const found = findPhoto(rawPhoto);
    if (found) photoId = found.id;
  }
  if (!photoId) photoId = def.photo;
  const photo = photoSrc(photoId);

  const gallery: string[] = [photo];
  for (const p of COMP_PHOTOS) {
    if (gallery.length >= GALLERY_SIZE) break;
    if (!gallery.includes(p.src)) gallery.push(p.src);
  }

  return {
    brand,
    title,
    subtitle,
    cta,
    cta2: layout === 'catalog' ? CATALOG_CTA2 : DEFAULT_CTA2,
    nav: [...NAV],
    photo,
    gallery
  };
}

// ---------- готовая композиция ----------

/** Собирает композицию: палитра референса (с опциональным accent), контент и узлы раскладки. */
export function compositionArt(settings: CompositionSettings): CompArt {
  const st = normalizeComposition(settings);
  const info = layoutInfo(st.layout);
  const base = compReference(st.reference);
  const ref: CompReference = base && typeof base === 'object' ? base : COMP_REFERENCES[0];
  const styled: CompReference = st.accent
    ? { ...ref, palette: { ...ref.palette, accent: st.accent, onAccent: textOn(st.accent) } }
    : ref;
  const content = compContent(st);
  const built = buildCompLayout(info.id, styled, content);

  const w = positive(built?.w) ?? info.w;
  const h = positive(built?.h) ?? info.h;
  const bgValue = built?.background;
  const bgRaw = typeof bgValue === 'string' ? bgValue.trim() : '';
  const paletteBg = styled.palette && typeof styled.palette.bg === 'string' ? styled.palette.bg.trim() : '';
  const background = bgRaw || paletteBg || '#FFFFFF';
  const nodes: SceneNode[] = Array.isArray(built?.nodes) ? built.nodes : [];

  return {
    layout: info.id,
    reference: ref.id,
    title: info.label + ' · ' + content.brand,
    w,
    h,
    background,
    nodes
  };
}

/** Идентификатор варианта «тип:референс». */
export function compositionVariantId(layout: CompLayoutId, refId: string): string {
  return (
    (typeof layout === 'string' ? layout : 'hero') + ':' + (typeof refId === 'string' ? refId : 'apple')
  );
}

/** Сколько всего вариантов композиций: типы × референсы. */
export function compositionCount(): number {
  return COMP_LAYOUTS.length * COMP_REFERENCES.length;
}

// ---------- применение к доске ----------

/** Кладёт композицию на доску фреймом: настройки → фрейм → узлы со сдвигом. */
export function applyComposition(
  doc: Document,
  settings?: Partial<CompositionSettings>,
  opts?: { x?: number; y?: number }
): { doc: Document; frameId: string; log: string[] } {
  const base = toRecord(doc?.composition);
  const over = withDefinedValues(toRecord(settings));
  const st = normalizeComposition({ ...base, ...over }, doc);
  const art = compositionArt(st);
  const info = layoutInfo(st.layout);
  const ref = compReference(art.reference);
  const pos = placeAt(doc, opts);

  const frame: SceneNode = {
    id: newId('fr'),
    type: 'frame',
    name: COMP_SHEET_PREFIX + ref.brand + ' · ' + info.label,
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
  };

  let next = addNode(doc, frame);
  for (const node of art.nodes) {
    next = addNode(next, shiftNode(node, pos.x, pos.y), frame.id);
  }

  const out: Document = { ...next, composition: st };
  return {
    doc: out,
    frameId: frame.id,
    log: ['Композиция: ' + ref.brand + ' · ' + info.label]
  };
}

/** Шаг генератора: берёт строковые поля из step и применяет композицию. */
export function applyCompositionStep(
  doc: Document,
  step: Record<string, unknown>,
  _ids?: string[]
): { doc: Document; log: string[] } {
  const s = toRecord(step);
  const patch: Partial<CompositionSettings> = {};

  const layout = s.layout;
  if (typeof layout === 'string') patch.layout = layout as CompLayoutId;
  const reference = s.reference;
  if (typeof reference === 'string') patch.reference = reference;
  const brand = s.brand;
  if (typeof brand === 'string') patch.brand = brand;
  const title = s.title;
  if (typeof title === 'string') patch.title = title;
  const subtitle = s.subtitle;
  if (typeof subtitle === 'string') patch.subtitle = subtitle;
  const cta = s.cta;
  if (typeof cta === 'string') patch.cta = cta;
  const photo = s.photo;
  if (typeof photo === 'string') patch.photo = photo;
  const accent = s.accent;
  if (typeof accent === 'string') patch.accent = accent;

  const opts: { x?: number; y?: number } = {};
  const stepX = s.x;
  if (typeof stepX === 'number' && Number.isFinite(stepX)) opts.x = stepX;
  const stepY = s.y;
  if (typeof stepY === 'number' && Number.isFinite(stepY)) opts.y = stepY;

  const res = applyComposition(doc, patch, opts);
  return { doc: res.doc, log: res.log };
}

// ---------- экспорт ----------

/** Автономный HTML5 с встроенным SVG композиции. */
export function compositionHtml(
  settings: CompositionSettings,
  opts?: { title?: string }
): string {
  const st = normalizeComposition(settings);
  const art = compositionArt(st);
  const content = compContent(st);
  const info = layoutInfo(st.layout);
  const svg = exportSvg({
    version: 1,
    size: { w: art.w, h: art.h },
    background: art.background,
    nodes: art.nodes
  } as Document);

  const own = opts && typeof opts.title === 'string' ? opts.title.trim() : '';
  const title = own || 'Композиция · ' + content.brand + ' · ' + info.label;
  const bg = cssColor(art.background, '#FFFFFF');
  const w = positive(art.w) ?? info.w;

  const css = [
    'body{margin:0;background:#E9E9EE;display:grid;place-items:center;min-height:100vh}',
    '.comp{width:min(100%, ' + w + 'px);box-shadow:0 12px 40px rgba(0,0,0,.14);background:' + bg + '}',
    '.comp svg{display:block;width:100%;height:auto}'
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
    '<main class="comp">' + svg + '</main>\n' +
    '</body>\n' +
    '</html>\n'
  );
}
