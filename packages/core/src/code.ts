import type { Document, Sheet, SheetCode } from './types';
import { ensureSheets, listSheets } from './sheets';
import { faviconLinks, hasFaviconLink, siteFavicon } from './favicon';
import { codeBrief } from './codeEdit';
import { joinParts, normalizeParts } from './codeParts';
import { seoFixHtml, seoHeadTags, seoTitle, type SeoHeadOptions } from './seo';

export type { SheetCode };

export type CodePart = 'html' | 'css' | 'js';

/** Ограничения на размер исходника (символы). */
export const CODE_LIMITS: Record<CodePart, number> = { html: 200000, css: 240000, js: 240000 };

export function emptyCode(): SheetCode {
  return { html: '', css: '', js: '' };
}

function part(raw: unknown, name: CodePart): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n?/g, '\n').trim().slice(0, CODE_LIMITS[name]);
}

/** Приводит что угодно к исходнику листа: строки, переводы строк, лимиты, части. */
export function normalizeCode(input: unknown): SheetCode {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const parts = normalizeParts(o.parts);
  if (parts.length) {
    const joined = joinParts(parts);
    return { html: part(joined.html, 'html'), css: part(joined.css, 'css'), js: part(joined.js, 'js'), parts };
  }
  return { html: part(o.html, 'html'), css: part(o.css, 'css'), js: part(o.js, 'js') };
}

export function codeIsEmpty(code?: SheetCode | null): boolean {
  return !code || (!code.html && !code.css && !code.js && !(code.parts && code.parts.length));
}

/** Активный лист документа (или первый, если активный не найден). */
export function activeSheetOf(doc?: Document | null): Sheet | null {
  if (!doc) return null;
  const sheets = listSheets(doc);
  return sheets.find((s) => s.id === doc.activeSheetId) ?? sheets[0] ?? null;
}

/** Код листа (активного или по id). null — лист в режиме блоков. */
export function sheetCode(doc?: Document | null, sheetId?: string): SheetCode | null {
  if (!doc) return null;
  const sheets = listSheets(doc);
  const sheet = sheetId ? sheets.find((s) => s.id === sheetId) : activeSheetOf(doc);
  const code = sheet?.code;
  if (!code || codeIsEmpty(code)) return null;
  const parts = Array.isArray(code.parts) && code.parts.length ? code.parts : undefined;
  return { html: String(code.html ?? ''), css: String(code.css ?? ''), js: String(code.js ?? ''), ...(parts ? { parts } : {}) };
}

export function isCodeSheet(doc?: Document | null, sheetId?: string): boolean {
  return !!sheetCode(doc, sheetId);
}

/** Записывает код листа; null или пустой код — убирает его (лист снова в блоках). */
export function setSheetCode(doc: Document, code: SheetCode | null, sheetId?: string): Document {
  const base = ensureSheets(doc);
  const sheets = listSheets(base);
  const id = sheetId ?? base.activeSheetId ?? sheets[0]?.id;
  const value = code && !codeIsEmpty(code) ? normalizeCode(code) : null;
  const next = sheets.map((s) => {
    if (s.id !== id) return s;
    const copy: Sheet = { ...s };
    if (value) copy.code = value;
    else delete copy.code;
    return copy;
  });
  return { ...base, sheets: next, activeSheetId: base.activeSheetId ?? id };
}

export interface CodePatch {
  code: SheetCode;
  /** Сколько раз фрагмент встретился (заменяется первое вхождение). */
  found: number;
  error?: string;
}

function clip(s: string, max = 80): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

/** Точечная замена в одной части исходника. Не нашёл — ошибка, ничего не меняем. */
export function patchCode(code: SheetCode, name: CodePart, find: string, replace: string): CodePatch {
  const needle = String(find ?? '');
  if (!needle) return { code, found: 0, error: 'Укажи find — фрагмент для замены.' };
  const src = code[name] ?? '';
  const first = src.indexOf(needle);
  if (first < 0) {
    return {
      code,
      found: 0,
      error: 'Фрагмент не найден в ' + name + ': «' + clip(needle) + '». Сначала code read и копируй find буквально.'
    };
  }
  let found = 0;
  for (let i = first; i >= 0; i = src.indexOf(needle, i + needle.length)) found += 1;
  const out = src.slice(0, first) + String(replace ?? '') + src.slice(first + needle.length);
  return { code: { ...code, [name]: out.slice(0, CODE_LIMITS[name]) }, found };
}

function escText(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface CodeDocumentOptions {
  title?: string;
  w?: number;
  h?: number;
  background?: string;
  favicon?: string;
  /**
   * Авто-SEO: true — исправить разметку (один <h1>, вкладки, FAQ, размеры картинок)
   * и собрать метатеги; объект — настройки head (url, description, image…).
   */
  seo?: boolean | SeoHeadOptions;
}

/** Полная страница для iframe и экспорта: разметка + стили + скрипты. */
export function codeDocument(code: SheetCode, opts: CodeDocumentOptions = {}): string {
  const w = Math.max(1, Math.round(Number(opts.w) || 1200));
  const h = Math.max(1, Math.round(Number(opts.h) || 800));
  const bg = typeof opts.background === 'string' && opts.background ? opts.background : '#FFFFFF';
  const css = String(code.css ?? '').replace(/<\/style/gi, '<\\/style');
  const js = String(code.js ?? '').replace(/<\/script/gi, '<\\/script');
  const seoOn = !!opts.seo;
  const seoOpts: SeoHeadOptions = typeof opts.seo === 'object' && opts.seo ? opts.seo : {};
  let bodyHtml = String(code.html ?? '');
  if (seoOn) bodyHtml = seoFixHtml(bodyHtml).html;
  const title = seoOn ? seoTitle(bodyHtml, { ...seoOpts, title: seoOpts.title ?? opts.title }) : opts.title ?? 'Макет';
  const langM = /<html\b[^>]*\blang=["']([a-zA-Z-]+)["']/i.exec(String(code.html ?? ''));
  const lang = seoOn ? String(seoOpts.lang || (langM && langM[1]) || 'ru') : 'ru';
  // Значок вкладки: свой из html-кода главнее, иначе собираем из названия страницы.
  const ownIcon = hasFaviconLink(String(code.html ?? ''));
  const icon = ownIcon ? '' : faviconLinks(String(opts.favicon ?? '').trim() || siteFavicon(title));
  const seoTags = seoOn ? seoHeadTags(bodyHtml, { ...seoOpts, title }) : [];
  return [
    '<!doctype html>',
    '<html lang="' + escText(lang) + '">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>' + escText(title) + '</title>',
    icon,
    ...seoTags,
    '<style>',
    'html,body{margin:0;padding:0}',
    'body{min-width:' + w + 'px;min-height:' + h + 'px;background:' + bg + ';}',
    'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;line-height:1.4}',
    css,
    '</style>',
    '</head>',
    '<body>',
    bodyHtml,
    js ? '<script>\n' + js + '\n</script>' : '',
    '</body>',
    '</html>'
  ].join('\n');
}

export function codeLineCount(code?: SheetCode | null): { html: number; css: number; js: number } {
  const n = (s: string) => (s ? s.split('\n').length : 0);
  return { html: n(code?.html ?? ''), css: n(code?.css ?? ''), js: n(code?.js ?? '') };
}

export function codeSummary(code?: SheetCode | null): string {
  const l = codeLineCount(code);
  return 'HTML ' + l.html + ' строк, CSS ' + l.css + ' строк, JS ' + l.js + ' строк';
}

export interface CodeContextOpts {
  htmlMax?: number;
  cssMax?: number;
  jsMax?: number;
  offset?: number;
  /** Компактная сводка (структура блоков и правила CSS) вместо полного исходника. */
  brief?: boolean;
}

/** Исходник для агента: куски с ограничением либо короткая структура (brief). */
export function codeContext(code: SheetCode, opts: CodeContextOpts = {}): string {
  if (opts.brief) {
    return codeBrief({ html: code.html ?? '', css: code.css ?? '', js: code.js ?? '', parts: code.parts });
  }
  const offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
  const block = (name: CodePart, max: number): string => {
    const src = String(code[name] ?? '');
    if (!src) return name.toUpperCase() + ': (пусто)';
    const limit = Math.max(200, Math.floor(Number(max) || 1000));
    const slice = src.slice(offset, offset + limit);
    const hidden = src.length - (offset + slice.length);
    return (
      name.toUpperCase() +
      ' (' +
      src.length +
      ' симв.):\n' +
      slice +
      (hidden > 0 ? '\n… скрыто ' + hidden + ' симв. — code read offset=' + (offset + slice.length) : '')
    );
  };
  return [
    block('html', opts.htmlMax ?? 9000),
    block('css', opts.cssMax ?? 6000),
    block('js', opts.jsMax ?? 3000)
  ].join('\n\n');
}

/** Видимый текст страницы (для поиска и сводки проекта). */
export function codeText(code?: SheetCode | null): string {
  if (!code) return '';
  let s = String(code.html ?? '');
  s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
  return s.replace(/\s+/g, ' ').trim();
}

/** Короткая структура разметки: теги с id и классами. */
export function codeOutline(code?: SheetCode | null, max = 60): string {
  if (!code) return '';
  const skip = new Set([
    'html', 'head', 'body', 'meta', 'title', 'link', 'script', 'style', 'br', 'img',
    'path', 'svg', 'defs', 'g', 'span', 'strong', 'em', 'b', 'i', 'small', 'a'
  ]);
  const out: string[] = [];
  const re = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(code.html ?? ''))) && out.length < max) {
    const tag = m[1].toLowerCase();
    if (skip.has(tag)) continue;
    const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(m[2])?.[1];
    const cls = /\bclass\s*=\s*["']([^"']+)["']/i.exec(m[2])?.[1]?.split(/\s+/)[0];
    out.push(tag + (id ? '#' + id : '') + (cls ? '.' + cls : ''));
  }
  return out.join(' · ');
}

/** Разбор страницы на исходник: тело — в html, <style> — в css, встроенные <script> — в js. */
export function codeFromPage(pageHtml: string): SheetCode {
  const src = String(pageHtml ?? '');
  const css: string[] = [];
  const js: string[] = [];
  let m: RegExpExecArray | null;
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(src))) {
    const t = m[1].trim();
    if (t) css.push(t);
  }
  const scriptRe = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRe.exec(src))) {
    const t = m[1].trim();
    if (t) js.push(t);
  }
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(src);
  let html = body ? body[1] : src.replace(/<!doctype[^>]*>/i, '').replace(/<head\b[\s\S]*?<\/head>/i, '');
  html = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .trim();
  return normalizeCode({ html, css: css.join('\n\n'), js: js.join('\n\n') });
}

const VOID_TAGS = 'area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr';
const VOID_RE = new RegExp('^(?:' + VOID_TAGS + ')$', 'i');

/** Экранирует «голый» & (не сущность) — требование XML. */
function xmlAmp(s: string): string {
  return s.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, '&amp;');
}

/**
 * Приводит HTML к виду, который переживает XML (foreignObject в SVG):
 * пустые теги закрываются, атрибуты без значения получают ="true", «голый» & экранируется.
 */
export function xhtmlLite(html: string): string {
  return xmlAmp(String(html ?? '')).replace(
    /<([a-z][a-z0-9-]*)((?:\s+[^<>]*?)?)(\/?)>/gi,
    (_all, tag: string, attrs: string, slash: string) => {
      const fixed = String(attrs ?? '').replace(
        /(\s+)([\w-]+)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g,
        (m, sp: string, name: string, val?: string) => (val ? m : sp + name + '="true"')
      );
      return '<' + tag + fixed + (VOID_RE.test(tag) || slash ? ' /' : '') + '>';
    }
  );
}

/** Статичный SVG страницы (foreignObject): для миниатюры и снимка, без скриптов. */
export function codeSvg(
  code: SheetCode,
  opts: { w: number; h: number; background?: string }
): string {
  const w = Math.max(1, Math.round(Number(opts.w) || 1200));
  const h = Math.max(1, Math.round(Number(opts.h) || 800));
  const bg = typeof opts.background === 'string' && opts.background ? opts.background : '#FFFFFF';
  const css = xmlAmp(String(code.css ?? '').replace(/<\/style/gi, '')).replace(/</g, '&lt;');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
    '\n<foreignObject x="0" y="0" width="' + w + '" height="' + h + '">' +
    '<div xmlns="http://www.w3.org/1999/xhtml" style="width:' + w + 'px;height:' + h + 'px;overflow:hidden;background:' + bg + '">' +
    '<style>' + css + '</style>' +
    xhtmlLite(String(code.html ?? '')) +
    '</div></foreignObject>\n</svg>\n'
  );
}
