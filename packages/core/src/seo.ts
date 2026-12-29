/**
 * Автоматическая SEO-коррекция страниц из кита и кодовых листов:
 * один <h1> и ровный порядок заголовков, индексируемые вкладки и FAQ,
 * width/height у картинок (CLS), обвязка head: title, description, canonical,
 * OpenGraph, Twitter и Schema.org JSON-LD (WebPage + FAQPage).
 */
import type { SheetCode } from './types';
import { syncParts } from './codeParts';

export interface SeoHeadOptions {
  title?: string;
  description?: string;
  /** Адрес страницы: canonical и og:url. */
  url?: string;
  /** Картинка для og:image; без неё берётся первая картинка страницы. */
  image?: string;
  siteName?: string;
  lang?: string;
  /** og:type: website (по умолчанию) или article. */
  type?: string;
}

export interface SeoFixCounts {
  headings: number;
  tabs: number;
  faq: number;
  images: number;
  lazy: number;
}

export interface SeoFixResult {
  html: string;
  notes: string[];
  counts: SeoFixCounts;
  changed: boolean;
}

export interface SeoCheck {
  id: string;
  title: string;
  level: 'ok' | 'warn' | 'error';
  detail: string;
}

export interface SeoAuditResult {
  checks: SeoCheck[];
  errors: number;
  warnings: number;
}

const RAW_RE = /<(script|style|textarea|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi;

/** Тот же текст, но содержимое script/style/etc заменено пробелами (длина сохраняется). */
function maskRaw(html: string): string {
  return html.replace(RAW_RE, (m) => m.replace(/[^\n]/g, ' '));
}

function escAttr(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeEntities(s: string): string {
  return String(s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function cleanText(s: string): string {
  return decodeEntities(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Видимый текст страницы без скриптов, стилей и комментариев. */
export function seoVisibleText(html: string): string {
  const masked = maskRaw(String(html ?? '')).replace(/<!--[\s\S]*?-->/g, ' ');
  return cleanText(masked);
}

function headingText(html: string, level: number): string {
  const masked = maskRaw(String(html ?? ''));
  const re = new RegExp('<h' + level + '\\b[^>]*>([\\s\\S]*?)<\\/h' + level + '>', 'i');
  const m = re.exec(masked);
  return m ? cleanText(m[1]).slice(0, 120) : '';
}

/** Заголовок страницы: свой <title> → <h1> → переданный title → <h2> → «Страница». */
export function seoTitle(html: string, opts: SeoHeadOptions = {}): string {
  const masked = maskRaw(String(html ?? ''));
  const own = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(masked);
  const ownText = own ? cleanText(own[1]) : '';
  if (ownText) return ownText.slice(0, 160);
  const h1 = headingText(html, 1);
  if (h1) return h1;
  const explicit = String(opts.title ?? '').trim();
  if (explicit && !/^(макет|panel design|project tor|страница|untitled)$/i.test(explicit)) return explicit.slice(0, 160);
  const h2 = headingText(html, 2);
  if (h2) return h2;
  return explicit || 'Страница';
}

/** Описание страницы: своя meta description → text → первые 160 символов видимого текста. */
export function seoDescription(html: string, opts: SeoHeadOptions = {}): string {
  const src = String(html ?? '');
  const own =
    /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i.exec(src) ||
    /<meta\b[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i.exec(src);
  const ownText = own ? cleanText(own[1]) : '';
  if (ownText) return ownText.slice(0, 300);
  const explicit = String(opts.description ?? '').trim();
  if (explicit) return explicit.replace(/\s+/g, ' ').slice(0, 300);
  const text = seoVisibleText(src);
  if (!text) return '';
  if (text.length <= 160) return text;
  let cut = text.slice(0, 160);
  const sp = cut.lastIndexOf(' ');
  if (sp > 110) cut = cut.slice(0, sp);
  return cut.replace(/[\s.,;:—\-]+$/, '') + '…';
}

/** Вопросы и ответы из китовых FAQ (<details class="mk-faq-item">). */
export function seoFaqItems(html: string): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  const src = maskRaw(String(html ?? ''));
  const re = /<details\b[^>]*class="[^"]*\bmk-faq-item\b[^"]*"[^>]*>([\s\S]*?)<\/details>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const inner = m[1];
    const sum = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
    const body = /<div\b[^>]*class="[^"]*\bmk-faq-body\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(inner);
    if (!sum || !body) continue;
    const q = cleanText(sum[1].replace(/<span\b[^>]*class="[^"]*mk-faq-ico[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' '));
    const a = cleanText(body[1]);
    if (q && a) out.push({ q, a });
  }
  return out;
}

function firstImageSrc(html: string): string {
  const re = /<img\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (/\bmk-light-img\b/i.test(m[0])) continue;
    const s = /\bsrc=(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
    const val = String((s && (s[1] ?? s[2])) || '').trim();
    if (!val || /^data:/i.test(val)) continue;
    return val;
  }
  return '';
}

function absoluteUrl(src: string, base?: string): string {
  if (!src) return '';
  if (/^https?:\/\//i.test(src)) return src;
  const b = String(base ?? '').trim();
  if (/^https?:\/\//i.test(b)) return b.replace(/\/+$/, '') + '/' + src.replace(/^\/+/, '');
  return src;
}

function localeOf(lang: string): string {
  if (lang === 'ru') return 'ru_RU';
  if (lang === 'en') return 'en_US';
  return lang;
}

function hasMetaName(html: string, name: string): boolean {
  return new RegExp('<meta\\b[^>]*name=["\']' + name + '["\']', 'i').test(html);
}

function hasLinkRel(html: string, rel: string): boolean {
  const re = /<link\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const r = /\brel=["']([^"']*)["']/i.exec(m[0]);
    if (r && r[1].toLowerCase().split(/\s+/).includes(rel)) return true;
  }
  return false;
}

/** Schema.org JSON-LD: WebPage, FAQPage при наличии FAQ, WebSite при siteName. */
export function seoJsonLd(
  html: string,
  opts: SeoHeadOptions,
  title: string,
  description: string,
  image: string
): string {
  const src = String(html ?? '');
  if (/application\/ld\+json/i.test(src)) return '';
  const lang = String(opts.lang || 'ru').trim() || 'ru';
  const url = String(opts.url || '').trim();
  const page: Record<string, unknown> = { '@type': 'WebPage', name: title };
  if (description) page.description = description;
  if (url) page.url = url;
  if (image) page.primaryImageOfPage = { '@type': 'ImageObject', url: image };
  page.inLanguage = lang;
  const graph: unknown[] = [page];
  const faq = seoFaqItems(src);
  if (faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faq.map((x) => ({
        '@type': 'Question',
        name: x.q,
        acceptedAnswer: { '@type': 'Answer', text: x.a }
      }))
    });
  }
  if (opts.siteName) {
    const site: Record<string, unknown> = { '@type': 'WebSite', name: opts.siteName };
    if (url) site.url = url;
    site.inLanguage = lang;
    graph.push(site);
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

/** Теги для <head>: description, robots, canonical, OpenGraph, Twitter, JSON-LD. */
export function seoHeadTags(html: string, opts: SeoHeadOptions = {}): string[] {
  const src = String(html ?? '');
  const tags: string[] = [];
  const title = seoTitle(src, opts);
  const desc = seoDescription(src, opts);
  const lang = String(opts.lang || 'ru').trim() || 'ru';
  const type = String(opts.type || 'website');
  const url = String(opts.url || '').trim();
  const image = absoluteUrl(String(opts.image || firstImageSrc(src) || '').trim(), url);
  if (desc && !hasMetaName(src, 'description')) {
    tags.push('<meta name="description" content="' + escAttr(desc) + '" />');
  }
  if (!hasMetaName(src, 'robots')) {
    tags.push('<meta name="robots" content="index, follow, max-image-preview:large" />');
  }
  if (url && !hasLinkRel(src, 'canonical')) {
    tags.push('<link rel="canonical" href="' + escAttr(url) + '" />');
  }
  if (!/property=["']og:/i.test(src)) {
    tags.push('<meta property="og:type" content="' + escAttr(type) + '" />');
    tags.push('<meta property="og:title" content="' + escAttr(title) + '" />');
    if (desc) tags.push('<meta property="og:description" content="' + escAttr(desc) + '" />');
    if (url) tags.push('<meta property="og:url" content="' + escAttr(url) + '" />');
    if (opts.siteName) tags.push('<meta property="og:site_name" content="' + escAttr(opts.siteName) + '" />');
    if (image) {
      tags.push('<meta property="og:image" content="' + escAttr(image) + '" />');
      tags.push('<meta property="og:image:alt" content="' + escAttr(title) + '" />');
    }
    tags.push('<meta property="og:locale" content="' + escAttr(localeOf(lang)) + '" />');
  }
  if (!/name=["']twitter:/i.test(src)) {
    tags.push('<meta name="twitter:card" content="' + (image ? 'summary_large_image' : 'summary') + '" />');
    tags.push('<meta name="twitter:title" content="' + escAttr(title) + '" />');
    if (desc) tags.push('<meta name="twitter:description" content="' + escAttr(desc) + '" />');
    if (image) tags.push('<meta name="twitter:image" content="' + escAttr(image) + '" />');
  }
  const ld = seoJsonLd(src, { ...opts, title }, title, desc, image);
  if (ld) tags.push('<script type="application/ld+json">' + ld + '</script>');
  return tags;
}

/* ============================ заголовки ============================ */

interface HeadingTag {
  start: number;
  end: number;
  close: boolean;
  level: number;
}

function headingTags(html: string): HeadingTag[] {
  const masked = maskRaw(html);
  const out: HeadingTag[] = [];
  const re = /<(\/?)h([1-6])\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    out.push({ start: m.index, end: m.index + m[0].length, close: m[1] === '/', level: Number(m[2]) });
  }
  return out;
}

/** План уровней заголовков: ровно один <h1> в начале, без пропусков уровней. */
function planHeadings(levels: number[]): { levels: number[]; notes: string[] } {
  const out = levels.slice();
  const notes: string[] = [];
  if (!out.length) return { levels: out, notes };
  if (out[0] !== 1) {
    const first = out[0];
    const had = out.indexOf(1) > 0;
    notes.push(
      had
        ? 'заголовки: главный <h1> перенесён в начало — первый <h' + first + '> стал <h1>'
        : 'заголовки: добавлен <h1> — первый <h' + first + '> повышен до <h1>'
    );
    out[0] = 1;
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i] === 1) {
      out[i] = 2;
      notes.push('заголовки: лишний <h1> понижен до <h2>');
    }
  }
  let prev = 0;
  for (let i = 0; i < out.length; i++) {
    const cap = Math.min(6, prev + 1);
    if (out[i] > cap) {
      notes.push('заголовки: <h' + out[i] + '> → <h' + cap + '> (пропуск уровня)');
      out[i] = cap;
    }
    prev = out[i];
  }
  return { levels: out, notes };
}

function rewriteHeadings(html: string, newLevels: number[]): string {
  const tags = headingTags(html);
  if (!tags.length) return html;
  let out = '';
  let pos = 0;
  let k = 0;
  const stack: number[] = [];
  for (const t of tags) {
    out += html.slice(pos, t.start);
    if (!t.close) {
      const lvl = newLevels[k++] ?? t.level;
      out += html.slice(t.start, t.end).replace(/^<h[1-6]/i, '<h' + lvl);
      stack.push(lvl);
    } else {
      out += '</h' + (stack.pop() ?? t.level) + '>';
    }
    pos = t.end;
  }
  return out + html.slice(pos);
}

/* ============================ тело страницы ============================ */

interface BodyCounts {
  tabs: number;
  faq: number;
  images: number;
  lazy: number;
}

function stripAttr(tag: string, name: string): string {
  const re = new RegExp('\\s+' + name + '(?:\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s>]+))?(?=\\s|/?>|$)', 'i');
  return tag.replace(re, '');
}

function addAttrs(tag: string, attrs: string): string {
  return /\/>$/.test(tag) ? tag.replace(/\s*\/>$/, ' ' + attrs + ' />') : tag.replace(/>$/, ' ' + attrs + '>');
}

function ratioFor(cls: string, before: string): [number, number] {
  const map: [RegExp, number, number][] = [
    [/\bmk-hero-img\b/, 1200, 900],
    [/\bmk-gallery-cell\b|\bmk-gallery-grid\b/, 1200, 900],
    [/\bmk-shots-img\b|\bmk-shots-view\b/, 1600, 1000],
    [/\bmk-shots-thumb\b/, 320, 200],
    [/\bmk-cards-pic\b/, 1600, 1000],
    [/\bmk-compare/, 1600, 1000],
    [/\bmk-sh-gal-item\b/, 1200, 900]
  ];
  const tail = before.slice(-160);
  for (const [re, w, h] of map) if (re.test(cls) || re.test(tail)) return [w, h];
  return [1600, 900];
}

function fixBody(html: string): { html: string; notes: string[]; counts: BodyCounts } {
  let out = html;
  const notes: string[] = [];
  const counts: BodyCounts = { tabs: 0, faq: 0, images: 0, lazy: 0 };

  // Вкладки: убираем hidden — панели остаются в HTML (скрывает их только рантайм в браузере).
  out = out.replace(/<div\b[^>]*>/gi, (tag) => {
    if (!/\bmk-tabpanel\b/i.test(tag)) return tag;
    const next = stripAttr(tag, 'hidden');
    if (next !== tag) {
      counts.tabs++;
      return next;
    }
    return tag;
  });

  // FAQ: раскрываем ответы (open), чтобы текст был виден в разметке.
  out = out.replace(/<details\b[^>]*>/gi, (tag) => {
    if (!/\bmk-faq-item\b/i.test(tag)) return tag;
    if (/\sopen(?=\s|>|=)/i.test(tag)) return tag;
    counts.faq++;
    return addAttrs(tag, 'open');
  });

  // Картинки: width/height (резерв места до загрузки), decoding/lazy.
  const imgRe = /<img\b[^>]*>/gi;
  let res = '';
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = imgRe.exec(out))) {
    const tag = m[0];
    const before = out.slice(Math.max(0, m.index - 200), m.index);
    res += out.slice(last, m.index);
    let next = tag;
    const clsM = /\bclass="([^"]*)"/i.exec(tag);
    const cls = clsM ? clsM[1] : '';
    const srcM = /\bsrc="([^"]*)"/i.exec(tag);
    const srcVal = srcM ? srcM[1].trim() : '';
    const skip = /\bmk-light-img\b/i.test(cls) || !srcVal;
    if (!skip) {
      const hasW = /\swidth\s*=/i.test(tag);
      const hasH = /\sheight\s*=/i.test(tag);
      if (!hasW || !hasH) {
        const [w, h] = ratioFor(cls, before);
        next = addAttrs(next, 'width="' + w + '" height="' + h + '"');
        counts.images++;
      }
      if (!/\sdecoding\s*=/i.test(tag)) next = addAttrs(next, 'decoding="async"');
      if (!/\sloading\s*=/i.test(tag) && idx > 0) {
        next = addAttrs(next, 'loading="lazy"');
        counts.lazy++;
      }
    }
    res += next;
    last = m.index + tag.length;
    idx++;
  }
  out = res + out.slice(last);
  if (counts.tabs) notes.push('вкладки: убран hidden у ' + counts.tabs + ' панелей — текст остаётся в HTML для индексации');
  if (counts.faq) notes.push('FAQ: раскрыто ' + counts.faq + ' ответов (open) — ответы видны в разметке');
  if (counts.images) notes.push('картинки: добавлены width/height у ' + counts.images + ' тегов (резерв места, CLS)');
  if (counts.lazy) notes.push('картинки: добавлен loading=lazy у ' + counts.lazy);
  return { html: out, notes, counts };
}

/** Автокоррекция разметки страницы: заголовки, вкладки, FAQ, картинки. */
export function seoFixHtml(html: string): SeoFixResult {
  const src = String(html ?? '');
  const tags = headingTags(src);
  const opens = tags.filter((t) => !t.close);
  const plan = planHeadings(opens.map((t) => t.level));
  const headed = opens.length ? rewriteHeadings(src, plan.levels) : src;
  const body = fixBody(headed);
  const notes = [...plan.notes, ...body.notes];
  const counts: SeoFixCounts = { headings: plan.notes.length, ...body.counts };
  return { html: body.html, notes, counts, changed: body.html !== src };
}

/** Автокоррекция кодового листа (включая лист из частей). */
export function seoFixCode(code: SheetCode): {
  code: SheetCode;
  notes: string[];
  counts: SeoFixCounts;
  changed: boolean;
} {
  const parts = Array.isArray(code.parts) ? code.parts : [];
  if (!parts.length) {
    const r = seoFixHtml(code.html ?? '');
    return { code: r.changed ? { ...code, html: r.html } : code, notes: r.notes, counts: r.counts, changed: r.changed };
  }
  const per = parts.map((p) => headingTags(p.html || ''));
  const opens = per.flat().filter((t) => !t.close);
  const plan = planHeadings(opens.map((t) => t.level));
  let offset = 0;
  const notes = [...plan.notes];
  const counts: SeoFixCounts = { headings: plan.notes.length, tabs: 0, faq: 0, images: 0, lazy: 0 };
  let changed = false;
  const nextParts = parts.map((p, i) => {
    const cnt = per[i].filter((t) => !t.close).length;
    const slice = plan.levels.slice(offset, offset + cnt);
    offset += cnt;
    const src = p.html || '';
    const body = fixBody(cnt ? rewriteHeadings(src, slice) : src);
    notes.push(...body.notes);
    counts.tabs += body.counts.tabs;
    counts.faq += body.counts.faq;
    counts.images += body.counts.images;
    counts.lazy += body.counts.lazy;
    if (body.html !== src) {
      changed = true;
      return { ...p, html: body.html };
    }
    return p;
  });
  if (!changed) return { code, notes, counts, changed: false };
  return { code: { ...syncParts(code, nextParts) }, notes, counts, changed: true };
}

/* ============================ аудит ============================ */

function countTagIssues(html: string): {
  hiddenTabs: number;
  closedFaq: number;
  imgNoDims: number;
  imgNoAlt: number;
} {
  let hiddenTabs = 0;
  const tabRe = /<div\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tabRe.exec(html))) {
    if (!/\bmk-tabpanel\b/i.test(m[0])) continue;
    if (/\shidden(?=\s|>|=)/i.test(m[0])) hiddenTabs++;
  }
  let closedFaq = 0;
  const faqRe = /<details\b[^>]*>/gi;
  while ((m = faqRe.exec(html))) {
    if (!/\bmk-faq-item\b/i.test(m[0])) continue;
    if (!/\sopen(?=\s|>|=)/i.test(m[0])) closedFaq++;
  }
  let imgNoDims = 0;
  let imgNoAlt = 0;
  const imgRe = /<img\b[^>]*>/gi;
  while ((m = imgRe.exec(html))) {
    const tag = m[0];
    if (/\bmk-light-img\b/i.test(tag)) continue;
    const src = /\bsrc="([^"]*)"/i.exec(tag);
    if (!src || !src[1].trim()) continue;
    if (!/\swidth\s*=/i.test(tag) || !/\sheight\s*=/i.test(tag)) imgNoDims++;
    if (!/\salt\s*=/i.test(tag)) imgNoAlt++;
  }
  return { hiddenTabs, closedFaq, imgNoDims, imgNoAlt };
}

/** Проверка листа по SEO-критериям (что мешает индексации и что исправит авто-фикс). */
export function seoAudit(code: SheetCode, opts: SeoHeadOptions = {}): SeoAuditResult {
  const html = String(code.html ?? '');
  const checks: SeoCheck[] = [];
  const add = (id: string, title: string, level: SeoCheck['level'], detail: string) => checks.push({ id, title, level, detail });

  const tags = headingTags(html);
  const opens = tags.filter((t) => !t.close);
  const levels = opens.map((t) => t.level);
  const h1 = levels.filter((l) => l === 1).length;
  if (h1 === 1) add('h1', 'Главный заголовок', 'ok', '<h1> на странице один');
  else if (h1 === 0)
    add(
      'h1',
      'Главный заголовок',
      'error',
      opens.length ? 'нет <h1> — авто-фикс повысит первый <h' + opens[0].level + '> до <h1>' : 'на странице нет заголовков — добавь <h1>'
    );
  else add('h1', 'Главный заголовок', 'warn', '<h1> несколько (' + h1 + ') — авто-фикс оставит один');

  let skips = 0;
  let prev = 0;
  for (const l of levels) {
    if (l > prev + 1) skips++;
    prev = l;
  }
  if (skips) add('headings', 'Порядок заголовков', 'warn', 'пропуск уровней: ' + skips + ' — авто-фикс выровняет');
  else add('headings', 'Порядок заголовков', 'ok', levels.length ? 'уровни идут без пропусков' : 'заголовков нет');

  const ti = countTagIssues(html);
  if (ti.hiddenTabs) add('tabs', 'Вкладки', 'warn', 'скрыто панелей hidden: ' + ti.hiddenTabs + ' — авто-фикс уберёт hidden, текст останется в разметке');
  else add('tabs', 'Вкладки', 'ok', 'скрытых через hidden панелей нет');
  if (ti.closedFaq) add('faq', 'FAQ', 'warn', 'закрытых ответов: ' + ti.closedFaq + ' — авто-фикс раскроет (open)');
  else add('faq', 'FAQ', 'ok', 'ответы FAQ не скрыты');
  if (ti.imgNoDims) add('img-size', 'Размеры картинок', 'warn', 'без width/height: ' + ti.imgNoDims + ' — авто-фикс подставит размеры (CLS)');
  else add('img-size', 'Размеры картинок', 'ok', 'у всех картинок есть width/height');
  if (ti.imgNoAlt) add('img-alt', 'Alt у картинок', 'warn', 'без alt: ' + ti.imgNoAlt + ' — добавь описание изображения');
  else add('img-alt', 'Alt у картинок', 'ok', 'у всех картинок есть alt');

  const fixed = seoFixHtml(html).html;
  const title = seoTitle(fixed, opts);
  add('title', 'Title', 'ok', '«' + title + '» — подставится при экспорте');
  const desc = seoDescription(fixed, opts);
  if (desc) add('description', 'Meta description', 'ok', '«' + (desc.length > 90 ? desc.slice(0, 89) + '…' : desc) + '» — подставится при экспорте');
  else add('description', 'Meta description', 'warn', 'нет текста для описания — добавь панель или абзац');
  add('og', 'OpenGraph / Twitter', 'ok', 'собираются при экспорте автоматически (og:title, og:description, og:image)');
  const faq = seoFaqItems(fixed);
  add('schema', 'Schema.org JSON-LD', 'ok', 'WebPage' + (faq.length ? ' + FAQPage (' + faq.length + ' вопросов)' : '') + ' — добавится при экспорте');
  const url = String(opts.url ?? '').trim();
  if (url) add('canonical', 'Canonical', 'ok', url);
  else add('canonical', 'Canonical', 'warn', 'не задан url — canonical и og:url не подставятся (передай url при экспорте)');

  const errors = checks.filter((c) => c.level === 'error').length;
  const warnings = checks.filter((c) => c.level === 'warn').length;
  return { checks, errors, warnings };
}

/** Текстовый отчёт аудита для чата и агента. */
export function seoAuditText(code: SheetCode, opts: SeoHeadOptions = {}): string {
  const r = seoAudit(code, opts);
  const lines = r.checks.map(
    (c) => (c.level === 'ok' ? '[ok] ' : c.level === 'warn' ? '[!] ' : '[x] ') + c.title + ' — ' + c.detail
  );
  return (
    'SEO-аудит листа:\n' +
    lines.join('\n') +
    '\nОшибок: ' + r.errors + ', предупреждений: ' + r.warnings + '. Автокоррекция — seo action=fix.'
  );
}

/** Короткий итог автокоррекции. */
export function seoFixSummary(r: { notes: string[]; changed: boolean }): string {
  if (!r.changed) return 'SEO: разметка уже в порядке — править нечего.';
  return 'SEO-автокоррекция применена:\n' + r.notes.map((n) => '- ' + n).join('\n');
}
