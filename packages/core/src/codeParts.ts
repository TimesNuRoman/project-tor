/**
 * Части кодового листа: страница разбивается на блоки (шапка, hero, подвал…),
 * у каждого части свой HTML, CSS и JS. Лист хранит и части, и собранные html/css/js —
 * предпросмотр и экспорт работают как раньше, а агент читает и правит нужные части.
 */
import type { CodePartBlock, SheetCode } from './types';
import { parseCssRules, parseHtmlElements, parseSelector, stripTags, type HtmlElement } from './codeEdit';

const RAW = new Set(['script', 'style', 'textarea', 'title']);
const LIMIT = 240000;

function cut(s: string, max: number): string {
  return String(s ?? '').replace(/\r\n?/g, '\n').slice(0, max);
}

export function slugId(raw: string, fallback: string): string {
  const s = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return s || fallback;
}

/** Части листа (пустой массив, если лист монолитный). */
export function partList(code?: SheetCode | null): CodePartBlock[] {
  return Array.isArray(code?.parts) ? code!.parts! : [];
}

export function hasParts(code?: SheetCode | null): boolean {
  return partList(code).length > 0;
}

/** Нормализует одну часть: поля-строки, id и название. */
export function normalizePart(raw: unknown, index: number): CodePartBlock {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = slugId(String(o.id ?? ''), 'part_' + (index + 1));
  const name = String(o.name ?? '').trim().slice(0, 60) || 'Блок ' + (index + 1);
  return {
    id,
    name,
    html: cut(String(o.html ?? ''), LIMIT),
    css: cut(String(o.css ?? ''), LIMIT),
    js: cut(String(o.js ?? ''), LIMIT)
  };
}

export function normalizeParts(raw: unknown): CodePartBlock[] {
  if (!Array.isArray(raw)) return [];
  const out: CodePartBlock[] = [];
  const used = new Set<string>();
  raw.forEach((p, i) => {
    const part = normalizePart(p, i);
    let id = part.id;
    let k = 2;
    while (used.has(id)) id = part.id + '_' + k++;
    part.id = id;
    used.add(id);
    out.push(part);
  });
  return out;
}

/** Собирает страницу из частей по порядку. */
export function joinParts(parts: CodePartBlock[]): { html: string; css: string; js: string } {
  return {
    html: cut(parts.map((p) => p.html ?? '').filter(Boolean).join('\n'), LIMIT),
    css: cut(parts.map((p) => p.css ?? '').filter(Boolean).join('\n'), LIMIT),
    js: cut(parts.map((p) => p.js ?? '').filter(Boolean).join('\n'), LIMIT)
  };
}

/** Лист из частей: html/css/js собраны из них и остаются в синхроне. */
export function syncParts(code: SheetCode, parts: CodePartBlock[]): SheetCode {
  const list = normalizeParts(parts);
  if (!list.length) return { html: code.html ?? '', css: code.css ?? '', js: code.js ?? '' };
  return { ...joinParts(list), parts: list };
}

/** Новый уникальный id части. */
export function newPartId(parts: CodePartBlock[], base: string): string {
  const used = new Set(parts.map((p) => p.id));
  const root = slugId(base, 'part');
  if (!used.has(root)) return root;
  let k = 2;
  while (used.has(root + '_' + k)) k++;
  return root + '_' + k;
}

function labelOf(el: HtmlElement, html: string): string {
  const inner = html.slice(el.openEnd, el.innerEnd);
  const h = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(inner);
  const aria = /aria-label\s*=\s*["']([^"']+)["']/i.exec(el.attrs);
  const raw = h ? stripTags(h[1]) : aria?.[1] ?? '';
  const text = (raw || el.id || el.classes[0] || el.tag).replace(/\s+/g, ' ').trim();
  return text.length > 36 ? text.slice(0, 35).trimEnd() + '…' : text;
}

/** Первая составная часть селектора: «.hero h1:hover» → «.hero». */
function firstCompound(sel: string): string {
  const first = String(sel ?? '').trim().split(/\s+/)[0] ?? '';
  return first.replace(/:{1,2}[\w-]+(\([^)]*\))?/g, '').replace(/\[[^\]]*\]/g, '');
}

/** Селекторы CSS, которые относятся к разметке части (по id, классу или тегу элементов). */
function partMatchesSelector(els: HtmlElement[], sel: string): boolean {
  const groups = sel.split(',').map((s) => firstCompound(s)).filter(Boolean);
  if (!groups.length) return false;
  let any = false;
  for (const g of groups) {
    const p = parseSelector(g);
    if (!p) continue;
    const hit = els.some(
      (el) =>
        (p.id ? el.id === p.id : true) &&
        (p.tag ? el.tag === p.tag : true) &&
        p.classes.every((c) => el.classes.includes(c)) &&
        (!!p.id || !!p.tag || p.classes.length > 0)
    );
    if (hit) any = true;
    else return false;
  }
  return any;
}

/** Верхнеуровневый блок CSS: позиции тела и прелюдия (@media/@supports или селектор). */
interface CssBlock {
  prelude: string;
  at: boolean;
  start: number;
  end: number;
  bodyStart: number;
  bodyEnd: number;
}

/** Сканирует верхний уровень CSS: правила и @-блоки целиком, с учётом комментариев и строк. */
function cssBlocks(css: string): CssBlock[] {
  const out: CssBlock[] = [];
  const n = css.length;
  let i = 0;
  const skipComment = (): boolean => {
    if (css[i] === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      return true;
    }
    return false;
  };
  const skipString = (): boolean => {
    const q = css[i];
    if (q !== '"' && q !== "'") return false;
    i++;
    while (i < n && css[i] !== q) {
      if (css[i] === '\\') i++;
      i++;
    }
    i++;
    return true;
  };
  while (i < n) {
    const start = i;
    while (i < n && /\s/.test(css[i])) i++;
    if (i >= n) break;
    while (i < n && skipComment()) {
      while (i < n && /\s/.test(css[i])) i++;
    }
    if (i >= n) break;
    const preludeFrom = i;
    let sawBrace = false;
    let end = n;
    let bodyStart = 0;
    let bodyEnd = 0;
    while (i < n) {
      if (skipComment()) continue;
      if (skipString()) continue;
      const ch = css[i];
      if (ch === '{') {
        bodyStart = i + 1;
        sawBrace = true;
        let depth = 1;
        i++;
        while (i < n && depth > 0) {
          if (skipComment()) continue;
          if (skipString()) continue;
          if (css[i] === '{') depth++;
          else if (css[i] === '}') depth--;
          i++;
        }
        bodyEnd = Math.max(bodyStart, i - 1);
        end = i;
        break;
      }
      if (ch === ';') {
        end = i + 1;
        break;
      }
      i++;
    }
    if (end <= start) break;
    const preludeEnd = sawBrace ? bodyStart - 1 : end - 1;
    const prelude = normSel(
      css
        .slice(preludeFrom, Math.max(preludeFrom, preludeEnd))
        .replace(/\/\*[\s\S]*?\*\//g, '')
    );
    if (prelude) {
      out.push({ prelude, at: prelude.startsWith('@'), start, end, bodyStart, bodyEnd });
    }
    i = end;
  }
  return out;
}

function normSel(raw: string): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .trim();
}

/** Автоматически режет монолитный код на части: секции HTML + относящиеся к ним правила CSS. */
export function splitCodeToParts(code: SheetCode): CodePartBlock[] {
  const html = String(code.html ?? '');
  const css = String(code.css ?? '');
  const js = String(code.js ?? '');
  const els = parseHtmlElements(html).filter((el) => !RAW.has(el.tag));
  let roots = els.filter((el) => el.depth === 0);
  if (roots.length === 1) {
    const kids = els.filter((el) => el.parent === roots[0]);
    if (kids.length >= 2) roots = kids;
  }
  const parts: CodePartBlock[] = [];
  const usedIds = new Set<string>();
  const ranges: { start: number; end: number }[] = [];
  roots.forEach((el, i) => {
    let id = slugId(el.id || el.classes[0] || el.tag, 'part_' + (i + 1));
    id = 'part_' + id.replace(/^part_/, '');
    const base = id;
    let k = 2;
    while (usedIds.has(id)) id = base + '_' + k++;
    usedIds.add(id);
    parts.push({
      id,
      name: labelOf(el, html),
      html: html.slice(el.start, el.end),
      css: '',
      js: ''
    });
    ranges.push({ start: el.start, end: el.end });
  });
  if (!parts.length && html.trim()) {
    parts.push({ id: 'part_page', name: 'Страница', html, css: '', js: '' });
    ranges.push({ start: 0, end: html.length });
  }
  // Текст и комментарии вне блоков — в общую часть.
  let leftoverHtml = '';
  if (parts.length && ranges.length) {
    const sorted = ranges.slice().sort((a, b) => a.start - b.start);
    let pos = 0;
    for (const r of sorted) {
      if (r.start > pos) leftoverHtml += html.slice(pos, r.start);
      pos = Math.max(pos, r.end);
    }
    if (pos < html.length) leftoverHtml += html.slice(pos);
    if (leftoverHtml.trim().length < 8) leftoverHtml = '';
  }
  // CSS: правило уходит в часть, чьи элементы оно описывает; неоднозначные и общие — в base.
  // @media/@supports раскладываются по частям С сохранением обёртки: правила одной части
  // собираются в один блок @media с тем же условием, остальные — в такой же блок в base.
  const partEls = parts.map((p) => parseHtmlElements(p.html).filter((el) => !RAW.has(el.tag)));
  const cssByPart: string[][] = parts.map(() => []);
  const baseCss: string[] = [];
  const ownersOf = (sel: string): number[] => {
    const owners: number[] = [];
    if (!sel.startsWith('@')) {
      parts.forEach((_, i) => {
        if (partMatchesSelector(partEls[i], sel)) owners.push(i);
      });
    }
    return owners;
  };
  for (const block of cssBlocks(css)) {
    const text = css.slice(block.start, block.end).trim();
    if (!block.at) {
      const owners = ownersOf(block.prelude);
      if (owners.length === 1) cssByPart[owners[0]].push(text);
      else baseCss.push(text);
      continue;
    }
    const head = block.prelude.split(/\s+/)[0].toLowerCase();
    if ((head === '@media' || head === '@supports') && block.bodyEnd > block.bodyStart) {
      const body = css.slice(block.bodyStart, block.bodyEnd);
      // Вложенные @-блоки внутри @media не раскладываем — весь блок уходит в base как есть.
      const bare = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '');
      const inner = /@/.test(bare) ? [] : parseCssRules(body);
      if (inner.length) {
        const perPart: string[][] = parts.map(() => []);
        const perBase: string[] = [];
        for (const rule of inner) {
          const ruleText = body.slice(rule.start, rule.end).trim();
          if (rule.media) {
            perBase.push(ruleText);
            continue;
          }
          const owners = ownersOf(rule.selector);
          if (owners.length === 1) perPart[owners[0]].push(ruleText);
          else perBase.push(ruleText);
        }
        const wrap = (list: string[]) => block.prelude + ' {\n' + list.join('\n') + '\n}';
        perPart.forEach((list, i) => {
          if (list.length) cssByPart[i].push(wrap(list));
        });
        if (perBase.length) baseCss.push(wrap(perBase));
        continue;
      }
    }
    baseCss.push(text);
  }
  parts.forEach((p, i) => {
    p.css = cssByPart[i].join('\n');
  });
  if (baseCss.length || leftoverHtml.trim() || js.trim()) {
    const base: CodePartBlock = {
      id: newPartId(parts, 'part_base'),
      name: 'Общие стили' + (js.trim() ? ' и скрипты' : ''),
      html: leftoverHtml.trim(),
      css: baseCss.join('\n'),
      js
    };
    parts.unshift(base);
  }
  return parts;
}

/** Короткая строка о части: id, имя, размеры и главные селекторы. */
export function partLine(part: CodePartBlock): string {
  const lines = (s: string) => (s ? s.split('\n').length : 0);
  const sizes = [
    part.html ? 'html ' + lines(part.html) + ' стр.' : '',
    part.css ? 'css ' + lines(part.css) + ' стр.' : '',
    part.js ? 'js ' + lines(part.js) + ' стр.' : ''
  ]
    .filter(Boolean)
    .join(', ');
  const heads = parseHtmlElements(part.html)
    .filter((el) => !RAW.has(el.tag) && /^h[1-6]$/.test(el.tag))
    .slice(0, 1)
    .map((el) => stripTags(part.html.slice(el.openEnd, el.innerEnd)));
  const title = heads[0];
  return part.id + ' «' + part.name + '»' + (title ? ' — ' + title.slice(0, 40) : '') + ' · ' + (sizes || 'пусто');
}

/** Структура частей для контекста агента. */
export function partsOutlineText(code: SheetCode): string {
  const parts = partList(code);
  if (!parts.length) return 'Части: нет (лист монолитный — code action=split разобьёт на части).';
  return (
    'Части страницы (' + parts.length + ', по порядку; страница собирается из них):\n' +
    parts.map((p) => '  ' + partLine(p)).join('\n')
  );
}
