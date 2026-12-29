/**
 * CMS-плагин: готовые блоки-секции и сборка сайта из них.
 *
 * Блок вставляется на доску фреймом «CMS · Название» с меткой cms={block,page}.
 * Все вставленные фреймы страницы (сверху вниз) и есть страница сайта; сборка
 * читает тексты и картинки из их слоёв-слотов (t:*, img:*) и отдаёт готовый
 * HTML/CSS + ZIP. Правишь текст на доске — меняется сайт.
 *
 * Настройки сайта (название, тема, SEO, контакты, соцсети) хранятся в документе:
 * doc.cms — единый источник правды для окна CMS и агента (plugin use plug_cms).
 */
import type { Document, ImageNode, SceneNode, TextNode } from './types';
import { isContainer } from './geometry';
import { newId, removeNode } from './ops';
import {
  CMS_PAGES,
  CMS_SETTINGS_DEFAULT,
  CMS_THEMES,
  CONTACT_SLOTS,
  CONTACT_SLOT_KEY,
  CW,
  cmsCss,
  cmsFontLinks,
  cmsPage,
  esc,
  isCmsColor,
  normalizeCmsSettings,
  parseSocialsList,
  type CmsBlockDef,
  type CmsContacts,
  type CmsCtx,
  type CmsImg,
  type CmsPageId,
  type CmsPageMeta,
  type CmsSettings,
  type CmsSocial,
  type CmsTheme,
  type CmsV
} from './cms-kit';
import { faviconLinks, isRasterFavicon, siteFavicon } from './favicon';
import { HOME_BLOCKS, footerHtml, headerHtml } from './cms-blocks-home';
import { PAGE_BLOCKS } from './cms-blocks-pages';
import { zipStore, type ZipEntry } from './export/zip';
import { BUILTIN_PLUGINS } from './plugins-data';
import { pluginValues, type PluginValues } from './plugins';

export * from './cms-kit';
export { headerHtml, footerHtml } from './cms-blocks-home';

/** id встроенного плагина в Библиотеке → Плагины. */
export const PLUGIN_CMS_ID = 'plug_cms';

export const CMS_BLOCKS: CmsBlockDef[] = [...HOME_BLOCKS, ...PAGE_BLOCKS];

export function cmsBlock(id: string): CmsBlockDef | null {
  return CMS_BLOCKS.find((b) => b.id === id) ?? null;
}

/** Блоки, которые можно вставить на страницу (в порядке вкладки). */
export function cmsBlocksForPage(page: CmsPageId): CmsBlockDef[] {
  if (page === 'home') return HOME_BLOCKS.filter((b) => b.pages.includes(page));
  // на внутренних страницах сначала шапка страницы и свои блоки, потом общие
  return [...PAGE_BLOCKS.filter((b) => b.pages.includes(page)), ...HOME_BLOCKS.filter((b) => b.pages.includes(page))];
}

export interface CmsFrame {
  node: SceneNode;
  block: CmsBlockDef;
  page: CmsPageId;
}

function isCmsFrame(n: SceneNode): boolean {
  const meta = (n as { cms?: { block?: unknown; page?: unknown } }).cms;
  return n.type === 'frame' && !!meta && typeof meta.block === 'string';
}

/** CMS-фреймы документа сверху вниз (по y, затем по порядку слоёв). */
export function cmsFrames(doc: Document): CmsFrame[] {
  const list: { f: CmsFrame; i: number }[] = [];
  doc.nodes.forEach((n, i) => {
    if (!isCmsFrame(n)) return;
    const meta = (n as unknown as { cms: { block: string; page: string } }).cms;
    const block = cmsBlock(meta.block);
    if (!block) return;
    const page = CMS_PAGES.some((p) => p.id === meta.page) ? (meta.page as CmsPageId) : block.pages[0];
    list.push({ f: { node: n, block, page }, i });
  });
  return list.sort((a, b) => a.f.node.y - b.f.node.y || a.i - b.i).map((x) => x.f);
}

export function cmsFramesByPage(doc: Document): Record<CmsPageId, CmsFrame[]> {
  const res: Record<CmsPageId, CmsFrame[]> = { home: [], about: [], contacts: [], article: [] };
  for (const f of cmsFrames(doc)) res[f.page].push(f);
  return res;
}

/** Нижняя граница всего содержимого доски. */
export function cmsBottom(doc: Document): number {
  let max = 0;
  for (const n of doc.nodes) max = Math.max(max, n.y + n.h);
  return max;
}

export const CMS_GAP = 120;

/** Фрейм блока: тёмная подложка 1440×h, дети с именами слотов и меткой cms. */
export function buildCmsFrame(block: CmsBlockDef, page: CmsPageId, x = 0, y = 0): SceneNode {
  // В редакторе координаты детей контейнера — абсолютные (от начала документа).
  const children = block.nodes().map((n) => ({ ...n, x: n.x + x, y: n.y + y })) as SceneNode[];
  return {
    id: newId('cms'),
    type: 'frame',
    name: 'CMS · ' + block.name,
    x,
    y,
    w: CW,
    h: block.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#0B0B0B',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    children,
    cms: { block: block.id, page }
  } as unknown as SceneNode;
}

/** Подставляет контакты из настроек в слои-слоты блока (доска показывает реальные данные). */
function applyContactsToFrame(frame: SceneNode, settings: CmsSettings): SceneNode {
  const kids = (frame as unknown as { children?: SceneNode[] }).children;
  if (!kids) return frame;
  const next = kids.map((n) => {
    if (n.type !== 'text' || !n.name || !n.name.startsWith('t:')) return n;
    const key = CONTACT_SLOT_KEY[n.name.slice(2)];
    if (!key) return n;
    const val = (settings.contacts[key] ?? '').trim();
    if (!val) return n;
    return { ...(n as TextNode), text: val } as SceneNode;
  });
  return { ...frame, children: next } as unknown as SceneNode;
}

/** Вставляет блок в низ доски (под всё, что уже есть). */
export function insertCmsBlock(
  doc: Document,
  blockId: string,
  page?: CmsPageId,
  settings?: CmsSettings
): { doc: Document; frame: SceneNode | null } {
  const block = cmsBlock(blockId);
  if (!block) return { doc, frame: null };
  const pg = page && block.pages.includes(page) ? page : block.pages[0];
  const y = doc.nodes.length ? cmsBottom(doc) + CMS_GAP : 0;
  let frame = buildCmsFrame(block, pg, 0, y);
  if (settings && (block.id === 'contacts' || block.id === 'footer')) frame = applyContactsToFrame(frame, settings);
  return { doc: { ...doc, nodes: [...doc.nodes, frame] }, frame };
}

/** Меняет порядок блока на странице: -1 — выше, +1 — ниже. */
export function moveCmsBlock(doc: Document, frameId: string, dir: -1 | 1): Document {
  const frames = cmsFrames(doc);
  const cur = frames.find((f) => f.node.id === frameId);
  if (!cur) return doc;
  const same = frames.filter((f) => f.page === cur.page);
  const idx = same.findIndex((f) => f.node.id === frameId);
  const j = idx + dir;
  if (j < 0 || j >= same.length) return doc;
  const ordered = [...same];
  [ordered[idx], ordered[j]] = [ordered[j], ordered[idx]];
  let y = same[0].node.y;
  const pos = new Map<string, number>();
  for (const f of ordered) {
    pos.set(f.node.id, y);
    y += f.node.h + CMS_GAP;
  }
  let next = doc;
  for (const f of same) {
    const targetY = pos.get(f.node.id) ?? f.node.y;
    const dy = targetY - f.node.y;
    if (!dy) continue;
    const moved = { ...f.node, y: targetY } as SceneNode;
    if (isContainer(f.node)) {
      (moved as unknown as { children: SceneNode[] }).children = f.node.children.map((c) => ({ ...c, y: c.y + dy }));
    }
    next = { ...next, nodes: next.nodes.map((n) => (n.id === f.node.id ? moved : n)) };
  }
  return next;
}

/** Убирает CMS-фрейм с доски. */
export function removeCmsBlock(doc: Document, frameId: string): Document {
  const frames = cmsFrames(doc);
  if (!frames.some((f) => f.node.id === frameId)) return doc;
  return removeNode(doc, frameId);
}

// ---------- настройки сайта в документе ----------

/** Настройки сайта из документа: нормализованные значения doc.cms поверх дефолтов. */
export function cmsSettings(doc: Document): CmsSettings {
  return normalizeCmsSettings(doc?.cms);
}

/** Слияние частичных настроек: вложенные theme/contacts/pages склеиваются по полям. */
function mergeSettings(base: Partial<CmsSettings> | undefined, patch: Partial<CmsSettings>): Record<string, unknown> {
  const b = (base && typeof base === 'object' ? base : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...b, ...patch };
  if (patch.theme) {
    const bt = ((b.theme as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const pt = patch.theme as unknown as Record<string, unknown>;
    // Выбор пресета задаёт его цвета; явно переданные поля правятся поверх.
    const baseTheme: Record<string, unknown> =
      pt.preset === 'light' || pt.preset === 'tor-dark' ? { ...CMS_THEMES[pt.preset] } : { ...bt };
    out.theme = { ...baseTheme, ...pt };
  }
  if (patch.contacts) out.contacts = { ...((b.contacts as object) ?? {}), ...patch.contacts };
  if (patch.pages) {
    const bp = (b.pages as Record<string, unknown>) ?? {};
    const merged: Record<string, unknown> = { ...bp };
    for (const [k, v] of Object.entries(patch.pages)) {
      if (v === undefined) continue;
      merged[k] = { ...((bp[k] as object) ?? {}), ...(v as object) };
    }
    out.pages = merged;
  }
  return out;
}

/** Чистая запись настроек сайта: возвращает копию документа с новым doc.cms. */
export function setCmsSettings(doc: Document, patch: Partial<CmsSettings>): Document {
  return { ...doc, cms: normalizeCmsSettings(mergeSettings(doc.cms, patch)) };
}

/** Частичная правка темы: цвета, пресет, шрифты. */
export function setCmsTheme(doc: Document, patch: Partial<CmsTheme>): Document {
  return setCmsSettings(doc, { theme: patch as CmsTheme });
}

/** Частичная правка контактов. */
export function setCmsContacts(doc: Document, patch: Partial<CmsContacts>): Document {
  return setCmsSettings(doc, { contacts: patch as CmsContacts });
}

/** Правка метаданных страницы: название в меню, описание, показ в меню. */
export function setCmsPageMeta(doc: Document, page: CmsPageId, patch: CmsPageMeta): Document {
  return setCmsSettings(doc, { pages: { [page]: patch } as Partial<CmsSettings>['pages'] });
}

/** Название страницы для меню, подвала и <title>. */
export function cmsPageTitle(settings: CmsSettings, id: CmsPageId): string {
  const custom = (settings.pages?.[id]?.title ?? '').trim();
  return custom || cmsPage(id).title;
}

// ---------- сборка сайта ----------

interface SlotData {
  texts: Record<string, string>;
  imgs: Record<string, string>;
}

/** Тексты (t:*) и картинки (img:*) из слоёв фрейма. */
export function frameSlots(frame: SceneNode): SlotData {
  const texts: Record<string, string> = {};
  const imgs: Record<string, string> = {};
  const walk = (n: SceneNode) => {
    const nm = n.name || '';
    if (nm.startsWith('t:') && n.type === 'text') {
      const s = nm.slice(2);
      if (texts[s] === undefined) texts[s] = (n as TextNode).text ?? '';
    } else if (nm.startsWith('img:') && n.type === 'image') {
      const s = nm.slice(4);
      if (imgs[s] === undefined) imgs[s] = (n as ImageNode).src ?? '';
    }
    if (isContainer(n)) n.children.forEach(walk);
  };
  walk(frame);
  return { texts, imgs };
}

/**
 * Слоты блока. Для контактов и подвала работает правило «слот → настройки → дефолт»:
 * правка слоя на доске важнее настроек, пустой слот настроек не «воскрешает».
 */
function gettersOf(
  block: CmsBlockDef,
  frame: SceneNode | null,
  settings?: CmsSettings
): { v: CmsV; img: CmsImg; raw: (slot: string) => string } {
  const slots: SlotData = frame ? frameSlots(frame) : { texts: {}, imgs: {} };
  const raw = (slot: string): string => {
    let value: string = slots.texts[slot] !== undefined ? slots.texts[slot] : (block.texts[slot] ?? '');
    const key = CONTACT_SLOT_KEY[slot];
    if (settings && key && (block.id === 'contacts' || block.id === 'footer')) {
      const def = block.texts[slot] ?? '';
      if (value === def) {
        const fromSettings = (settings.contacts[key] ?? '').trim();
        if (fromSettings) value = fromSettings;
      }
    }
    return value;
  };
  const v: CmsV = (slot) => esc(raw(slot));
  const img: CmsImg = (slot) => slots.imgs[slot] ?? block.images?.[slot] ?? '';
  return { v, img, raw };
}

interface CtxOpts {
  pages: CmsPageId[];
  menuPages: CmsPageId[];
  anchors: Record<CmsPageId, string[]>;
  title: string;
  settings: CmsSettings;
}

function makeCtx(page: CmsPageId, o: CtxOpts): CmsCtx {
  const used = new Map<string, number>();
  return {
    page,
    pages: o.pages,
    menuPages: o.menuPages,
    title: o.title,
    settings: o.settings,
    id(base: string) {
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      return n === 1 ? base : base + '-' + n;
    },
    has(p: CmsPageId, base: string) {
      return (o.anchors[p] ?? []).includes(base);
    },
    pageTitle(p: CmsPageId) {
      return cmsPageTitle(o.settings, p);
    },
    link(p: CmsPageId, hash?: string) {
      let target: CmsPageId = p;
      if (p !== page && p !== 'home' && !o.pages.includes(p)) target = 'home';
      const h = hash && (o.anchors[target] ?? []).includes(hash) ? hash : undefined;
      if (target === page) return h ? '#' + h : '#top';
      return cmsPage(target).file + (h ? '#' + h : '');
    }
  };
}

/** Уникальные якоря страницы: первый — base, второй — base-2 и так далее. */
function anchorList(frames: CmsFrame[]): string[] {
  const count = new Map<string, number>();
  const out: string[] = [];
  for (const f of frames) {
    const base = f.block.anchor;
    if (!base) continue;
    const n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    out.push(n === 1 ? base : base + '-' + n);
  }
  return out;
}

function simpleHeader(title: string, c: CmsCtx): string {
  const links = c.menuPages
    .map((p) => '<a href="' + c.link(p) + '"' + (p === c.page ? ' aria-current="page"' : '') + '>' + esc(c.pageTitle(p)) + '</a>')
    .join('');
  return (
    '<header class="hd"><div class="wrap hd-in">' +
    '<a class="hd-brand" href="' + c.link('home') + '"' + (c.page === 'home' ? ' aria-current="page"' : '') + '>' + esc(title) + '</a>' +
    '<nav class="hd-nav">' + links + '</nav>' +
    '</div></header>'
  );
}

const PAGE_FILE_TO_ID: Record<string, CmsPageId> = { 'index.html': 'home', 'about.html': 'about', 'contacts.html': 'contacts', 'article.html': 'article' };

/** В предпросмотре ссылки между страницами ведут в окно CMS, а не на несуществующие файлы. */
function previewify(body: string): string {
  return body.replace(/href="(index|about|contacts|article)\.html(#[^"]*)?"/g, (_m, file: string, hash?: string) => {
    const page = PAGE_FILE_TO_ID[file + '.html'];
    return 'href="#" data-cms-page="' + page + '"' + (hash ? ' data-cms-hash="' + hash + '"' : '');
  });
}

const PREVIEW_SCRIPT =
  "<script>document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[data-cms-page]'):null;if(!a)return;e.preventDefault();parent.postMessage({type:'cms:goto',page:a.getAttribute('data-cms-page'),hash:a.getAttribute('data-cms-hash')||''},'*');});</script>";

export interface CmsHtmlOptions {
  title?: string;
  /** Временное наложение настроек поверх doc.cms (без мутации документа). */
  settings?: Partial<CmsSettings>;
  /** Встроить CSS в страницу (для предпросмотра) или подключить style.css (для архива). */
  inlineCss?: boolean;
  /** Переписать ссылки между страницами на сообщения окну CMS. */
  preview?: boolean;
  /** Дата файлов в ZIP (для детерминированных тестов). */
  when?: Date;
}

function ogLocale(lang: string): string {
  if (lang === 'ru') return 'ru_RU';
  if (lang === 'en') return 'en_US';
  return lang;
}

function pageHtml(o: {
  title: string;
  /** Название сайта — из него собирается значок вкладки по умолчанию. */
  brand: string;
  description: string;
  url: string;
  settings: CmsSettings;
  body: string;
  css: string;
  preview: boolean;
}): string {
  let body = o.body;
  if (o.preview) body = previewify(body);
  const scripts = o.preview ? '\n' + PREVIEW_SCRIPT : '';
  const s = o.settings;
  const head: string[] = [];
  head.push('<meta charset="utf-8" />');
  head.push('<meta name="viewport" content="width=device-width, initial-scale=1" />');
  head.push('<title>' + esc(o.title) + '</title>');
  if (o.description) head.push('<meta name="description" content="' + esc(o.description) + '" />');
  head.push('<meta name="theme-color" content="' + esc(s.theme.bg) + '" />');
  // Свой загруженный фавикон главнее; без него — буква названия на акценте темы.
  const favicon = s.favicon || siteFavicon(o.brand || o.title, { accent: s.theme.accent });
  head.push(faviconLinks(favicon, { appleTouch: !!s.favicon && isRasterFavicon(s.favicon) }));
  if (o.url) {
    head.push('<link rel="canonical" href="' + esc(o.url) + '" />');
    head.push('<meta property="og:type" content="website" />');
    head.push('<meta property="og:title" content="' + esc(o.title) + '" />');
    if (o.description) head.push('<meta property="og:description" content="' + esc(o.description) + '" />');
    head.push('<meta property="og:url" content="' + esc(o.url) + '" />');
    head.push('<meta property="og:locale" content="' + esc(ogLocale(s.lang)) + '" />');
  }
  const fonts = cmsFontLinks(s.theme);
  if (fonts) head.push(fonts);
  head.push(o.css);
  return (
    '<!doctype html>\n<html lang="' + esc(s.lang) + '">\n<head>\n' + head.join('\n') + '\n</head>\n<body id="top">\n' + body + scripts + '\n</body>\n</html>\n'
  );
}

export interface CmsBuiltPage {
  page: CmsPageId;
  file: string;
  /** Название страницы (вкладка/меню). */
  title: string;
  html: string;
}

export type CmsIssueLevel = 'error' | 'warn';

export interface CmsIssue {
  level: CmsIssueLevel;
  code: string;
  message: string;
  page?: CmsPageId;
  frameId?: string;
}

export interface CmsSite {
  title: string;
  /** Настройки, с которыми собран сайт. */
  settings: CmsSettings;
  /** Собранные страницы (home идёт первой). */
  pages: CmsBuiltPage[];
  /** Файлы сайта для архива: HTML-страницы, style.css, sitemap.xml и robots.txt. */
  files: ZipEntry[];
  /** Готовый ZIP-архив сайта (без сжатия). */
  zip: Uint8Array;
  /** Страницы, которые есть в наборе, но пока пустые. */
  empty: CmsPageId[];
  /** Замечания проверки перед сборкой. */
  warnings: CmsIssue[];
  /** Уникальные якоря по страницам. */
  anchors: Record<CmsPageId, string[]>;
}

function sitemapXml(siteUrl: string, pageIds: CmsPageId[]): string {
  const urls = pageIds
    .map((id) => '  <url><loc>' + esc(siteUrl + (id === 'home' ? '/' : '/' + cmsPage(id).file)) + '</loc></url>')
    .join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n';
}

/** Собирает сайт из CMS-фреймов доски. Документ не мутируется. */
export function buildCmsSite(doc: Document, opts: CmsHtmlOptions = {}): CmsSite {
  const settings = normalizeCmsSettings(mergeSettings(doc.cms, opts.settings ?? {}));
  const byPage = cmsFramesByPage(doc);
  const pageIds: CmsPageId[] = CMS_PAGES.filter((p) => p.id === 'home' || byPage[p.id].length > 0).map((p) => p.id);
  const empty: CmsPageId[] = CMS_PAGES.filter((p) => !pageIds.includes(p.id)).map((p) => p.id);
  const menuPages = pageIds.filter((p) => settings.pages[p]?.inMenu !== false);

  const anchors = { home: [], about: [], contacts: [], article: [] } as Record<CmsPageId, string[]>;
  for (const id of pageIds) anchors[id] = anchorList(byPage[id]);

  const heroBlock = cmsBlock('hero');
  const footerBlock = cmsBlock('footer');
  const homeHero = byPage.home.find((f) => f.block.id === 'hero') ?? null;
  const homeFooter = byPage.home.find((f) => f.block.id === 'footer') ?? null;
  // Шапка и подвал внутренних страниц — только из реальных фреймов главной.
  const heroG = heroBlock && homeHero ? gettersOf(heroBlock, homeHero.node, settings) : null;
  const footG = footerBlock && homeFooter ? gettersOf(footerBlock, homeFooter.node, settings) : null;
  const siteTitle =
    (opts.title ?? '').trim() || settings.title || (heroG ? heroG.raw('brand').trim() : '') || 'Сайт';

  const cssText = cmsCss(settings);
  const inline = opts.inlineCss === true || opts.preview === true;
  const css = inline ? '<style>\n' + cssText + '\n</style>' : '<link rel="stylesheet" href="style.css" />';

  const pages: CmsBuiltPage[] = [];
  for (const id of pageIds) {
    const frames = byPage[id];
    const ctx = makeCtx(id, { pages: pageIds, menuPages, anchors, title: siteTitle, settings });
    const parts: string[] = [];

    // Шапка: у первого экрана своя, остальным страницам — общая из его слотов.
    if (!frames.some((f) => f.block.id === 'hero')) {
      parts.push(heroG ? headerHtml(heroG.v, ctx) : simpleHeader(siteTitle, ctx));
    }
    for (const f of frames) {
      const g = gettersOf(f.block, f.node, settings);
      parts.push(f.block.render(g.v, g.img, ctx));
    }
    // Подвал: общий из главной, если на странице его нет.
    if (!frames.some((f) => f.block.id === 'footer') && footG) {
      parts.push(footerHtml(footG.v, ctx, settings));
    }
    if (!parts.length) {
      parts.push('<section class="sec"><div class="wrap"><h1 class="h2">' + esc(siteTitle) + '</h1></div></section>');
    }
    const pageName = cmsPageTitle(settings, id);
    const title = id === 'home' ? siteTitle : pageName + ' — ' + siteTitle;
    const description = (settings.pages[id]?.description ?? '').trim() || settings.description.trim();
    const url = settings.siteUrl ? settings.siteUrl + (id === 'home' ? '/' : '/' + cmsPage(id).file) : '';
    const html = pageHtml({
      title,
      brand: siteTitle,
      description,
      url,
      settings,
      body: parts.join('\n'),
      css,
      preview: !!opts.preview
    });
    pages.push({ page: id, file: cmsPage(id).file, title: pageName, html });
  }

  const files: ZipEntry[] = pages.map((p) => ({ name: p.file, data: p.html }));
  files.push({ name: 'style.css', data: cssText });
  if (settings.siteUrl) {
    files.push({ name: 'sitemap.xml', data: sitemapXml(settings.siteUrl, pageIds) });
    files.push({
      name: 'robots.txt',
      data: 'User-agent: *\nAllow: /\nSitemap: ' + settings.siteUrl + '/sitemap.xml\n'
    });
  }
  return {
    title: siteTitle,
    settings,
    pages,
    files,
    zip: zipStore(files, opts.when),
    empty,
    warnings: cmsAudit(doc, settings),
    anchors
  };
}

// ---------- проверка перед сборкой ----------

const PLACEHOLDER_RE = /000-00-00|example\.|Примерная/i;

function pageNameOf(id: CmsPageId): string {
  return cmsPage(id).title;
}

/** Проверка документа перед сборкой: ошибки и предупреждения. Ничего не меняет. */
export function cmsAudit(doc: Document, settings?: CmsSettings): CmsIssue[] {
  const s = settings ?? cmsSettings(doc);
  const out: CmsIssue[] = [];
  const frames = cmsFrames(doc);
  const byPage = cmsFramesByPage(doc);
  const raw = (doc.cms && typeof doc.cms === 'object' ? doc.cms : {}) as Record<string, unknown>;

  if (!frames.length) {
    out.push({ level: 'error', code: 'empty-board', message: 'На доске нет блоков CMS — сайт будет пустым' });
  }

  const heroes = byPage.home.filter((f) => f.block.id === 'hero');
  if (!heroes.length) {
    out.push({ level: 'warn', code: 'no-hero', message: 'Нет первого экрана — шапка будет упрощённой', page: 'home' });
  }
  if (heroes.length > 1) {
    out.push({ level: 'warn', code: 'dup-hero', message: 'На главной два блока «Первый экран» — уберите лишний', page: 'home', frameId: heroes[1].node.id });
  }
  const footers = byPage.home.filter((f) => f.block.id === 'footer');
  if (footers.length > 1) {
    out.push({ level: 'warn', code: 'dup-footer', message: 'На главной два блока «Подвал» — уберите лишний', page: 'home', frameId: footers[1].node.id });
  }

  for (const p of CMS_PAGES.map((x) => x.id)) {
    const seen = new Map<string, number>();
    for (const f of byPage[p]) {
      const base = f.block.anchor;
      if (!base) continue;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      if (n === 2) {
        out.push({
          level: 'warn',
          code: 'dup-anchor',
          message: 'Секции «' + f.block.name + '» дублируются — второй якорь получит суффикс -2',
          page: p,
          frameId: f.node.id
        });
      }
    }
  }

  for (const f of frames) {
    for (const slot of f.block.required ?? []) {
      const g = gettersOf(f.block, f.node, s);
      if (!g.raw(slot).trim()) {
        const label = (f.block.texts[slot] ?? slot).slice(0, 40);
        out.push({
          level: 'warn',
          code: 'empty-slot',
          message: 'В блоке «' + f.block.name + '» пуст текст «' + label + '»',
          page: f.page,
          frameId: f.node.id
        });
      }
    }
  }

  const setPhone = s.contacts.phone.trim();
  const setEmail = s.contacts.email.trim();
  const setAddr = s.contacts.address.trim();
  const hasContacts = frames.some((f) => f.block.id === 'contacts');
  if (!hasContacts && !setPhone && !setEmail) {
    out.push({ level: 'warn', code: 'no-contacts', message: 'Сайт без телефона и почты' });
  }

  const effective: string[] = [setPhone, setEmail, setAddr];
  for (const f of frames) {
    if (f.block.id !== 'contacts' && f.block.id !== 'footer') continue;
    const g = gettersOf(f.block, f.node, s);
    for (const slot of CONTACT_SLOTS) effective.push(g.raw(slot));
  }
  if (effective.some((v) => v && PLACEHOLDER_RE.test(v))) {
    out.push({ level: 'warn', code: 'contacts-placeholder', message: 'Контакты — заглушки из примера' });
  }
  if (setEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(setEmail)) {
    out.push({ level: 'warn', code: 'bad-email', message: 'Почта «' + setEmail + '» не похожа на адрес' });
  }
  if (setPhone && setPhone.replace(/[^0-9]/g, '').length < 5) {
    out.push({ level: 'warn', code: 'bad-phone', message: 'Телефон «' + setPhone + '» не похож на номер' });
  }

  const rawSocials = Array.isArray(raw.socials) ? raw.socials : [];
  const badSocial = rawSocials.some((x) => {
    const url = x && typeof x === 'object' ? String((x as { url?: unknown }).url ?? '').trim() : '';
    return !!url && !/^(https?:\/\/|mailto:|tel:)/i.test(url);
  });
  if (badSocial) {
    out.push({ level: 'warn', code: 'bad-social', message: 'Ссылка соцсети не принята — нужен адрес https://' });
  }

  const rawSiteUrl = typeof raw.siteUrl === 'string' ? raw.siteUrl.trim() : '';
  if (rawSiteUrl && !s.siteUrl) {
    out.push({ level: 'warn', code: 'bad-site-url', message: 'Адрес сайта не принят — canonical и sitemap не будут собраны' });
  }
  const rawFavicon = typeof raw.favicon === 'string' ? raw.favicon.trim() : '';
  if (rawFavicon && !s.favicon) {
    out.push({ level: 'warn', code: 'bad-favicon', message: 'Фавикон не принят — нужен SVG или PNG до 200 КБ' });
  }

  const heroFrame = heroes[0] ?? null;
  const heroBlock = cmsBlock('hero');
  const heroBrand = heroFrame && heroBlock ? gettersOf(heroBlock, heroFrame.node, s).raw('brand').trim() : '';
  const siteTitle = s.title || heroBrand || 'Сайт';
  if (siteTitle.length > 70) {
    out.push({ level: 'warn', code: 'title-long', message: 'Заголовок длиннее 70 символов — обрежется в поиске' });
  }
  if (s.description.length > 160) {
    out.push({ level: 'warn', code: 'title-long', message: 'Описание длиннее 160 символов — обрежется в поиске' });
  }

  for (const p of CMS_PAGES) {
    if (p.id === 'home') continue;
    if (!byPage[p.id].length) {
      out.push({
        level: 'warn',
        code: 'empty-page',
        message: 'Страница «' + pageNameOf(p.id) + '» пуста и не попадёт в архив',
        page: p.id
      });
    }
  }
  return out;
}

// ---------- стартовые наборы ----------

export type CmsTemplateId = 'landing-min' | 'landing-full' | 'site';

export interface CmsTemplate {
  id: CmsTemplateId;
  name: string;
  hint?: string;
  items: { block: string; page: CmsPageId }[];
}

const HOME_ORDER = ['hero', 'stats', 'features', 'services', 'process', 'cases', 'pricing', 'reviews', 'faq', 'cta', 'contacts', 'footer'];

function tplItems(ids: string[], page: CmsPageId): { block: string; page: CmsPageId }[] {
  return ids.map((block) => ({ block, page }));
}

export const CMS_TEMPLATES: CmsTemplate[] = [
  {
    id: 'landing-min',
    name: 'Лендинг · короткий',
    hint: 'Первый экран, услуги, кейсы, призыв, контакты и подвал',
    items: tplItems(['hero', 'services', 'cases', 'cta', 'contacts', 'footer'], 'home')
  },
  {
    id: 'landing-full',
    name: 'Лендинг · полный',
    hint: 'Все 12 блоков главной в каноническом порядке',
    items: tplItems(HOME_ORDER, 'home')
  },
  {
    id: 'site',
    name: 'Сайт из 4 страниц',
    hint: 'Лендинг, «О нас», «Контакты» и «Статья»',
    items: [
      ...tplItems(HOME_ORDER, 'home'),
      ...tplItems(['page-head', 'about-text', 'team'], 'about'),
      ...tplItems(['page-head', 'contacts'], 'contacts'),
      ...tplItems(['page-head', 'article-head', 'article-body', 'related'], 'article')
    ]
  }
];

export function cmsTemplate(id: CmsTemplateId): CmsTemplate | null {
  return CMS_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** Пары (блок, страница) шаблона, которых ещё нет на доске. */
export function cmsTemplateMissing(
  doc: Document,
  id: CmsTemplateId,
  page?: CmsPageId
): { block: string; page: CmsPageId }[] {
  const tpl = cmsTemplate(id);
  if (!tpl) return [];
  const byPage = cmsFramesByPage(doc);
  return tpl.items.filter((it) => (!page || it.page === page) && !byPage[it.page].some((f) => f.block.id === it.block));
}

/**
 * Добавляет блоки стартового набора. Идемпотентно: уже стоящие блоки
 * попадают в skipped и не дублируются, существующее не удаляется.
 */
export function insertCmsTemplate(
  doc: Document,
  id: CmsTemplateId,
  opts?: { page?: CmsPageId; settings?: CmsSettings }
): { doc: Document; added: { block: string; page: CmsPageId }[]; skipped: { block: string; page: CmsPageId }[] } {
  const tpl = cmsTemplate(id);
  if (!tpl) return { doc, added: [], skipped: [] };
  const added: { block: string; page: CmsPageId }[] = [];
  const skipped: { block: string; page: CmsPageId }[] = [];
  let next = doc;
  for (const it of tpl.items) {
    if (opts?.page && it.page !== opts.page) continue;
    const byPage = cmsFramesByPage(next);
    if (byPage[it.page].some((f) => f.block.id === it.block)) {
      skipped.push({ ...it });
      continue;
    }
    const res = insertCmsBlock(next, it.block, it.page, opts?.settings);
    if (res.frame) {
      next = res.doc;
      added.push({ ...it });
    } else {
      skipped.push({ ...it });
    }
  }
  return { doc: next, added, skipped };
}

// ---------- путь агента: параметры плагина → настройки ----------

/**
 * Значения параметров plug_cms → частичные настройки сайта и выбранный шаблон.
 * Пустое или не переданное значение ничего не меняет; base — текущие настройки документа.
 */
export function cmsSettingsFromParams(
  values: PluginValues,
  base?: CmsSettings
): { settings: Partial<CmsSettings>; template: CmsTemplateId | 'hero' } {
  const b = base ?? CMS_SETTINGS_DEFAULT;
  const v = (values ?? {}) as Record<string, unknown>;
  const val = (k: string): string => {
    const x = v[k];
    return typeof x === 'string' ? x.trim() : typeof x === 'number' || typeof x === 'boolean' ? String(x).trim() : '';
  };
  const has = (k: string): boolean => val(k) !== '';
  const settings: Partial<CmsSettings> = {};

  if (has('title')) settings.title = val('title');
  if (has('description')) settings.description = val('description');
  if (has('lang')) {
    const l = val('lang');
    if (/^[a-z]{2}(-[A-Za-z]{2,8})?$/.test(l)) settings.lang = l;
  }
  const siteUrlVal = has('siteUrl') ? val('siteUrl') : has('site_url') ? val('site_url') : '';
  if (siteUrlVal) settings.siteUrl = siteUrlVal;

  const themeRaw = has('theme') ? val('theme') : '';
  const accentRaw = has('accent') ? val('accent') : '';
  const fontsRaw = has('fonts') ? val('fonts') : '';
  if (themeRaw || accentRaw || fontsRaw) {
    const preset = themeRaw === 'light' || themeRaw === 'tor-dark' ? themeRaw : null;
    const theme: CmsTheme = preset ? { ...CMS_THEMES[preset] } : { ...b.theme };
    let custom = !preset && theme.preset === 'custom';
    if (accentRaw && isCmsColor(accentRaw)) {
      theme.accent = accentRaw;
      if (theme.preset === 'tor-dark' || theme.preset === 'light') {
        if (accentRaw.toUpperCase() !== CMS_THEMES[theme.preset].accent.toUpperCase()) custom = true;
      }
    }
    if (fontsRaw === 'system') {
      theme.fontHead = 'system';
      theme.fontBody = 'system';
    } else if (fontsRaw === 'manrope-golos') {
      theme.fontHead = 'manrope';
      theme.fontBody = 'golos';
    } else if (fontsRaw === 'unbounded-golos') {
      theme.fontHead = 'unbounded';
      theme.fontBody = 'golos';
    }
    if (custom) theme.preset = 'custom';
    settings.theme = theme;
  }

  const contactPairs: [string, keyof CmsContacts][] = [
    ['phone', 'phone'],
    ['email', 'email'],
    ['address', 'address'],
    ['hours', 'hours']
  ];
  const contacts: CmsContacts = { ...b.contacts };
  let contactsChanged = false;
  for (const [k, key] of contactPairs) {
    if (!has(k)) continue;
    contacts[key] = val(k).slice(0, 120);
    contactsChanged = true;
  }
  if (contactsChanged) settings.contacts = contacts;

  if (has('socials')) {
    const list: CmsSocial[] = parseSocialsList(val('socials'));
    if (list.length) settings.socials = list;
  }

  const t = val('template');
  const template: CmsTemplateId | 'hero' =
    t === 'landing-min' || t === 'landing-full' || t === 'site' ? t : 'hero';
  return { settings, template };
}

/**
 * Применение плагина plug_cms агентом: настройки → doc.cms, блоки → по шаблону.
 * Без values ставит только первый экран (если его ещё нет) и ничего не пишет в настройки.
 */
export function applyCmsPlugin(
  doc: Document,
  values?: PluginValues
): { doc: Document; summary: string; added: { block: string; page: CmsPageId }[]; skipped: { block: string; page: CmsPageId }[] } {
  const plug = BUILTIN_PLUGINS.find((p) => p.id === PLUGIN_CMS_ID);
  const rawIn: PluginValues = values ?? {};
  const valid: PluginValues = plug ? pluginValues(plug, rawIn) : rawIn;
  const explicit: PluginValues = {};
  for (const k of Object.keys(rawIn)) if (k in valid) explicit[k] = valid[k];

  const { settings, template } = cmsSettingsFromParams(explicit, cmsSettings(doc));
  let next = Object.keys(settings).length ? setCmsSettings(doc, settings) : doc;
  const eff = cmsSettings(next);
  const added: { block: string; page: CmsPageId }[] = [];
  const skipped: { block: string; page: CmsPageId }[] = [];

  if (template === 'hero') {
    const byPage = cmsFramesByPage(next);
    if (byPage.home.some((f) => f.block.id === 'hero')) {
      skipped.push({ block: 'hero', page: 'home' });
    } else {
      const res = insertCmsBlock(next, 'hero', 'home', eff);
      if (res.frame) {
        next = res.doc;
        added.push({ block: 'hero', page: 'home' });
      }
    }
  } else {
    const res = insertCmsTemplate(next, template, { settings: eff });
    next = res.doc;
    added.push(...res.added);
    skipped.push(...res.skipped);
  }

  const names = added.map((a) => a.block).join(', ');
  const summary =
    'Добавлено: ' + added.length + ' блоков' + (names ? ' (' + names + ')' : '') +
    '; Пропущено: ' + skipped.length +
    '; Настройки: тема ' + eff.theme.preset + (eff.title ? ', название «' + eff.title + '»' : '');
  return { doc: next, summary, added, skipped };
}

/** Имя файла архива по названию сайта. */
export function cmsZipName(title: string): string {
  const slug = (title || 'site')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return (slug || 'site') + '.zip';
}
