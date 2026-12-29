import type { Document, SceneNode } from './types';
import { contrastRatio } from './geometry';

export interface ToneZone {
  /** Зона сетки: 1..cols по X, 1..rows по Y. */
  label: string;
  /** Средняя яркость зоны 0..1. */
  value: number;
  /** Сколько элементов попало в зону. */
  nodes: number;
  /** Доминирующий цвет зоны. */
  color: string;
  /** Тон: тёмная, средняя, светлая. */
  tone: 'dark' | 'mid' | 'light';
}

export interface CanvasAnalysis {
  zones: ToneZone[];
  /** Гистограмма яркости: 10 корзин. */
  histogram: number[];
  /** Контраст самого тёмного и самого светлого пятна. */
  contrast: number;
  /** Зоны без элементов — дыры в светотени. */
  holes: string[];
  /** Средний тон всей доски 0..1. */
  average: number;
}

/** Яркость цвета 0..1. */
function tone(color: string | null): number {
  if (!color) return 0.5;
  const s = color.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    if (full.length < 6) return 0.5;
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    return (0.2126 * (p[0] ?? 0) + 0.7152 * (p[1] ?? 0) + 0.0722 * (p[2] ?? 0)) / 255;
  }
  return 0.5;
}

function collect(nodes: SceneNode[], out: SceneNode[]): SceneNode[] {
  for (const n of nodes) {
    out.push(n);
    const kids = (n as SceneNode & { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) collect(kids, out);
  }
  return out;
}

/**
 * Анализ доски как картины: тон по зонам, гистограмма яркости,
 * контраст светотени и «дыры» — зоны, где ничего не нарисовано.
 */
export function analyzeCanvas(doc: Document, cols = 3, rows = 3): CanvasAnalysis {
  const all = collect(doc.nodes, []);
  const visible = all.filter((n) => n.visible !== false);
  const cw = doc.size.w / cols;
  const ch = doc.size.h / rows;

  const buckets: { sum: number; n: number; colors: Map<string, number> }[][] = [];
  for (let y = 0; y < rows; y++) {
    const row: { sum: number; n: number; colors: Map<string, number> }[] = [];
    for (let x = 0; x < cols; x++) row.push({ sum: 0, n: 0, colors: new Map() });
    buckets.push(row);
  }

  for (const n of visible) {
    const color = n.fill ?? n.stroke;
    if (!color) continue;
    const v = tone(color);
    const cx = Math.min(cols - 1, Math.max(0, Math.floor((n.x + n.w / 2) / cw)));
    const cy = Math.min(rows - 1, Math.max(0, Math.floor((n.y + n.h / 2) / ch)));
    const b = buckets[cy][cx];
    b.sum += v;
    b.n += 1;
    b.colors.set(color, (b.colors.get(color) ?? 0) + 1);
  }

  const zones: ToneZone[] = [];
  const holes: string[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const b = buckets[y][x];
      const label = 'зона ' + (y * cols + x + 1);
      if (!b.n) {
        holes.push(label);
        continue;
      }
      const value = b.sum / b.n;
      let dom = '';
      let domN = 0;
      for (const [c, k] of b.colors) if (k > domN) { dom = c; domN = k; }
      zones.push({
        label,
        value,
        nodes: b.n,
        color: dom,
        tone: value > 0.66 ? 'light' : value > 0.33 ? 'mid' : 'dark'
      });
    }
  }

  const histogram = new Array(10).fill(0);
  let sum = 0;
  let count = 0;
  for (const n of visible) {
    const color = n.fill ?? n.stroke;
    if (!color) continue;
    const v = tone(color);
    histogram[Math.min(9, Math.floor(v * 10))] += 1;
    sum += v;
    count += 1;
  }

  // Контраст крайних пятен: самое тёмное против самого светлого.
  let darkest: string | null = null;
  let lightest: string | null = null;
  let dv = Infinity;
  let lv = -Infinity;
  for (const n of visible) {
    const color = n.fill ?? n.stroke;
    if (!color) continue;
    const v = tone(color);
    if (v < dv) { dv = v; darkest = color; }
    if (v > lv) { lv = v; lightest = color; }
  }

  return {
    zones,
    histogram,
    contrast: darkest && lightest ? Math.round(contrastRatio(darkest, lightest) * 100) / 100 : 1,
    holes,
    average: count ? Math.round((sum / count) * 100) / 100 : 0.5
  };
}

/** Текстовое описание анализа — чтобы агент прочитал и починил. */
export function describeAnalysis(a: CanvasAnalysis): string {
  const lines: string[] = [];
  lines.push('Средний тон доски: ' + a.average + '. Контраст светотени: ' + a.contrast + '.');
  if (a.zones.length) {
    lines.push(
      'Тон по зонам: ' +
        a.zones
          .map((z) => z.label + ' — ' + z.tone + ' (' + z.color + ', элементов ' + z.nodes + ')')
          .join('; ') +
        '.'
    );
  }
  if (a.holes.length) {
    lines.push('Дыры в светотени (пустые зоны): ' + a.holes.join(', ') + '.');
  }
  const top = a.histogram
    .map((n, i) => ({ n, i }))
    .filter((h) => h.n > 0)
    .sort((x, y) => y.n - x.n)
    .slice(0, 3)
    .map((h) => (h.i / 10).toFixed(1) + '–' + ((h.i + 1) / 10).toFixed(1) + ': ' + h.n);
  if (top.length) lines.push('Гистограмма яркости (пики): ' + top.join(', ') + '.');
  return lines.join(' ');
}
