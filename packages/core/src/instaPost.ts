/**
 * Плагин «Пост из Instagram → скилл».
 *
 * Визуальный разбор поста: по сетке цветов ищет фон, акцент, текст и его
 * блоки, определяет композицию и формат листа, а затем собирает скилл —
 * готовый набор операций для похожих постов, с той же палитрой и сеткой.
 * Здесь только чистые данные: без канваса и сети.
 */
import type { BatchOp } from './batch';
import type { Skill } from './skills';

export interface InstaCell {
  color: string;
  /** Яркость 0..1. */
  value: number;
  edge: number;
}

/** Сетка цветов поста (её даёт приложение по пикселям картинки). */
export interface InstaGrid {
  width: number;
  height: number;
  cols: number;
  rows: number;
  grid: InstaCell[][];
  palette: { color: string; count: number; value: number }[];
}

/** Блок текста: нормализованные координаты 0..1 от листа. */
export interface InstaBlock {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type InstaLayout = 'центр' | 'сверху' | 'снизу' | 'слева' | 'разделён';

/** Разбор поста. */
export interface InstaAnalysis {
  width: number;
  height: number;
  /** Лист скилла под формат поста: 1080×1080, 1080×1350, 1080×1920 или 1080×566. */
  canvas: { w: number; h: number };
  background: string;
  accent: string;
  textColor: string;
  layout: InstaLayout;
  blocks: InstaBlock[];
  palette: string[];
  /** Контраст текста к фону 0..1. */
  contrast: number;
}

export interface InstaSkillOptions {
  title?: string;
  when?: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = String(hex || '#FFFFFF').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const p = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return '#' + p(r) + p(g) + p(b);
}

/** Яркость цвета 0..1. */
export function instaLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Насыщенность цвета 0..1: серый/белый/чёрный — почти 0, цвет — выше. */
export function instaSaturation(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/** Расстояние между цветами 0..1. */
export function instaColorDistance(a: string, b: string): number {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2) / 441.67;
}

/** Лист скилла под формат поста. */
export function instaCanvasFor(width: number, height: number): { w: number; h: number } {
  const ratio = height > 0 ? width / height : 1;
  if (ratio > 1.2) return { w: 1080, h: 566 };
  if (ratio >= 0.9) return { w: 1080, h: 1080 };
  if (ratio >= 0.72) return { w: 1080, h: 1350 };
  return { w: 1080, h: 1920 };
}

/** Разбирает сетку поста: фон, акцент, текст, блоки, композиция. */
export function analyzeInsta(input: InstaGrid): InstaAnalysis {
  const cols = Math.max(1, input.cols || input.grid[0]?.length || 1);
  const rows = Math.max(1, input.rows || input.grid.length || 1);
  const grid = input.grid ?? [];
  const all = grid.flat();
  const palette = (input.palette ?? []).slice().sort((a, b) => b.count - a.count);

  const background = palette[0]?.color ?? all[0]?.color ?? '#FFFFFF';
  const bgValue = instaLuminance(background);

  // Акцент — насыщенный цвет палитры, далёкий от фона (серый и чёрный не в счёт).
  let accent = '';
  let best = 0;
  for (const p of palette.slice(0, 12)) {
    if (p.color.toLowerCase() === background.toLowerCase()) continue;
    const sat = instaSaturation(p.color);
    if (sat < 0.3) continue;
    const d = instaColorDistance(p.color, background) * sat;
    if (d > best) {
      best = d;
      accent = p.color;
    }
  }
  if (!accent) {
    // монохромный пост: берём самый контрастный к фону цвет
    let far = background;
    let dist = 0;
    for (const p of palette.slice(0, 12)) {
      const d = instaColorDistance(p.color, background);
      if (d > dist) {
        dist = d;
        far = p.color;
      }
    }
    accent = dist > 0.22 ? far : bgValue > 0.5 ? '#12161C' : '#F2F4F7';
  }

  // Текст = ячейки, заметно отличающиеся по яркости от фона.
  const ink: boolean[][] = grid.map((row) => row.map((c) => Math.abs(c.value - bgValue) > 0.32));
  const seen: boolean[][] = grid.map((row) => row.map(() => false));
  const comps: { minX: number; maxX: number; minY: number; maxY: number; area: number; r: number; g: number; b: number }[] = [];

  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
      if (!ink[y]?.[x] || seen[y]?.[x]) continue;
      const stack: [number, number][] = [[x, y]];
      seen[y][x] = true;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        area++;
        const rgb = hexToRgb(grid[cy][cx].color);
        sr += rgb[0];
        sg += rgb[1];
        sb += rgb[2];
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (ny < 0 || ny >= grid.length || nx < 0 || nx >= grid[ny].length) continue;
          if (!ink[ny][nx] || seen[ny][nx]) continue;
          seen[ny][nx] = true;
          stack.push([nx, ny]);
        }
      }
      comps.push({ minX, maxX, minY, maxY, area, r: sr, g: sg, b: sb });
    }
  }

  const limit = cols * rows * 0.35;
  const found = comps
    .filter((c) => c.area >= 2 && c.area <= limit)
    .sort((a, b) => b.area - a.area)
    .slice(0, 4)
    .map((c) => ({
      x: c.minX / cols,
      y: c.minY / rows,
      w: (c.maxX - c.minX + 1) / cols,
      h: (c.maxY - c.minY + 1) / rows,
      area: c.area,
      color: rgbToHex(c.r / c.area, c.g / c.area, c.b / c.area)
    }))
    .sort((a, b) => a.y - b.y);

  const blocks: InstaBlock[] = found.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));

  // Цвет текста — цвет самых крупных чернил (found отсортирован по площади).
  let biggest = found[0];
  for (const f of found) if (f.area > biggest.area) biggest = f;
  const textColor = biggest?.color ?? (bgValue > 0.5 ? '#12161C' : '#FFFFFF');

  let layout: InstaLayout = 'центр';
  if (blocks.length) {
    const total = found.reduce((s, b) => s + b.area, 0) || 1;
    const cy = found.reduce((s, b) => s + ((b.y + b.h / 2) * b.area), 0) / total;
    const cx = found.reduce((s, b) => s + ((b.x + b.w / 2) * b.area), 0) / total;
    const left = found.some((b) => b.x + b.w / 2 < 0.35);
    const right = found.some((b) => b.x + b.w / 2 > 0.65);
    if (found.length >= 2 && left && right) layout = 'разделён';
    else if (cy < 0.42) layout = 'сверху';
    else if (cy > 0.6) layout = 'снизу';
    else if (cx < 0.42) layout = 'слева';
  }

  const inkCells = all.filter((c) => Math.abs(c.value - bgValue) > 0.32);
  const contrast = inkCells.length
    ? inkCells.reduce((s, c) => s + Math.abs(c.value - bgValue), 0) / inkCells.length
    : 0;

  return {
    width: input.width || 1080,
    height: input.height || 1080,
    canvas: instaCanvasFor(input.width || 1080, input.height || 1080),
    background: background.toUpperCase(),
    accent: accent.toUpperCase(),
    textColor: textColor.toUpperCase(),
    layout,
    blocks,
    palette: palette.slice(0, 6).map((p) => p.color.toUpperCase()),
    contrast: Math.round(contrast * 100) / 100
  };
}

/** Заглушки вместо текста — в порядке чтения сверху вниз. */
const PLACEHOLDERS = ['Заголовок', 'Подзаголовок', 'Подпись', 'Строка'];

/** Операции доски для скилла по разбору. */
export function buildInstaOps(a: InstaAnalysis): BatchOp[] {
  const { canvas } = a;
  const ops: BatchOp[] = [
    {
      op: 'add',
      type: 'frame',
      name: 'Пост из Instagram',
      x: 0,
      y: 0,
      w: canvas.w,
      h: canvas.h,
      fill: a.background,
      radius: 0
    } as BatchOp
  ];

  const blocks = a.blocks.length ? a.blocks : [{ x: 0.1, y: 0.38, w: 0.8, h: 0.12 }];
  let accentY = 0;

  blocks.slice(0, 4).forEach((b, i) => {
    const x = Math.round(b.x * canvas.w);
    const y = Math.round(b.y * canvas.h);
    const w = Math.max(120, Math.round(b.w * canvas.w));
    const h = Math.max(24, Math.round(b.h * canvas.h));
    const size = Math.max(20, Math.min(180, Math.round(h * 0.62)));
    ops.push({
      op: 'text',
      text: PLACEHOLDERS[i] ?? 'Строка',
      x,
      y,
      w,
      size,
      weight: i === 0 ? 800 : 500,
      color: a.textColor
    } as BatchOp);
    if (i === 0) accentY = y + h + Math.round(canvas.h * 0.02);
  });

  // Акцентная линейка под заголовком — один цвет из разбора.
  ops.push({
    op: 'add',
    type: 'rect',
    name: 'Акцент',
    x: Math.round((blocks[0]?.x ?? 0.1) * canvas.w),
    y: Math.min(canvas.h - 24, accentY),
    w: Math.max(48, Math.round(Math.min(0.28, blocks[0]?.w ?? 0.3) * canvas.w)),
    h: 8,
    fill: a.accent,
    radius: 4
  } as BatchOp);

  return ops;
}

const LAYOUT_LATIN: Record<InstaLayout, string> = {
  центр: 'center',
  сверху: 'top',
  снизу: 'bottom',
  слева: 'left',
  разделён: 'split'
};

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'post';
}

/** id скилла по разбору — стабильный для одного и того же поста. */
export function instaSkillId(a: InstaAnalysis): string {
  return 'insta_' + LAYOUT_LATIN[a.layout] + '_' + a.background.replace('#', '').toLowerCase();
}

/** Собирает скилл «как этот пост» из разбора. */
export function buildInstaSkill(a: InstaAnalysis, opts: InstaSkillOptions = {}): Skill {
  const title = opts.title?.trim() || 'Пост Instagram — ' + a.layout + ' · ' + a.accent;
  const when =
    opts.when?.trim() ||
    'нужен пост для Instagram в стиле разобранного референса: ' +
      a.layout +
      ', фон ' +
      a.background +
      ', акцент ' +
      a.accent +
      ', текст ' +
      a.textColor;
  const finish =
    'Замени заглушки текстами из задачи: заголовок до 6 слов, подзаголовок 1–2 строки. ' +
    'Держи палитру разбора: фон ' +
    a.background +
    ', акцент ' +
    a.accent +
    ', текст ' +
    a.textColor +
    '. Композиция — ' +
    a.layout +
    ', блоков ' +
    a.blocks.length +
    '. Не добавляй новых цветов и не двигай акцент.';
  return {
    id: instaSkillId(a),
    title,
    when,
    canvas: { w: a.canvas.w, h: a.canvas.h },
    ops: buildInstaOps(a),
    finish,
    author: 'agent',
    tags: ['instagram', 'пост', 'референс', 'авто'],
    version: 1
  };
}
