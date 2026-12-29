/**
 * Умная оценка дизайна: 0–10 по нашим же критериям.
 *
 * Считает не «красиво», а проверяемые вещи: есть ли содержание, выстроена ли
 * типографика, читаем ли текст, держится ли сетка и ритм отступов, нет ли мусора.
 */
import type { Document, SceneNode } from './types';

export interface ScorePart {
  name: string;
  score: number;
  max: number;
  note: string;
}

export interface DesignScore {
  score: number;
  max: number;
  parts: ScorePart[];
  issues: string[];
}

function hex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return '#' + h.toLowerCase();
}

function rgb(color: string): [number, number, number] {
  const h = hex(color) ?? '#ffffff';
  return [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16)
  ];
}

/** Относительная яркость по WCAG. */
function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Контраст двух цветов: 1 — неразличимы, 21 — максимум. */
export function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

interface FlatNode {
  node: SceneNode;
  depth: number;
  parentFill: string | null;
}

function flatten(nodes: SceneNode[] | undefined, parentFill: string | null, depth = 0, out: FlatNode[] = []): FlatNode[] {
  for (const n of nodes ?? []) {
    if (!n) continue;
    const fill = typeof n.fill === 'string' && hex(n.fill) ? n.fill : null;
    out.push({ node: n, depth, parentFill });
    const kids = (n as SceneNode & { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) flatten(kids, fill ?? parentFill, depth + 1, out);
  }
  return out;
}

function isText(n: SceneNode): boolean {
  return n.type === 'text';
}

function fontSize(n: SceneNode): number {
  const v = (n as SceneNode & { fontSize?: unknown }).fontSize;
  return typeof v === 'number' && isFinite(v) ? v : 16;
}

/**
 * Оценка макета: 0–10. Баллы за содержание, типографику, контраст, сетку, ритм
 * и чистоту; штрафы за пустые фреймы, мелкий текст и выходы за лист.
 */
export function designScore(doc: Document | null | undefined): DesignScore {
  const parts: ScorePart[] = [];
  const issues: string[] = [];
  if (!doc) {
    return { score: 0, max: 10, parts: [{ name: 'Макет', score: 0, max: 10, note: 'нет документа' }], issues: ['документ не найден'] };
  }
  const flat = flatten(doc.nodes, null);
  const total = flat.length;
  const texts = flat.filter((f) => isText(f.node));
  const sizes = texts.map((f) => fontSize(f.node));
  const uniqueSizes = [...new Set(sizes.map((s) => Math.round(s / 4) * 4))].sort((a, b) => a - b);
  if (!total) issues.push('макет пуст: нет ни объектов, ни текста');
  const sheets = doc.sheets ?? [];
  const sheetBg = doc.background || '#FFFFFF';

  // 1. Содержание
  let content = 0;
  const contentNote: string[] = [];
  if (total > 0) {
    content += 1;
    contentNote.push('есть объекты: ' + total);
  }
  if (texts.length >= 2) {
    content += 1;
    contentNote.push('текстов: ' + texts.length);
  } else if (texts.length === 1) {
    contentNote.push('текст всего один');
  }
  if (sizes.some((s) => s >= 32)) {
    content += 1;
    contentNote.push('есть крупный заголовок');
  }
  parts.push({ name: 'Содержание', score: Math.min(content, 3), max: 3, note: contentNote.join('; ') || 'пусто' });

  // 2. Типографика
  let typo = 0;
  const typoNote: string[] = [];
  if (uniqueSizes.length >= 2) {
    typo += 1;
    typoNote.push('уровней: ' + uniqueSizes.length + ' (' + uniqueSizes.join('/') + ')');
  } else if (sizes.length) {
    typoNote.push('один размер шрифта — нет иерархии');
  }
  const tiny = sizes.filter((s) => s > 0 && s < 11).length;
  if (tiny) {
    issues.push('мелкий текст: ' + tiny + ' блок(ов) меньше 11 px');
  } else if (sizes.length && sizes.every((s) => s >= 12 && s <= 96)) {
    typo += 1;
    typoNote.push('кегли в норме');
  }
  parts.push({ name: 'Типографика', score: typo, max: 2, note: typoNote.join('; ') || 'текста нет' });

  // 3. Контраст
  let contrast = 0;
  let readable = 0;
  for (const t of texts) {
    const fg = typeof t.node.fill === 'string' ? t.node.fill : '#111111';
    const bg = t.parentFill ?? sheetBg;
    const c = contrastRatio(fg, bg);
    if (c >= 4.5) readable += 1;
    else if (c < 2) issues.push('текст сливается с фоном (контраст ' + c.toFixed(2) + ')');
  }
  if (texts.length) {
    const ratio = readable / texts.length;
    contrast = ratio >= 0.9 ? 2 : ratio >= 0.6 ? 1 : 0;
  }
  parts.push({
    name: 'Контраст',
    score: contrast,
    max: 2,
    note: texts.length ? 'читаемых: ' + readable + ' из ' + texts.length : 'текста нет'
  });

  // 4. Сетка и структура
  let grid = 0;
  const gridNote: string[] = [];
  const edges: number[] = [];
  for (const f of flat) {
    const n = f.node;
    if (typeof n.x === 'number') edges.push(Math.round(n.x));
    if (typeof n.y === 'number') edges.push(Math.round(n.y));
    if (typeof n.w === 'number') edges.push(Math.round(n.x + n.w));
    if (typeof n.h === 'number') edges.push(Math.round(n.y + n.h));
  }
  const aligned = edges.filter((v) => v % 8 === 0).length;
  const gridRatio = edges.length ? aligned / edges.length : 0;
  if (gridRatio >= 0.7) {
    grid += 1;
    gridNote.push('края по модулю 8: ' + Math.round(gridRatio * 100) + '%');
  } else if (edges.length) {
    gridNote.push('края по модулю 8: ' + Math.round(gridRatio * 100) + '%');
  }
  const frames = flat.filter((f) => f.node.type === 'frame' || f.node.type === 'group').length;
  if (frames > 0) {
    grid += 1;
    gridNote.push('блоков-контейнеров: ' + frames);
  }
  parts.push({ name: 'Сетка и структура', score: grid, max: 2, note: gridNote.join('; ') || 'одноразмерная раскладка' });

  // 5. Ритм отступов
  const gaps: number[] = [];
  const byParent = new Map<string, SceneNode[]>();
  for (const f of flat) {
    const key = f.parentFill ? 'g' + String(f.depth) : 'root';
    const arr = byParent.get(key) ?? [];
    arr.push(f.node);
    byParent.set(key, arr);
  }
  for (const arr of byParent.values()) {
    for (let i = 1; i < arr.length; i++) {
      const gap = Math.round(arr[i].x - (arr[i - 1].x + arr[i - 1].w));
      if (gap > 0) gaps.push(gap);
    }
  }
  const rhythm = gaps.length ? gaps.filter((g) => g % 8 === 0).length / gaps.length : 0;
  parts.push({
    name: 'Ритм отступов',
    score: rhythm >= 0.6 ? 1 : 0,
    max: 1,
    note: gaps.length ? 'промежутков по модулю 8: ' + Math.round(rhythm * 100) + '%' : 'нет соседних блоков'
  });

  // 6. Чистота
  let clean = total > 0 ? 1 : 0;
  const emptyFrames = flat.filter((f) => {
    const kids = (f.node as SceneNode & { children?: SceneNode[] }).children;
    return f.node.type === 'frame' && Array.isArray(kids) && kids.length === 0;
  }).length;
  if (emptyFrames) {
    clean = 0;
    issues.push('пустых фреймов: ' + emptyFrames);
  }
  const sheetW = doc.size?.w ?? 1200;
  const sheetH = doc.size?.h ?? 800;
  const overflow = flat.filter((f) => {
    const n = f.node;
    return (
      (typeof n.x === 'number' && typeof n.w === 'number' && n.x + n.w > sheetW + 2) ||
      (typeof n.y === 'number' && typeof n.h === 'number' && n.y + n.h > sheetH + 2)
    );
  }).length;
  if (overflow) {
    clean = 0;
    issues.push('выходов за холст: ' + overflow);
  }
  if (sheets.length > 1) {
    gridNote.push('листов: ' + sheets.length);
  }
  parts.push({
    name: 'Чистота',
    score: clean,
    max: 1,
    note: emptyFrames || overflow ? 'есть мусор — см. замечания' : 'пустых фреймов и выходов за холст нет'
  });

  const score = Math.max(0, Math.min(10, parts.reduce((sum, p) => sum + p.score, 0)));
  return { score, max: 10, parts, issues: [...new Set(issues)] };
}

/** Короткая строка оценки для списка и ответа агента. */
export function scoreBrief(score: DesignScore): string {
  return score.score + '/' + score.max + ' — ' + score.parts.map((p) => p.name + ' ' + p.score + '/' + p.max).join(', ');
}
