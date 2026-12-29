/**
 * Выделение, маски и эффекты по маске.
 *
 * Всё детерминированно и без внешних библиотек: маски — Float32Array
 * длины width*height в шкале 0..1 (1 — выбрано). Входные данные не
 * меняются: каждая функция отдаёт новый буфер.
 */
import { clamp, cloneImage, parseHex, type PixelImage } from './photo';
import { buildMask, maskToLayer } from './photoFx';

export type Mask = Float32Array;
export type SelectMode = 'point' | 'rect' | 'ellipse' | 'polygon' | 'color';
export type MaskCombine = 'replace' | 'add' | 'subtract' | 'intersect';
export type SelectEffect =
  | 'darken'
  | 'blur'
  | 'desaturate'
  | 'fill'
  | 'sharpen'
  | 'cutout'
  | 'delete'
  | 'mask_layer';

export interface SelectOptions {
  mode?: SelectMode;
  coord?: 'px' | 'pct';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: string | Array<[number, number] | { x: number; y: number }>;
  color?: string;
  tolerance?: number;
  contiguous?: boolean;
  stepTolerance?: number;
  invert?: boolean;
  feather?: number;
  refine?: number;
  decontaminate?: boolean;
  combine?: MaskCombine;
  baseMask?: Mask | null;
}

export interface WandOptions {
  x: number;
  y: number;
  tolerance?: number;
  contiguous?: boolean;
  stepTolerance?: number;
  invert?: boolean;
}

export interface ColorRangeOptions {
  color?: string;
  tolerance?: number;
  contiguous?: boolean;
  x?: number;
  y?: number;
  stepTolerance?: number;
  invert?: boolean;
}

export interface RefineOptions {
  radius?: number;
  eps?: number;
  shift?: number;
  feather?: number;
}

export interface ApplySelectionOptions {
  effect: SelectEffect;
  strength?: number;
  blur?: number;
  sharpen?: number;
  color?: string;
}

// ---------- общие помощники ----------

/** Порог альфы, ниже которого пиксель считается прозрачным для выделения. */
const ALPHA_MIN = 8;

export function optNum(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

export function optClamp(v: unknown, lo: number, hi: number, def: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return clamp(def, lo, hi);
  return clamp(v, lo, hi);
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function unit(v: number): number {
  return v > 0 ? (v < 1 ? v : 1) : 0;
}

export function dimsOf(img: PixelImage): { width: number; height: number; total: number } {
  const width = Number.isFinite(img?.width) && img.width > 0 ? Math.floor(img.width) : 0;
  const height = Number.isFinite(img?.height) && img.height > 0 ? Math.floor(img.height) : 0;
  return { width, height, total: width * height };
}

/** Копия маски нужной длины: NaN → 0, всё вне 0..1 обрезается. */
export function sanitizeMask(mask: Mask, total: number): Mask {
  const out = new Float32Array(total);
  if (!mask || !mask.length) return out;
  const n = Math.min(total, mask.length);
  for (let i = 0; i < n; i++) out[i] = unit(mask[i]);
  return out;
}

export function distRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/**
 * Один проход разделимого box-размытия плоскости (скользящее окно, O(N)).
 * Края продолжаются крайним пикселем, поэтому постоянная плоскость
 * остаётся постоянной.
 */
export function boxBlurPlane(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const n = width * height;
  const out = new Float32Array(Math.max(0, n));
  if (width <= 0 || height <= 0) return out;
  let s = src;
  if (s.length < n) {
    s = new Float32Array(n);
    s.set(src.subarray(0, Math.min(src.length, n)));
  }
  const r = Math.round(radius);
  if (!(r > 0)) {
    out.set(s.subarray(0, n));
    return out;
  }
  const tmp = new Float32Array(n);
  const win = 2 * r + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += s[row + clampInt(k, 0, width - 1)];
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / win;
      sum += s[row + clampInt(x + r + 1, 0, width - 1)] - s[row + clampInt(x - r, 0, width - 1)];
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clampInt(k, 0, height - 1) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = sum / win;
      sum +=
        tmp[clampInt(y + r + 1, 0, height - 1) * width + x] -
        tmp[clampInt(y - r, 0, height - 1) * width + x];
    }
  }
  return out;
}

/** Гауссоподобное размытие плоскости: три прохода box с радиусом radius/3. */
export function gaussianBlurPlane(
  src: Float32Array,
  width: number,
  height: number,
  radiusPx: number
): Float32Array {
  const n = Math.max(0, width * height);
  const r = Math.round(optClamp(radiusPx, 0, 64, 0));
  if (!n || !(r > 0)) return boxBlurPlane(src, width, height, 0);
  const br = Math.max(1, Math.round(r / 3));
  let cur = boxBlurPlane(src, width, height, br);
  cur = boxBlurPlane(cur, width, height, br);
  cur = boxBlurPlane(cur, width, height, br);
  return cur;
}

/**
 * Guided filter по цвету (диагональное упрощение без матрицы 3×3):
 * на каждый канал a_k = cov(I_k, p)/(var(I_k)+eps), b_k = mean(p)−a_k·mean(I_k),
 * q = mean_i(Σ_k (a_k·I_k + b_k)/3). Средние — box-окнами радиуса radius.
 * Ведущее изображение — премультиплицированные по альфе RGB в 0..1.
 */
export function guidedFilterMask(
  img: PixelImage,
  mask: Mask,
  radius: number,
  eps: number
): Float32Array {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const r = Math.round(clamp(optNum(radius, 4), 1, 16));
  const e = clamp(optNum(eps, 0.0016), 1e-6, 1);
  const data = img.data;
  const p = sanitizeMask(mask, total);
  const meanP = boxBlurPlane(p, width, height, r);
  const acc = new Float32Array(total);
  for (let k = 0; k < 3; k++) {
    const I = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const a = data[i * 4 + 3] / 255;
      I[i] = (data[i * 4 + k] / 255) * a;
    }
    const mI = boxBlurPlane(I, width, height, r);
    const ip = new Float32Array(total);
    const ii = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      ip[i] = I[i] * p[i];
      ii[i] = I[i] * I[i];
    }
    const mIp = boxBlurPlane(ip, width, height, r);
    const mII = boxBlurPlane(ii, width, height, r);
    const a = new Float32Array(total);
    const b = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const cov = mIp[i] - mI[i] * meanP[i];
      const vari = mII[i] - mI[i] * mI[i];
      const ak = cov / (Math.max(0, vari) + e);
      a[i] = ak;
      b[i] = meanP[i] - ak * mI[i];
    }
    const mA = boxBlurPlane(a, width, height, r);
    const mB = boxBlurPlane(b, width, height, r);
    for (let i = 0; i < total; i++) acc[i] += mA[i] * I[i] + mB[i];
  }
  const q = new Float32Array(total);
  for (let i = 0; i < total; i++) q[i] = clamp(acc[i] / 3, 0, 1);
  return q;
}

// ---------- точечные формы ----------

/**
 * Вес пикселя по расстоянию d до опорного цвета и допуску tolerance:
 * внутри области — от 1 до полутона у порога, за порогом — 0.
 */
function bandWeight(d: number, tol: number): number {
  if (!(d <= tol)) return 0;
  if (d <= 1e-6) return 1;
  const soft = Math.max(6, tol * 0.35);
  return clamp((tol - d) / soft, 0, 1);
}

/**
 * Magic wand: заливка от точки по 4-связности (или по всему кадру).
 * Пиксель проходит, если близок к цвету сида в пределах tolerance и, если
 * задан предыдущий сосед, близок к нему в пределах stepTolerance.
 */
export function magicWandMask(img: PixelImage, opts: WandOptions): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const out = new Float32Array(total);
  const o = opts ?? ({} as WandOptions);
  if (typeof o.x !== 'number' || !Number.isFinite(o.x)) return out;
  if (typeof o.y !== 'number' || !Number.isFinite(o.y)) return out;
  const data = img.data;
  const tol = optClamp(o.tolerance, 0, 255, 32);
  const stepTol = optClamp(o.stepTolerance, 0, 64, 12);
  const contiguous = o.contiguous !== false;
  const invert = o.invert === true;
  const sx = clamp(Math.floor(o.x), 0, width - 1);
  const sy = clamp(Math.floor(o.y), 0, height - 1);
  const seed = sy * width + sx;
  if (!(data[seed * 4 + 3] >= ALPHA_MIN)) return out;
  const r0 = data[seed * 4];
  const g0 = data[seed * 4 + 1];
  const b0 = data[seed * 4 + 2];

  if (contiguous) {
    const seen = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    seen[seed] = 1;
    out[seed] = 1;
    queue[tail++] = seed;
    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const y = (p / width) | 0;
      const ip = p * 4;
      const pr = data[ip];
      const pg = data[ip + 1];
      const pb = data[ip + 2];
      const visit = (q: number) => {
        if (seen[q]) return;
        const iq = q * 4;
        if (!(data[iq + 3] >= ALPHA_MIN)) return;
        const d0 = distRgb(data[iq], data[iq + 1], data[iq + 2], r0, g0, b0);
        if (d0 > tol) return;
        if (distRgb(data[iq], data[iq + 1], data[iq + 2], pr, pg, pb) > stepTol) return;
        seen[q] = 1;
        out[q] = bandWeight(d0, tol);
        queue[tail++] = q;
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
  } else {
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      if (!(data[i + 3] >= ALPHA_MIN)) continue;
      const d = distRgb(data[i], data[i + 1], data[i + 2], r0, g0, b0);
      if (d > tol) continue;
      out[p] = bandWeight(d, tol);
    }
  }

  if (invert) {
    for (let p = 0; p < total; p++) {
      if (!(data[p * 4 + 3] >= ALPHA_MIN)) {
        out[p] = 0;
        continue;
      }
      out[p] = 1 - out[p];
    }
  }
  return out;
}

/**
 * Цветовой диапазон: весь кадр (по умолчанию) или связная область от сида.
 * Прозрачные пиксели не выделяются; при инверсии они тоже остаются вне.
 */
export function colorRangeMask(img: PixelImage, opts: ColorRangeOptions = {}): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const out = new Float32Array(total);
  const o = opts ?? {};
  const hex = parseHex(typeof o.color === 'string' ? o.color : '#ffffff');
  const tr = hex[0];
  const tg = hex[1];
  const tb = hex[2];
  const tol = optClamp(o.tolerance, 0, 255, 40);
  const stepTol = optClamp(o.stepTolerance, 0, 64, 12);
  const invert = o.invert === true;
  const data = img.data;
  const hasSeed = typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y);
  const contiguous = o.contiguous === true && hasSeed;

  if (contiguous) {
    const sx = clamp(Math.floor(o.x as number), 0, width - 1);
    const sy = clamp(Math.floor(o.y as number), 0, height - 1);
    const seed = sy * width + sx;
    const seen = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const pass = (q: number): boolean => {
      const iq = q * 4;
      return data[iq + 3] >= ALPHA_MIN && distRgb(data[iq], data[iq + 1], data[iq + 2], tr, tg, tb) <= tol;
    };
    if (pass(seed)) {
      seen[seed] = 1;
      const is = seed * 4;
      out[seed] = bandWeight(distRgb(data[is], data[is + 1], data[is + 2], tr, tg, tb), tol);
      queue[tail++] = seed;
    }
    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const y = (p / width) | 0;
      const ip = p * 4;
      const visit = (q: number) => {
        if (seen[q]) return;
        if (!pass(q)) return;
        const iq = q * 4;
        if (distRgb(data[iq], data[iq + 1], data[iq + 2], data[ip], data[ip + 1], data[ip + 2]) > stepTol) return;
        seen[q] = 1;
        out[q] = bandWeight(distRgb(data[iq], data[iq + 1], data[iq + 2], tr, tg, tb), tol);
        queue[tail++] = q;
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
  } else {
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      if (!(data[i + 3] >= ALPHA_MIN)) continue;
      const d = distRgb(data[i], data[i + 1], data[i + 2], tr, tg, tb);
      if (d > tol) continue;
      out[p] = bandWeight(d, tol);
    }
  }

  if (invert) {
    for (let p = 0; p < total; p++) {
      if (!(data[p * 4 + 3] >= ALPHA_MIN)) {
        out[p] = 0;
        continue;
      }
      out[p] = 1 - out[p];
    }
  }
  return out;
}

/**
 * Полигон (лассо): scanline even-odd по центрам пикселей.
 * По умолчанию 4× суперсэмплинг по подпиксельным центрам — мягкий край
 * 0 / 0.25 / 0.5 / 0.75 / 1. При aa=false маска бинарная.
 */
export function polygonMask(
  width: number,
  height: number,
  points: Array<[number, number]>,
  opts: { aa?: boolean } = {}
): Mask {
  const w = Number.isFinite(width) && width > 0 ? Math.floor(width) : 0;
  const h = Number.isFinite(height) && height > 0 ? Math.floor(height) : 0;
  const out = new Float32Array(w * h);
  if (!w || !h) return out;
  const poly: Array<[number, number]> = [];
  if (Array.isArray(points)) {
    for (const p of points) {
      if (!Array.isArray(p)) continue;
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      poly.push([p[0], p[1]]);
      if (poly.length >= 2000) break;
    }
  }
  if (poly.length < 3) return out;

  const aa = opts?.aa !== false;
  const S = aa ? 2 : 1;
  const inv = 1 / (S * S);
  const edges: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a[1] === b[1]) continue;
    edges.push(a[0], a[1], b[0], b[1]);
  }
  const xs: number[] = [];
  const rowBuf = new Float32Array(w);
  for (let j = 0; j < h; j++) {
    for (let sj = 0; sj < S; sj++) {
      const y = j + (sj + 0.5) / S;
      xs.length = 0;
      for (let e = 0; e < edges.length; e += 4) {
        const x1 = edges[e];
        const y1 = edges[e + 1];
        const x2 = edges[e + 2];
        const y2 = edges[e + 3];
        if (y1 <= y === y2 <= y) continue;
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      let touched = false;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = xs[k];
        const xb = xs[k + 1];
        if (xb <= xa) continue;
        const i0 = Math.max(0, Math.floor(xa));
        const i1 = Math.min(w - 1, Math.floor(xb));
        for (let i = i0; i <= i1; i++) {
          for (let si = 0; si < S; si++) {
            const xc = i + (si + 0.5) / S;
            if (xc >= xa && xc < xb) {
              rowBuf[i] += inv;
              touched = true;
            }
          }
        }
      }
      if (!touched) continue;
      const base = j * w;
      for (let i = 0; i < w; i++) {
        const v = rowBuf[i];
        if (v !== 0) {
          out[base + i] += v;
          rowBuf[i] = 0;
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = unit(out[i]);
  return out;
}

/**
 * Маска формы: прямоугольник, эллипс или круг по rect.
 * Математика формы и сглаживания — из buildMask (photoFx), без дублирования.
 * Для 'point' rect задаёт описанный квадрат: круг вписан в него.
 */
export function shapeSelectionMask(
  width: number,
  height: number,
  shape: 'rect' | 'ellipse' | 'point',
  rect: { x: number; y: number; w: number; h: number },
  opts: { feather?: number } = {}
): Mask {
  const w = Number.isFinite(width) && width > 0 ? Math.floor(width) : 0;
  const h = Number.isFinite(height) && height > 0 ? Math.floor(height) : 0;
  if (!w || !h) return new Float32Array(0);
  const feather = clamp(optNum(opts?.feather, 0), 0, 64);
  let r = rect;
  let kind: 'rect' | 'ellipse' = 'ellipse';
  if (shape === 'rect') {
    kind = 'rect';
  } else if (shape === 'point') {
    const rx = optNum(rect?.x, 0);
    const ry = optNum(rect?.y, 0);
    const rw = optNum(rect?.w, 0);
    const rh = optNum(rect?.h, 0);
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;
    const d = Math.max(Math.abs(rw), Math.abs(rh));
    r = { x: cx - d / 2, y: cy - d / 2, w: d, h: d };
  }
  const stub: PixelImage = { data: new Uint8ClampedArray(0), width: w, height: h };
  return buildMask(stub, {
    kind: 'shape',
    shape: kind,
    rect: {
      x: optNum(r?.x, 0),
      y: optNum(r?.y, 0),
      w: optNum(r?.w, 0),
      h: optNum(r?.h, 0)
    },
    feather
  });
}

// ---------- операции над масками ----------

export function combineMask(a: Mask, b: Mask, op: MaskCombine): Mask {
  const la = a ? a.length : 0;
  const lb = b ? b.length : 0;
  const out = new Float32Array(la);
  for (let i = 0; i < la; i++) {
    const av = unit(a[i]);
    if (i >= lb) {
      out[i] = av;
      continue;
    }
    const bv = unit(b[i]);
    let v: number;
    if (op === 'add') v = av + bv - av * bv;
    else if (op === 'subtract') v = av * (1 - bv);
    else if (op === 'intersect') v = av * bv;
    else if (op === 'replace') v = bv;
    else v = av;
    out[i] = unit(v);
  }
  return out;
}

/** Сглаживание маски: три прохода box-размытия (мягкий край в пикселях). */
export function featherSelection(mask: Mask, width: number, height: number, radiusPx: number): Mask {
  const w = Number.isFinite(width) && width > 0 ? Math.floor(width) : 0;
  const h = Number.isFinite(height) && height > 0 ? Math.floor(height) : 0;
  const n = w * h;
  if (!n) return new Float32Array(0);
  const src = sanitizeMask(mask, n);
  const rad = clamp(optNum(radiusPx, 0), 0, 64);
  if (!(rad > 0)) return src;
  const r = Math.max(1, Math.round(rad / Math.sqrt(3)));
  let cur = src;
  for (let p = 0; p < 3; p++) cur = boxBlurPlane(cur, w, h, r);
  return cur;
}

/** Постоянное ли изображение (все пиксели одного цвета) — проверка за O(N). */
function isFlatImage(img: PixelImage, total: number): boolean {
  const d = img.data;
  if (!total) return true;
  const r0 = d[0];
  const g0 = d[1];
  const b0 = d[2];
  for (let p = 1; p < total; p++) {
    const i = p * 4;
    if (d[i] !== r0 || d[i + 1] !== g0 || d[i + 2] !== b0) return false;
  }
  return true;
}

/**
 * Уточнение края маски: edge-aware guided filter подтягивает границу
 * к реальному краю изображения, затем порог со сдвигом (shift > 0 — растёт,
 * < 0 — сжимается). Постоянное изображение и равномерная маска не меняются.
 */
export function refineMask(img: PixelImage, mask: Mask, opts: RefineOptions = {}): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const src = sanitizeMask(mask, total);
  const o = opts ?? {};
  const radius = Math.round(clamp(optNum(o.radius, 4), 1, 16));
  const eps = optClamp(o.eps, 0.0004, 0.01, 0.0016);
  const shift = optClamp(o.shift, -1, 1, 0);
  const feather = clamp(optNum(o.feather, 0), 0, 64);
  if (isFlatImage(img, total)) return src;
  const q = guidedFilterMask(img, src, radius, eps);
  const t = clamp(0.5 - shift * 0.4, 0.05, 0.95);
  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) out[i] = clamp((q[i] - t) / 0.08 + 0.5, 0, 1);
  if (feather > 0) return featherSelection(out, width, height, feather);
  return out;
}

/**
 * Очистка цветной каймы: на полупрозрачных пикселях (0.03 < α < 0.97)
 * оценивает локальный цвет фона и восстанавливает цвет переднего плана
 * F = (I − (1−α)·B) / max(α, 0.05). Уверенные пиксели не меняются.
 */
export function decontaminateImage(img: PixelImage, mask: Mask): PixelImage {
  const out = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return out;
  const data = img.data;
  const m = sanitizeMask(mask, total);
  const WINDOW = 3;
  const wPlane = new Float32Array(total);
  const planes = [new Float32Array(total), new Float32Array(total), new Float32Array(total)];
  let tr = 0;
  let tg = 0;
  let tb = 0;
  let tn = 0;
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const w = 1 - m[p];
    if (w > 0) {
      wPlane[p] = w;
      planes[0][p] = data[i] * w;
      planes[1][p] = data[i + 1] * w;
      planes[2][p] = data[i + 2] * w;
    }
    if (data[i + 3] < ALPHA_MIN) {
      tr += data[i];
      tg += data[i + 1];
      tb += data[i + 2];
      tn++;
    }
  }
  const mw = boxBlurPlane(wPlane, width, height, WINDOW);
  const mb0 = boxBlurPlane(planes[0], width, height, WINDOW);
  const mb1 = boxBlurPlane(planes[1], width, height, WINDOW);
  const mb2 = boxBlurPlane(planes[2], width, height, WINDOW);
  const gr = tn ? tr / tn : 255;
  const gg = tn ? tg / tn : 255;
  const gb = tn ? tb / tn : 255;
  for (let p = 0; p < total; p++) {
    const a = m[p];
    if (!(a > 0.03 && a < 0.97)) continue;
    const i = p * 4;
    let br: number;
    let bg: number;
    let bb: number;
    if (mw[p] >= 0.5) {
      const inv = 1 / mw[p];
      br = mb0[p] * inv;
      bg = mb1[p] * inv;
      bb = mb2[p] * inv;
    } else {
      br = gr;
      bg = gg;
      bb = gb;
    }
    const inv = 1 / Math.max(a, 0.05);
    out.data[i] = clamp((data[i] - (1 - a) * br) * inv, 0, 255);
    out.data[i + 1] = clamp((data[i + 1] - (1 - a) * bg) * inv, 0, 255);
    out.data[i + 2] = clamp((data[i + 2] - (1 - a) * bb) * inv, 0, 255);
  }
  return out;
}

// ---------- эффекты по маске ----------

interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function maskBBox(m: Float32Array, width: number, height: number): BBox | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (m[row + x] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * Применяет эффект внутри маски. Все эффекты, кроме cutout/delete/mask_layer,
 * сохраняют альфу; вне маски пиксели не меняются.
 */
export function applySelectionEffect(
  img: PixelImage,
  mask: Mask,
  opts: ApplySelectionOptions
): PixelImage {
  const out = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return out;
  const data = img.data;
  const m = sanitizeMask(mask, total);
  const effect = opts?.effect;
  const box = maskBBox(m, width, height);
  if (!box) return out;

  if (effect === 'mask_layer') return maskToLayer(img, m);

  if (effect === 'darken') {
    const strength = optClamp(opts.strength, 0, 1, 0.5);
    if (!(strength > 0)) return out;
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const p = y * width + x;
        const k = m[p] * strength;
        if (k <= 0) continue;
        const i = p * 4;
        const f = 1 - k * 0.75;
        out.data[i] = data[i] * f;
        out.data[i + 1] = data[i + 1] * f;
        out.data[i + 2] = data[i + 2] * f;
      }
    }
    return out;
  }

  if (effect === 'desaturate') {
    const strength = optClamp(opts.strength, 0, 1, 0.5);
    if (!(strength > 0)) return out;
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const p = y * width + x;
        const k = m[p] * strength;
        if (k <= 0) continue;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        out.data[i] = r + (lum - r) * k;
        out.data[i + 1] = g + (lum - g) * k;
        out.data[i + 2] = b + (lum - b) * k;
      }
    }
    return out;
  }

  if (effect === 'fill') {
    const strength = optClamp(opts.strength, 0, 1, 0.5);
    if (!(strength > 0)) return out;
    const [cr, cg, cb] = parseHex(typeof opts.color === 'string' ? opts.color : '#ffffff');
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const p = y * width + x;
        const k = m[p] * strength;
        if (k <= 0) continue;
        const i = p * 4;
        out.data[i] = data[i] * (1 - k) + cr * k;
        out.data[i + 1] = data[i + 1] * (1 - k) + cg * k;
        out.data[i + 2] = data[i + 2] * (1 - k) + cb * k;
      }
    }
    return out;
  }

  if (effect === 'blur') {
    const radius = Math.round(clamp(optNum(opts.blur, 8), 1, 64));
    const cx0 = Math.max(0, box.x0 - radius);
    const cy0 = Math.max(0, box.y0 - radius);
    const cx1 = Math.min(width - 1, box.x1 + radius);
    const cy1 = Math.min(height - 1, box.y1 + radius);
    const cw = cx1 - cx0 + 1;
    const ch = cy1 - cy0 + 1;
    const n = cw * ch;
    const pr = new Float32Array(n);
    const pg = new Float32Array(n);
    const pb = new Float32Array(n);
    const pa = new Float32Array(n);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const i = ((cy0 + y) * width + cx0 + x) * 4;
        const a = data[i + 3] / 255;
        const q = y * cw + x;
        pr[q] = data[i] * a;
        pg[q] = data[i + 1] * a;
        pb[q] = data[i + 2] * a;
        pa[q] = a;
      }
    }
    const br = gaussianBlurPlane(pr, cw, ch, radius);
    const bg = gaussianBlurPlane(pg, cw, ch, radius);
    const bb = gaussianBlurPlane(pb, cw, ch, radius);
    const ba = gaussianBlurPlane(pa, cw, ch, radius);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const q = y * cw + x;
        const p = (cy0 + y) * width + cx0 + x;
        const k = m[p];
        if (k <= 0) continue;
        const i = p * 4;
        if (!(data[i + 3] >= ALPHA_MIN)) continue;
        const den = ba[q];
        let sr = data[i];
        let sg = data[i + 1];
        let sb = data[i + 2];
        if (den > 1e-3) {
          sr = br[q] / den;
          sg = bg[q] / den;
          sb = bb[q] / den;
        }
        out.data[i] = data[i] * (1 - k) + clamp(sr, 0, 255) * k;
        out.data[i + 1] = data[i + 1] * (1 - k) + clamp(sg, 0, 255) * k;
        out.data[i + 2] = data[i + 2] * (1 - k) + clamp(sb, 0, 255) * k;
      }
    }
    return out;
  }

  if (effect === 'sharpen') {
    const amount = clamp(optNum(opts.sharpen, 0.6), 0, 2);
    if (!(amount > 0)) return out;
    const weight = Math.min(1, amount);
    const sx0 = Math.max(0, box.x0 - 1);
    const sy0 = Math.max(0, box.y0 - 1);
    const sx1 = Math.min(width - 1, box.x1 + 1);
    const sy1 = Math.min(height - 1, box.y1 + 1);
    const lum = (i: number): number =>
      (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    for (let y = sy0; y <= sy1; y++) {
      for (let x = sx0; x <= sx1; x++) {
        const p = y * width + x;
        const k = m[p] * weight;
        if (k <= 0) continue;
        const i = p * 4;
        // Unsharp 3×3 по яркости: среднее окрестности вокруг пикселя.
        let acc = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            acc += lum((yy * width + xx) * 4);
            cnt++;
          }
        }
        const l = lum(i);
        const d = l - acc / (cnt || 1);
        if (Math.abs(d) < 0.02) continue;
        const delta = clamp(d * amount, -0.12, 0.12) * 255 * k;
        out.data[i] = clamp(data[i] + delta, 0, 255);
        out.data[i + 1] = clamp(data[i + 1] + delta, 0, 255);
        out.data[i + 2] = clamp(data[i + 2] + delta, 0, 255);
      }
    }
    return out;
  }

  if (effect === 'cutout' || effect === 'delete') {
    // Защита от «удалить весь кадр»: если маска накрывает почти все непрозрачные
    // пиксели, операция пропускается (картинка не портится).
    let opaque = 0;
    let covered = 0;
    for (let p = 0; p < total; p++) {
      if (!(data[p * 4 + 3] >= ALPHA_MIN)) continue;
      opaque++;
      if (m[p] >= 0.5) covered++;
    }
    if (opaque > 0 && covered / opaque > 0.995) return out;
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      if (!(data[i + 3] > 0)) continue;
      const k = m[p];
      const a = (data[i + 3] / 255) * (effect === 'cutout' ? k : 1 - k);
      out.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
    }
    return out;
  }

  return out;
}

// ---------- точки полигона ----------

/** Точки полигона из JSON-массива пар/объектов или строки «x,y x,y». */
export function parsePoints(
  raw: string | Array<[number, number] | { x: number; y: number }>
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const pushPair = (a: unknown, b: unknown) => {
    if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
      out.push([a, b]);
    }
  };
  const fromArray = (arr: unknown[]): Array<[number, number]> => {
    const res: Array<[number, number]> = [];
    for (const item of arr) {
      if (Array.isArray(item)) {
        if (typeof item[0] === 'number' && typeof item[1] === 'number' && Number.isFinite(item[0]) && Number.isFinite(item[1])) {
          res.push([item[0], item[1]]);
        }
      } else if (item && typeof item === 'object') {
        const o = item as { x?: unknown; y?: unknown };
        if (typeof o.x === 'number' && typeof o.y === 'number' && Number.isFinite(o.x) && Number.isFinite(o.y)) {
          res.push([o.x, o.y]);
        }
      }
    }
    return res;
  };

  if (Array.isArray(raw)) return fromArray(raw);
  if (typeof raw !== 'string') return out;
  const s = raw.trim();
  if (!s) return out;
  if (s.startsWith('[') || s.startsWith('{')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return fromArray(parsed);
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { points?: unknown[] }).points)) {
        return fromArray((parsed as { points: unknown[] }).points);
      }
    } catch {
      // Не JSON — разбираем как строку «x,y x,y».
    }
  }
  const tokens = s.split(/[\s;]+/).filter((t) => t.length > 0);
  let matched = 0;
  for (const tok of tokens) {
    const parts = tok.split(',');
    if (parts.length < 2) continue;
    const x = parseFloat(parts[0]);
    const y = parseFloat(parts[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pushPair(x, y);
      matched++;
    }
  }
  if (matched > 0) return out;
  // Последний шанс: вытащить все числа и разбить на пары.
  const nums = (s.match(/-?\d+(?:\.\d+)?/g) ?? []).map((t) => parseFloat(t));
  for (let i = 0; i + 1 < nums.length; i += 2) pushPair(nums[i], nums[i + 1]);
  return out;
}

// ---------- сборка выделения ----------

function applyInvert(m: Mask, alphaExcluded: boolean, img: PixelImage): Mask {
  const { total } = dimsOf(img);
  const data = img.data;
  const out = new Float32Array(m.length);
  for (let p = 0; p < m.length; p++) {
    if (alphaExcluded && p < total && !(data[p * 4 + 3] >= ALPHA_MIN)) {
      out[p] = 0;
      continue;
    }
    out[p] = 1 - unit(m[p]);
  }
  return out;
}

/**
 * Полное выделение по параметрам: форма/точка/полигон/цвет → интриг →
 * инверсия → feather → refine → combine с baseMask.
 */
export function buildSelection(img: PixelImage, opts: SelectOptions = {}): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const o = opts ?? {};
  const mode: SelectMode = o.mode ?? 'point';
  const pct = o.coord === 'pct';
  const sx = pct ? (optNum(o.x, 0) / 100) * width : optNum(o.x, 0);
  const sy = pct ? (optNum(o.y, 0) / 100) * height : optNum(o.y, 0);
  const sw = pct ? (optNum(o.w, 0) / 100) * width : optNum(o.w, 0);
  const sh = pct ? (optNum(o.h, 0) / 100) * height : optNum(o.h, 0);
  const finiteXY = typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y);
  let mask: Mask = new Float32Array(total);
  let alphaExcluded = false;

  if (mode === 'point') {
    if (!finiteXY) return new Float32Array(total);
    const tol = optClamp(o.tolerance, 0, 255, 32);
    mask = magicWandMask(img, {
      x: sx,
      y: sy,
      tolerance: tol,
      contiguous: o.contiguous !== false,
      stepTolerance: o.stepTolerance,
      invert: false
    });
    alphaExcluded = true;
  } else if (mode === 'color') {
    const tol = optClamp(o.tolerance, 0, 255, 32);
    mask = colorRangeMask(img, {
      color: o.color,
      tolerance: tol,
      contiguous: o.contiguous === true,
      x: finiteXY ? sx : undefined,
      y: finiteXY ? sy : undefined,
      stepTolerance: o.stepTolerance,
      invert: false
    });
    alphaExcluded = true;
  } else if (mode === 'rect' || mode === 'ellipse') {
    if (!(sw > 0) || !(sh > 0)) return new Float32Array(total);
    mask = shapeSelectionMask(width, height, mode, { x: sx, y: sy, w: sw, h: sh }, { feather: 0 });
  } else if (mode === 'polygon') {
    const pts = parsePoints(o.points ?? []);
    if (pts.length < 3) return new Float32Array(total);
    const scaled: Array<[number, number]> = pct ? pts.map((p) => [(p[0] / 100) * width, (p[1] / 100) * height]) : pts;
    mask = polygonMask(width, height, scaled, { aa: true });
  } else {
    return new Float32Array(total);
  }

  if (o.invert === true) mask = applyInvert(mask, alphaExcluded, img);

  const feather = clamp(optNum(o.feather, 0), 0, 64);
  if (feather > 0) mask = featherSelection(mask, width, height, feather);

  const refine = optClamp(o.refine, 0, 1, 0);
  if (refine > 0) {
    const radius = 2 + Math.round(refine * 6);
    const eps = 0.0004 + (0.0036 - 0.0004) * refine;
    mask = refineMask(img, mask, { radius, eps, shift: 0 });
  }

  const combine: MaskCombine = o.combine ?? 'replace';
  if (combine !== 'replace' && o.baseMask) {
    mask = combineMask(o.baseMask, mask, combine);
  }
  return sanitizeMask(mask, total);
}
