/**
 * CMS-плагин: общие типы, помощники для сборки узлов доски и стили готового сайта.
 *
 * Блок CMS — это секция сайта. На доске она живёт фреймом с детьми:
 * текстовые слои названы «t:<слот>», картинки — «img:<слот>». По этим именам
 * сборщик сайта берёт контент с доски: правишь текст на доске — меняется HTML.
 */
import type { ImageNode, SceneNode, TextNode } from './types';

export type CmsPageId = 'home' | 'about' | 'contacts' | 'article';

/** Тема сайта CMS: пресет и цвета/шрифты. */
export type CmsThemePreset = 'tor-dark' | 'light' | 'custom';

export interface CmsTheme {
  /** Последний выбранный пресет; 'custom' — цвета заданы вручную. */
  preset: CmsThemePreset;
  bg: string;
  text: string;
  accent: string;
  fontHead: 'unbounded' | 'manrope' | 'system';
  fontBody: 'golos' | 'manrope' | 'system';
}

export interface CmsContacts {
  phone: string;
  email: string;
  address: string;
  hours: string;
}

export interface CmsSocial {
  label: string;
  url: string;
}

export interface CmsPageMeta {
  /** Название в меню/подвале; пусто — cmsPage(id).title. */
  title?: string;
  /** meta description страницы; пусто — settings.description. */
  description?: string;
  /** false — страница не выводится в меню и подвале (но собирается, если на ней есть блоки). */
  inMenu?: boolean;
}

/** Настройки CMS-плагина, хранятся в документе: doc.cms. */
export interface CmsSettings {
  title: string;
  description: string;
  lang: string;
  siteUrl: string;
  favicon: string;
  theme: CmsTheme;
  contacts: CmsContacts;
  socials: CmsSocial[];
  pages: Partial<Record<CmsPageId, CmsPageMeta>>;
}

export interface CmsPageDef {
  id: CmsPageId;
  /** Имя файла в собранном сайте. */
  file: string;
  /** Название страницы в окне CMS. */
  title: string;
}

export const CMS_PAGES: CmsPageDef[] = [
  { id: 'home', file: 'index.html', title: 'Главная' },
  { id: 'about', file: 'about.html', title: 'О нас' },
  { id: 'contacts', file: 'contacts.html', title: 'Контакты' },
  { id: 'article', file: 'article.html', title: 'Статья' }
];

export function cmsPage(id: string): CmsPageDef {
  return CMS_PAGES.find((p) => p.id === id) ?? CMS_PAGES[0];
}

// ---------- настройки сайта, тема и оформление ----------

/** Пресеты темы сайта: тёмная (как редактор Project Tor) и светлая. */
export const CMS_THEMES: Record<'tor-dark' | 'light', CmsTheme> = {
  'tor-dark': { preset: 'tor-dark', bg: '#0B0B0B', text: '#FFFFFF', accent: '#EDE82B', fontHead: 'unbounded', fontBody: 'golos' },
  light: { preset: 'light', bg: '#F6F1E9', text: '#141416', accent: '#C86B33', fontHead: 'unbounded', fontBody: 'golos' }
};

/** Настройки сайта по умолчанию. */
export const CMS_SETTINGS_DEFAULT: CmsSettings = {
  title: '',
  description: '',
  lang: 'ru',
  siteUrl: '',
  favicon: '',
  theme: CMS_THEMES['tor-dark'],
  contacts: { phone: '', email: '', address: '', hours: '' },
  socials: [],
  pages: {}
};

/** Слоты контактов в блоках «Контакты и форма» и «Подвал». */
export const CONTACT_SLOTS = ['phone', 'email', 'addr', 'hours'] as const;
/** Соответствие слота контактов полю настроек. */
export const CONTACT_SLOT_KEY: Record<string, keyof CmsContacts> = {
  phone: 'phone',
  email: 'email',
  addr: 'address',
  hours: 'hours'
};

const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const LANG_RE = /^[a-z]{2}(-[A-Za-z]{2,8})?$/;
const SOCIAL_URL_RE = /^(https?:\/\/|mailto:|tel:)/i;
const FAVICON_MAX = 200 * 1024;

/** Цвет только в формате #RGB или #RRGGBB. */
export function isCmsColor(v: unknown): v is string {
  return typeof v === 'string' && COLOR_RE.test(v.trim());
}

function cutStr(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** Адрес сайта: только https?:// и без завершающего «/». */
export function normalizeSiteUrl(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s) ? s.slice(0, 200) : '';
}

/** Фавикон: только data:image/... и не больше 200 КБ. */
export function normalizeFavicon(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!/^data:image\/[a-z0-9.+-]+[;,]/i.test(s)) return '';
  return s.length <= FAVICON_MAX ? s : '';
}

function normalizeTheme(raw: unknown): CmsTheme {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const want = r.preset === 'light' || r.preset === 'tor-dark' || r.preset === 'custom' ? (r.preset as CmsThemePreset) : null;
  const baseKey: 'light' | 'tor-dark' = want === 'light' ? 'light' : 'tor-dark';
  const base = CMS_THEMES[baseKey];
  const bg = isCmsColor(r.bg) ? r.bg.trim() : base.bg;
  const tx = isCmsColor(r.text) ? r.text.trim() : base.text;
  const accent = isCmsColor(r.accent) ? r.accent.trim() : base.accent;
  const fontHead: CmsTheme['fontHead'] = r.fontHead === 'manrope' || r.fontHead === 'system' || r.fontHead === 'unbounded' ? r.fontHead : 'unbounded';
  const fontBody: CmsTheme['fontBody'] = r.fontBody === 'manrope' || r.fontBody === 'system' || r.fontBody === 'golos' ? r.fontBody : 'golos';
  const same = (h: string, d: string) => h.toUpperCase() === d.toUpperCase();
  const preset: CmsThemePreset =
    want === 'custom'
      ? 'custom'
      : same(bg, base.bg) && same(tx, base.text) && same(accent, base.accent)
        ? baseKey
        : 'custom';
  return { preset, bg, text: tx, accent, fontHead, fontBody };
}

function normalizeContacts(raw: unknown): CmsContacts {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    phone: cutStr(r.phone, 120),
    email: cutStr(r.email, 120),
    address: cutStr(r.address, 120),
    hours: cutStr(r.hours, 120)
  };
}

function normalizeSocials(raw: unknown): CmsSocial[] {
  if (!Array.isArray(raw)) return [];
  const out: CmsSocial[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const it = item as Record<string, unknown>;
    const label = cutStr(it.label, 30);
    const url = cutStr(it.url, 300);
    if (!url || !SOCIAL_URL_RE.test(url)) continue;
    out.push({ label, url });
    if (out.length >= 8) break;
  }
  return out;
}

function normalizePages(raw: unknown): Partial<Record<CmsPageId, CmsPageMeta>> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Partial<Record<CmsPageId, CmsPageMeta>> = {};
  for (const p of CMS_PAGES) {
    const m = r[p.id];
    if (!m || typeof m !== 'object') continue;
    const mm = m as Record<string, unknown>;
    const meta: CmsPageMeta = {};
    const title = cutStr(mm.title, 80);
    if (title) meta.title = title;
    const description = cutStr(mm.description, 200);
    if (description) meta.description = description;
    if (mm.inMenu === false && p.id !== 'home') meta.inMenu = false;
    if (Object.keys(meta).length) out[p.id] = meta;
  }
  return out;
}

/**
 * Проверка и нормализация настроек сайта. Никогда не бросает: непонятные поля,
 * неверные типы, длинные строки и опасные ссылки заменяются безопасными значениями.
 */
export function normalizeCmsSettings(raw: unknown): CmsSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const langRaw = cutStr(r.lang, 12);
  return {
    title: cutStr(r.title, 80),
    description: cutStr(r.description, 200),
    lang: LANG_RE.test(langRaw) ? langRaw : CMS_SETTINGS_DEFAULT.lang,
    siteUrl: normalizeSiteUrl(r.siteUrl),
    favicon: normalizeFavicon(r.favicon),
    theme: normalizeTheme(r.theme),
    contacts: normalizeContacts(r.contacts),
    socials: normalizeSocials(r.socials),
    pages: normalizePages(r.pages)
  };
}

/** Список соцсетей из строки «Telegram=https://t.me/x; WhatsApp=https://wa.me/...». */
export function parseSocialsList(text: string): CmsSocial[] {
  const out: CmsSocial[] = [];
  for (const raw of String(text ?? '').split(/[;\n\r]+/)) {
    const line = raw.trim();
    if (!line) continue;
    const eq = line.indexOf('=');
    const label = (eq >= 0 ? line.slice(0, eq) : line).trim().slice(0, 30);
    const url = (eq >= 0 ? line.slice(eq + 1) : line).trim().slice(0, 300);
    if (!url || !SOCIAL_URL_RE.test(url)) continue;
    out.push({ label: label || url.slice(0, 30), url });
    if (out.length >= 8) break;
  }
  return out;
}

// ---------- палитра и шрифты ----------

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(String(hex ?? '').trim());
  if (!m) return null;
  const h = m[1];
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function toHex(rgb: [number, number, number]): string {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Относительная яркость цвета 0..1. */
export function luminance(hex: string): number {
  const c = parseHex(hex) ?? [0, 0, 0];
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.24);
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a) ?? [0, 0, 0];
  const cb = parseHex(b) ?? [0, 0, 0];
  return toHex([ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]);
}

function rgba(hex: string, alpha: number): string {
  const c = parseHex(hex) ?? [0, 0, 0];
  const a = String(Math.round(alpha * 100) / 100).replace(/^0\./, '.');
  return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
}

const TOR_DARK_TOKENS: Record<string, string> = {
  '--bg': '#0B0B0B',
  '--bg2': '#111114',
  '--card': '#15151A',
  '--field': '#0E0E12',
  '--line': '#23232B',
  '--line-strong': '#3A3A44',
  '--line-soft': 'rgba(255,255,255,.07)',
  '--text': '#FFFFFF',
  '--text-2': '#D6D6DB',
  '--muted': '#A5A5AC',
  '--accent': '#EDE82B',
  '--accent-ink': '#0B0B0B',
  '--accent-soft': 'rgba(237,232,43,.10)',
  '--hd-bg': 'rgba(11,11,11,.84)'
};

const LIGHT_TOKENS: Record<string, string> = {
  '--bg': '#F6F1E9',
  '--bg2': '#FFFFFF',
  '--card': '#FFFFFF',
  '--field': '#FFFFFF',
  '--line': '#E4DED3',
  '--line-strong': '#C9C1B3',
  '--line-soft': 'rgba(20,20,22,.10)',
  '--text': '#141416',
  '--text-2': '#2F2F36',
  '--muted': '#5E5E66',
  '--accent': '#C86B33',
  '--accent-ink': '#FFFFFF',
  '--accent-soft': 'rgba(200,107,51,.12)',
  '--hd-bg': 'rgba(246,241,233,.86)'
};

export function headFontStack(f: CmsTheme['fontHead']): string {
  if (f === 'manrope') return "'Manrope',system-ui,Arial,sans-serif";
  if (f === 'system') return "system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
  return "'Unbounded','Manrope',system-ui,Arial,sans-serif";
}

export function bodyFontStack(f: CmsTheme['fontBody']): string {
  if (f === 'manrope') return "'Manrope',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
  if (f === 'system') return "system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
  return "'Golos Text',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
}

/**
 * CSS-переменные темы. Для нетронутых пресетов — ровно таблица литералов
 * (тёмная совпадает с прежним CSS), для своих цветов — вычисление.
 */
export function themeTokens(theme: CmsTheme): Record<string, string> {
  const t = theme ?? CMS_SETTINGS_DEFAULT.theme;
  const preset = t.preset === 'light' || t.preset === 'tor-dark' ? t.preset : null;
  const same = (h: string, d: string) => String(h).trim().toUpperCase() === d.toUpperCase();
  let base: Record<string, string>;
  if (preset && same(t.bg, CMS_THEMES[preset].bg) && same(t.text, CMS_THEMES[preset].text) && same(t.accent, CMS_THEMES[preset].accent)) {
    base = preset === 'light' ? LIGHT_TOKENS : TOR_DARK_TOKENS;
  } else {
    const bg = isCmsColor(t.bg) ? t.bg.trim() : CMS_SETTINGS_DEFAULT.theme.bg;
    const tx = isCmsColor(t.text) ? t.text.trim() : CMS_SETTINGS_DEFAULT.theme.text;
    const ac = isCmsColor(t.accent) ? t.accent.trim() : CMS_SETTINGS_DEFAULT.theme.accent;
    const dark = luminance(bg) < 0.5;
    base = {
      '--bg': bg,
      '--bg2': dark ? mix(bg, tx, 0.04) : mix(bg, '#FFFFFF', 0.7),
      '--card': dark ? mix(bg, tx, 0.07) : '#FFFFFF',
      '--field': dark ? mix(bg, tx, 0.02) : mix(bg, tx, 0.03),
      '--line': mix(bg, tx, 0.13),
      '--line-strong': mix(bg, tx, 0.28),
      '--line-soft': rgba(tx, 0.07),
      '--text': tx,
      '--text-2': mix(bg, tx, 0.84),
      '--muted': mix(bg, tx, 0.62),
      '--accent': ac,
      '--accent-ink': luminance(ac) > 0.55 ? '#0B0B0B' : '#FFFFFF',
      '--accent-soft': rgba(ac, dark ? 0.1 : 0.12),
      '--hd-bg': rgba(bg, 0.84)
    };
  }
  return {
    ...base,
    '--font-head': headFontStack(t.fontHead),
    '--font-body': bodyFontStack(t.fontBody)
  };
}

/** Подключение шрифтов Google: пустая строка — только системные шрифты (офлайн). */
export function cmsFontLinks(theme: CmsTheme): string {
  const t = theme ?? CMS_SETTINGS_DEFAULT.theme;
  const fam: string[] = [];
  if (t.fontBody === 'golos') fam.push('Golos+Text:wght@400;500;600;700');
  if (t.fontBody === 'manrope' || t.fontHead === 'manrope') fam.push('Manrope:wght@600;700;800');
  if (t.fontHead === 'unbounded') fam.push('Unbounded:wght@600;700;800');
  if (!fam.length) return '';
  return (
    '<link rel="preconnect" href="https://fonts.googleapis.com" />' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />' +
    '<link href="https://fonts.googleapis.com/css2?family=' + fam.join('&family=') + '&display=swap" rel="stylesheet" />'
  );
}

/** Соцсети: ссылки в подвале и контактах. Пустой список — пустая строка. */
export function socialsHtml(settings: Pick<CmsSettings, 'socials'>): string {
  const list = (settings?.socials ?? []).filter((s) => s && SOCIAL_URL_RE.test(String(s.url ?? '').trim()));
  if (!list.length) return '';
  return (
    '<div class="soc">' +
    list
      .map((s) => '<a href="' + esc(s.url.trim()) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label.trim() || s.url.trim()) + '</a>')
      .join('') +
    '</div>'
  );
}

/** tel:-ссылка; null — в телефоне нет цифр, выводить текстом. */
export function telHref(phone: string): string | null {
  const digits = String(phone ?? '').replace(/[^+0-9]/g, '');
  return /[0-9]/.test(digits) ? 'tel:' + digits : null;
}

/** mailto:-ссылка; null — строка не похожа на адрес. */
export function mailHref(email: string): string | null {
  const e = String(email ?? '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? 'mailto:' + e : null;
}

/** Контекст, в котором блок рисует свой HTML. */
export interface CmsCtx {
  /** Страница, на которой стоит блок. */
  page: CmsPageId;
  /** Страницы, которые есть в собранном сайте. */
  pages: CmsPageId[];
  /** Страницы для меню и подвала (pages без inMenu === false). */
  menuPages: CmsPageId[];
  /** Название сайта (для <title>). */
  title: string;
  /** Настройки сайта (тема, SEO, контакты, соцсети). */
  settings: CmsSettings;
  /** Уникальный id секции на странице: первый — base, второй — base-2, третий — base-3. */
  id(base: string): string;
  /** Есть ли на странице секция с базой base (для меню и ссылок). */
  has(page: CmsPageId, base: string): boolean;
  /** Название страницы в меню и подвале (из настроек, иначе из реестра). */
  pageTitle(page: CmsPageId): string;
  /** Ссылка на страницу (и якорь на ней). Для текущей страницы — «#якорь»; хеш без секции отбрасывается. */
  link(page: CmsPageId, hash?: string): string;
}

export type CmsV = (slot: string) => string;
export type CmsImg = (slot: string) => string;

export interface CmsBlockDef {
  id: string;
  /** Вкладки окна CMS, где показывается блок; первая — страница по умолчанию. */
  pages: CmsPageId[];
  name: string;
  hint: string;
  /** Высота фрейма на доске (ширина всегда 1440). */
  h: number;
  /** Тексты по умолчанию: слот → текст. */
  texts: Record<string, string>;
  /** Картинки по умолчанию: слот → data URL. */
  images?: Record<string, string>;
  /** Дочерние узлы фрейма (координаты внутри 1440×h). */
  nodes: () => SceneNode[];
  /** Базовый якорь секции (id в собранном HTML); без него id не выводится. */
  anchor?: string;
  /** Обязательные слоты: пустой текст — предупреждение в проверке перед сборкой. */
  required?: string[];
  /** HTML секции. */
  render: (v: CmsV, img: CmsImg, c: CmsCtx) => string;
}

export const CW = 1440;
export const PAD = 96;

let seq = 0;
function nid(): string {
  seq += 1;
  return 'c' + Date.now().toString(36).slice(-3) + seq.toString(36) + Math.random().toString(36).slice(2, 5);
}

export function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BASE = { rotation: 0, opacity: 1, visible: true, locked: false, stroke: null, strokeWidth: 1, radius: 0 };

export interface TextOpts {
  weight?: number;
  color?: string;
  family?: 'head' | 'body';
  lh?: number;
  align?: 'left' | 'center' | 'right';
  uppercase?: boolean;
}

function estLines(text: string, size: number, w: number, head: boolean): number {
  const k = head ? 0.66 : 0.54;
  let n = 0;
  for (const ln of String(text).split('\n')) n += Math.max(1, Math.ceil((ln.length * size * k) / Math.max(40, w)));
  return n;
}

/** Текстовый слой-слот: имя «t:<slot>». */
export function T(slot: string, text: string, x: number, y: number, w: number, size: number, o: TextOpts = {}): TextNode {
  const head = o.family !== 'body';
  const lh = o.lh ?? (head ? 1.1 : 1.35);
  return {
    ...BASE,
    id: nid(),
    type: 'text',
    name: 't:' + slot,
    x,
    y,
    w,
    h: Math.ceil(estLines(text, size, w, head) * size * lh) + 4,
    text,
    fontSize: size,
    fontWeight: o.weight ?? (head ? 700 : 500),
    fontFamily: head ? 'Unbounded' : 'Golos Text',
    align: o.align ?? 'left',
    lineHeight: lh,
    fill: o.color ?? '#FFFFFF',
    uppercase: o.uppercase ?? false,
    letterSpacing: 0
  } as unknown as TextNode;
}

/** Прямоугольник / плашка. */
export function R(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string | null,
  o: { radius?: number; stroke?: string; sw?: number; name?: string } = {}
): SceneNode {
  return {
    ...BASE,
    id: nid(),
    type: 'rect',
    name: o.name ?? 'rect',
    x,
    y,
    w,
    h,
    fill,
    stroke: o.stroke ?? null,
    strokeWidth: o.sw ?? 1,
    radius: o.radius ?? 0
  } as unknown as SceneNode;
}

/** Картинка-слот: имя «img:<slot>». */
export function IMG(slot: string, src: string, x: number, y: number, w: number, h: number, radius = 0): ImageNode {
  return {
    ...BASE,
    id: nid(),
    type: 'image',
    name: 'img:' + slot,
    x,
    y,
    w,
    h,
    src,
    fit: 'cover',
    fill: null,
    radius
  } as unknown as ImageNode;
}

/** Кнопка на доске: плашка + подпись. */
export function btn(slot: string, text: string, x: number, y: number, w: number, o: { hot?: boolean; ghost?: boolean; dark?: boolean } = {}): SceneNode[] {
  const fill = o.hot ? '#EDE82B' : o.dark ? '#0B0B0B' : null;
  const color = o.hot ? '#0B0B0B' : o.dark ? '#FFFFFF' : '#FFFFFF';
  const pill = R(x, y, w, 58, fill, o.ghost ? { radius: 29, stroke: '#3A3A44', sw: 1.5 } : { radius: 29 });
  const label = T(slot, text, x + 24, y + 19, w - 48, 16, { family: 'body', weight: 700, color, align: 'center', lh: 1.2 });
  return [pill, label];
}

/** Тёмная SVG-заглушка фото: её заменяют настоящей картинкой в слоях. */
export function ph(label: string, w = 800, h = 600, tone = 0): string {
  const r = Math.round(Math.min(w, h) * 0.22);
  const cx = Math.round(w * (0.72 + 0.05 * tone));
  const cy = Math.round(h * (0.3 + 0.04 * tone));
  const fs = Math.round(Math.min(w, h) * 0.085);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#22222B"/><stop offset="1" stop-color="#101014"/></linearGradient></defs>' +
    '<rect width="' + w + '" height="' + h + '" fill="url(#g)"/>' +
    '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#EDE82B"/>' +
    '<rect x="' + Math.round(w * 0.06) + '" y="' + Math.round(h * 0.08) + '" width="' + Math.round(w * 0.12) + '" height="6" rx="3" fill="#FFFFFF" opacity=".5"/>' +
    '<text x="' + Math.round(w * 0.07) + '" y="' + Math.round(h * 0.9) + '" font-family="Unbounded, Arial, sans-serif" font-size="' + fs + '" fill="#FFFFFF" opacity=".85">' + esc(label) + '</text>' +
    '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/** Тело стилей сайта: без литеральных цветов, всё через переменные из :root. */
export const CMS_CSS_BODY = `*{box-sizing:border-box}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:400 17px/1.6 var(--font-body);-webkit-font-smoothing:antialiased}
h1,h2,h3,h4,p{margin:0}
h1,h2,h3,h4{font-family:var(--font-head);font-weight:700;letter-spacing:-.03em;line-height:1.04;overflow-wrap:anywhere}
a{color:inherit;text-decoration:none}
img{display:block;max-width:100%;height:auto}
.wrap{max-width:1200px;margin:0 auto;padding:0 28px}
.sec{padding:104px 0}
.sec+.sec{border-top:1px solid var(--line)}
.eyebrow{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);font-weight:700;margin-bottom:18px}
.h2{font-size:clamp(30px,4.2vw,52px)}
.lead{color:var(--muted);font-size:19px;max-width:640px;margin-top:18px}
.head{margin-bottom:56px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;padding:16px 28px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font:700 16px/1 var(--font-body);border:0;cursor:pointer;transition:transform .15s ease,opacity .15s ease;white-space:nowrap}
.btn:hover{transform:translateY(-2px)}
.btn.ghost{background:transparent;color:var(--text);box-shadow:inset 0 0 0 1.5px var(--line-strong)}
.btn.ghost:hover{box-shadow:inset 0 0 0 1.5px var(--accent);color:var(--accent)}
.btn.dark{background:var(--accent-ink);color:var(--text)}
.btn.s{padding:11px 20px;font-size:14px}
.row{display:flex;gap:14px;flex-wrap:wrap;margin-top:38px}
.hd{position:sticky;top:0;z-index:40;background:var(--hd-bg);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line-soft)}
.hd-in{display:flex;align-items:center;justify-content:space-between;height:72px;gap:24px}
.hd-brand{font:800 18px/1 var(--font-head);letter-spacing:-.02em;white-space:nowrap}
.hd-nav{display:flex;gap:30px;font-size:15px;color:var(--muted)}
.hd-nav a:hover{color:var(--text)}
.hd-nav a[aria-current="page"]{color:var(--text);font-weight:600}
@media(max-width:880px){.hd-nav{display:none}}
.hero{padding:120px 0 108px;background:radial-gradient(900px 460px at 80% 6%,var(--accent-soft),transparent 64%)}
.hero-h{font-size:clamp(42px,7vw,86px);max-width:1020px;white-space:pre-line}
.hero-sub{color:var(--muted);font-size:clamp(17px,1.5vw,21px);max-width:600px;margin-top:26px;white-space:pre-line}
.hero-stats{display:flex;gap:56px;flex-wrap:wrap;margin-top:72px}
.hs-n{font:700 40px/1 var(--font-head);letter-spacing:-.03em}
.hs-l{color:var(--muted);font-size:15px;margin-top:8px}
.stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:28px}
.st-n{font:700 46px/1 var(--font-head);letter-spacing:-.03em;color:var(--accent)}
.st-l{color:var(--muted);font-size:15px;margin-top:10px}
.grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.grid2{display:grid;grid-template-columns:repeat(2,1fr);gap:20px}
.grid2>*,.grid3>*,.grid4>*,.stats-grid>*{min-width:0}
.card{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:28px 26px 30px;display:flex;flex-direction:column;gap:12px}
.card .num{font:700 14px/1 var(--font-head);color:var(--accent);letter-spacing:.06em}
.card h3{font-size:21px;letter-spacing:-.02em}
.card p{color:var(--muted);font-size:15.5px}
.srv{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:30px 28px;display:flex;flex-direction:column;gap:12px}
.srv-top{display:flex;justify-content:space-between;gap:10px 16px;align-items:baseline;flex-wrap:wrap}
.srv h3{font-size:23px}
.srv .price{font:700 18px/1 var(--font-head);color:var(--accent);white-space:nowrap}
.srv p{color:var(--muted);font-size:15.5px}
.step b{display:block;font:700 15px/1 var(--font-head);color:var(--accent);margin-bottom:16px}
.step h3{font-size:20px;margin-bottom:10px}
.step p{color:var(--muted);font-size:15px}
.case{display:flex;flex-direction:column}
.case .ph{border-radius:22px;overflow:hidden;background:var(--card);aspect-ratio:4/3}
.case .ph img{width:100%;height:100%;object-fit:cover}
.case .tag{margin-top:18px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);font-weight:700}
.case h3{font-size:21px;margin-top:8px}
.plan{background:var(--card);border:1px solid var(--line);border-radius:26px;padding:34px 30px;display:flex;flex-direction:column}
.plan.is-hot{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.plan .pn{font-size:15px;font-weight:700}
.plan .pp{font:700 40px/1 var(--font-head);letter-spacing:-.03em;margin-top:18px}
.plan .pnote{font-size:14px;opacity:.7;margin-top:8px}
.plan ul{list-style:none;padding:0;margin:26px 0 30px;display:flex;flex-direction:column;gap:11px;font-size:15.5px}
.plan li{padding-left:22px;position:relative}
.plan li:before{content:"";position:absolute;left:0;top:.52em;width:9px;height:9px;border-radius:50%;background:var(--accent)}
.plan.is-hot li:before{background:var(--accent-ink)}
.plan .btn{margin-top:auto}
.plan:not(.is-hot) .btn{background:transparent;color:var(--text);box-shadow:inset 0 0 0 1.5px var(--line-strong)}
.plan.is-hot .btn{background:var(--accent-ink);color:var(--text)}
.quote{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:30px 28px;display:flex;flex-direction:column;gap:22px}
.quote p{font-size:17px;line-height:1.55}
.quote .who{display:flex;flex-direction:column;gap:2px}
.quote .who b{font-weight:700;font-size:15px}
.quote .who span{color:var(--muted);font-size:14px}
.faq{border-bottom:1px solid var(--line);padding:24px 0}
.faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;gap:24px;align-items:center;font:600 21px/1.3 var(--font-head);letter-spacing:-.02em}
.faq summary::-webkit-details-marker{display:none}
.faq summary:after{content:"+";font:400 28px/1 var(--font-body);color:var(--accent);flex:none}
.faq[open] summary:after{content:"-"}
.faq p{color:var(--muted);margin-top:14px;max-width:780px;font-size:16px}
.cta-box{background:var(--accent);color:var(--accent-ink);border-radius:32px;padding:64px 56px;display:flex;justify-content:space-between;align-items:center;gap:40px;flex-wrap:wrap}
.cta-box h2{font-size:clamp(28px,3.6vw,46px);max-width:640px}
.cta-box p{margin-top:14px;font-size:17px;opacity:.78;max-width:520px}
.contact-grid{display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:start}
.c-info{display:flex;flex-direction:column;gap:22px;margin-top:8px}
.c-info div{display:flex;flex-direction:column;gap:4px}
.c-info span{color:var(--muted);font-size:13px;letter-spacing:.1em;text-transform:uppercase;font-weight:600}
.c-info a,.c-info b{font-size:19px;font-weight:600;font-style:normal}
.c-info a{overflow-wrap:anywhere}
.form{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:30px 28px;display:flex;flex-direction:column;gap:12px}
.form input,.form textarea{width:100%;background:var(--field);border:1px solid var(--line);border-radius:14px;padding:15px 16px;color:var(--text);font:400 16px/1.4 var(--font-body);outline:none;resize:vertical}
.form input:focus,.form textarea:focus{border-color:var(--accent)}
.form .btn{margin-top:6px}
.form-note{color:var(--muted);font-size:13px}
.soc{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:18px;font-size:14.5px}
.soc a{color:var(--muted)}
.soc a:hover{color:var(--accent)}
.ft{border-top:1px solid var(--line);padding:64px 0 44px}
.ft-grid{display:grid;grid-template-columns:1.6fr 1fr 1fr;gap:40px}
.ft-brand{font:800 20px/1 var(--font-head);letter-spacing:-.02em}
.ft-desc{color:var(--muted);font-size:15px;margin-top:16px;max-width:340px}
.ft h4{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-family:var(--font-body);font-weight:700;margin-bottom:18px}
.ft ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;font-size:15px}
.ft ul a:hover{color:var(--accent)}
.ft ul a[aria-current="page"]{color:var(--text)}
.ft-bot{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;border-top:1px solid var(--line);margin-top:52px;padding-top:26px;color:var(--muted);font-size:14px}
.phead{padding:72px 0 56px;border-bottom:1px solid var(--line)}
.crumbs{display:flex;gap:10px;color:var(--muted);font-size:14px;margin-bottom:28px}
.crumbs a:hover{color:var(--accent)}
.phead-h{font-size:clamp(38px,5.6vw,68px);max-width:980px;white-space:pre-line}
.about-grid{display:grid;grid-template-columns:1.4fr 1fr;gap:56px;align-items:start}
.about-txt p{color:var(--muted);font-size:17.5px;line-height:1.7;white-space:pre-line}
.about-txt p+p{margin-top:20px}
.about-nums{display:flex;flex-direction:column;gap:26px}
.about-nums div{display:flex;flex-direction:column;gap:6px;border-left:2px solid var(--accent);padding-left:20px}
.about-nums b{font:700 34px/1 var(--font-head);letter-spacing:-.03em}
.about-nums span{color:var(--muted);font-size:15px}
.person .ph{border-radius:22px;overflow:hidden;aspect-ratio:4/5;background:var(--card)}
.person .ph img{width:100%;height:100%;object-fit:cover}
.person h3{font-size:19px;margin-top:18px}
.person span{color:var(--muted);font-size:15px;display:block;margin-top:6px}
.art-top{display:flex;gap:14px;align-items:center;margin-bottom:22px}
.chip{display:inline-block;padding:7px 14px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:13px;font-weight:700}
.art-meta{color:var(--muted);font-size:15px}
.art-h{font-size:clamp(34px,5vw,62px);max-width:960px;white-space:pre-line}
.art-cover{border-radius:26px;overflow:hidden;aspect-ratio:16/8;margin-top:44px;background:var(--card)}
.art-cover img{width:100%;height:100%;object-fit:cover}
.article{max-width:780px}
.article .a-lead{font-size:22px;line-height:1.5}
.article p{color:var(--text-2);font-size:18px;line-height:1.7;margin-top:20px;white-space:pre-line}
.article h3{font-size:28px;margin-top:44px}
.article blockquote{margin:40px 0;padding:26px 30px;border-left:3px solid var(--accent);background:var(--card);border-radius:0 18px 18px 0;font-size:20px;line-height:1.5}
.article ul{margin:24px 0 0;padding-left:22px;display:flex;flex-direction:column;gap:10px;font-size:18px;color:var(--text-2)}
.article li::marker{color:var(--accent)}
.rel{display:block;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:28px 26px}
.rel:hover{border-color:var(--accent)}
.rel h3{font-size:20px}
.rel span{color:var(--muted);font-size:14px;display:block;margin-top:16px}
.article p,.quote p,.faq p{overflow-wrap:anywhere}
@media(max-width:960px){
.sec{padding:72px 0}
.grid4,.grid3,.grid2,.stats-grid{grid-template-columns:1fr 1fr}
.about-grid,.contact-grid{grid-template-columns:1fr}
.ft-grid{grid-template-columns:1fr 1fr}
.cta-box{padding:44px 32px}
.hero{padding:80px 0 72px}
}
@media(max-width:600px){
.grid4,.grid3,.grid2,.stats-grid,.ft-grid{grid-template-columns:1fr}
.wrap{padding:0 20px}
.hero-stats{gap:32px}
.hd-in{gap:10px}
.hd-brand{overflow:hidden;text-overflow:ellipsis;max-width:62%}
.btn{white-space:normal;text-align:center;max-width:100%}
.btn.s{padding:10px 14px;font-size:13px}
.plan{padding:28px 22px}
.srv .price{white-space:normal}
.cta-box{padding:36px 24px}
}`;

/** CSS сайта: строка :root из токенов темы + тело стилей без литеральных цветов. */
export function cmsCss(settings: CmsSettings): string {
  const tokens = themeTokens(settings?.theme ?? CMS_SETTINGS_DEFAULT.theme);
  const root = ':root{' + Object.keys(tokens).map((k) => k + ':' + tokens[k]).join(';') + '}';
  return root + '\n' + CMS_CSS_BODY;
}

/** Стили собранного сайта для темы по умолчанию (тёмная, как редактор Project Tor). */
export const CMS_CSS = cmsCss(CMS_SETTINGS_DEFAULT);
