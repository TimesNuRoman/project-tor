/**
 * Генераторы контентных плагинов: герой, карточки, пост-цитата, живописная подложка.
 *
 * Шаг плагина: { "op": "generate", "kind": "hero" | "cards" | "post" | "ground", ...настройки }.
 * Чистые функции над документом — их можно красить в пресеты и подставлять через {{параметр}}.
 */
import type { Document, SceneNode } from './types';
import type { GenerateStep } from './generator';
import { addNode, newId } from './ops';
import { nodeBounds } from './geometry';
import { parseHex } from './photo';
import { textureNode } from './paint';
import { textBlockHeight, textLineWidth, wrapLines } from './layout-text';

export interface LayoutRun {
  doc: Document;
  log: string[];
}

/** Виды генераторов, которые обслуживает этот модуль. */
export const LAYOUT_KINDS = ['hero', 'cards', 'post', 'ground'] as const;

/** Отступ блока от нижнего края существующего содержимого доски. */
export const LAYOUT_GAP = 120;

const FONT = 'Manrope, system-ui, sans-serif';

type Align = 'left' | 'center';

// ---------- чтение полей шага ----------

function toNum(v: unknown, fallback: number): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return fallback;
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function toStr(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v.replace(/\r\n?/g, '\n').trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function toEnum<T extends string>(
  v: unknown,
  allowed: readonly T[],
  fallback: T,
  log?: string[]
): T {
  if (typeof v === 'string') {
    const s = v.trim();
    if ((allowed as readonly string[]).includes(s)) return s as T;
    if (s && log) log.push('неизвестное значение «' + s.slice(0, 24) + '» — взято «' + fallback + '»');
  }
  return fallback;
}

function isValidColor(v: string): boolean {
  const s = v.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) {
    const [r, g, b] = parseHex(s);
    return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b);
  }
  const m = s.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i);
  if (!m) return false;
  const parts = [m[1], m[2], m[3], m[4] ?? '1'].map((x) => Number.parseFloat(x));
  return parts.every((n) => Number.isFinite(n));
}

function toColor(v: unknown, fallback: string, log: string[]): string {
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return fallback;
    if (isValidColor(s)) return s;
    log.push('неизвестный цвет «' + s.slice(0, 32) + '» — взят цвет по умолчанию');
    return fallback;
  }
  if (v !== undefined && v !== null) log.push('неизвестный цвет — взят цвет по умолчанию');
  return fallback;
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Обрезает текст до max символов и добавляет «…». */
function cut(s: string, max: number, log?: string[], label?: string): string {
  const chars = [...s];
  if (chars.length <= max) return s;
  if (log) log.push((label ?? 'текст') + ' длиннее ' + max + ' — обрезан');
  return chars.slice(0, max).join('') + '…';
}

function splitSemicolon(v: unknown): string[] {
  return toStr(v)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

// ---------- размещение и узлы ----------

/** Место под существующим содержимым доски: левый край и 120 px ниже нижнего. */
function autoPlace(doc: Document): { x: number; y: number } {
  const visible = (Array.isArray(doc?.nodes) ? doc.nodes : []).filter((n) => n && n.visible !== false);
  if (!visible.length) return { x: 0, y: 0 };
  let minX = Infinity;
  let maxBottom = -Infinity;
  for (const n of visible) {
    const b = nodeBounds(n);
    minX = Math.min(minX, b.x);
    maxBottom = Math.max(maxBottom, b.y + b.h);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxBottom)) return { x: 0, y: 0 };
  return { x: minX, y: Math.round(maxBottom + LAYOUT_GAP) };
}

/** Куда встанет блок: явные step.x/step.y, иначе под существующим содержимым доски. */
export function placeBlock(doc: Document, step: GenerateStep): { x: number; y: number } {
  const sx = step?.x;
  const sy = step?.y;
  const hasX = typeof sx === 'number' && Number.isFinite(sx);
  const hasY = typeof sy === 'number' && Number.isFinite(sy);
  if (hasX && hasY) return { x: sx as number, y: sy as number };
  const auto = autoPlace(doc);
  return { x: hasX ? (sx as number) : auto.x, y: hasY ? (sy as number) : auto.y };
}

interface TextOpts {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fontSize: number;
  fontWeight: number;
  fill: string;
  align?: Align;
  lineHeight?: number;
}

function makeText(p: TextOpts): SceneNode {
  return {
    id: newId('fr'),
    type: 'text',
    name: p.name,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: p.fill,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text: p.text,
    fontSize: p.fontSize,
    fontWeight: p.fontWeight,
    fontFamily: FONT,
    align: p.align ?? 'left',
    lineHeight: p.lineHeight ?? 1.25
  } as unknown as SceneNode;
}

interface ShapeOpts {
  type: 'rect' | 'ellipse';
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  radius?: number;
  opacity?: number;
  filters?: string;
  shadow?: string;
}

function makeShape(p: ShapeOpts): SceneNode {
  return {
    id: newId('fr'),
    type: p.type,
    name: p.name,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    rotation: 0,
    opacity: p.opacity ?? 1,
    visible: true,
    locked: false,
    fill: p.fill,
    stroke: null,
    strokeWidth: 1,
    radius: p.radius ?? 0,
    ...(p.filters ? { filters: p.filters } : {}),
    ...(p.shadow ? { shadow: p.shadow } : {})
  } as unknown as SceneNode;
}

function makeFrame(p: {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}): SceneNode {
  return {
    id: newId('fr'),
    type: 'frame',
    name: p.name,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: p.fill,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    children: []
  } as unknown as SceneNode;
}

/** Добавляет фрейм в конец doc.nodes, затем детей в его children (координаты уже абсолютные). */
function commit(baseDoc: Document, frame: SceneNode, children: SceneNode[]): Document {
  const base: Document = Array.isArray(baseDoc?.nodes) ? baseDoc : { ...baseDoc, nodes: [] };
  let next = addNode(base, frame);
  for (const child of children) next = addNode(next, child, frame.id);
  return next;
}

/** Сдвигает локальные узлы блока в абсолютные координаты документа. */
function shiftNodes(nodes: SceneNode[], dx: number, dy: number): SceneNode[] {
  for (const n of nodes) {
    n.x += dx;
    n.y += dy;
  }
  return nodes;
}

// ---------- герой ----------

interface HeroFlow {
  nodes: SceneNode[];
  bottom: number;
  titleLines: number;
  subtitleLines: number;
}

/** Раскладка героя в локальных координатах фрейма. */
function heroFlow(o: {
  title: string;
  subtitle: string;
  cta: string;
  align: Align;
  accent: string;
  size: number;
  H: number;
}): HeroFlow {
  const W = 1440;
  const PAD = 96;
  const nodes: SceneNode[] = [];
  let cursor = Math.round(o.H / 3);
  let bottom = cursor;
  let titleLines = 0;
  let subtitleLines = 0;

  if (o.title) {
    const w = o.align === 'center' ? W - 2 * PAD : 760;
    const lines = wrapLines(o.title, w, o.size, 800);
    titleLines = Math.max(1, lines.length);
    const h = textBlockHeight(o.title, w, o.size, 800, 1.25);
    nodes.push(
      makeText({
        name: 'Заголовок',
        x: PAD,
        y: cursor,
        w,
        h,
        text: o.title,
        fontSize: o.size,
        fontWeight: 800,
        fill: '#FFFFFF',
        align: o.align,
        lineHeight: 1.25
      })
    );
    bottom = Math.max(bottom, cursor + h);
    cursor += 96 + (titleLines - 1) * o.size * 1.25;
  }

  if (o.subtitle) {
    const w = o.align === 'center' ? W - 2 * PAD : 620;
    const lines = wrapLines(o.subtitle, w, 20, 400);
    subtitleLines = Math.max(1, lines.length);
    const h = textBlockHeight(o.subtitle, w, 20, 400, 1.25);
    nodes.push(
      makeText({
        name: 'Подзаголовок',
        x: PAD,
        y: cursor,
        w,
        h,
        text: o.subtitle,
        fontSize: 20,
        fontWeight: 400,
        fill: '#A5A5AC',
        align: o.align,
        lineHeight: 1.25
      })
    );
    bottom = Math.max(bottom, cursor + h);
    cursor += 64 + (subtitleLines - 1) * 25;
  }

  if (o.cta) {
    const textW = textLineWidth(o.cta, 18, 700);
    const btnW = Math.min(W - 2 * PAD, Math.max(208, Math.ceil(textW) + 88));
    const btnX = o.align === 'center' ? Math.round((W - btnW) / 2) : PAD;
    const btnY = cursor;
    nodes.push(
      makeShape({
        type: 'rect',
        name: 'Кнопка',
        x: btnX,
        y: btnY,
        w: btnW,
        h: 56,
        fill: o.accent,
        radius: 28
      })
    );
    const labelW = o.align === 'center' ? btnW : btnW - 88;
    const labelX = o.align === 'center' ? btnX : btnX + 56;
    const labelH = textBlockHeight(o.cta, labelW, 18, 700, 1.25);
    nodes.push(
      makeText({
        name: 'Кнопка · текст',
        x: labelX,
        y: btnY + 18,
        w: labelW,
        h: labelH,
        text: o.cta,
        fontSize: 18,
        fontWeight: 700,
        fill: '#0B0B0B',
        align: o.align,
        lineHeight: 1.25
      })
    );
    bottom = Math.max(bottom, btnY + 56);
  }

  return { nodes, bottom, titleLines, subtitleLines };
}

/** Режет текст по словам (потом по символам), пока fits не станет истинным. */
function fitWords(text: string, fits: (t: string) => boolean): string {
  if (fits(text)) return text;
  if (!fits('…')) return '';
  const words = text.split(/\s+/).filter(Boolean);
  for (let n = words.length - 1; n > 0; n--) {
    const candidate = words.slice(0, n).join(' ') + '…';
    if (fits(candidate)) return candidate;
  }
  const chars = [...text];
  let m = chars.length - 1;
  while (m > 1) {
    const candidate = chars.slice(0, m).join('') + '…';
    if (fits(candidate)) return candidate;
    m = Math.floor(m * 0.8);
  }
  return '…';
}

function buildHero(doc: Document, step: GenerateStep): LayoutRun {
  const log: string[] = [];
  const W = 1440;
  const rawH = toNum(step.height, 900);
  const H = clampNum(rawH, 480, 1600);
  if (H !== rawH) log.push('высота экрана ограничена: ' + H + ' px');

  let title = cut(toStr(step.title), 140, log, 'заголовок');
  const subtitle = cut(toStr(step.subtitle), 240, log, 'подзаголовок');
  const cta = cut(toStr(step.cta), 28, log, 'текст кнопки');
  const align = toEnum(step.align, ['left', 'center'] as const, 'left', log);
  const accent = toColor(step.accent, '#EDE82B', log);
  const bg = toColor(step.bg, '#0B0B0B', log);

  const baseSize = title ? (title.length <= 60 ? 64 : title.length <= 100 ? 56 : 48) : 64;
  let size = baseSize;
  let titleDropped = false;
  let flow = heroFlow({ title, subtitle, cta, align, accent, size, H });

  if (title) {
    while (flow.bottom > H - 48 && size > 32) {
      size = Math.max(32, size - 8);
      flow = heroFlow({ title, subtitle, cta, align, accent, size, H });
    }
    if (size !== baseSize) log.push('заголовок уменьшен до ' + size + ' px');
    if (flow.bottom > H - 48) {
      const fits = (t: string) => heroFlow({ title: t, subtitle, cta, align, accent, size, H }).bottom <= H - 48;
      const fitted = fitWords(title, fits);
      if (fitted !== title) {
        title = fitted;
        titleDropped = !fitted;
        flow = heroFlow({ title, subtitle, cta, align, accent, size, H });
        log.push(fitted ? 'заголовок обрезан по строкам' : 'заголовок не помещается — пропущен');
      }
    }
  }

  if (!title && !subtitle && !cta) {
    if (!titleDropped) log.push('все тексты пусты');
  } else {
    if (!title && !titleDropped) log.push('заголовок пуст — пропущен');
    if (!subtitle) log.push('подзаголовок пуст — пропущен');
    if (!cta) log.push('кнопка пуста — пропущена');
  }

  const pos = placeBlock(doc, step);
  const frame = makeFrame({ name: 'Герой', x: pos.x, y: pos.y, w: W, h: H, fill: bg });
  const children = shiftNodes(flow.nodes, pos.x, pos.y);
  const next = commit(doc, frame, children);
  log.unshift(
    'Герой: ' + W + '×' + H + ', ' + (align === 'center' ? 'по центру' : 'по левому краю') + ', y=' + Math.round(pos.y)
  );
  return { doc: next, log };
}

// ---------- ряд карточек ----------

function buildCards(doc: Document, step: GenerateStep): LayoutRun {
  const log: string[] = [];
  const W = 1440;
  const PAD = 96;
  const GAP = 24;
  const innerW = W - 2 * PAD;

  const count = clampNum(Math.round(toNum(step.count, 3)), 2, 5);
  const theme = toEnum(step.theme, ['light', 'dark'] as const, 'light', log);
  const accent = toColor(step.accent, '#EDE82B', log);
  const elevated = step.elevated === true || step.elevated === 'true';
  const heading = cut(toStr(step.heading), 80, log, 'заголовок секции');

  const palette =
    theme === 'dark'
      ? { frame: '#0B0B0B', card: '#16181D', title: '#FFFFFF', body: '#A5A5AC' }
      : { frame: '#FFFFFF', card: '#F6F6F7', title: '#0B0B0B', body: '#6B7280' };

  const titleParts = splitSemicolon(step.titles);
  if (titleParts.length > count) log.push('лишние заголовки отброшены');
  const titles: string[] = [];
  let titleCut = false;
  let placeholders = 0;
  for (let i = 0; i < count; i++) {
    const raw = titleParts[i];
    if (raw) {
      const chars = [...raw];
      if (chars.length > 48) {
        titles.push(chars.slice(0, 48).join(''));
        titleCut = true;
      } else {
        titles.push(raw);
      }
    } else {
      titles.push('Заголовок ' + (i + 1));
      placeholders++;
    }
  }
  if (placeholders > 0) log.push('заголовков не хватило — добавлены заглушки');
  if (titleCut) log.push('названия карточек обрезаны до 48');

  const bodyParts = splitSemicolon(step.body);
  const bodies: string[] = [];
  let bodyCut = false;
  for (let i = 0; i < count; i++) {
    const raw = bodyParts[i] ?? bodyParts[0] ?? '';
    const chars = [...raw];
    if (chars.length > 120) {
      bodies.push(chars.slice(0, 120).join(''));
      bodyCut = true;
    } else {
      bodies.push(raw);
    }
  }
  if (bodyCut) log.push('тексты карточек обрезаны до 120');

  const cardW = Math.floor((innerW - (count - 1) * GAP) / count);
  const cardInnerW = cardW - 48;

  const headingNodes: SceneNode[] = [];
  let cardsTop = 72;
  if (heading) {
    const headingH = textBlockHeight(heading, innerW, 40, 800, 1.2);
    headingNodes.push(
      makeText({
        name: 'Заголовок секции',
        x: PAD,
        y: 72,
        w: innerW,
        h: headingH,
        text: heading,
        fontSize: 40,
        fontWeight: 800,
        fill: palette.title,
        align: 'left',
        lineHeight: 1.2
      })
    );
    cardsTop = 72 + headingH + 40;
  } else {
    log.push('заголовок секции пуст — пропущен');
  }

  const content = titles.map((t, i) => {
    const titleH = textBlockHeight(t, cardInnerW, 20, 700, 1.25);
    const body = bodies[i];
    const bodyH = body ? textBlockHeight(body, cardInnerW, 15, 400, 1.3) : 0;
    const need = 48 + titleH + (body ? 12 + bodyH : 0) + 24;
    return { titleH, body, bodyH, need };
  });
  let maxNeed = 0;
  for (const c of content) maxNeed = Math.max(maxNeed, c.need);
  const cardH = Math.max(388, maxNeed);
  const frameH = cardsTop + cardH + 72;

  let shadow: string | undefined;
  if (elevated) {
    if (theme === 'dark') log.push('тень в тёмной теме не применяется');
    else shadow = '0px 8px 24px rgba(16,24,40,0.08)';
  }

  const pos = placeBlock(doc, step);
  const children: SceneNode[] = [];
  for (const n of headingNodes) {
    n.x += pos.x;
    n.y += pos.y;
    children.push(n);
  }
  for (let i = 0; i < count; i++) {
    const cx = pos.x + PAD + i * (cardW + GAP);
    const cy = pos.y + cardsTop;
    children.push(
      makeShape({
        type: 'rect',
        name: 'Карточка ' + (i + 1),
        x: cx,
        y: cy,
        w: cardW,
        h: cardH,
        fill: palette.card,
        radius: 16,
        shadow
      })
    );
    children.push(
      makeShape({
        type: 'rect',
        name: 'Акцент ' + (i + 1),
        x: cx + 24,
        y: cy + 28,
        w: 40,
        h: 4,
        fill: accent,
        radius: 2
      })
    );
    children.push(
      makeText({
        name: 'Заголовок ' + (i + 1),
        x: cx + 24,
        y: cy + 48,
        w: cardInnerW,
        h: content[i].titleH,
        text: titles[i],
        fontSize: 20,
        fontWeight: 700,
        fill: palette.title,
        align: 'left',
        lineHeight: 1.25
      })
    );
    if (content[i].body) {
      children.push(
        makeText({
          name: 'Текст ' + (i + 1),
          x: cx + 24,
          y: cy + 48 + content[i].titleH + 12,
          w: cardInnerW,
          h: content[i].bodyH,
          text: content[i].body,
          fontSize: 15,
          fontWeight: 400,
          fill: palette.body,
          align: 'left',
          lineHeight: 1.3
        })
      );
    }
  }
  const frame = makeFrame({ name: 'Секция', x: pos.x, y: pos.y, w: W, h: frameH, fill: palette.frame });
  const next = commit(doc, frame, children);
  log.unshift(
    'Карточки: ' +
      count +
      ', ' +
      (theme === 'dark' ? 'тёмная' : 'светлая') +
      ' тема, ' +
      W +
      '×' +
      frameH +
      ', y=' +
      Math.round(pos.y)
  );
  return { doc: next, log };
}

// ---------- пост-цитата ----------

function buildPost(doc: Document, step: GenerateStep): LayoutRun {
  const log: string[] = [];
  const S = 1080;
  const PAD = 96;
  const textW = S - 2 * PAD;
  const quote = cut(toStr(step.quote), 400, log, 'цитата');
  const author = cut(toStr(step.author), 200, log, 'автор');
  let size = clampNum(Math.round(toNum(step.size, 52)), 24, 72);
  const align = toEnum(step.align, ['left', 'center'] as const, 'left', log);
  const theme = toEnum(step.theme, ['paper', 'dark'] as const, 'paper', log);
  const mark = step.mark === true || step.mark === 'true';
  const accent = toColor(step.accent, '#C86B33', mark ? log : []);

  const palette =
    theme === 'dark'
      ? { frame: '#0B0B0B', quote: '#FFFFFF', author: '#A5A5AC' }
      : { frame: '#F6F1E9', quote: '#14161A', author: '#6B7280' };

  const pos = placeBlock(doc, step);
  const fx = pos.x;
  const fy = pos.y;
  const children: SceneNode[] = [];

  if (mark) {
    children.push(
      makeText({
        name: 'Кавычка',
        x: fx + PAD,
        y: fy + 284,
        w: align === 'center' ? textW : 160,
        h: 120,
        text: '“',
        fontSize: 120,
        fontWeight: 800,
        fill: accent,
        align,
        lineHeight: 1.0
      })
    );
  }

  let quoteLines = 0;
  if (quote) {
    const nodeText = /^[«“"]/.test(quote) ? quote : '«' + quote + '»';
    const maxH = (author ? 900 : S - PAD) - 56 - 380;
    const startSize = size;
    let quoteText = nodeText;
    let h = textBlockHeight(quoteText, textW, size, 700, 1.25);
    while (h > maxH && size > 24) {
      size -= 2;
      h = textBlockHeight(quoteText, textW, size, 700, 1.25);
    }
    if (size !== startSize) log.push('кегль уменьшен до ' + size + ' px');
    if (h > maxH) {
      const lines = wrapLines(quoteText, textW, 24, 700);
      const maxLines = Math.max(1, Math.floor(maxH / (24 * 1.25)));
      quoteText = lines.slice(0, maxLines).join(' ') + '…';
      h = textBlockHeight(quoteText, textW, 24, 700, 1.25);
      log.push('цитата обрезана');
    }
    quoteLines = Math.max(1, wrapLines(quoteText, textW, size, 700).length);
    children.push(
      makeText({
        name: 'Цитата',
        x: fx + PAD,
        y: fy + 380,
        w: textW,
        h,
        text: quoteText,
        fontSize: size,
        fontWeight: 700,
        fill: palette.quote,
        align,
        lineHeight: 1.25
      })
    );
  } else {
    log.push('цитата пуста — пропущена');
  }

  if (author) {
    const authorText = '— ' + author;
    const authorW = align === 'center' ? textW : textLineWidth(authorText, 18, 400) <= 400 ? 400 : textW;
    const authorH = textBlockHeight(authorText, authorW, 18, 400, 1.25);
    children.push(
      makeText({
        name: 'Автор',
        x: fx + PAD,
        y: fy + 900,
        w: authorW,
        h: authorH,
        text: authorText,
        fontSize: 18,
        fontWeight: 400,
        fill: palette.author,
        align,
        lineHeight: 1.25
      })
    );
  } else {
    log.push('подпись пуста — пропущена');
  }

  const frame = makeFrame({ name: 'Пост', x: fx, y: fy, w: S, h: S, fill: palette.frame });
  const next = commit(doc, frame, children);
  const summary = quote
    ? 'Пост: ' + S + '×' + S + ', ' + quoteLines + ' ' + plural(quoteLines, 'строка', 'строки', 'строк') + ', y=' + Math.round(fy)
    : 'Пост: ' + S + '×' + S + ', y=' + Math.round(fy);
  log.unshift(summary);
  return { doc: next, log };
}

// ---------- живописная подложка ----------

function parseSize(v: unknown, log: string[]): { w: number; h: number } {
  const s = toStr(v).toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, '');
  if (!s) return { w: 1440, h: 900 };
  if (s === '1440x900') return { w: 1440, h: 900 };
  if (s === '1080x1080') return { w: 1080, h: 1080 };
  if (s === '900x1200') return { w: 900, h: 1200 };
  log.push('формат не распознан — взят 1440×900');
  return { w: 1440, h: 900 };
}

interface SpotFrac {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

function spotRect(
  f: SpotFrac,
  W: number,
  H: number,
  right: boolean,
  bottom: boolean
): { x: number; y: number; w: number; h: number } {
  const x = (W * f.nx) / 1000;
  const y = (H * f.ny) / 1000;
  const w = (W * f.nw) / 1000;
  const h = (H * f.nh) / 1000;
  return {
    x: right ? Math.max(0, W - x - w) : x,
    y: bottom ? Math.max(0, H - y - h) : y,
    w,
    h
  };
}

function buildGround(doc: Document, step: GenerateStep): LayoutRun {
  const log: string[] = [];
  const dir = toEnum(step.light_dir, ['tl', 'tr', 'bl', 'br'] as const, 'tl', log);
  const light = toColor(step.light_color, '#F2E4D2', log);
  const shadow = toColor(step.shadow_color, '#C9B49A', log);
  const contrast = clampNum(toNum(step.contrast, 60), 0, 100);
  const blur = clampNum(toNum(step.blur, 60), 20, 120);
  const { w: W, h: H } = parseSize(step.size, log);
  const texture = toEnum(step.texture, ['none', 'canvas', 'impasto'] as const, 'none', log);

  const angle = dir === 'tl' ? 135 : dir === 'tr' ? 225 : dir === 'bl' ? 45 : 315;
  const right = dir === 'tr' || dir === 'br';
  const bottom = dir === 'bl' || dir === 'br';
  const blurFilter = 'blur(' + blur + 'px)';
  const pos = placeBlock(doc, step);
  const fx = pos.x;
  const fy = pos.y;
  const children: SceneNode[] = [];

  const box = (f: SpotFrac) => {
    const r = spotRect(f, W, H, right, bottom);
    return { x: fx + r.x, y: fy + r.y, w: r.w, h: r.h };
  };

  const lightBox = box({ nx: 0, ny: 0, nw: 550, nh: 600 });
  children.push(
    makeShape({
      type: 'ellipse',
      name: 'Свет',
      ...lightBox,
      fill: light,
      opacity: 0.5,
      filters: blurFilter
    })
  );

  let spots = 1;
  if (contrast > 0) {
    const midBox = box({ nx: 275, ny: 275, nw: 450, nh: 450 });
    children.push(
      makeShape({
        type: 'ellipse',
        name: 'Средний план',
        ...midBox,
        fill: shadow,
        opacity: Math.max(0.02, (contrast * 4) / 1000),
        filters: blurFilter
      })
    );
    const cornerBox = box({ nx: 625, ny: 578, nw: 375, nh: 422 });
    children.push(
      makeShape({
        type: 'ellipse',
        name: 'Тень угла',
        ...cornerBox,
        fill: shadow,
        opacity: Math.max(0.02, (contrast * 9) / 1000),
        filters: blurFilter
      })
    );
    spots = 3;
  } else {
    log.push('сила тени 0 — тень пропущена');
  }

  if (texture !== 'none') {
    const tex = textureNode(texture, { x: fx, y: fy, w: W, h: H }, 0.35, shadow, 1);
    tex.opacity = 0.35;
    tex.visible = true;
    tex.locked = false;
    children.push(tex);
    log.push('текстура: ' + (texture === 'canvas' ? 'холст' : 'патина'));
  }

  const frame = makeFrame({
    name: 'Грунт',
    x: fx,
    y: fy,
    w: W,
    h: H,
    fill: 'linear-gradient(' + angle + 'deg, ' + light + ', ' + shadow + ')'
  });
  const next = commit(doc, frame, children);
  const dirLabel =
    dir === 'tl' ? 'слева сверху' : dir === 'tr' ? 'справа сверху' : dir === 'bl' ? 'слева снизу' : 'справа снизу';
  log.unshift(
    'Грунт: ' + W + '×' + H + ', свет ' + dirLabel + ', пятен: ' + spots + ', y=' + Math.round(fy)
  );
  return { doc: next, log };
}

// ---------- диспетчер ----------

/**
 * Выполняет шаг-генератор контентного плагина.
 * Неизвестный вид — документ без изменений и строка в log.
 * selection/step.ids для этих видов игнорируются: блок самодостаточен.
 */
export function applyLayoutStep(doc: Document, step: GenerateStep, _selection?: string[]): LayoutRun {
  void _selection;
  const s = (step && typeof step === 'object' ? step : {}) as GenerateStep;
  const kind = typeof s.kind === 'string' ? s.kind : String(s.kind ?? '');
  switch (kind) {
    case 'hero':
      return buildHero(doc, s);
    case 'cards':
      return buildCards(doc, s);
    case 'post':
      return buildPost(doc, s);
    case 'ground':
      return buildGround(doc, s);
    default:
      return { doc, log: ['неизвестный вид генератора: ' + kind] };
  }
}
