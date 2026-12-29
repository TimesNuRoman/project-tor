/**
 * Фавикон по умолчанию для сайтов, которые делает редактор.
 *
 * Значок собирается из названия: первая буква на акцентной подложке. Так у превью
 * макета, экспортированной страницы и сайта из CMS всегда есть иконка во вкладке,
 * даже если свою не загрузили. Свой <link rel="icon"> в исходнике главнее.
 */

const DEFAULT_ACCENT = '#FF4D2E';
const INK = '#12161C';
const WHITE = '#FFFFFF';

function escapeXml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Первая буква или цифра названия — из неё и складывается значок. */
function firstLetter(title: string): string {
  const src = String(title ?? '').trim() || 'Сайт';
  for (const ch of src) {
    if (/[\p{L}\p{N}]/u.test(ch)) return ch.toUpperCase();
  }
  return 'С';
}

/** Яркость цвета по sRGB (0 — тёмный, 1 — светлый), null для непонятной записи. */
function luminance(hex: string): number | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/(.)/g, '$1$1') : m[1];
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface SiteFaviconOptions {
  /** Акцентный цвет подложки; по умолчанию фирменный #FF4D2E. */
  accent?: string;
}

/** SVG-значок сайта: первая буква названия на акцентной подложке. */
export function siteFaviconSvg(title: string, opts: SiteFaviconOptions = {}): string {
  const raw = String(opts.accent ?? '').trim();
  const accent = luminance(raw) !== null ? raw.toUpperCase() : DEFAULT_ACCENT;
  const lum = luminance(accent) ?? 0;
  const color = lum > 0.55 ? INK : WHITE;
  const letter = escapeXml(firstLetter(title));
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="15" fill="' + accent + '"/>' +
    '<text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="Manrope,system-ui,Arial,sans-serif" font-size="35" font-weight="800" fill="' + color + '">' +
    letter +
    '</text></svg>'
  );
}

/** Фавикон как data-URI — годится для <link rel="icon" href="...">. */
export function siteFavicon(title: string, opts: SiteFaviconOptions = {}): string {
  return 'data:image/svg+xml,' + encodeURIComponent(siteFaviconSvg(title, opts));
}

/** Есть ли в исходнике свой значок вкладки. */
export function hasFaviconLink(html: string): boolean {
  return /<link\b[^>]*\brel\s*=\s*(?:"[^"]*\bicon\b[^"]*"|'[^']*\bicon\b[^']*'|[^\s>]*icon[^\s>]*)/i.test(
    String(html ?? '')
  );
}

/** Растровый ли значок (PNG/JPEG/WEBP/ICO) — для него добавляем apple-touch-icon. */
export function isRasterFavicon(favicon: string): boolean {
  return /^data:image\/(png|jpe?g|webp|gif|x-icon|vnd\.microsoft\.icon)[;,]/i.test(String(favicon ?? '').trim());
}

/** Теги значка для <head>: icon, а для растрового — ещё и apple-touch-icon. */
export function faviconLinks(favicon: string, opts: { appleTouch?: boolean } = {}): string {
  const href = String(favicon ?? '').trim();
  if (!href) return '';
  const tags = ['<link rel="icon" href="' + escapeAttr(href) + '" />'];
  if (opts.appleTouch) tags.push('<link rel="apple-touch-icon" href="' + escapeAttr(href) + '" />');
  return tags.join('\n');
}
