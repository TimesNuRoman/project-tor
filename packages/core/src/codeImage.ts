/**
 * Картинки на кодовом листе: поиск <img> и url(...) по частям, выбор нужного
 * слота (часть + alt/index) и вставка Flux-ссылки прямо в код. Блочные
 * add_image/replace_image на кодовом листе работают через этот модуль.
 */
import type { CodePartBlock, SheetCode } from './types';
import { syncParts } from './codeParts';

export interface CodeImageRef {
  /** id части; пустая строка — монолитный лист. */
  partId: string;
  partName: string;
  file: 'html' | 'css';
  kind: 'html-src' | 'css-url';
  /** Точный фрагмент исходника для замены (тег <img …> или url(…)). */
  oldText: string;
  oldSrc: string;
  alt: string;
  /** Общий номер картинки на листе, с 1. */
  index: number;
  w: number;
  h: number;
}

export interface CodeImagePickArgs {
  part?: string;
  alt?: string;
  find?: string;
  index?: number;
}

export interface CodeImagePick {
  ref?: CodeImageRef;
  error?: string;
}

interface CodeUnit {
  id: string;
  name: string;
  html: string;
  css: string;
}

function unitsOf(code: SheetCode): CodeUnit[] {
  const parts = Array.isArray(code.parts) ? code.parts : [];
  if (parts.length) {
    return parts.map((p) => ({ id: p.id, name: p.name, html: p.html ?? '', css: p.css ?? '' }));
  }
  return [{ id: '', name: 'Страница', html: code.html ?? '', css: code.css ?? '' }];
}

function attrOf(tag: string, name: string): string {
  const m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? String(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function pxOf(v: string): number {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''));
  return isFinite(n) && n > 0 ? n : 0;
}

function shortSrc(s: string): string {
  const t = String(s ?? '');
  return t.length > 70 ? t.slice(0, 67) + '…' : t || '(пусто)';
}

/** Все картинки кода: <img> в HTML и url(...) в CSS и инлайн-стилях. */
export function listCodeImages(code: SheetCode): CodeImageRef[] {
  const out: CodeImageRef[] = [];
  let index = 0;
  for (const u of unitsOf(code)) {
    for (const m of u.html.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0];
      out.push({
        partId: u.id,
        partName: u.name,
        file: 'html',
        kind: 'html-src',
        oldText: tag,
        oldSrc: attrOf(tag, 'src'),
        alt: attrOf(tag, 'alt'),
        index: ++index,
        w: pxOf(attrOf(tag, 'width')),
        h: pxOf(attrOf(tag, 'height'))
      });
    }
    for (const pair of [
      ['html', u.html],
      ['css', u.css]
    ] as const) {
      for (const m of pair[1].matchAll(/url\(\s*(['"]?)([^)]*?)\1\s*\)/gi)) {
        out.push({
          partId: u.id,
          partName: u.name,
          file: pair[0],
          kind: 'css-url',
          oldText: m[0],
          oldSrc: String(m[2] ?? '').trim(),
          alt: '',
          index: ++index,
          w: 0,
          h: 0
        });
      }
    }
  }
  return out;
}

/** Часть листа по id или названию (для картинок на кодовом листе). */
export function findCodePart(code: SheetCode, raw: string): { id: string; name: string } | null {
  const want = String(raw ?? '').trim().toLowerCase();
  if (!want) return null;
  const parts = unitsOf(code).filter((p) => !!p.id);
  const hit =
    parts.find((p) => p.id.toLowerCase() === want) ??
    parts.find((p) => p.name.toLowerCase() === want) ??
    parts.find((p) => p.name.toLowerCase().includes(want));
  return hit ? { id: hit.id, name: hit.name } : null;
}

/** Подсказка со списком частей для сообщения об ошибке. */
export function codePartsHint(code: SheetCode): string {
  const parts = unitsOf(code).filter((p) => !!p.id);
  if (!parts.length) return 'лист монолитный (без частей)';
  return parts.map((p) => p.id + ' «' + p.name + '»').join(', ');
}

function describeRefs(refs: CodeImageRef[]): string {
  return refs
    .slice(0, 12)
    .map(
      (r) =>
        '#' +
        r.index +
        (r.partId ? ' ' + r.partId + ' «' + r.partName + '»' : '') +
        (r.alt ? ' alt="' + r.alt + '"' : '') +
        ' src=' +
        shortSrc(r.oldSrc)
    )
    .join('; ');
}

/** Выбор конкретной картинки в коде по части, alt, куску ссылки или номеру. */
export function pickCodeImage(code: SheetCode, args: CodeImagePickArgs): CodeImagePick {
  const all = listCodeImages(code);
  if (!all.length) {
    return {
      error:
        'В коде листа нет картинок (ни <img>, ни url(...)) — добавь: add_image prompt=… part=<id части>. Части: ' +
        codePartsHint(code) +
        '.'
    };
  }
  let partFilter = '';
  const p = String(args.part ?? '').trim();
  if (p) {
    const hit = findCodePart(code, p);
    if (!hit) {
      return { error: 'Часть «' + p + '» не найдена. Части: ' + codePartsHint(code) + '.' };
    }
    partFilter = hit.id;
  }
  let list = partFilter ? all.filter((r) => r.partId === partFilter) : all;
  const alt = String(args.alt ?? '').trim().toLowerCase();
  const find = String(args.find ?? '').trim().toLowerCase();
  if (alt) list = list.filter((r) => r.alt.toLowerCase().includes(alt) || r.oldSrc.toLowerCase().includes(alt));
  if (find) {
    list = list.filter(
      (r) =>
        r.oldSrc.toLowerCase().includes(find) ||
        r.alt.toLowerCase().includes(find) ||
        r.oldText.toLowerCase().includes(find)
    );
  }
  const idxNum = typeof args.index === 'number' && isFinite(args.index) ? Math.round(args.index) : 0;
  if (idxNum > 0) {
    if (!partFilter && !alt && !find) {
      const byGlobal = all.find((r) => r.index === idxNum);
      if (byGlobal) return { ref: byGlobal };
    }
    const local = list[idxNum - 1];
    if (local) return { ref: local };
    return { error: 'Картинки #' + idxNum + ' нет. Есть: ' + describeRefs(all) };
  }
  if (list.length === 1) return { ref: list[0] };
  if (!list.length) return { error: 'Такая картинка не нашлась. Есть: ' + describeRefs(all) };
  if (!alt && !find) {
    return {
      error:
        'Укажи какую картинку менять: alt=подпись, index=номер или part=id части. Есть: ' +
        describeRefs(list)
    };
  }
  return { error: 'Подошло несколько картинок — уточни alt, index или part. Есть: ' + describeRefs(list) };
}

export function escapeAttr(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function setSrcAttr(tag: string, url: string, alt: string): string {
  let out = tag;
  const srcRe = /\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i;
  const value = '"' + escapeAttr(url) + '"';
  if (srcRe.test(out)) out = out.replace(srcRe, 'src=' + value);
  else out = out.replace(/^<img/i, '<img src=' + value);
  if (alt && !/\balt\s*=/i.test(out)) {
    out = out.replace(/\s*\/?>$/, (m) => ' alt="' + escapeAttr(alt) + '"' + m);
  }
  return out;
}

function replaceCssUrl(text: string, oldText: string, oldSrc: string, url: string): string {
  const replacement = 'url("' + url + '")';
  const i = text.indexOf(oldText);
  if (i >= 0) return text.slice(0, i) + replacement + text.slice(i + oldText.length);
  const re = /url\(\s*(['"]?)([^)]*?)\1\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (String(m[2] ?? '').trim() === oldSrc) {
      return text.slice(0, m.index) + replacement + text.slice(m.index + m[0].length);
    }
  }
  return text;
}

function replaceHtmlImg(text: string, ref: CodeImageRef, url: string): string {
  const i = text.indexOf(ref.oldText);
  if (i >= 0) {
    return text.slice(0, i) + setSrcAttr(ref.oldText, url, ref.alt) + text.slice(i + ref.oldText.length);
  }
  const re = /<img\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (attrOf(m[0], 'src') === ref.oldSrc) {
      return text.slice(0, m.index) + setSrcAttr(m[0], url, ref.alt) + text.slice(m.index + m[0].length);
    }
  }
  return text;
}

/** Заменяет ссылку выбранной картинки на новую (Flux) в части или в монолитном коде. */
export function applyCodeImage(code: SheetCode, ref: CodeImageRef, url: string): SheetCode {
  const patch = (text: string): string =>
    ref.kind === 'html-src' ? replaceHtmlImg(text, ref, url) : replaceCssUrl(text, ref.oldText, ref.oldSrc, url);
  const parts = Array.isArray(code.parts) ? code.parts : [];
  if (parts.length && ref.partId) {
    const nextParts: CodePartBlock[] = parts.map((p) => {
      if (p.id !== ref.partId) return p;
      return ref.file === 'css' ? { ...p, css: patch(p.css ?? '') } : { ...p, html: patch(p.html ?? '') };
    });
    return syncParts(code, nextParts);
  }
  if (ref.file === 'css') return { ...code, css: patch(code.css ?? '') };
  return { ...code, html: patch(code.html ?? '') };
}

/** Добавляет <img> в конец части (или страницы целиком). */
export function addCodeImage(
  code: SheetCode,
  part: string,
  url: string,
  alt: string
): { code: SheetCode; partId: string; error?: string } {
  const tag =
    '<img src="' +
    escapeAttr(url) +
    '" alt="' +
    escapeAttr(alt || 'Картинка') +
    '" loading="lazy">';
  const parts = Array.isArray(code.parts) ? code.parts : [];
  if (!parts.length) {
    const html = [(code.html ?? '').trimEnd(), tag].filter(Boolean).join('\n');
    return { code: { ...code, html }, partId: '' };
  }
  const hit = findCodePart(code, part);
  if (!hit) {
    return {
      code,
      partId: '',
      error:
        'Укажи часть для картинки: add_image prompt=… part=<id части>. Части: ' + codePartsHint(code) + '.'
    };
  }
  const nextParts = parts.map((p) =>
    p.id === hit.id
      ? { ...p, html: [(p.html ?? '').trimEnd(), tag].filter(Boolean).join('\n') }
      : p
  );
  return { code: syncParts(code, nextParts), partId: hit.id };
}
