/**
 * Точечная работа с кодовым листом: разметка по селекторам (html) и стили (css).
 *
 * Агент не читает и не переписывает весь исходник ради одной правки: он видит
 * компактную структуру (блоки с селекторами и заголовками, список CSS-правил)
 * и меняет нужный элемент или свойство точёным инструментом.
 */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title']);

export interface HtmlElement {
  tag: string;
  start: number;
  openEnd: number;
  innerEnd: number;
  end: number;
  attrs: string;
  id: string;
  classes: string[];
  depth: number;
  parent: HtmlElement | null;
  closed: boolean;
}

/** Разбирает HTML на элементы с позициями (открывающий тег, конец содержимого, закрывающий тег). */
export function parseHtmlElements(html: string): HtmlElement[] {
  const out: HtmlElement[] = [];
  const stack: HtmlElement[] = [];
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const e = html.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    const next = html[lt + 1] ?? '';
    if (next === '!' || next === '?') {
      const e = html.indexOf('>', lt);
      i = e < 0 ? n : e + 1;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/.exec(html.slice(lt));
    if (!m) {
      i = lt + 1;
      continue;
    }
    const closing = !!m[1];
    const tag = m[2].toLowerCase();
    const attrs = m[3] ?? '';
    const tokenEnd = lt + m[0].length;
    if (closing) {
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tag === tag) {
          const el = stack[k];
          el.innerEnd = lt;
          el.end = tokenEnd;
          el.closed = true;
          stack.length = k;
          break;
        }
      }
      i = tokenEnd;
      continue;
    }
    const id = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const cls = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const parent = stack[stack.length - 1] ?? null;
    const el: HtmlElement = {
      tag,
      start: lt,
      openEnd: tokenEnd,
      innerEnd: tokenEnd,
      end: tokenEnd,
      attrs,
      id: (id?.[1] ?? id?.[2] ?? id?.[3] ?? '').trim(),
      classes: (cls?.[1] ?? cls?.[2] ?? cls?.[3] ?? '').split(/\s+/).filter(Boolean),
      depth: stack.length,
      parent,
      closed: false
    };
    out.push(el);
    const selfClosed = /\/\s*$/.test(attrs) || VOID_TAGS.has(tag);
    if (selfClosed) {
      el.closed = true;
      i = tokenEnd;
      continue;
    }
    if (RAW_TAGS.has(tag)) {
      const closeRe = new RegExp('</' + tag + '\\s*>', 'ig');
      closeRe.lastIndex = tokenEnd;
      const cm = closeRe.exec(html);
      if (cm) {
        el.innerEnd = cm.index;
        el.end = cm.index + cm[0].length;
        el.closed = true;
        i = el.end;
      } else {
        el.innerEnd = n;
        el.end = n;
        i = n;
      }
      continue;
    }
    stack.push(el);
    i = tokenEnd;
  }
  for (const el of stack) {
    el.innerEnd = n;
    el.end = n;
  }
  return out;
}

export interface ParsedSelector {
  tag?: string;
  id?: string;
  classes: string[];
  nth?: number;
}

/** Селектор: #id, .class, tag, tag.class, tag#id и суффикс :nth(N) — N-й из подходящих (с 1). */
export function parseSelector(selector: string): ParsedSelector | null {
  const s = String(selector ?? '').trim();
  if (!s) return null;
  let rest = s;
  let nth: number | undefined;
  const nthM = /:nth\((\d+)\)\s*$/.exec(rest);
  if (nthM) {
    nth = Math.max(1, Number(nthM[1]));
    rest = rest.slice(0, nthM.index).trim();
    if (!rest) return null;
  }
  const parsed: ParsedSelector = { classes: [] };
  const tagM = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(rest);
  if (tagM) {
    parsed.tag = tagM[1].toLowerCase();
    rest = rest.slice(tagM[0].length);
  }
  const tokenRe = /([#.])([\w-]+)/g;
  let m: RegExpExecArray | null;
  let consumed = 0;
  while ((m = tokenRe.exec(rest)) !== null) {
    if (m.index !== consumed) return null;
    consumed = m.index + m[0].length;
    if (m[1] === '#') {
      if (parsed.id) return null;
      parsed.id = m[2];
    } else {
      parsed.classes.push(m[2]);
    }
  }
  if (consumed !== rest.length) return null;
  if (!parsed.tag && !parsed.id && !parsed.classes.length) return null;
  parsed.nth = nth;
  return parsed;
}

function matchesSelector(el: HtmlElement, sel: ParsedSelector): boolean {
  if (sel.tag && el.tag !== sel.tag) return false;
  if (sel.id && el.id !== sel.id) return false;
  for (const c of sel.classes) if (!el.classes.includes(c)) return false;
  return true;
}

/** Подходящие элементы в порядке документа; цепочка «#hero h1» (потомок), :nth(N) — N-й. */
export function findElements(html: string, selector: string): HtmlElement[] {
  const raw = String(selector ?? '').trim().split(/\s+/).filter(Boolean);
  if (!raw.length) return [];
  const chain = raw.map(parseSelector);
  if (chain.some((c) => !c)) return [];
  const last = chain[chain.length - 1] as ParsedSelector;
  const all = parseHtmlElements(html).filter((el) => !RAW_TAGS.has(el.tag));
  const matched = all.filter((el) => {
    if (!matchesSelector(el, last)) return false;
    let anc = el.parent;
    let k = chain.length - 2;
    while (k >= 0 && anc) {
      if (matchesSelector(anc, chain[k] as ParsedSelector)) k--;
      anc = anc.parent;
    }
    return k < 0;
  });
  if (last.nth) return matched[last.nth - 1] ? [matched[last.nth - 1]] : [];
  return matched;
}

function anySelector(html: string, selector: string): HtmlElement[] {
  return parseHtmlElements(html).filter((el) => !RAW_TAGS.has(el.tag) && matchesSelector(el, parseSelector(selector) ?? { classes: [] }));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
}

export function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function deHtml(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/** Видимый текст фрагмента без тегов и скриптов. */
export function stripTags(fragment: string): string {
  return deHtml(
    String(fragment ?? '')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(s: string, max: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : t;
}

function selectorFor(el: HtmlElement, all: HtmlElement[]): string {
  const base = el.id
    ? '#' + el.id
    : el.tag + (el.classes[0] ? '.' + el.classes[0] : '');
  const same = all.filter((x) => {
    if (el.id) return x.id === el.id;
    return x.tag === el.tag && (x.classes[0] ?? '') === (el.classes[0] ?? '');
  });
  if (same.length <= 1) return base;
  const idx = same.indexOf(el) + 1;
  return base + ':nth(' + idx + ')';
}

export interface OutlineBlock {
  selector: string;
  tag: string;
  label: string;
  chars: number;
  lines: number;
}

/** Блоки верхнего уровня (секции, шапка, подвал, обёртка — её дети) с селекторами. */
export function htmlOutline(html: string, limit = 24, unwrap = true): OutlineBlock[] {
  const all = parseHtmlElements(html).filter((el) => !RAW_TAGS.has(el.tag));
  if (!all.length) return [];
  let root = all.filter((el) => el.depth === 0);
  // Одна обёртка-секция вокруг всего (часть страницы) — показываем сам корень;
  // обёртка-страница (div.page) — её детей, а не саму обёртку.
  if (unwrap && root.length === 1) {
    const kids = all.filter((el) => el.parent === root[0]);
    if (kids.length >= 2) root = kids;
  }
  const blocks: OutlineBlock[] = [];
  for (const el of root) {
    if (blocks.length >= limit) break;
    const inner = html.slice(el.openEnd, el.innerEnd);
    const h = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(inner);
    const aria = /aria-label\s*=\s*["']([^"']+)["']/i.exec(el.attrs);
    const label = cut(h ? stripTags(h[1]) : aria?.[1] ?? stripTags(inner), 48);
    blocks.push({
      selector: selectorFor(el, all),
      tag: el.tag,
      label,
      chars: el.end - el.start,
      lines: html.slice(el.start, el.end).split('\n').length
    });
  }
  return blocks;
}

/** Текстовая сводка разметки для контекста агента. */
export function htmlOutlineText(html: string, limit = 24, unwrap = true): string {
  const blocks = htmlOutline(html, limit, unwrap);
  if (!blocks.length) return 'HTML: блоков нет (пустая разметка).';
  const lines = blocks.map(
    (b) => '  ' + b.selector + ' — «' + (b.label || b.tag) + '» · ' + b.chars + ' симв., ' + b.lines + ' стр.'
  );
  const total = htmlOutline(html, 999).length;
  return (
    'Блоки разметки (' + (total > limit ? 'первые ' + limit + ' из ' + total : 'всего ' + total) + '):\n' +
    lines.join('\n')
  );
}

export interface EditResult {
  next?: string;
  info?: string;
  error?: string;
}

function noCode(): EditResult {
  return { error: 'На листе нет кода — сначала code write (html, css, js).' };
}

function targetError(selector: string): EditResult {
  return { error: 'Элемент не найден: ' + selector + '. Посмотри html action=outline и возьми селектор оттуда.' };
}

/** HTML элемента по селектору (внешний тег целиком), с обрезкой. */
export function htmlGet(html: string, selector: string, max = 2400): EditResult {
  const el = findElements(html, selector)[0];
  if (!el) return targetError(selector);
  const full = html.slice(el.start, el.end);
  const info = full.length > max ? full.slice(0, max) + '\n… ещё ' + (full.length - max) + ' симв.' : full;
  return { info };
}

/** Заменяет внутренний текст элемента (вложенные теги внутри теряются — для заголовков и абзацев). */
export function htmlSetText(html: string, selector: string, text: string): EditResult {
  const el = findElements(html, selector)[0];
  if (!el) return targetError(selector);
  if (!el.closed || VOID_TAGS.has(el.tag)) return { error: 'У элемента <' + el.tag + '> нет содержимого — текст не заменить.' };
  const next =
    html.slice(0, el.openEnd) + escHtml(text).replace(/\r?\n/g, '<br>') + html.slice(el.innerEnd);
  return { next, info: 'Текст в ' + selector + ' заменён: «' + cut(text, 60) + '»' };
}

/** Заменяет элемент целиком (внешний тег) на новый HTML. */
export function htmlSetElement(html: string, selector: string, fragment: string): EditResult {
  const el = findElements(html, selector)[0];
  if (!el) return targetError(selector);
  if (!fragment.trim()) return { error: 'Нужен html нового элемента (параметр html).' };
  const next = html.slice(0, el.start) + fragment + html.slice(el.end);
  return { next, info: 'Элемент ' + selector + ' заменён (' + fragment.length + ' симв.)' };
}

/** Вставляет фрагмент: start/end — в начало/конец (или внутрь ref), before/after — рядом с ref. */
export function htmlInsert(html: string, fragment: string, ref = '', where = ''): EditResult {
  if (!fragment.trim()) return { error: 'Нужен html вставляемого блока (параметр html).' };
  const w = (where || (ref ? 'after' : 'end')).trim().toLowerCase();
  if (w === 'start' || w === 'end') {
    if (!ref) {
      return { next: w === 'start' ? fragment + '\n' + html : html + '\n' + fragment, info: 'Блок вставлен (' + w + ')' };
    }
    const el = findElements(html, ref)[0];
    if (!el) return targetError(ref);
    if (!el.closed || VOID_TAGS.has(el.tag)) return { error: 'Внутрь <' + el.tag + '> вставить нельзя — выбери where=after/before.' };
    const at = w === 'start' ? el.openEnd : el.innerEnd;
    const next =
      w === 'start'
        ? html.slice(0, at) + '\n' + fragment + html.slice(at)
        : html.slice(0, at) + fragment + '\n' + html.slice(at);
    return { next, info: 'Блок вставлен ' + (w === 'start' ? 'в начало ' : 'в конец ') + ref };
  }
  if (w !== 'before' && w !== 'after') return { error: 'where: after | before | start | end.' };
  if (!ref) return { error: 'Для after/before нужен ref — селектор соседнего блока.' };
  const el = findElements(html, ref)[0];
  if (!el) return targetError(ref);
  const at = w === 'after' ? el.end : el.start;
  const next = html.slice(0, at) + '\n' + fragment + html.slice(at);
  return { next, info: 'Блок вставлен ' + (w === 'after' ? 'после ' : 'перед ') + ref };
}

/**
 * Переставляет блок: up/down — на шаг среди соседей того же уровня,
 * start/end — в начало/конец родителя (корня), before/after с ref — рядом с блоком ref.
 */
export function htmlMove(html: string, selector: string, ref = '', where = ''): EditResult {
  const target = findElements(html, selector)[0];
  if (!target) return targetError(selector);
  const all = parseHtmlElements(html).filter((x) => !RAW_TAGS.has(x.tag));
  const el = all.find((x) => x.start === target.start && x.end === target.end);
  if (!el) return targetError(selector);
  const w = (where || (ref ? 'after' : 'down')).trim().toLowerCase();
  const seg = html.slice(el.start, el.end);
  if (w === 'up' || w === 'down' || w === 'prev' || w === 'next') {
    const up = w === 'up' || w === 'prev';
    const sibs = all.filter((x) => x.parent === el.parent);
    const i = sibs.findIndex((x) => x.start === el.start && x.end === el.end);
    const j = i + (up ? -1 : 1);
    if (i < 0) return { error: 'Блок не найден среди соседей: ' + selector + '.' };
    if (j < 0 || j >= sibs.length) {
      return { error: up ? 'Блок уже первый на своём уровне.' : 'Блок уже последний на своём уровне.' };
    }
    const other = sibs[j];
    const first = el.start < other.start ? el : other;
    const second = el.start < other.start ? other : el;
    const gap = html.slice(first.end, second.start);
    const next =
      html.slice(0, first.start) +
      html.slice(second.start, second.end) +
      gap +
      html.slice(first.start, first.end) +
      html.slice(second.end);
    return {
      next,
      info: 'Блок ' + selector + ' перемещён ' + (up ? 'выше' : 'ниже') + ' (сосед ' + selectorFor(other, all) + ')'
    };
  }
  if (w === 'start' || w === 'end') {
    const parent = el.parent;
    if (!parent) {
      const rest = html.slice(0, el.start) + html.slice(el.end);
      const next =
        w === 'start' ? seg + '\n' + rest.replace(/^\s+/, '') : rest.replace(/\s+$/, '') + '\n' + seg;
      return { next, info: 'Блок ' + selector + ' перенесён в ' + (w === 'start' ? 'начало' : 'конец') };
    }
    if (!el.closed || VOID_TAGS.has(el.tag)) {
      return { error: 'У <' + el.tag + '> нет закрывающего тега — move не применить.' };
    }
    const rest = html.slice(0, el.start) + html.slice(el.end);
    const shift = (p: number) => (p > el.end ? p - (el.end - el.start) : p > el.start ? el.start : p);
    const at = w === 'start' ? shift(parent.openEnd) : shift(parent.innerEnd);
    const next = w === 'start' ? rest.slice(0, at) + '\n' + seg + rest.slice(at) : rest.slice(0, at) + seg + '\n' + rest.slice(at);
    return {
      next,
      info: 'Блок ' + selector + ' перенесён в ' + (w === 'start' ? 'начало' : 'конец') + ' родителя'
    };
  }
  if (w === 'before' || w === 'after') {
    if (!ref) return { error: 'Для before/after нужен ref — селектор соседнего блока.' };
    const anchor = findElements(html, ref)[0];
    if (!anchor) return targetError(ref);
    if (anchor.start === el.start && anchor.end === el.end) {
      return { error: 'Нельзя переместить блок относительно самого себя.' };
    }
    if (anchor.start > el.start && anchor.start < el.end) {
      return { error: 'Нельзя вставить блок внутрь самого себя.' };
    }
    let at = w === 'after' ? anchor.end : anchor.start;
    const rest = html.slice(0, el.start) + html.slice(el.end);
    if (at >= el.end) at -= el.end - el.start;
    else if (at > el.start) at = el.start;
    const next = rest.slice(0, at) + '\n' + seg + rest.slice(at);
    return { next, info: 'Блок ' + selector + ' перемещён ' + (w === 'after' ? 'после ' : 'перед ') + ref };
  }
  return { error: 'where: up | down | start | end | before | after.' };
}

/** Удаляет элемент по селектору. */
export function htmlRemoveElement(html: string, selector: string): EditResult {
  const el = findElements(html, selector)[0];
  if (!el) return targetError(selector);
  const next = html.slice(0, el.start) + html.slice(el.end);
  return { next, info: 'Элемент ' + selector + ' удалён' };
}

/** Замена текста по селектору, но без потери тегов: только если внутри нет вложенных тегов. */
export function htmlReplaceText(html: string, selector: string, text: string): EditResult {
  const el = findElements(html, selector)[0];
  if (!el) return targetError(selector);
  const inner = html.slice(el.openEnd, el.innerEnd);
  const plain = stripTags(inner);
  if (!plain) return htmlSetText(html, selector, text);
  if (/<[a-z][a-z0-9-]*\b/i.test(inner)) return htmlSetText(html, selector, text);
  const next = html.slice(0, el.openEnd) + escHtml(text).replace(/\r?\n/g, '<br>') + html.slice(el.innerEnd);
  return { next, info: 'Текст в ' + selector + ' заменён: «' + cut(text, 60) + '»' };
}

/* ======================= CSS ======================= */

export interface CssRule {
  selector: string;
  start: number;
  end: number;
  bodyStart: number;
  bodyEnd: number;
  media: string;
}

function normSel(s: string): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .trim();
}

/** Разбор CSS-правил с позициями (учитывает комментарии, строки и @media-обёртки). */
export function parseCssRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  interface Frame {
    prelude: string;
    bodyStart: number;
    start: number;
    isAt: boolean;
  }
  const stack: Frame[] = [];
  const n = css.length;
  let i = 0;
  let preludeStart = 0;
  while (i < n) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < n && css[i] !== q) {
        if (css[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') {
      const raw = css.slice(preludeStart, i);
      const lead = raw.search(/\S/);
      const prelude = normSel(raw);
      const isAt = prelude.startsWith('@');
      stack.push({
        prelude,
        bodyStart: i + 1,
        start: lead < 0 ? i : preludeStart + lead,
        isAt
      });
      preludeStart = i + 1;
      i++;
      continue;
    }
    if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isAt) {
        const media = stack.filter((s) => s.isAt).map((s) => s.prelude).join(' ');
        rules.push({
          selector: top.prelude,
          start: top.start,
          end: i + 1,
          bodyStart: top.bodyStart,
          bodyEnd: i,
          media
        });
      }
      preludeStart = i + 1;
      i++;
      continue;
    }
    i++;
  }
  return rules;
}

function ruleMatches(rule: CssRule, selector: string): boolean {
  const want = normSel(selector);
  return rule.selector.split(',').map((s) => s.trim()).includes(want);
}

/** Список селекторов правил (короткой строкой) для контекста агента. */
export function cssOutline(css: string, limit = 40): string {
  const rules = parseCssRules(css);
  if (!rules.length) return 'CSS: правил нет.';
  const names = rules.map((r) => (r.media ? r.media + ' { ' + r.selector + ' }' : r.selector));
  const shown = names.slice(0, limit);
  return (
    'Правила CSS (' + (names.length > limit ? 'первые ' + limit + ' из ' + names.length : 'всего ' + names.length) + '): ' +
    shown.join(' · ') +
    (names.length > limit ? ' …' : '')
  );
}

/** Тело правила по селектору. */
export function cssGet(css: string, selector: string, max = 1200): EditResult {
  if (!normSel(selector)) return { error: 'Нужен selector правила.' };
  const rule = parseCssRules(css).find((r) => ruleMatches(r, selector));
  if (!rule) return { error: 'Правило не найдено: ' + selector + '. Посмотри css action=outline.' };
  const body = css.slice(rule.bodyStart, rule.bodyEnd).trim();
  const info = (rule.media ? rule.media + ' { ' + rule.selector + ' }' : rule.selector) + ' {' + (body.length > max ? body.slice(0, max) + '…' : body) + '}';
  return { info };
}

/** Установить свойство в правиле (value пустое — убрать свойство); нет правила — добавить в конец. */
export function cssSetProp(css: string, selector: string, prop: string, value: string): EditResult {
  const sel = normSel(selector);
  const p = String(prop ?? '').trim().toLowerCase();
  if (!sel) return { error: 'Нужен selector правила.' };
  if (!/^[a-z-][a-z0-9-]*$/.test(p)) return { error: 'Свойство CSS латиницей: color, font-size, background…' };
  const val = String(value ?? '').trim();
  const rules = parseCssRules(css);
  const idx = rules.findIndex((r) => ruleMatches(r, sel));
  if (idx < 0) {
    if (!val) return { error: 'Правило не найдено: ' + sel + '.' };
    const next = css.replace(/\s*$/, '') + '\n' + sel + ' { ' + p + ': ' + val + '; }\n';
    return { next, info: 'Добавлено правило ' + sel + ' { ' + p + ': ' + val + ' }' };
  }
  const rule = rules[idx];
  const body = css.slice(rule.bodyStart, rule.bodyEnd);
  const propRe = new RegExp('(^|;)(\\s*)' + escapeRe(p) + '\\s*:[^;}]*', 'i');
  let nextBody: string;
  if (!val) {
    if (!propRe.test(body)) return { error: 'Свойства ' + p + ' у ' + sel + ' нет.' };
    nextBody = body.replace(propRe, (m0, semi: string) => (semi === ';' ? ';' : ';'));
    nextBody = nextBody.replace(/;\s*;/g, ';').replace(/^\s*;/, '');
    nextBody = nextBody.replace(/\s*$/, ' ');
  } else if (propRe.test(body)) {
    nextBody = body.replace(propRe, (m0, semi: string, sp: string) => semi + sp + p + ': ' + val);
  } else {
    const trimmed = body.trimEnd();
    const needsSemi = trimmed.length > 0 && !/[;{]\s*$/.test(trimmed);
    nextBody = trimmed + (needsSemi ? ';' : '') + ' ' + p + ': ' + val + '; ';
  }
  const next = css.slice(0, rule.bodyStart) + nextBody + css.slice(rule.bodyEnd);
  return {
    next,
    info: val ? 'В ' + sel + ' задано ' + p + ': ' + val : 'Из ' + sel + ' убрано свойство ' + p
  };
}

/** Удалить правило целиком по селектору. */
export function cssRemoveRule(css: string, selector: string): EditResult {
  const sel = normSel(selector);
  const idx = parseCssRules(css).findIndex((r) => ruleMatches(r, sel));
  if (idx < 0) return { error: 'Правило не найдено: ' + sel + '.' };
  const rule = parseCssRules(css)[idx];
  let start = rule.start;
  while (start > 0 && /[ \t]/.test(css[start - 1])) start--;
  if (css[start - 1] === '\n') start--;
  const next = css.slice(0, start) + css.slice(rule.end);
  return { next, info: 'Правило ' + sel + ' удалено' };
}

/** Сводка кода для контекста: структура (части, блоки, правила) вместо полного исходника. */
export function codeBrief(code: { html: string; css: string; js: string; parts?: { id: string; name: string; html: string; css: string; js: string }[] }): string {
  const lines = (s: string) => (s ? s.split('\n').length : 0);
  if (Array.isArray(code.parts) && code.parts.length) {
    const list = code.parts.map((p) => {
      const sizes = [
        p.html ? 'html ' + lines(p.html) + ' стр.' : '',
        p.css ? 'css ' + lines(p.css) + ' стр.' : '',
        p.js ? 'js ' + lines(p.js) + ' стр.' : ''
      ]
        .filter(Boolean)
        .join(', ');
      const sel = htmlOutline(p.html, 3).map((b) => b.selector).join(', ');
      return '  ' + p.id + ' «' + p.name + '»' + (sel ? ' — ' + sel : '') + ' · ' + (sizes || 'пусто');
    });
    return (
      'Части страницы (' + code.parts.length + ', по порядку; страница собирается из них):\n' +
      list.join('\n') +
      '\nИсходник целиком не дублируется: часть целиком — part get id=… или code read part=…; структура части — html outline part=…; точечно — html/css с part=…; новая секция — part add.'
    );
  }
  const parts: string[] = [];
  if (code.html) {
    parts.push(
      'HTML (' + code.html.length + ' симв., ' + lines(code.html) + ' строк)\n' + htmlOutlineText(code.html, 24)
    );
  } else {
    parts.push('HTML: (пусто)');
  }
  if (code.css) parts.push('CSS (' + code.css.length + ' симв., ' + lines(code.css) + ' строк) · ' + cssOutline(code.css, 40));
  else parts.push('CSS: (пусто)');
  if (code.js) {
    const js = code.js.replace(/\s+/g, ' ').trim();
    parts.push('JS (' + code.js.length + ' симв., ' + lines(code.js) + ' строк): ' + (js.length > 140 ? js.slice(0, 140) + '…' : js));
  } else {
    parts.push('JS: (пусто)');
  }
  return (
    parts.join('\n') +
    '\nИсходник целиком в контексте не дублируется: точечно — html/css (text, set, insert, remove, move), кусок — code read offset=…, JS и массовые замены — code patch.'
  );
}
