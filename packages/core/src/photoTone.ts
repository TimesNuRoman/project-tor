/**
 * Тоновая коррекция фотографии: кривые, уровни, экспозиция, контраст,
 * тени и света, clarity, локальный HDR, dehaze и автотон.
 *
 * Всё считается детерминированно над буфером RGBA, без внешних библиотек.
 * Вход не мутируется, полностью прозрачные пиксели (alpha = 0) остаются
 * как были. Здесь же живёт общий слой размытия и санитайзеров, которым
 * пользуется photoDetail.ts.
 */
import { clamp, cloneImage, type PixelImage } from './photo';

// ---------- санитайзеры и размеры ----------

/** Число из опций: NaN и не-число дают дефолт, ±Infinity упирается в границу. */
export function numOpt(v: unknown, def: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return clamp(def, lo, hi);
  return clamp(v, lo, hi);
}

/** Число из опций в диапазоне 0..1. */
export function unit01(v: unknown, def = 0): number {
  return numOpt(v, def, 0, 1);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && !Number.isNaN(v);
}

/** Размеры, по которым реально можно работать: буфер короче w*h*4 обрезается. */
export interface ImageDims {
  width: number;
  height: number;
  total: number;
}

function toSide(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export function imgDims(img: PixelImage): ImageDims {
  const width = toSide(img.width);
  const height = toSide(img.height);
  const len = img.data ? img.data.length : 0;
  let total = width * height;
  if (total * 4 > len) total = Math.floor(len / 4);
  const h = width > 0 ? Math.floor(total / width) : 0;
  const t = width * h;
  return { width, height: h, total: t };
}

/** Масштаб радиусов от кадра: 0.25 на маленьких, 4 на больших. */
export function scaleOf(img: PixelImage): number {
  const d = imgDims(img);
  return clamp(Math.min(d.width, d.height) / 1000, 0.25, 4);
}

/**
 * Веса для пространственных шагов при прозрачности: alpha/255.
 * null — все пиксели непрозрачны, веса не нужны.
 */
export function scanAlphaWeights(data: Uint8ClampedArray, total: number): Float32Array | null {
  let has = false;
  for (let i = 0, p = 3; i < total; i++, p += 4) {
    if (data[p] !== 255) {
      has = true;
      break;
    }
  }
  if (!has) return null;
  const weights = new Float32Array(total);
  for (let i = 0, p = 3; i < total; i++, p += 4) weights[i] = data[p] / 255;
  return weights;
}

function fitFloat(src: Float32Array, n: number): Float32Array {
  if (src.length === n) return src;
  const out = new Float32Array(n);
  const m = Math.min(n, src.length);
  for (let i = 0; i < m; i++) out[i] = src[i];
  return out;
}

// ---------- общий слой размытия ----------

function blurPasses(input: Float32Array, w: number, h: number, r: number, passes: number): Float32Array {
  const n = w * h;
  const cur = new Float32Array(n);
  cur.set(input.length === n ? input : input.subarray(0, Math.min(n, input.length)));
  const tmp = new Float32Array(n);
  const pref = new Float64Array(Math.max(w, h) + 1);
  // границы окна и обратные длины считаем один раз на проход
  const xLo = new Int32Array(w);
  const xHi = new Int32Array(w);
  const xInv = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    const a = x - r < 0 ? 0 : x - r;
    const b = x + r >= w ? w - 1 : x + r;
    xLo[x] = a;
    xHi[x] = b + 1;
    xInv[x] = 1 / (b - a + 1);
  }
  const yLo = new Int32Array(h);
  const yHi = new Int32Array(h);
  const yInv = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    const a = y - r < 0 ? 0 : y - r;
    const b = y + r >= h ? h - 1 : y + r;
    yLo[y] = a;
    yHi[y] = b + 1;
    yInv[y] = 1 / (b - a + 1);
  }
  for (let pass = 0; pass < passes; pass++) {
    // by rows
    for (let y = 0; y < h; y++) {
      const row = y * w;
      pref[0] = 0;
      for (let x = 0; x < w; x++) pref[x + 1] = pref[x] + cur[row + x];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = (pref[xHi[x]] - pref[xLo[x]]) * xInv[x];
      }
    }
    // by columns
    for (let x = 0; x < w; x++) {
      pref[0] = 0;
      for (let y = 0; y < h; y++) pref[y + 1] = pref[y] + tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        cur[y * w + x] = (pref[yHi[y]] - pref[yLo[y]]) * yInv[y];
      }
    }
  }
  return cur;
}

/**
 * Сепарабельное box-размытие за O(N) через интегральные суммы.
 * weights (0..1) — альфа: полупрозрачные пиксели считаются по нормализованному
 * среднему весов, чтобы скрытые прозрачные пиксели не давали тёмную кайму.
 */
export function boxBlurFloat(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  passes = 2,
  weights: Float32Array | null = null
): Float32Array {
  const W = Math.floor(w);
  const H = Math.floor(h);
  if (!(W > 0) || !(H > 0)) return new Float32Array(0);
  const n = W * H;
  const rr = Math.max(1, Math.floor(Number.isFinite(r) ? r : 1));
  const pp = passes === undefined ? 2 : Math.max(1, Math.floor(Number.isFinite(passes) ? passes : 2));
  const input = fitFloat(src, n);
  if (!weights) return blurPasses(input, W, H, rr, pp);
  const wt = fitFloat(weights, n);
  const weighted = new Float32Array(n);
  for (let i = 0; i < n; i++) weighted[i] = input[i] * wt[i];
  const bl = blurPasses(weighted, W, H, rr, pp);
  const bw = blurPasses(wt, W, H, rr, pp);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = bw[i] > 1e-6 ? bl[i] / bw[i] : input[i];
  return out;
}

/**
 * Быстрая база для больших радиусов: малый радиус — box-размытие,
 * большой — даунсэмпл блоками s×s, размытие на мелкой сетке и билинейный
 * апсемпл. Итог O(N) при любом радиусе.
 */
export function blurLumaFast(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  weights: Float32Array | null = null
): Float32Array {
  const W = Math.floor(w);
  const H = Math.floor(h);
  if (!(W > 0) || !(H > 0)) return new Float32Array(0);
  const rr = Math.max(1, Math.floor(Number.isFinite(r) ? r : 1));
  if (rr <= 16) return boxBlurFloat(src, W, H, rr, 2, weights);
  const n = W * H;
  const input = fitFloat(src, n);
  const wt = weights ? fitFloat(weights, n) : null;
  const maxS = Math.max(2, Math.floor(Math.min(W, H) / 8));
  const s = clamp(Math.ceil(rr / 8), 2, maxS);
  const dw = Math.max(1, Math.ceil(W / s));
  const dh = Math.max(1, Math.ceil(H / s));
  const smallV = new Float32Array(dw * dh);
  const smallW = wt ? new Float32Array(dw * dh) : null;
  for (let by = 0; by < dh; by++) {
    const y0 = by * s;
    const y1 = Math.min(H, y0 + s);
    for (let bx = 0; bx < dw; bx++) {
      const x0 = bx * s;
      const x1 = Math.min(W, x0 + s);
      let sum = 0;
      let sumW = 0;
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * W;
        for (let x = x0; x < x1; x++) {
          const i = row + x;
          if (wt) {
            const wv = wt[i];
            sum += input[i] * wv;
            sumW += wv;
          } else {
            sum += input[i];
          }
          cnt++;
        }
      }
      const bi = by * dw + bx;
      const c = cnt > 0 ? cnt : 1;
      if (wt && smallW) {
        smallV[bi] = sumW > 1e-6 ? sum / sumW : 0;
        smallW[bi] = sumW / c;
      } else {
        smallV[bi] = sum / c;
      }
    }
  }
  const rs = Math.max(1, Math.round(rr / s));
  const bV = boxBlurFloat(smallV, dw, dh, rs, 2, null);
  const bW = smallW ? boxBlurFloat(smallW, dw, dh, rs, 2, null) : null;
  const out = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) / s - 0.5;
    const yf = Math.floor(fy);
    const ty = fy - yf;
    const ya = clamp(yf, 0, dh - 1);
    const yb = clamp(yf + 1, 0, dh - 1);
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) / s - 0.5;
      const xf = Math.floor(fx);
      const tx = fx - xf;
      const xa = clamp(xf, 0, dw - 1);
      const xb = clamp(xf + 1, 0, dw - 1);
      const i00 = ya * dw + xa;
      const i10 = ya * dw + xb;
      const i01 = yb * dw + xa;
      const i11 = yb * dw + xb;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const idx = y * W + x;
      if (bW) {
        const num =
          bV[i00] * bW[i00] * w00 + bV[i10] * bW[i10] * w10 + bV[i01] * bW[i01] * w01 + bV[i11] * bW[i11] * w11;
        const den = bW[i00] * w00 + bW[i10] * w10 + bW[i01] * w01 + bW[i11] * w11;
        out[idx] = den > 1e-6 ? num / den : input[idx];
      } else {
        out[idx] = bV[i00] * w00 + bV[i10] * w10 + bV[i01] * w01 + bV[i11] * w11;
      }
    }
  }
  return out;
}

// ---------- кривые (Fritsch–Carlson → LUT 256) ----------

export interface CurvePoint {
  x: number;
  y: number;
}

interface PreparedCurve {
  xs: number[];
  ys: number[];
  ms: number[];
  identity: boolean;
}

/** Готовит кривую: чистка, сортировка, дубли, кромки, наклоны. null — идентичность. */
function prepareCurve(points: unknown): PreparedCurve | null {
  if (!Array.isArray(points)) return null;
  const raw: { x: number; y: number; i: number }[] = [];
  for (let i = 0; i < points.length; i++) {
    const p: unknown = points[i];
    if (!isRecord(p)) continue;
    const x = p.x;
    const y = p.y;
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    if (Number.isNaN(x) || Number.isNaN(y)) continue;
    raw.push({ x: clamp(x, 0, 255), y: clamp(y, 0, 255), i });
  }
  if (raw.length < 2) return null;
  raw.sort((a, b) => a.x - b.x || a.i - b.i);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of raw) {
    if (xs.length > 0 && xs[xs.length - 1] === p.x) ys[ys.length - 1] = p.y;
    else {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  if (xs.length < 2) return null;
  if (xs[0] > 0) {
    xs.unshift(0);
    ys.unshift(ys[0]);
  }
  if (xs[xs.length - 1] < 255) {
    xs.push(255);
    ys.push(ys[ys.length - 1]);
  }
  let identity = true;
  for (let i = 0; i < xs.length; i++) {
    if (Math.abs(ys[i] - xs[i]) > 1e-12) {
      identity = false;
      break;
    }
  }
  const n = xs.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const hi = xs[i + 1] - xs[i];
    h.push(hi);
    d.push((ys[i + 1] - ys[i]) / hi);
  }
  const ms: number[] = new Array(n).fill(0);
  ms[0] = d[0];
  ms[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      ms[i] = 0;
    } else {
      const h0 = h[i - 1];
      const h1 = h[i];
      ms[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
    }
  }
  // ограничение наклонов: без выбросов между узлами
  for (let i = 0; i < n; i++) {
    let lim = Infinity;
    if (i > 0) lim = Math.min(lim, 3 * Math.abs(d[i - 1]));
    if (i < n - 1) lim = Math.min(lim, 3 * Math.abs(d[i]));
    const sign = ms[i] < 0 ? -1 : 1;
    ms[i] = sign * Math.min(Math.abs(ms[i]), lim);
  }
  return { xs, ys, ms, identity };
}

function evalPrepared(c: PreparedCurve, x: number): number {
  const xx = clamp(x, 0, 255);
  if (c.identity) return xx;
  const { xs, ys, ms } = c;
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= xx) lo = mid;
    else hi = mid;
  }
  const hh = xs[hi] - xs[lo];
  const t = (xx - xs[lo]) / hh;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const y = h00 * ys[lo] + h10 * hh * ms[lo] + h01 * ys[hi] + h11 * hh * ms[hi];
  return clamp(y, 0, 255);
}

/** Непрерывная монотонная кривая (Fritsch–Carlson) в точке x ∈ [0,255]. */
export function evalCurve(points: CurvePoint[] | undefined, x: number): number {
  const c = prepareCurve(points);
  if (!c) return clamp(x, 0, 255);
  return evalPrepared(c, x);
}

function buildLutFromPrepared(c: PreparedCurve | null): Uint8Array {
  const lut = new Uint8Array(256);
  if (!c) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  for (let k = 0; k < 256; k++) lut[k] = clamp(Math.round(evalPrepared(c, k)), 0, 255);
  return lut;
}

/** LUT 256 из точек; при < 2 точках и вырожденной кривой — таблица идентичности. */
export function buildCurveLut(points: CurvePoint[] | undefined): Uint8Array {
  return buildLutFromPrepared(prepareCurve(points));
}

function isIdentityLut(lut: Uint8Array): boolean {
  for (let i = 0; i < 256; i++) if (lut[i] !== i) return false;
  return true;
}

// ---------- уровни, экспозиция, контраст, сборка LUT ----------

export interface LevelsOptions {
  inBlack?: number;
  inWhite?: number;
  gamma?: number;
  outBlack?: number;
  outWhite?: number;
}

interface NormLevels {
  inBlack: number;
  inWhite: number;
  gamma: number;
  outBlack: number;
  outWhite: number;
  active: boolean;
}

function normalizeLevels(levels?: LevelsOptions): NormLevels {
  const lv = isRecord(levels) ? levels : {};
  const inBlack = numOpt(lv.inBlack, 0, 0, 255);
  const inWhite = numOpt(lv.inWhite, 255, 0, 255);
  const gamma = numOpt(lv.gamma, 1, 0.1, 10);
  const outBlack = numOpt(lv.outBlack, 0, 0, 255);
  const outWhite = numOpt(lv.outWhite, 255, 0, 255);
  const active =
    inWhite - inBlack >= 1 &&
    (inBlack !== 0 || inWhite !== 255 || gamma !== 1 || outBlack !== 0 || outWhite !== 255);
  return { inBlack, inWhite, gamma, outBlack, outWhite, active };
}

function applyLevels(v: number, lv: NormLevels): number {
  let t = clamp((v - lv.inBlack) / (lv.inWhite - lv.inBlack), 0, 1);
  if (lv.gamma !== 1) t = Math.pow(t, 1 / lv.gamma);
  return clamp(lv.outBlack + t * (lv.outWhite - lv.outBlack), 0, 255);
}

function srgbDecode(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function srgbEncode(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function contrastPoints(c: number): CurvePoint[] {
  return [
    { x: 0, y: 0 },
    { x: 64, y: 64 - 30 * c },
    { x: 191, y: 191 + 30 * c },
    { x: 255, y: 255 }
  ];
}

export interface ToneCurves {
  rgb?: CurvePoint[];
  r?: CurvePoint[];
  g?: CurvePoint[];
  b?: CurvePoint[];
  luma?: CurvePoint[];
}

interface ToneLuts {
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
  active: boolean;
}

function buildToneLuts(
  exposure: number,
  contrast: number,
  lv: NormLevels,
  curves: ToneCurves | undefined
): ToneLuts {
  const rgbC = curves ? prepareCurve(curves.rgb) : null;
  const rC = curves ? prepareCurve(curves.r) : null;
  const gC = curves ? prepareCurve(curves.g) : null;
  const bC = curves ? prepareCurve(curves.b) : null;
  const hasRgb = !!rgbC && !rgbC.identity;
  const hasR = !!rC && !rC.identity;
  const hasG = !!gC && !gC.identity;
  const hasB = !!bC && !bC.identity;
  const active = exposure !== 0 || contrast !== 0 || lv.active || hasRgb || hasR || hasG || hasB;
  const lutR = new Uint8Array(256);
  const lutG = new Uint8Array(256);
  const lutB = new Uint8Array(256);
  if (!active) {
    for (let i = 0; i < 256; i++) {
      lutR[i] = i;
      lutG[i] = i;
      lutB[i] = i;
    }
    return { r: lutR, g: lutG, b: lutB, active: false };
  }
  const cPts = contrast !== 0 ? prepareCurve(contrastPoints(contrast)) : null;
  const factor = Math.pow(2, exposure);
  for (let i = 0; i < 256; i++) {
    let v = i;
    if (exposure !== 0) v = srgbEncode(clamp(srgbDecode(v / 255) * factor, 0, 1)) * 255;
    if (cPts) v = evalPrepared(cPts, v);
    if (lv.active) v = applyLevels(v, lv);
    if (hasRgb && rgbC) v = evalPrepared(rgbC, v);
    let vr = v;
    let vg = v;
    let vb = v;
    if (hasR && rC) vr = evalPrepared(rC, vr);
    if (hasG && gC) vg = evalPrepared(gC, vg);
    if (hasB && bC) vb = evalPrepared(bC, vb);
    lutR[i] = clamp(Math.round(vr), 0, 255);
    lutG[i] = clamp(Math.round(vg), 0, 255);
    lutB[i] = clamp(Math.round(vb), 0, 255);
  }
  return { r: lutR, g: lutG, b: lutB, active: true };
}

function applyLuts(data: Uint8ClampedArray, total: number, luts: ToneLuts): void {
  if (!luts.active) return;
  const lr = luts.r;
  const lg = luts.g;
  const lb = luts.b;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    data[p] = lr[data[p]];
    data[p + 1] = lg[data[p + 1]];
    data[p + 2] = lb[data[p + 2]];
  }
}

function applyLumaLut(data: Uint8ClampedArray, total: number, lut: Uint8Array): void {
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const l = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    const idx = clamp(Math.round(l), 0, 255);
    const delta = lut[idx] - l;
    if (delta === 0) continue;
    // Uint8ClampedArray сам зажимает в 0..255 и округляет
    data[p] = data[p] + delta;
    data[p + 1] = data[p + 1] + delta;
    data[p + 2] = data[p + 2] + delta;
  }
}

// ---------- пространственные шаги ----------

function lumaNorm(data: Uint8ClampedArray, total: number): Float32Array {
  const out = new Float32Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    out[i] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
  }
  return out;
}

/** Яркостная карта 0..1 в Float32 по буферу RGBA. */
export function buildLuma(data: Uint8ClampedArray, total: number): Float32Array {
  return lumaNorm(data, total);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function applyLocalHdr(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  total: number,
  strength: number,
  detail: number,
  radius: number | undefined,
  weights: Float32Array | null
): void {
  const minSide = Math.min(w, h);
  const rRaw = radius === undefined ? 0.06 * minSide : radius;
  const rH = clamp(Math.round(numOpt(rRaw, 0.06 * minSide, 4, 96)), 4, 96);
  const L = lumaNorm(data, total);
  const base = blurLumaFast(L, w, h, rH, weights);
  const k = strength * 0.6;
  const dGain = 1 + detail * 0.8;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const l = L[i];
    if (l < 0.004) continue;
    const d = l - base[i];
    const b2 = 0.5 + (base[i] - 0.5) * (1 - k);
    const lp = clamp(b2 + d * dGain, 0, 1);
    const gain = clamp(lp / Math.max(l, 1e-3), 0.25, 4);
    if (gain === 1) continue;
    data[p] = data[p] * gain;
    data[p + 1] = data[p + 1] * gain;
    data[p + 2] = data[p + 2] * gain;
  }
}

function applyClarity(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  total: number,
  clarity: number,
  weights: Float32Array | null
): void {
  const rC = clamp(Math.round(0.02 * Math.min(w, h)), 2, 48);
  const L = lumaNorm(data, total);
  const base = blurLumaFast(L, w, h, rC, weights);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const b = base[i];
    const wMid = clamp(4 * b * (1 - b), 0, 1);
    const delta = clarity * 0.7 * (L[i] - b) * wMid;
    if (delta === 0) continue;
    const db = delta * 255;
    data[p] = data[p] + db;
    data[p + 1] = data[p + 1] + db;
    data[p + 2] = data[p + 2] + db;
  }
}

function applyShadowsHighlights(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  total: number,
  shadows: number,
  highlights: number,
  weights: Float32Array | null
): void {
  const rSH = clamp(Math.round(0.01 * Math.min(w, h)), 2, 32);
  // маску и размытие считаем только для активной стороны
  let bS: Float32Array | null = null;
  if (shadows !== 0) {
    const wS = new Float32Array(total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const l = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
      wS[i] = 1 - smoothstep(0, 0.55, l);
    }
    bS = boxBlurFloat(wS, w, h, rSH, 2, weights);
  }
  let bH: Float32Array | null = null;
  if (highlights !== 0) {
    const wH = new Float32Array(total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const l = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
      wH[i] = smoothstep(0.45, 1, l);
    }
    bH = boxBlurFloat(wH, w, h, rSH, 2, weights);
  }
  const kS = shadows * 0.55;
  const kH = highlights * 0.45;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const sM = bS ? bS[i] : 0;
    const hM = bH ? bH[i] : 0;
    if (sM <= 0 && hM <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const pos = p + c;
      let v = data[pos] / 255;
      if (shadows > 0) v += kS * sM * (1 - v);
      else if (shadows < 0) v += kS * sM * v;
      if (highlights > 0) v += kH * hM * (1 - v);
      else if (highlights < 0) v += kH * hM * v;
      data[pos] = v * 255;
    }
  }
}

const HAZE_A0: [number, number, number] = [0.82, 0.85, 0.88];

function applyDehaze(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  total: number,
  dehaze: number,
  weights: Float32Array | null
): void {
  if (dehaze < 0) {
    const k = -dehaze;
    const lift = 0.12 * k;
    const keep = 1 - lift;
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      if (data[p + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const pos = p + c;
        let v = data[pos] / 255;
        v = v + k * 0.35 * (HAZE_A0[c] - v);
        v = lift + v * keep;
        data[pos] = v * 255;
      }
    }
    return;
  }
  // dehaze > 0: тёмный канал с эрозией 3×3
  const dark = new Float32Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    dark[i] = r < g ? (r < b ? r : b) : g < b ? g : b;
  }
  const tmp = new Float32Array(total);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = dark[row + (x > 0 ? x - 1 : 0)];
      const b = dark[row + x];
      const c = dark[row + (x + 1 < w ? x + 1 : w - 1)];
      tmp[row + x] = a < b ? (a < c ? a : c) : b < c ? b : c;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : 0) * w;
    const mid = y * w;
    const dn = (y + 1 < h ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      const a = tmp[up + x];
      const b = tmp[mid + x];
      const c = tmp[dn + x];
      dark[mid + x] = a < b ? (a < c ? a : c) : b < c ? b : c;
    }
  }
  // атмосферный свет A: средний RGB самых «тёмных по каналу» пикселей
  const hist = new Uint32Array(256);
  let opaque = 0;
  for (let i = 0; i < total; i++) {
    if (weights && weights[i] <= 0) continue;
    const bin = clamp(Math.floor(dark[i] * 255), 0, 255);
    hist[bin]++;
    opaque++;
  }
  if (opaque === 0) return;
  let tA = -1;
  let cum = 0;
  const need = opaque * 0.001;
  for (let t = 255; t >= 0; t--) {
    cum += hist[t];
    if (cum >= need) {
      tA = t;
      break;
    }
  }
  if (tA < 0) return;
  const thr = tA / 255;
  const stride = Math.max(1, Math.floor(total / 200000));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let cnt = 0;
  for (let i = 0; i < total; i += stride) {
    if (weights && weights[i] <= 0) continue;
    if (dark[i] >= thr) {
      const p = i * 4;
      sr += data[p] / 255;
      sg += data[p + 1] / 255;
      sb += data[p + 2] / 255;
      cnt++;
    }
  }
  if (cnt === 0) return;
  const ar = sr / cnt;
  const ag = sg / cnt;
  const ab = sb / cnt;
  const minA = Math.min(ar, ag, ab);
  if (minA < 0.05) return;
  const t0 = 0.1;
  const tMap = new Float32Array(total);
  const invMinA = 0.95 / Math.max(minA, 1e-6);
  for (let i = 0; i < total; i++) tMap[i] = clamp(1 - invMinA * dark[i], t0, 1);
  const rT = clamp(Math.round(0.01 * Math.min(w, h)), 1, 16);
  const tB = boxBlurFloat(tMap, w, h, rT, 2, weights);
  const aArr: [number, number, number] = [ar, ag, ab];
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const invT = 1 / Math.max(tB[i], t0);
    for (let c = 0; c < 3; c++) {
      const pos = p + c;
      const v = data[pos] / 255;
      const j = (v - aArr[c]) * invT + aArr[c];
      data[pos] = (v + dehaze * (j - v)) * 255;
    }
  }
}

// ---------- автотон ----------

export interface AutoToneResult {
  inBlack: number;
  inWhite: number;
  gamma: number;
  shadows: number;
  highlights: number;
  contrast: number;
  exposure: number;
}

function autoDefaults(): AutoToneResult {
  return { inBlack: 0, inWhite: 255, gamma: 1, shadows: 0, highlights: 0, contrast: 0, exposure: 0 };
}

/** Только анализ: считает точки уровней, гамму и подсказки по гистограмме. */
export function autoTone(img: PixelImage): AutoToneResult {
  const { total } = imgDims(img);
  if (total === 0) return autoDefaults();
  const data = img.data;
  const stride = Math.max(1, Math.floor(total / 100000));
  const hist = new Uint32Array(256);
  let samples = 0;
  let opaque = 0;
  let shadowCount = 0;
  let highCount = 0;
  for (let i = 0; i < total; i += stride) {
    const p = i * 4;
    samples++;
    if (data[p + 3] === 0) continue;
    opaque++;
    const l = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
    const bin = clamp(Math.round(l * 255), 0, 255);
    hist[bin]++;
    if (l < 0.15) shadowCount++;
    if (l > 0.85) highCount++;
  }
  if (samples === 0 || opaque < 1 || opaque / samples < 0.01) return autoDefaults();
  let cum = 0;
  let black = 0;
  let white = 255;
  let median = 128;
  let gotBlack = false;
  for (let b = 0; b < 256; b++) {
    cum += hist[b];
    const share = cum / opaque;
    if (!gotBlack && share >= 0.005) {
      black = b;
      gotBlack = true;
    }
    if (share >= 0.5) {
      median = b;
      break;
    }
  }
  cum = 0;
  for (let b = 0; b < 256; b++) {
    cum += hist[b];
    if (cum / opaque >= 0.995) {
      white = b;
      break;
    }
  }
  const range = white - black;
  // Однотонная/почти однотонная картинка: исправлять нечего.
  if (range < 16) return autoDefaults();
  const tm = (median - black) / range;
  const gamma = clamp(Math.log(0.5) / Math.log(Math.max(tm, 0.02)), 0.7, 1.6);
  const shadowShare = shadowCount / opaque;
  const highShare = highCount / opaque;
  const res = autoDefaults();
  res.inBlack = black;
  res.inWhite = white;
  res.gamma = gamma;
  res.shadows = shadowShare > 0.45 ? 0.25 : 0;
  res.highlights = highShare > 0.45 ? -0.3 : 0;
  res.contrast = range < 40 ? 0.08 : 0;
  res.exposure = 0;
  return res;
}

// ---------- публичный проход ----------

export type TonePresetId = 'auto' | 'hdr' | 'portrait' | 'film' | 'soft';

export interface LocalHdrOptions {
  strength?: number;
  detail?: number;
  radius?: number;
}

export interface ToneOptions {
  preset?: TonePresetId | 'none';
  exposure?: number;
  contrast?: number;
  curves?: ToneCurves;
  levels?: LevelsOptions;
  shadows?: number;
  highlights?: number;
  clarity?: number;
  dehaze?: number;
  hdr?: LocalHdrOptions;
}

export interface TonePreset {
  id: TonePresetId;
  label: string;
  hint: string;
  values: Omit<ToneOptions, 'preset'>;
}

export const TONE_PRESETS: TonePreset[] = [
  {
    id: 'auto',
    label: 'Автотон',
    hint: 'сам находит чёрную и белую точки, гамму и подсказки по теням и светам',
    values: {}
  },
  {
    id: 'hdr',
    label: 'HDR-пейзаж',
    hint: 'объёмный свет: тени подняты, света приглушены, локальный HDR и dehaze',
    values: {
      exposure: 0.1,
      contrast: 0.15,
      shadows: 0.45,
      highlights: -0.3,
      clarity: 0.4,
      dehaze: 0.2,
      hdr: { strength: 0.6, detail: 0.35 }
    }
  },
  {
    id: 'portrait',
    label: 'Портрет',
    hint: 'мягкий свет для кожи: тени подняты, света приглушены, clarity ниже нуля',
    values: {
      exposure: 0.05,
      contrast: 0.06,
      shadows: 0.2,
      highlights: -0.25,
      clarity: -0.15,
      dehaze: 0
    }
  },
  {
    id: 'film',
    label: 'Плёнка',
    hint: 'плёночная кривая: приглушённые света и мягкая контрастность',
    values: {
      exposure: -0.05,
      contrast: 0.12,
      shadows: 0.12,
      highlights: -0.15,
      clarity: -0.1,
      curves: {
        rgb: [
          { x: 0, y: 14 },
          { x: 64, y: 58 },
          { x: 128, y: 124 },
          { x: 192, y: 196 },
          { x: 255, y: 242 }
        ]
      }
    }
  },
  {
    id: 'soft',
    label: 'Мягкий',
    hint: 'мягкий контраст, приглушённые света и лёгкая дымка',
    values: { contrast: -0.1, shadows: 0.2, highlights: -0.1, clarity: -0.2, dehaze: -0.1 }
  }
];

const CURVE_KEYS: (keyof ToneCurves)[] = ['rgb', 'r', 'g', 'b', 'luma'];

function cloneCurves(c: ToneCurves | undefined): ToneCurves | undefined {
  if (!isRecord(c)) return undefined;
  const out: ToneCurves = {};
  for (const k of CURVE_KEYS) {
    const v = (c as Record<string, unknown>)[k];
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function mergeCurves(base: ToneCurves | undefined, over: unknown): ToneCurves | undefined {
  const out: ToneCurves = {};
  let any = false;
  if (isRecord(base)) {
    for (const k of CURVE_KEYS) {
      const v = (base as Record<string, unknown>)[k];
      if (v !== undefined) {
        (out as Record<string, unknown>)[k] = v;
        any = true;
      }
    }
  }
  if (isRecord(over)) {
    for (const k of CURVE_KEYS) {
      const v = (over as Record<string, unknown>)[k];
      if (v !== undefined) {
        (out as Record<string, unknown>)[k] = v;
        any = true;
      }
    }
  }
  return any ? out : undefined;
}

function cloneToneValues(v: Omit<ToneOptions, 'preset'>): Omit<ToneOptions, 'preset'> {
  const out: Omit<ToneOptions, 'preset'> = { ...v };
  if (v.curves) out.curves = cloneCurves(v.curves);
  if (v.levels) out.levels = { ...v.levels };
  if (v.hdr) out.hdr = { ...v.hdr };
  return out;
}

interface ResolvedTone {
  exposure: number;
  contrast: number;
  shadows: number;
  highlights: number;
  clarity: number;
  dehaze: number;
  levels: NormLevels;
  curves: ToneCurves | undefined;
  hdr: { strength: number; detail: number; radius: number | undefined };
}

function resolveTone(img: PixelImage, opts: ToneOptions): ResolvedTone {
  const o: ToneOptions = isRecord(opts) ? (opts as ToneOptions) : {};
  const presetRaw = typeof o.preset === 'string' ? o.preset : 'none';
  let base: Omit<ToneOptions, 'preset'> = {};
  if (presetRaw === 'auto') {
    const a = autoTone(img);
    base = {
      exposure: a.exposure,
      contrast: a.contrast,
      shadows: a.shadows,
      highlights: a.highlights,
      levels: { inBlack: a.inBlack, inWhite: a.inWhite, gamma: a.gamma }
    };
  } else {
    const found = TONE_PRESETS.find((p) => p.id === presetRaw);
    if (found) base = cloneToneValues(found.values);
  }
  const pickNum = (key: 'exposure' | 'contrast' | 'shadows' | 'highlights' | 'clarity' | 'dehaze'): number => {
    const v = o[key];
    if (isNum(v)) return v;
    const b = base[key];
    return typeof b === 'number' ? b : 0;
  };
  const exposure = numOpt(pickNum('exposure'), 0, -2, 2);
  const contrast = numOpt(pickNum('contrast'), 0, -1, 1);
  const shadows = numOpt(pickNum('shadows'), 0, -1, 1);
  const highlights = numOpt(pickNum('highlights'), 0, -1, 1);
  const clarity = numOpt(pickNum('clarity'), 0, -1, 1);
  const dehaze = numOpt(pickNum('dehaze'), 0, -1, 1);
  const lvBase = isRecord(base.levels) ? base.levels : {};
  const lvOver = isRecord(o.levels) ? o.levels : {};
  const merged: Record<string, unknown> = { ...lvBase };
  for (const k of ['inBlack', 'inWhite', 'gamma', 'outBlack', 'outWhite']) {
    const v = lvOver[k];
    if (isNum(v)) merged[k] = v;
  }
  const levels = normalizeLevels(merged as LevelsOptions);
  const curves = mergeCurves(base.curves, o.curves);
  const hb = isRecord(base.hdr) ? base.hdr : {};
  const ho = isRecord(o.hdr) ? o.hdr : {};
  const pickHdr = (k: 'strength' | 'detail' | 'radius'): number | undefined => {
    if (isNum(ho[k])) return ho[k];
    if (isNum(hb[k])) return hb[k];
    return undefined;
  };
  const hdr = {
    strength: numOpt(pickHdr('strength'), 0, 0, 1),
    detail: numOpt(pickHdr('detail'), 0, 0, 1),
    radius: pickHdr('radius')
  };
  return { exposure, contrast, shadows, highlights, clarity, dehaze, levels, curves, hdr };
}

/**
 * Полный тональный проход.
 * Порядок: LUT (экспозиция → контраст → уровни → кривые) → кривая по яркости →
 * локальный HDR → clarity → тени/света → dehaze. Identity при пустых опциях.
 */
export function tonePhoto(img: PixelImage, opts: ToneOptions = {}): PixelImage {
  const r = resolveTone(img, opts);
  const luts = buildToneLuts(r.exposure, r.contrast, r.levels, r.curves);
  const lumaPrepared = r.curves ? prepareCurve(r.curves.luma) : null;
  const hasLuma = !!lumaPrepared && !lumaPrepared.identity;
  const hdrActive = r.hdr.strength > 0 || r.hdr.detail > 0;
  const clarityActive = r.clarity !== 0;
  const shActive = r.shadows !== 0 || r.highlights !== 0;
  const dehazeActive = r.dehaze !== 0;
  if (!luts.active && !hasLuma && !hdrActive && !clarityActive && !shActive && !dehazeActive) {
    return cloneImage(img);
  }
  const out = cloneImage(img);
  const { width: w, height: h, total } = imgDims(out);
  if (total === 0) return out;
  const data = out.data;
  let weights: Float32Array | null = null;
  let alphaChecked = false;
  const getWeights = (): Float32Array | null => {
    if (!alphaChecked) {
      alphaChecked = true;
      weights = scanAlphaWeights(data, total);
    }
    return weights;
  };
  if (luts.active) applyLuts(data, total, luts);
  if (hasLuma && lumaPrepared) {
    const lumaLut = buildLutFromPrepared(lumaPrepared);
    if (!isIdentityLut(lumaLut)) applyLumaLut(data, total, lumaLut);
  }
  if (hdrActive) applyLocalHdr(data, w, h, total, r.hdr.strength, r.hdr.detail, r.hdr.radius, getWeights());
  if (clarityActive) applyClarity(data, w, h, total, r.clarity, getWeights());
  if (shActive) applyShadowsHighlights(data, w, h, total, r.shadows, r.highlights, getWeights());
  if (dehazeActive) applyDehaze(data, w, h, total, r.dehaze, getWeights());
  return out;
}

/** Применяет готовый тональный пресет; неизвестный id — копия входа. */
export function applyTonePreset(img: PixelImage, id: TonePresetId): PixelImage {
  if (!TONE_PRESETS.some((p) => p.id === id)) return cloneImage(img);
  return tonePhoto(img, { preset: id });
}
