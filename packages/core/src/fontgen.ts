/**
 * Генератор шрифтов Project Tor.
 *
 * Из «зерна» (seed) и стиля собирается настоящий TTF: скелет букв
 * (fontgen-skel.ts) обводится пером (капсулы в поле расстояний), затем поле
 * получает характер (контраст, волна, пиксель, контур, трафарет, объём,
 * рваные края), из него извлекаются контуры (marching squares + упрощение),
 * и они упаковываются в таблицы TrueType (head, hhea, hmtx, maxp, cmap,
 * loca, glyf, name, post, OS/2). Никаких внешних шрифтов и зависимостей.
 */
import { SKEL, LOWER_SCALE, type SkGlyph, type SkPt } from './fontgen-skel';

export type FontGenStyleId = 'ribbon' | 'blob' | 'pixel' | 'inline' | 'stencil' | 'extrude' | 'rough';

export interface FontGenRecipe {
  v: 1;
  seed: number;
  style: FontGenStyleId;
  /** Толщина штриха: 1 — обычная. */
  weight: number;
  /** Наклон вправо (тангенс угла). */
  slant: number;
  /** Волна: 0..1. */
  wave: number;
  /** Ширина знака: 1 — обычная. */
  width: number;
  /** Контраст толщин: вертикальные штрихи толще. */
  contrast: number;
}

export interface FontGenStyleInfo {
  id: FontGenStyleId;
  label: string;
  hint: string;
}

export const FONTGEN_STYLES: FontGenStyleInfo[] = [
  { id: 'ribbon', label: 'Риббон', hint: 'Живой штрих с контрастом' },
  { id: 'blob', label: 'Жидкий', hint: 'Оплывшие капли и скругления' },
  { id: 'pixel', label: 'Пиксель', hint: 'Крупные блоки и ступеньки' },
  { id: 'inline', label: 'Контур', hint: 'Двойная линия' },
  { id: 'stencil', label: 'Трафарет', hint: 'Перемычки и вырезы' },
  { id: 'extrude', label: 'Объём', hint: 'Толщина со сдвигом' },
  { id: 'rough', label: 'Рваный', hint: 'Рваные края и шум' }
];

export const FONTGEN_SAMPLE = 'Съешь же ещё этих мягких французских булок';

/** Короткий отпечаток параметров (без зерна): тот же seed с другими ручками — другой шрифт. */
export function fontGenVariant(r: Omit<FontGenRecipe, 'v' | 'seed'>): string {
  const s = [
    r.style,
    Math.round(r.weight * 100),
    Math.round(r.slant * 1000),
    Math.round(r.wave * 100),
    Math.round(r.width * 100),
    Math.round(r.contrast * 100)
  ].join(',');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 46656).toString(36).padStart(3, '0');
}

/** Семейство шрифта: по нему шрифт регистрируется в браузере. */
export function fontGenFamily(r: Pick<FontGenRecipe, 'seed'> & Partial<FontGenRecipe>): string {
  const base = 'TorType ' + Math.abs(Math.round(r.seed));
  if (!r.style || r.weight === undefined || r.slant === undefined || r.wave === undefined || r.width === undefined || r.contrast === undefined) {
    return base;
  }
  return base + ' ' + fontGenVariant(r as Omit<FontGenRecipe, 'v' | 'seed'>);
}

/** Строка для CSS font-family. */
export function fontGenCssFamily(r: Pick<FontGenRecipe, 'seed'> & Partial<FontGenRecipe>): string {
  return "'" + fontGenFamily(r) + "', sans-serif";
}

export function isFontGenStyle(v: unknown): v is FontGenStyleId {
  return typeof v === 'string' && FONTGEN_STYLES.some((s) => s.id === v);
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);

/** Проверка и нормализация рецепта (из файла проекта, с узла, из формы). */
export function normalizeFontGenRecipe(raw: unknown): FontGenRecipe | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!isFontGenStyle(o.style)) return null;
  const seed = Math.abs(Math.round(num(o.seed, 1))) % 1000000;
  return {
    v: 1,
    seed: seed || 1,
    style: o.style,
    weight: clamp(num(o.weight, 1), 0.5, 1.8),
    slant: clamp(num(o.slant, 0), -0.32, 0.42),
    wave: clamp(num(o.wave, 0), 0, 1),
    width: clamp(num(o.width, 1), 0.72, 1.32),
    contrast: clamp(num(o.contrast, 0.2), 0, 0.7)
  };
}

export function isFontGenRecipe(raw: unknown): raw is FontGenRecipe {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Record<string, unknown>;
  return isFontGenStyle(o.style) && typeof o.seed === 'number' && isFinite(o.seed);
}

/** Детерминированный ГПСЧ (mulberry32). */
export function fontGenRng(seed: number): () => number {
  let a = (Math.round(seed) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STYLE_TUNE: Record<FontGenStyleId, { w: [number, number]; slant: [number, number]; wave: [number, number]; contrast: [number, number]; width: [number, number] }> = {
  ribbon: { w: [0.8, 1.35], slant: [-0.06, 0.26], wave: [0, 0.6], contrast: [0.15, 0.55], width: [0.92, 1.1] },
  blob: { w: [1.05, 1.45], slant: [-0.08, 0.12], wave: [0.1, 0.6], contrast: [0.02, 0.16], width: [0.95, 1.1] },
  pixel: { w: [0.9, 1.4], slant: [-0.05, 0.12], wave: [0, 0.25], contrast: [0.02, 0.12], width: [0.92, 1.08] },
  inline: { w: [0.95, 1.35], slant: [-0.06, 0.2], wave: [0, 0.5], contrast: [0.02, 0.25], width: [0.95, 1.1] },
  stencil: { w: [0.85, 1.3], slant: [-0.06, 0.18], wave: [0, 0.35], contrast: [0.05, 0.3], width: [0.95, 1.1] },
  extrude: { w: [0.85, 1.25], slant: [-0.04, 0.18], wave: [0, 0.3], contrast: [0.05, 0.35], width: [0.95, 1.1] },
  rough: { w: [0.8, 1.3], slant: [-0.1, 0.22], wave: [0.15, 0.8], contrast: [0.05, 0.35], width: [0.92, 1.1] }
};

/** Новый случайный рецепт: стиль (если не задан — любой) и параметры из зерна. */
export function randomFontGenRecipe(seed?: number, style?: FontGenStyleId): FontGenRecipe {
  const s = seed === undefined ? Math.floor(Math.random() * 900000) + 1000 : Math.abs(Math.round(seed)) % 1000000 || 1;
  const rnd = fontGenRng(s);
  const st: FontGenStyleId = style && isFontGenStyle(style) ? style : FONTGEN_STYLES[Math.floor(rnd() * FONTGEN_STYLES.length)].id;
  const t = STYLE_TUNE[st];
  const mix = (r: [number, number], digits = 2) => {
    const v = r[0] + (r[1] - r[0]) * rnd();
    return Math.round(v * 10 ** digits) / 10 ** digits;
  };
  return {
    v: 1,
    seed: s,
    style: st,
    weight: mix(t.w),
    slant: mix(t.slant, 3),
    wave: mix(t.wave, 2),
    width: mix(t.width, 2),
    contrast: mix(t.contrast)
  };
}

/** Следующее зерно для «другого варианта» с тем же стилем. */
export function rerollFontGenRecipe(prev: FontGenRecipe): FontGenRecipe {
  const rnd = fontGenRng(prev.seed * 7 + 13 + Math.floor(Math.random() * 1e6));
  let seed = Math.floor(rnd() * 900000) + 1000;
  if (seed === prev.seed) seed = (seed % 899999) + 1001;
  return randomFontGenRecipe(seed, prev.style);
}

// ===================== Растеризация глифа =====================

const GRID = 6; // шаг поля, единиц шрифта
const GX0 = -220; // левая граница поля
const GXR = 300; // запас справа за областью знака
const GY0 = -360;
const GY1 = 1120;

interface BuiltGlyph {
  ch: string;
  code: number;
  adv: number;
  lsb: number;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  contours: SkPt[][];
}

function stampCapsule(
  field: Float32Array,
  cols: number,
  rows: number,
  x0: number,
  y0: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ra: number,
  rb: number
): void {
  const rmax = Math.max(ra, rb);
  const margin = 4 * GRID;
  const minX = Math.min(ax, bx) - rmax - margin;
  const maxX = Math.max(ax, bx) + rmax + margin;
  const minY = Math.min(ay, by) - rmax - margin;
  const maxY = Math.max(ay, by) + rmax + margin;
  const i0 = Math.max(0, Math.floor((minX - x0) / GRID));
  const i1 = Math.min(cols - 1, Math.ceil((maxX - x0) / GRID));
  const j0 = Math.max(0, Math.floor((minY - y0) / GRID));
  const j1 = Math.min(rows - 1, Math.ceil((maxY - y0) / GRID));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (let j = j0; j <= j1; j++) {
    const Y = y0 + j * GRID;
    const row = j * cols;
    for (let i = i0; i <= i1; i++) {
      const X = x0 + i * GRID;
      let t = len2 > 1e-9 ? ((X - ax) * dx + (Y - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t - X;
      const qy = ay + dy * t - Y;
      const d = Math.sqrt(qx * qx + qy * qy);
      const rr = ra + (rb - ra) * t;
      const v = rr - d;
      const idx = row + i;
      if (v > field[idx]) field[idx] = v;
    }
  }
}

function sampleField(field: Float32Array, cols: number, rows: number, x0: number, y0: number, x: number, y: number): number {
  const fx = (x - x0) / GRID;
  const fy = (y - y0) / GRID;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= cols - 1 || j >= rows - 1) return -1e6;
  const tx = fx - i;
  const ty = fy - j;
  const a = field[j * cols + i];
  const b = field[j * cols + i + 1];
  const c = field[(j + 1) * cols + i];
  const d = field[(j + 1) * cols + i + 1];
  return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

/** Мягкое размытие 3×3 (для «жидкого» стиля: штрихи сливаются и округляются). */
function boxBlur(phi: Float32Array, cols: number, rows: number, passes: number): void {
  const tmp = new Float32Array(phi.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < rows; j++) {
      const row = j * cols;
      for (let i = 0; i < cols; i++) {
        const a = phi[row + Math.max(0, i - 1)];
        const b = phi[row + i];
        const c = phi[row + Math.min(cols - 1, i + 1)];
        tmp[row + i] = (a + b + c) / 3;
      }
    }
    for (let j = 0; j < rows; j++) {
      const row = j * cols;
      const up = Math.max(0, j - 1) * cols;
      const dn = Math.min(rows - 1, j + 1) * cols;
      for (let i = 0; i < cols; i++) {
        phi[row + i] = (tmp[up + i] + tmp[row + i] + tmp[dn + i]) / 3;
      }
    }
  }
}

/** Пиксельный стиль: усреднение по блокам k×k и двоичное значение блока. */
function quantizeBlocks(phi: Float32Array, cols: number, rows: number, k: number): void {
  for (let bj = 0; bj < rows; bj += k) {
    for (let bi = 0; bi < cols; bi += k) {
      let pos = 0;
      let n = 0;
      for (let j = bj; j < Math.min(rows, bj + k); j++) {
        for (let i = bi; i < Math.min(cols, bi + k); i++) {
          if (phi[j * cols + i] > 0) pos++;
          n++;
        }
      }
      const v = pos * 2 >= n ? 1 : -1;
      for (let j = bj; j < Math.min(rows, bj + k); j++) {
        for (let i = bi; i < Math.min(cols, bi + k); i++) phi[j * cols + i] = v;
      }
    }
  }
}

/** Упрощение полилинии (Дуглас–Пекер). */
function simplifyOpen(pts: SkPt[], eps: number): SkPt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const eps2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = -1;
    let idx = -1;
    const ax = pts[a][0];
    const ay = pts[a][1];
    const bx = pts[b][0];
    const by = pts[b][1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      let t = (px * dx + py * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - t * dx;
      const ey = py - t * dy;
      const d = ex * ex + ey * ey;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps2 && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out: SkPt[] = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function simplifyLoop(loop: SkPt[], eps: number): SkPt[] {
  if (loop.length < 5) return loop.slice();
  let far = 0;
  let fd = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  if (far === 0) return loop.slice();
  const a = simplifyOpen(loop.slice(0, far + 1), eps);
  const b = simplifyOpen([...loop.slice(far), loop[0]], eps);
  return [...a, ...b.slice(1, -1)];
}

function signedArea(loop: SkPt[]): number {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

// Направления обхода в marching squares: позитивная область слева от отрезка.
const MS_TABLE: Record<number, [string, string][]> = {
  0: [],
  1: [['b', 'l']],
  2: [['r', 'b']],
  3: [['r', 'l']],
  4: [['t', 'r']],
  12: [['l', 'r']],
  13: [['b', 'r']],
  14: [['l', 'b']],
  15: [],
  6: [['t', 'b']],
  7: [['t', 'l']],
  8: [['l', 't']],
  9: [['b', 't']],
  11: [['r', 't']]
};

/** Извлечение замкнутых контуров из поля (изолинии 0) — marching squares. */
function marchingSquares(phi: Float32Array, cols: number, rows: number, x0: number, y0: number): SkPt[][] {
  const next = new Map<string, { to: string; pt: SkPt }>();
  const fromPt = new Map<string, SkPt>();
  const hpt = (i: number, j: number): SkPt => {
    const va = phi[j * cols + i];
    const vb = phi[j * cols + i + 1];
    const t = va / (va - vb);
    return [x0 + (i + t) * GRID, y0 + j * GRID];
  };
  const vpt = (i: number, j: number): SkPt => {
    const va = phi[j * cols + i];
    const vb = phi[(j + 1) * cols + i];
    const t = va / (va - vb);
    return [x0 + i * GRID, y0 + (j + t) * GRID];
  };
  const edge = (tok: string, i: number, j: number): { key: string; pt: SkPt } => {
    if (tok === 'b') return { key: 'h' + i + ',' + j, pt: hpt(i, j) };
    if (tok === 't') return { key: 'h' + i + ',' + (j + 1), pt: hpt(i, j + 1) };
    if (tok === 'r') return { key: 'v' + (i + 1) + ',' + j, pt: vpt(i + 1, j) };
    return { key: 'v' + i + ',' + j, pt: vpt(i, j) };
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const v0 = phi[j * cols + i];
      const v1 = phi[j * cols + i + 1];
      const v2 = phi[(j + 1) * cols + i + 1];
      const v3 = phi[(j + 1) * cols + i];
      const code = (v0 > 0 ? 1 : 0) | (v1 > 0 ? 2 : 0) | (v2 > 0 ? 4 : 0) | (v3 > 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      let pairs: [string, string][];
      if (code === 5 || code === 10) {
        const vc = (v0 + v1 + v2 + v3) / 4;
        if (code === 5) pairs = vc > 0 ? [['r', 'b'], ['l', 't']] : [['b', 'l'], ['t', 'r']];
        else pairs = vc > 0 ? [['b', 'l'], ['t', 'r']] : [['r', 'b'], ['l', 't']];
      } else {
        pairs = MS_TABLE[code];
      }
      for (const [a, b] of pairs) {
        const A = edge(a, i, j);
        const B = edge(b, i, j);
        next.set(A.key, { to: B.key, pt: B.pt });
        fromPt.set(A.key, A.pt);
      }
    }
  }
  const loops: SkPt[][] = [];
  const seen = new Set<string>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: SkPt[] = [];
    let k = start;
    let guard = 0;
    while (!seen.has(k) && guard++ < 200000) {
      seen.add(k);
      const p = fromPt.get(k);
      if (!p) break;
      loop.push(p);
      const nx = next.get(k);
      if (!nx) break;
      k = nx.to;
      if (k === start) break;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

interface RenderOpts {
  lower: boolean;
}

function renderGlyph(ch: string, code: number, def: SkGlyph, r: FontGenRecipe, opts: RenderOpts): BuiltGlyph {
  const wf = r.width;
  const style = r.style;
  const adv = Math.max(60, Math.round(def.adv * wf));
  const cols = Math.ceil((adv + GXR - GX0) / GRID) + 1;
  const rows = Math.ceil((GY1 - GY0) / GRID) + 1;
  const x0 = GX0;
  const y0 = GY0;
  const r0Base = 46 * r.weight;
  const styleT = style === 'blob' ? 1.1 : style === 'inline' ? 1.22 : style === 'extrude' ? 0.95 : 0.98;
  const r0 = r0Base * styleT;
  const rng = fontGenRng(r.seed * 31 + code * 17 + (opts.lower ? 7 : 3));
  const cx = def.adv / 2;
  // Скелет задан по осям штрихов; сдвигаем вверх на радиус пера, чтобы нижние
  // штрихи лежали на базовой линии (y = 0), а не свисали под неё.
  const baseShift = r0 * (1 + 0.5 * (style !== 'blob' && style !== 'pixel' ? r.contrast : 0));
  const tf = (p: SkPt): SkPt => {
    const y = (opts.lower ? p[1] * LOWER_SCALE : p[1]) + baseShift;
    const x = cx + (p[0] - cx) * wf + r.slant * y;
    return [x, y];
  };
  const strokes = def.s.map((s) => s.map(tf));

  // Базовое поле: max(r - dist) по капсулам штрихов.
  const field = new Float32Array(cols * rows).fill(-1e6);
  for (const st of strokes) {
    if (st.length === 1) {
      stampCapsule(field, cols, rows, x0, y0, st[0][0], st[0][1], st[0][0], st[0][1], r0 * 1.15, r0 * 1.15);
      continue;
    }
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i];
      const b = st[i + 1];
      let rr = r0;
      if (style !== 'blob' && style !== 'pixel') {
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        const vf = Math.abs(dy) / len;
        rr = r0 * (1 + r.contrast * (vf - 0.5));
      }
      stampCapsule(field, cols, rows, x0, y0, a[0], a[1], b[0], b[1], rr, rr);
    }
  }

  let phi = field;
  if (style === 'inline') {
    const inner = new Float32Array(cols * rows).fill(-1e6);
    const ri = 0.42;
    for (const st of strokes) {
      if (st.length === 1) {
        stampCapsule(inner, cols, rows, x0, y0, st[0][0], st[0][1], st[0][0], st[0][1], r0 * 1.15 * ri, r0 * 1.15 * ri);
        continue;
      }
      for (let i = 0; i < st.length - 1; i++) {
        const a = st[i];
        const b = st[i + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        const vf = Math.abs(dy) / len;
        const rr = r0 * ri * (1 + r.contrast * (vf - 0.5));
        stampCapsule(inner, cols, rows, x0, y0, a[0], a[1], b[0], b[1], rr, rr);
      }
    }
    const out = new Float32Array(cols * rows);
    for (let k = 0; k < out.length; k++) out[k] = Math.min(field[k], -inner[k]);
    phi = out;
  }

  // Волна и рваные края: координатное искажение поля (билинейная выборка).
  const waveAmp = 24 * r.wave;
  const rough = style === 'rough';
  if (waveAmp > 0.5 || rough) {
    const base = phi;
    const out = new Float32Array(cols * rows);
    const kf = 0.005 + 0.003 * rng();
    const ph = rng() * Math.PI * 2;
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const p4 = rng() * Math.PI * 2;
    for (let j = 0; j < rows; j++) {
      const Y = y0 + j * GRID;
      for (let i = 0; i < cols; i++) {
        const X = x0 + i * GRID;
        let dx = 0;
        let dy = 0;
        if (waveAmp > 0.5) dx += waveAmp * Math.sin(Y * kf + ph);
        if (rough) {
          dx += 3.4 * (Math.sin(0.033 * Y + p1) + 0.7 * Math.sin(0.045 * X + 0.028 * Y + p2));
          dy += 2.2 * (Math.sin(0.041 * X + p3) + 0.6 * Math.sin(0.03 * Y + 0.05 * X + p4));
        }
        out[j * cols + i] = sampleField(base, cols, rows, x0, y0, X - dx, Y - dy);
      }
    }
    phi = out;
  }

  if (style === 'blob') {
    boxBlur(phi, cols, rows, 2);
    // чуть подтолкнуть порог, чтобы размытие не иссушило штрих
    const lift = 0.08 * r0;
    for (let k = 0; k < phi.length; k++) phi[k] += lift;
  } else if (style === 'extrude') {
    const base = phi;
    const out = new Float32Array(cols * rows);
    const STEPS = 5;
    const EX = 9;
    const EY = 9;
    for (let j = 0; j < rows; j++) {
      const Y = y0 + j * GRID;
      for (let i = 0; i < cols; i++) {
        const X = x0 + i * GRID;
        let best = base[j * cols + i];
        for (let s = 1; s <= STEPS; s++) {
          const v = sampleField(base, cols, rows, x0, y0, X - s * EX, Y + s * EY);
          if (v > best) best = v;
        }
        out[j * cols + i] = best;
      }
    }
    phi = out;
  } else if (style === 'pixel') {
    quantizeBlocks(phi, cols, rows, 4);
  }

  if (style === 'stencil') {
    const cutY = Math.max(18, r0 * 0.46);
    const wide = def.adv >= 540;
    const xc = adv / 2 + r.slant * 350;
    for (let j = 0; j < rows; j++) {
      const Y = y0 + j * GRID;
      const cutH = Math.abs(Y - 350) < cutY;
      for (let i = 0; i < cols; i++) {
        const X = x0 + i * GRID;
        if (cutH || (wide && Math.abs(X - xc) < cutY * 0.8)) {
          const idx = j * cols + i;
          if (phi[idx] > -1) phi[idx] = -1;
        }
      }
    }
  }

  // Контуры.
  let loops = marchingSquares(phi, cols, rows, x0, y0);
  const eps = style === 'pixel' ? 3.4 : style === 'stencil' || style === 'extrude' ? 2.2 : 0.95;
  const jit = style === 'rough' ? 1.5 : 0;
  const out: SkPt[][] = [];
  for (const lp of loops) {
    let s = simplifyLoop(lp, eps);
    if (s.length < 3) continue;
    const area = signedArea(s);
    if (Math.abs(area) < 45) continue;
    // TrueType: внешние контуры по часовой стрелке, дырки — против.
    // marching squares обходит все контуры так, что внешние выходят против
    // часовой, а дырки — по часовой; разворачиваем каждый контур, чтобы
    // внешние стали CW, а дырки — CCW (иначе счётчики букв заливаются).
    s = s.slice().reverse();
    const rounded: SkPt[] = [];
    for (const p of s) {
      let x = Math.round(p[0]);
      let y = Math.round(p[1]);
      if (jit > 0) {
        x += Math.round((rng() - 0.5) * 2 * jit);
        y += Math.round((rng() - 0.5) * 2 * jit);
      }
      rounded.push([x, y]);
    }
    // убрать повторы подряд
    const clean: SkPt[] = [];
    for (const p of rounded) {
      const last = clean[clean.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) clean.push(p);
    }
    if (clean.length >= 3) out.push(clean);
  }

  let xMin = 0;
  let yMin = 0;
  let xMax = 0;
  let yMax = 0;
  if (out.length) {
    xMin = 1e9;
    yMin = 1e9;
    xMax = -1e9;
    yMax = -1e9;
    for (const lp of out) {
      for (const p of lp) {
        if (p[0] < xMin) xMin = p[0];
        if (p[0] > xMax) xMax = p[0];
        if (p[1] < yMin) yMin = p[1];
        if (p[1] > yMax) yMax = p[1];
      }
    }
  }
  return { ch, code, adv, lsb: xMin, xMin, yMin, xMax, yMax, contours: out };
}

/** Глифы шрифта: .notdef, прописные, строчные (капитель), цифры, знаки. */
function glyphList(): { ch: string; code: number; def: SkGlyph; lower: boolean }[] {
  const list: { ch: string; code: number; def: SkGlyph; lower: boolean }[] = [];
  const seen = new Set<number>();
  for (const ch of Object.keys(SKEL)) {
    const cp = ch.codePointAt(0) ?? 0;
    if (!seen.has(cp)) {
      seen.add(cp);
      list.push({ ch, code: cp, def: SKEL[ch], lower: false });
    }
    const lc = ch.toLowerCase();
    if (lc !== ch && lc.length === 1) {
      const lcp = lc.codePointAt(0) ?? 0;
      if (!seen.has(lcp)) {
        seen.add(lcp);
        list.push({ ch: lc, code: lcp, def: SKEL[ch], lower: true });
      }
    }
  }
  list.sort((a, b) => a.code - b.code);
  return list;
}

export const FONTGEN_GLYPH_COUNT = glyphList().length + 1;

/** Построить глифы шрифта (для тестов и предпросмотра). */
export function buildFontGenGlyphs(recipe: FontGenRecipe): BuiltGlyph[] {
  const r = normalizeFontGenRecipe(recipe) ?? randomFontGenRecipe(recipe?.seed);
  const notdef: BuiltGlyph = {
    ch: '.notdef',
    code: 0,
    adv: 640,
    lsb: 60,
    xMin: 60,
    yMin: 0,
    xMax: 500,
    yMax: 700,
    contours: [
      [
        [60, 0],
        [60, 700],
        [500, 700],
        [500, 0]
      ],
      [
        [140, 80],
        [420, 80],
        [420, 620],
        [140, 620]
      ]
    ]
  };
  const out: BuiltGlyph[] = [notdef];
  for (const g of glyphList()) {
    out.push(renderGlyph(g.ch, g.code, g.def, r, { lower: g.lower }));
  }
  return out;
}

// ===================== Сборка TTF =====================

class Buf {
  private a: number[] = [];
  u8(v: number): this {
    this.a.push(v & 255);
    return this;
  }
  u16(v: number): this {
    this.a.push((v >>> 8) & 255, v & 255);
    return this;
  }
  i16(v: number): this {
    return this.u16(v & 0xffff);
  }
  u32(v: number): this {
    this.a.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
    return this;
  }
  tag(s: string): this {
    for (let i = 0; i < s.length; i++) this.a.push(s.charCodeAt(i) & 255);
    return this;
  }
  raw(arr: ArrayLike<number>): this {
    for (let i = 0; i < arr.length; i++) this.a.push(arr[i] & 255);
    return this;
  }
  pad4(): this {
    while (this.a.length % 4) this.a.push(0);
    return this;
  }
  get len(): number {
    return this.a.length;
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.a);
  }
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  const n = Math.ceil(b.length / 4);
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    const w = ((b[k] || 0) << 24) | ((b[k + 1] || 0) << 16) | ((b[k + 2] || 0) << 8) | (b[k + 3] || 0);
    sum = (sum + (w >>> 0)) >>> 0;
  }
  return sum >>> 0;
}

function utf16be(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out.push((c >>> 8) & 255, c & 255);
  }
  return out;
}

function encodeGlyph(g: BuiltGlyph): Uint8Array {
  if (!g.contours.length) return new Uint8Array(0);
  const pts: SkPt[] = [];
  const ends: number[] = [];
  for (const c of g.contours) {
    for (const p of c) pts.push(p);
    ends.push(pts.length - 1);
  }
  const b = new Buf();
  b.i16(g.contours.length);
  b.i16(g.xMin).i16(g.yMin).i16(g.xMax).i16(g.yMax);
  for (const e of ends) b.u16(e);
  b.u16(0);
  for (let i = 0; i < pts.length; i++) b.u8(0x01);
  let px = 0;
  for (const p of pts) {
    b.i16(p[0] - px);
    px = p[0];
  }
  let py = 0;
  for (const p of pts) {
    b.i16(p[1] - py);
    py = p[1];
  }
  return b.bytes();
}

function cmapSubtable(glyphs: BuiltGlyph[]): Uint8Array {
  const items: { code: number; gid: number }[] = [];
  for (let i = 0; i < glyphs.length; i++) {
    const cp = glyphs[i].code;
    if (cp > 0 && cp <= 0xfffe) items.push({ code: cp, gid: i });
  }
  items.sort((a, b) => a.code - b.code);
  const segs: { start: number; end: number; delta: number }[] = [];
  let i = 0;
  while (i < items.length) {
    let j = i;
    while (j + 1 < items.length && items[j + 1].code === items[j].code + 1 && items[j + 1].gid === items[j].gid + 1) j++;
    segs.push({ start: items[i].code, end: items[j].code, delta: (items[i].gid - items[i].code) & 0xffff });
    i = j + 1;
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segCount = segs.length;
  const segCountX2 = segCount * 2;
  let pow = 1;
  let sel = 0;
  while (pow * 2 <= segCount) {
    pow *= 2;
    sel++;
  }
  const searchRange = pow * 2;
  const rangeShift = segCountX2 - searchRange;
  const b = new Buf();
  b.u16(4).u16(16 + segCount * 8).u16(0).u16(segCountX2).u16(searchRange).u16(sel).u16(rangeShift);
  for (const s of segs) b.u16(s.end);
  b.u16(0);
  for (const s of segs) b.u16(s.start);
  for (const s of segs) b.u16(s.delta);
  for (let k = 0; k < segCount; k++) b.u16(0);
  return b.bytes();
}

function cmapTable(glyphs: BuiltGlyph[]): Uint8Array {
  const sub = cmapSubtable(glyphs);
  const b = new Buf();
  b.u16(0).u16(2);
  b.u16(0).u16(3).u32(20);
  b.u16(3).u16(1).u32(20 + sub.length);
  b.raw(sub).raw(sub);
  return b.bytes();
}

function nameTable(family: string): Uint8Array {
  const items: [number, string][] = [
    [1, family],
    [2, 'Regular'],
    [3, family + ' Regular'],
    [4, family + ' Regular'],
    [5, 'Version 1.000'],
    [6, family.replace(/[^A-Za-z0-9]/g, '') + '-Regular']
  ];
  const recs = items.map(([id, s]) => ({ id, bytes: utf16be(s) }));
  const b = new Buf();
  b.u16(0).u16(recs.length).u16(6 + recs.length * 12);
  let off = 0;
  for (const r of recs) {
    b.u16(3).u16(1).u16(0x0409).u16(r.id).u16(r.bytes.length).u16(off);
    off += r.bytes.length;
  }
  for (const r of recs) b.raw(r.bytes);
  return b.bytes();
}

function os2Table(advAvg: number, maxCode: number): Uint8Array {
  const b = new Buf();
  b.u16(3); // version
  b.i16(advAvg);
  b.u16(400); // usWeightClass
  b.u16(5); // usWidthClass
  b.u16(0); // fsType
  b.i16(650).i16(600).i16(0).i16(75); // subscript
  b.i16(650).i16(600).i16(0).i16(350); // superscript
  b.i16(50).i16(300); // strikeout
  b.i16(0); // sFamilyClass
  b.raw([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]); // panose
  b.u32(0x00000207); // ulUnicodeRange1: Basic Latin, Latin-1, Cyrillic
  b.u32(0).u32(0).u32(0);
  b.tag('TOR ');
  b.u16(0x0040); // fsSelection: REGULAR
  b.u16(0x0020); // usFirstCharIndex
  b.u16(Math.min(0xffff, maxCode));
  b.i16(900).i16(-260).i16(0); // typo ascender/descender/lineGap
  b.u16(900).u16(260); // winAscent / winDescent
  b.u32(0x00000005); // code pages: 1252 + 1251
  b.u32(0);
  b.i16(520).i16(700); // sxHeight, sCapHeight
  b.u16(0).u16(0x0020).u16(0); // defaultChar, breakChar, maxContext
  return b.bytes();
}

function headTable(glyphs: BuiltGlyph[], now: number): Uint8Array {
  let xMin = 1e9;
  let yMin = 1e9;
  let xMax = -1e9;
  let yMax = -1e9;
  for (const g of glyphs) {
    if (!g.contours.length) continue;
    xMin = Math.min(xMin, g.xMin);
    yMin = Math.min(yMin, g.yMin);
    xMax = Math.max(xMax, g.xMax);
    yMax = Math.max(yMax, g.yMax);
  }
  if (xMin > xMax) {
    xMin = yMin = 0;
    xMax = yMax = 0;
  }
  const b = new Buf();
  b.u32(0x00010000); // version
  b.u32(0x00010000); // fontRevision
  b.u32(0); // checkSumAdjustment — заполним в конце
  b.u32(0x5f0f3cf5); // magic
  b.u16(0x0003); // flags: baseline y=0, lsb x=0
  b.u16(1000); // unitsPerEm
  const sec = Math.floor(now / 1000) + 2082844800;
  b.u32(sec).u32(0).u32(sec).u32(0); // created / modified (LONGDATETIME)
  b.i16(xMin).i16(yMin).i16(xMax).i16(yMax);
  b.u16(0); // macStyle
  b.u16(6); // lowestRecPPEM
  b.i16(2); // fontDirectionHint
  b.i16(1); // indexToLocFormat: long
  b.i16(0); // glyphDataFormat
  return b.bytes();
}

/** Собрать TTF-файл по рецепту. Результат — валидный шрифт TrueType. */
export function buildFontGenTtf(recipe: FontGenRecipe, now = Date.now()): Uint8Array {
  const r = normalizeFontGenRecipe(recipe) ?? randomFontGenRecipe(recipe?.seed);
  const glyphs = buildFontGenGlyphs(r);
  const family = fontGenFamily(r);
  const n = glyphs.length;

  // glyf + loca
  const glyf = new Buf();
  const loca: number[] = [];
  let maxPoints = 0;
  let maxContours = 0;
  for (const g of glyphs) {
    loca.push(glyf.len);
    if (g.contours.length) {
      let pc = 0;
      for (const c of g.contours) pc += c.length;
      maxPoints = Math.max(maxPoints, pc);
      maxContours = Math.max(maxContours, g.contours.length);
      glyf.raw(encodeGlyph(g));
      while (glyf.len % 4) glyf.u8(0);
    }
  }
  loca.push(glyf.len);
  const locaBuf = new Buf();
  for (const o of loca) locaBuf.u32(o);

  let advMax = 0;
  let minLsb = 1e9;
  let minRsb = 1e9;
  let maxExt = -1e9;
  let advSum = 0;
  let advCnt = 0;
  for (const g of glyphs) {
    advMax = Math.max(advMax, g.adv);
    if (g.contours.length) {
      minLsb = Math.min(minLsb, g.lsb);
      minRsb = Math.min(minRsb, g.adv - g.xMax);
      maxExt = Math.max(maxExt, g.xMax);
      advSum += g.adv;
      advCnt++;
    }
  }
  if (minLsb > minRsb) minLsb = 0;
  if (minRsb > 1e8) minRsb = 0;
  if (maxExt < -1e8) maxExt = 0;

  const hmtx = new Buf();
  for (const g of glyphs) hmtx.u16(g.adv).i16(g.lsb);

  const hhea = new Buf();
  hhea.u32(0x00010000);
  hhea.i16(900).i16(-260).i16(0);
  hhea.u16(advMax).i16(minLsb).i16(minRsb).i16(maxExt);
  hhea.i16(1).i16(0).i16(0);
  hhea.i16(0).i16(0).i16(0).i16(0);
  hhea.i16(0).u16(n);

  const maxp = new Buf();
  maxp.u32(0x00010000).u16(n);
  maxp.u16(maxPoints).u16(maxContours);
  maxp.u16(0).u16(0); // composite
  maxp.u16(2); // maxZones
  maxp.u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);

  const post = new Buf();
  post.u32(0x00030000);
  post.u32(0); // italicAngle
  post.i16(-100).i16(50); // underline
  post.u32(0); // isFixedPitch
  post.u32(0).u32(0).u32(0).u32(0);

  let maxCode = 0x20;
  for (const g of glyphs) maxCode = Math.max(maxCode, g.code);

  const tables: { tag: string; data: Uint8Array }[] = [
    { tag: 'OS/2', data: os2Table(advCnt ? Math.round(advSum / advCnt) : 500, maxCode) },
    { tag: 'cmap', data: cmapTable(glyphs) },
    { tag: 'glyf', data: glyf.bytes() },
    { tag: 'head', data: headTable(glyphs, now) },
    { tag: 'hhea', data: hhea.bytes() },
    { tag: 'hmtx', data: hmtx.bytes() },
    { tag: 'loca', data: locaBuf.bytes() },
    { tag: 'maxp', data: maxp.bytes() },
    { tag: 'name', data: nameTable(family) },
    { tag: 'post', data: post.bytes() }
  ];

  const numTables = tables.length;
  let pow = 1;
  let sel = 0;
  while (pow * 2 <= numTables) {
    pow *= 2;
    sel++;
  }
  const searchRange = pow * 16;
  const rangeShift = numTables * 16 - searchRange;
  const headerLen = 12 + numTables * 16;
  let off = headerLen;
  const placed: { tag: string; data: Uint8Array; offset: number; sum: number }[] = [];
  for (const t of tables) {
    placed.push({ tag: t.tag, data: t.data, offset: off, sum: checksum(t.data) });
    off += t.data.length;
    while (off % 4) off++;
  }
  const total = off;
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, numTables);
  view.setUint16(6, searchRange);
  view.setUint16(8, sel);
  view.setUint16(10, rangeShift);
  let rec = 12;
  let headOff = 0;
  for (const p of placed) {
    for (let i = 0; i < 4; i++) file[rec + i] = p.tag.charCodeAt(i);
    view.setUint32(rec + 4, p.sum);
    view.setUint32(rec + 8, p.offset);
    view.setUint32(rec + 12, p.data.length);
    rec += 16;
    file.set(p.data, p.offset);
    if (p.tag === 'head') headOff = p.offset;
  }
  const sum = checksum(file);
  const adj = (0xb1b0afba - sum) >>> 0;
  view.setUint32(headOff + 8, adj);
  return file;
}

/** Короткая подпись стиля по id. */
export function fontGenStyleLabel(id: FontGenStyleId): string {
  return FONTGEN_STYLES.find((s) => s.id === id)?.label ?? id;
}
