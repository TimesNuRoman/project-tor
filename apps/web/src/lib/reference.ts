/** Чтение референса: карта ценностей, палитра, края — и мазки по растру. */
import { loadImageForPixels } from './imageLoad';

export interface RefCell {
  /** Цвет ячейки. */
  color: string;
  /** Яркость 0..1. */
  value: number;
  /** Сила края 0..1. */
  edge: number;
}

export interface RefAnalysis {
  /** Сетка цветов: cols × rows. */
  grid: RefCell[][];
  /** Палитра: часто встречающиеся цвета. */
  palette: { color: string; count: number; value: number }[];
  /** Ширина сетки. */
  cols: number;
  /** Высота сетки. */
  rows: number;
}

export interface RasterStroke {
  points: { x: number; y: number }[];
  color: string;
  size: number;
  opacity: number;
}

/** Загрузка картинки для разбора пикселей. */
async function loadImage(src: string): Promise<HTMLImageElement> {
  const loaded = await loadImageForPixels(src);
  return loaded.img;
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return '#' + h(r) + h(g) + h(b);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16)
  };
}

/**
 * Разбирает картинку на сетку цветов: карта ценностей, края и палитра.
 * cols × rows — размер сетки (по умолчанию 24 × 36).
 */
export async function analyzeReference(
  src: string,
  cols = 24,
  rows = 36
): Promise<RefAnalysis> {
  const img = await loadImage(src);
  const w = Math.max(1, Math.round(cols));
  const h = Math.max(1, Math.round(rows));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('канвас недоступен');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const lum: number[] = [];
  const cells: RefCell[][] = [];
  for (let y = 0; y < h; y++) {
    const row: RefCell[] = [];
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3] / 255;
      const v = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lum.push(v * a);
      row.push({ color: rgbToHex(r, g, b), value: v * a, edge: 0 });
    }
    cells.push(row);
  }

  // Сила края по разнице яркости соседей (оператор Собеля).
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (yy: number, xx: number) => lum[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
      const gx = -at(y - 1, x - 1) + at(y - 1, x + 1) - 2 * at(y, x - 1) + 2 * at(y, x + 1) - at(y + 1, x - 1) + at(y + 1, x + 1);
      const gy = -at(y - 1, x - 1) - 2 * at(y - 1, x) - at(y - 1, x + 1) + at(y + 1, x - 1) + 2 * at(y + 1, x) + at(y + 1, x + 1);
      const mag = Math.min(1, Math.hypot(gx, gy) / 4);
      cells[y][x].edge = mag;
    }
  }

  // Палитра: частая группировка близких цветов.
  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
  for (const row of cells) {
    for (const c of row) {
      const rgb = hexToRgb(c.color);
      const key = rgbToHex(Math.round(rgb.r / 24) * 24, Math.round(rgb.g / 24) * 24, Math.round(rgb.b / 24) * 24);
      const b = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
      b.r += rgb.r;
      b.g += rgb.g;
      b.b += rgb.b;
      b.n += 1;
      buckets.set(key, b);
    }
  }
  const palette = [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 12)
    .map((b) => ({
      color: rgbToHex(b.r / b.n, b.g / b.n, b.b / b.n),
      count: b.n,
      value: (0.2126 * (b.r / b.n) + 0.7152 * (b.g / b.n) + 0.0722 * (b.b / b.n)) / 255
    }));

  return { grid: cells, palette, cols: w, rows: h };
}

/**
 * Конвертер «растр → мазки»: края растра превращаются в штрихи по касательной,
 * цвет берётся из палитры, плотность — из контраста края.
 */
export function paintFromRaster(
  analysis: RefAnalysis,
  target: { x: number; y: number; w: number; h: number },
  opts: { maxStrokes?: number; minEdge?: number; size?: number } = {}
): RasterStroke[] {
  const maxStrokes = opts.maxStrokes ?? 900;
  const minEdge = opts.minEdge ?? 0.08;
  const cellW = target.w / analysis.cols;
  const cellH = target.h / analysis.rows;
  const size = opts.size ?? Math.max(3, Math.min(cellW, cellH) * 0.9);

  const strokes: RasterStroke[] = [];
  // Края — по касательной градиента яркости.
  for (let y = 0; y < analysis.rows; y++) {
    for (let x = 0; x < analysis.cols; x++) {
      const cell = analysis.grid[y][x];
      if (cell.edge < minEdge) continue;
      const at = (yy: number, xx: number) =>
        analysis.grid[Math.min(analysis.rows - 1, Math.max(0, yy))][Math.min(analysis.cols - 1, Math.max(0, xx))].value;
      const gx = at(y, x + 1) - at(y, x - 1);
      const gy = at(y + 1, x) - at(y - 1, x);
      const len = Math.hypot(gx, gy) || 1;
      // Касательная к краю — перпендикуляр градиенту.
      const tx = -gy / len;
      const ty = gx / len;
      const cx = target.x + (x + 0.5) * cellW;
      const cy = target.y + (y + 0.5) * cellH;
      const half = Math.min(cellW, cellH) * (0.5 + cell.edge * 0.6);
      strokes.push({
        points: [
          { x: cx - tx * half, y: cy - ty * half },
          { x: cx + tx * half, y: cy + ty * half }
        ],
        color: cell.color,
        size: size * (0.6 + cell.edge),
        opacity: 0.12 + Math.min(0.5, cell.edge * 0.7)
      });
      if (strokes.length >= maxStrokes) return strokes;
    }
  }

  // Заливка цветом — редкие крупные мазки по яркостным перепадам.
  for (let y = 0; y < analysis.rows; y += 2) {
    for (let x = 0; x < analysis.cols; x += 2) {
      const cell = analysis.grid[y][x];
      const near = analysis.grid[y][Math.min(analysis.cols - 1, x + 1)];
      if (Math.abs(cell.value - near.value) > 0.14) continue;
      const cx = target.x + (x + 0.5) * cellW;
      const cy = target.y + (y + 0.5) * cellH;
      strokes.push({
        points: [
          { x: cx - cellW * 0.6, y: cy },
          { x: cx + cellW * 0.6, y: cy }
        ],
        color: cell.color,
        size: size * 1.5,
        opacity: 0.08
      });
      if (strokes.length >= maxStrokes) return strokes;
    }
  }
  return strokes;
}
