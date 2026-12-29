/**
 * Оптика и «умные» детали фото: смесь сила/оригинал, размытие движения и
 * радиального зума, tilt-shift, продвинутая виньетка и зерно.
 *
 * Всё детерминировано (шум — целочисленный хеш от координат и seed),
 * вход не мутируется, размеры кадра не меняются. Тяжёлые размытия считаются
 * в O(N): box-blur в три прохода, а число отсчётов motion/zoom blur
 * ограничено бюджетом выборок на кадр.
 */
import { clamp, cloneImage, type PixelImage } from './photo';

/** Бюджет выборок motion/zoom blur на кадр (12 Мп → 5 отсчётов). */
const BLUR_TAP_BUDGET = 60_000_000;
const MAX_BLUR_TAPS = 32;

// ---------- числа из опций ----------

/** Конечное число из опции: NaN и ±Infinity заменяются значением по умолчанию. */
function optNum(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

/** Опция с диапазоном: ±Infinity упирается в границу, NaN и не-число — значение по умолчанию. */
function optClamp(v: unknown, lo: number, hi: number, def: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return clamp(def, lo, hi);
  return clamp(v, lo, hi);
}

function dims(img: PixelImage): { width: number; height: number } {
  const w =
    img && typeof img.width === 'number' && Number.isFinite(img.width) && img.width >= 1
      ? Math.floor(img.width)
      : 0;
  const h =
    img && typeof img.height === 'number' && Number.isFinite(img.height) && img.height >= 1
      ? Math.floor(img.height)
      : 0;
  if (w < 1 || h < 1) return { width: 0, height: 0 };
  return { width: w, height: h };
}

// ---------- общие примитивы ----------

/** Детерминированный 32-битный хеш координат и соли → 0..1. */
export function hash01(x: number, y: number, salt: number): number {
  let h =
    Math.imul(x | 0, 0x27d4eb2d) ^
    Math.imul(y | 0, 0x165667b1) ^
    Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Три прохода сепарабельного box-размытия с окном 2r+1 по каждому каналу.
 * Границы clamped; сложность O(N) независимо от радиуса, 3 прохода дают
 * дисперсию ≈ r² (≈ гауссиан). Входные массивы не меняются.
 */
export function boxBlur3(
  channels: Float32Array[],
  width: number,
  height: number,
  radius: number
): Float32Array[] {
  const W = width;
  const H = height;
  if (W < 1 || H < 1 || channels.length === 0) return channels;
  const rr = Math.min(Math.max(1, Math.round(radius)), Math.max(W, H));
  const win = 2 * rr + 1;
  const out: Float32Array[] = [];
  for (const ch of channels) {
    // Два буфера на канал: горизонталь пишет в bufA, вертикаль bufA → bufB;
    // следующий проход читает bufB и снова пишет в bufA — без лишних копий.
    const bufA = new Float32Array(W * H);
    const bufB = new Float32Array(W * H);
    for (let pass = 0; pass < 3; pass++) {
      const cur = pass === 0 ? ch : bufB;
      // Горизонтальный проход cur → bufA.
      for (let y = 0; y < H; y++) {
        const row = y * W;
        let sum = 0;
        for (let k = -rr; k <= rr; k++) {
          const xx = k < 0 ? 0 : k >= W ? W - 1 : k;
          sum += cur[row + xx];
        }
        for (let x = 0; x < W; x++) {
          bufA[row + x] = sum / win;
          const addX = x + rr + 1;
          const remX = x - rr;
          sum += cur[row + (addX >= W ? W - 1 : addX)] - cur[row + (remX < 0 ? 0 : remX)];
        }
      }
      // Вертикальный проход bufA → bufB.
      for (let x = 0; x < W; x++) {
        let sum = 0;
        for (let k = -rr; k <= rr; k++) {
          const yy = k < 0 ? 0 : k >= H ? H - 1 : k;
          sum += bufA[yy * W + x];
        }
        for (let y = 0; y < H; y++) {
          bufB[y * W + x] = sum / win;
          const addY = y + rr + 1;
          const remY = y - rr;
          sum += bufA[(addY >= H ? H - 1 : addY) * W + x] - bufA[(remY < 0 ? 0 : remY) * W + x];
        }
      }
    }
    out.push(bufB);
  }
  return out;
}

/** Смесь оригинал/эффект: 0 → копия оригинала, 1 → копия эффекта, иначе lerp (round). */
export function mixBlend(original: PixelImage, effect: PixelImage, amount: number): PixelImage {
  const t = clamp(optNum(amount, 1), 0, 1);
  if (t <= 0) return cloneImage(original);
  if (t >= 1) return cloneImage(effect);
  const a = original.data;
  const b = effect.data;
  const n = Math.min(a.length, b.length);
  const out = new Uint8ClampedArray(b);
  const k = 1 - t;
  for (let i = 0; i < n; i += 4) {
    out[i] = Math.round(a[i] * k + b[i] * t);
    out[i + 1] = Math.round(a[i + 1] * k + b[i + 1] * t);
    out[i + 2] = Math.round(a[i + 2] * k + b[i + 2] * t);
    out[i + 3] = Math.round(a[i + 3] * k + b[i + 3] * t);
  }
  return { data: out, width: effect.width, height: effect.height };
}

/**
 * Премультиплицированная билинейная выборка с clamped-границами.
 * out = [pr, pg, pb, pa]: цвет·альфа (0..255) и альфа (0..1).
 */
function sampleClamp(
  d: Uint8ClampedArray,
  W: number,
  H: number,
  px: number,
  py: number,
  out: Float64Array
): void {
  let x = px;
  let y = py;
  if (x < 0.5) x = 0.5;
  else if (x > W - 0.5) x = W - 0.5;
  if (y < 0.5) y = 0.5;
  else if (y > H - 0.5) y = H - 0.5;
  const X = x - 0.5;
  const Y = y - 0.5;
  const x0 = Math.floor(X);
  const y0 = Math.floor(Y);
  const fx = X - x0;
  const fy = Y - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  if (x1 > W - 1) x1 = W - 1;
  if (y1 > H - 1) y1 = H - 1;
  const fx0 = 1 - fx;
  const fy0 = 1 - fy;
  const w00 = fx0 * fy0;
  const w10 = fx * fy0;
  const w01 = fx0 * fy;
  const w11 = fx * fy;
  const r0 = y0 * W;
  const r1 = y1 * W;
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let pa = 0;
  let i = (r0 + x0) * 4;
  let al = d[i + 3];
  if (al !== 0 && w00 !== 0) {
    const w = w00 * (al / 255);
    pr += w * d[i];
    pg += w * d[i + 1];
    pb += w * d[i + 2];
    pa += w;
  }
  i = (r0 + x1) * 4;
  al = d[i + 3];
  if (al !== 0 && w10 !== 0) {
    const w = w10 * (al / 255);
    pr += w * d[i];
    pg += w * d[i + 1];
    pb += w * d[i + 2];
    pa += w;
  }
  i = (r1 + x0) * 4;
  al = d[i + 3];
  if (al !== 0 && w01 !== 0) {
    const w = w01 * (al / 255);
    pr += w * d[i];
    pg += w * d[i + 1];
    pb += w * d[i + 2];
    pa += w;
  }
  i = (r1 + x1) * 4;
  al = d[i + 3];
  if (al !== 0 && w11 !== 0) {
    const w = w11 * (al / 255);
    pr += w * d[i];
    pg += w * d[i + 1];
    pb += w * d[i + 2];
    pa += w;
  }
  out[0] = pr;
  out[1] = pg;
  out[2] = pb;
  out[3] = pa;
}

/** Запись премультиплицированного [pr,pg,pb,pa] в байты (без фона). */
function writePremul(dst: Uint8ClampedArray, i: number, p: Float64Array): void {
  const pa = p[3];
  if (pa <= 1e-6) {
    dst[i] = 0;
    dst[i + 1] = 0;
    dst[i + 2] = 0;
    dst[i + 3] = 0;
    return;
  }
  const a01 = pa > 1 ? 1 : pa;
  let r = p[0] / pa;
  let g = p[1] / pa;
  let b = p[2] / pa;
  if (r < 0) r = 0;
  else if (r > 255) r = 255;
  if (g < 0) g = 0;
  else if (g > 255) g = 255;
  if (b < 0) b = 0;
  else if (b > 255) b = 255;
  dst[i] = r;
  dst[i + 1] = g;
  dst[i + 2] = b;
  dst[i + 3] = a01 * 255;
}

/**
 * Размытие движения строго вдоль оси кадра (горизонтально или вертикально),
 * непрозрачный кадр. Одномерное ядро — сумма билинейных отсчётов по длине:
 * веса тапов с одинаковым целым смещением агрегируются, поэтому на пиксель
 * приходится ~length+2 умножений на канал вместо 2n. Края кадра (где нужен
 * edge clamp) считаются точной суммой тапов.
 */
function axisMotion(
  u32: Uint32Array,
  W: number,
  H: number,
  n: number,
  offsets: Float64Array,
  intOff: Int32Array,
  frac: Float64Array,
  horiz: boolean
): PixelImage {
  const len = horiz ? W : H;
  const invN = 1 / n;
  // Диапазон целых смещений ядра: от min ix до max (ix + 1).
  let jMin = intOff[0];
  let jMax = intOff[0] + 1;
  for (let k = 1; k < n; k++) {
    const i = intOff[k];
    if (i < jMin) jMin = i;
    if (i + 1 > jMax) jMax = i + 1;
  }
  const jLen = jMax - jMin + 1;
  const ker = new Float64Array(jLen);
  for (let k = 0; k < n; k++) {
    const i = intOff[k];
    ker[i - jMin] += 1 - frac[k];
    ker[i + 1 - jMin] += frac[k];
  }
  // Координаты вдоль оси, где все тапы лежат внутри кадра без clamp.
  const rawLo = Math.max(0, -jMin);
  const rawHi = Math.min(len - 1, len - 1 - jMax);
  const hasInterior = rawLo <= rawHi;
  const lo = hasInterior ? rawLo : len;
  const hi = hasInterior ? rawHi : len - 1;
  const data = new Uint8ClampedArray(W * H * 4);

  // Точная сумма билинейных тапов с edge clamp: pos — координата вдоль оси
  // размытия, cross — поперёк.
  const exact = (pos: number, cross: number, di: number): void => {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let k = 0; k < n; k++) {
      const p0 = pos + intOff[k];
      let a: number;
      let b: number;
      let wa: number;
      let wb: number;
      if (p0 >= 0 && p0 <= len - 2) {
        a = p0;
        b = p0 + 1;
        wa = 1 - frac[k];
        wb = frac[k];
      } else {
        let X = pos + offsets[k];
        if (X < 0) X = 0;
        else if (X > len - 1) X = len - 1;
        a = Math.floor(X);
        b = a + 1;
        if (b > len - 1) b = len - 1;
        wb = X - a;
        wa = 1 - wb;
      }
      let p = u32[horiz ? cross * W + a : a * W + cross];
      sr += wa * (p & 255);
      sg += wa * ((p >>> 8) & 255);
      sb += wa * ((p >>> 16) & 255);
      p = u32[horiz ? cross * W + b : b * W + cross];
      sr += wb * (p & 255);
      sg += wb * ((p >>> 8) & 255);
      sb += wb * ((p >>> 16) & 255);
    }
    data[di] = sr * invN;
    data[di + 1] = sg * invN;
    data[di + 2] = sb * invN;
    data[di + 3] = 255;
  };

  if (horiz) {
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < lo; x++) exact(x, y, (row + x) * 4);
      for (let x = lo; x <= hi; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const start = row + x + jMin;
        for (let j = 0; j < jLen; j++) {
          const w = ker[j];
          const p = u32[start + j];
          sr += w * (p & 255);
          sg += w * ((p >>> 8) & 255);
          sb += w * ((p >>> 16) & 255);
        }
        const di = (row + x) * 4;
        data[di] = sr * invN;
        data[di + 1] = sg * invN;
        data[di + 2] = sb * invN;
        data[di + 3] = 255;
      }
      for (let x = hi + 1; x < W; x++) exact(x, y, (row + x) * 4);
    }
  } else {
    for (let y = 0; y < H; y++) {
      const row = y * W;
      if (y < lo || y > hi) {
        for (let x = 0; x < W; x++) exact(y, x, (row + x) * 4);
        continue;
      }
      for (let x = 0; x < W; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let idx = (y + jMin) * W + x;
        for (let j = 0; j < jLen; j++) {
          const w = ker[j];
          const p = u32[idx];
          idx += W;
          sr += w * (p & 255);
          sg += w * ((p >>> 8) & 255);
          sb += w * ((p >>> 16) & 255);
        }
        const di = (row + x) * 4;
        data[di] = sr * invN;
        data[di + 1] = sg * invN;
        data[di + 2] = sb * invN;
        data[di + 3] = 255;
      }
    }
  }
  return { data, width: W, height: H };
}

// ---------- размытие движения ----------

export interface MotionBlurOptions {
  angle?: number; // градусы, default 0 (нормализация mod 360)
  length?: number; // px, 1..64, default 12 (clamp к hypot(W,H))
  samples?: number; // 2..32, default round(length); адаптивно режется бюджетом 60 млн тапов
  mix?: number; // 0..1, default 1
}

export function motionBlurPhoto(img: PixelImage, opts: MotionBlurOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const rawLen = optClamp(opts.length, 1, 64, 12);
  const length = Math.min(rawLen, Math.hypot(W, H));
  if (length < 2) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const n0 = Math.round(optClamp(opts.samples, 2, MAX_BLUR_TAPS, Math.round(length)));
  const budgeted = Math.max(2, Math.floor(BLUR_TAP_BUDGET / Math.max(1, W * H)));
  const n = Math.min(n0, budgeted);
  const ang = optNum(opts.angle, 0);
  const rad = (((ang % 360) + 360) % 360) * (Math.PI / 180);
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);

  // Смещения отсчётов: X = x + ox[k], Y = y + oy[k] (целые части и дроби).
  const ox = new Float64Array(n);
  const oy = new Float64Array(n);
  const ixOff = new Int32Array(n);
  const iyOff = new Int32Array(n);
  const fxk = new Float64Array(n);
  const fyk = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const t = (k / (n - 1) - 0.5) * length;
    const xk = t * dx;
    const yk = t * dy;
    ox[k] = xk;
    oy[k] = yk;
    const fxI = Math.floor(xk);
    const fyI = Math.floor(yk);
    ixOff[k] = fxI;
    iyOff[k] = fyI;
    fxk[k] = xk - fxI;
    fyk[k] = yk - fyI;
  }

  const src = img.data;

  // Быстрый путь для непрозрачных кадров: пиксели читаются 32-битным словом
  // (little-endian: R — младший байт).
  let opaque = true;
  for (let i = 3; i < src.length; i += 4) {
    if (src[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const bytes = opaque ? (src.byteOffset % 4 === 0 ? src : new Uint8ClampedArray(src)) : null;
  if (bytes) {
    const u32 = new Uint32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, W * H);
    // Ось размытия совпадает с осью кадра → 1D-ядро по строке/столбцу.
    if (Math.abs(dy) < 1e-9) {
      return mixBlend(img, axisMotion(u32, W, H, n, ox, ixOff, fxk, true), mix);
    }
    if (Math.abs(dx) < 1e-9) {
      return mixBlend(img, axisMotion(u32, W, H, n, oy, iyOff, fyk, false), mix);
    }
  }

  const data = new Uint8ClampedArray(W * H * 4);
  // Горизонтальные тапы для каждого отсчёта (от x не зависят от строки).
  const x0a = new Int32Array(n * W);
  const x1a = new Int32Array(n * W);
  const wx0a = new Float64Array(n * W);
  const wx1a = new Float64Array(n * W);
  for (let k = 0; k < n; k++) {
    const base = k * W;
    for (let x = 0; x < W; x++) {
      const ix0 = x + ixOff[k];
      let x0: number;
      let x1: number;
      let fx: number;
      if (ix0 >= 0 && ix0 <= W - 2) {
        x0 = ix0;
        x1 = ix0 + 1;
        fx = fxk[k];
      } else {
        let X = x + ox[k];
        if (X < 0) X = 0;
        else if (X > W - 1) X = W - 1;
        x0 = Math.floor(X);
        x1 = x0 + 1;
        if (x1 > W - 1) x1 = W - 1;
        fx = X - x0;
      }
      x0a[base + x] = x0;
      x1a[base + x] = x1;
      wx0a[base + x] = 1 - fx;
      wx1a[base + x] = fx;
    }
  }
  const rowY0 = new Int32Array(n);
  const rowY1 = new Int32Array(n);
  const rowWy0 = new Float64Array(n);
  const rowWy1 = new Float64Array(n);

  if (bytes) {
    const u32 = new Uint32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, W * H);
    const invN = 1 / n;
    for (let y = 0; y < H; y++) {
      for (let k = 0; k < n; k++) {
        const iy0 = y + iyOff[k];
        let y0: number;
        let y1: number;
        let fy: number;
        if (iy0 >= 0 && iy0 <= H - 2) {
          y0 = iy0;
          y1 = iy0 + 1;
          fy = fyk[k];
        } else {
          let Y = y + oy[k];
          if (Y < 0) Y = 0;
          else if (Y > H - 1) Y = H - 1;
          y0 = Math.floor(Y);
          y1 = y0 + 1;
          if (y1 > H - 1) y1 = H - 1;
          fy = Y - y0;
        }
        rowY0[k] = y0 * W;
        rowY1[k] = y1 * W;
        rowWy0[k] = 1 - fy;
        rowWy1[k] = fy;
      }
      for (let x = 0; x < W; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let k = 0; k < n; k++) {
          const kb = k * W + x;
          const x0 = x0a[kb];
          const x1 = x1a[kb];
          const wy0 = rowWy0[k];
          const wy1 = rowWy1[k];
          const wx0 = wx0a[kb];
          const wx1 = wx1a[kb];
          const r0 = rowY0[k];
          const r1 = rowY1[k];
          const w00 = wx0 * wy0;
          const w10 = wx1 * wy0;
          const w01 = wx0 * wy1;
          const w11 = wx1 * wy1;
          let p = u32[r0 + x0];
          sr += w00 * (p & 255);
          sg += w00 * ((p >>> 8) & 255);
          sb += w00 * ((p >>> 16) & 255);
          p = u32[r0 + x1];
          sr += w10 * (p & 255);
          sg += w10 * ((p >>> 8) & 255);
          sb += w10 * ((p >>> 16) & 255);
          p = u32[r1 + x0];
          sr += w01 * (p & 255);
          sg += w01 * ((p >>> 8) & 255);
          sb += w01 * ((p >>> 16) & 255);
          p = u32[r1 + x1];
          sr += w11 * (p & 255);
          sg += w11 * ((p >>> 8) & 255);
          sb += w11 * ((p >>> 16) & 255);
        }
        const di = (y * W + x) * 4;
        data[di] = sr * invN;
        data[di + 1] = sg * invN;
        data[di + 2] = sb * invN;
        data[di + 3] = 255;
      }
    }
    return mixBlend(img, { data, width: W, height: H }, mix);
  }

  // Общий путь: альфа учитывается премультиплицированно.
  for (let y = 0; y < H; y++) {
    for (let k = 0; k < n; k++) {
      const iy0 = y + iyOff[k];
      let y0: number;
      let y1: number;
      let fy: number;
      if (iy0 >= 0 && iy0 <= H - 2) {
        y0 = iy0;
        y1 = iy0 + 1;
        fy = fyk[k];
      } else {
        let Y = y + oy[k];
        if (Y < 0) Y = 0;
        else if (Y > H - 1) Y = H - 1;
        y0 = Math.floor(Y);
        y1 = y0 + 1;
        if (y1 > H - 1) y1 = H - 1;
        fy = Y - y0;
      }
      rowY0[k] = y0 * W;
      rowY1[k] = y1 * W;
      rowWy0[k] = 1 - fy;
      rowWy1[k] = fy;
    }
    for (let x = 0; x < W; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = 0; k < n; k++) {
        const kb = k * W + x;
        const x0 = x0a[kb];
        const x1 = x1a[kb];
        const wy0 = rowWy0[k];
        const wy1 = rowWy1[k];
        const wx0 = wx0a[kb];
        const wx1 = wx1a[kb];
        const r0 = rowY0[k];
        const r1 = rowY1[k];
        const w00 = wx0 * wy0;
        const w10 = wx1 * wy0;
        const w01 = wx0 * wy1;
        const w11 = wx1 * wy1;
        let i = (r0 + x0) * 4;
        let al = src[i + 3];
        if (al !== 0 && w00 !== 0) {
          const w = w00 * (al / 255);
          sr += w * src[i];
          sg += w * src[i + 1];
          sb += w * src[i + 2];
          sa += w;
        }
        i = (r0 + x1) * 4;
        al = src[i + 3];
        if (al !== 0 && w10 !== 0) {
          const w = w10 * (al / 255);
          sr += w * src[i];
          sg += w * src[i + 1];
          sb += w * src[i + 2];
          sa += w;
        }
        i = (r1 + x0) * 4;
        al = src[i + 3];
        if (al !== 0 && w01 !== 0) {
          const w = w01 * (al / 255);
          sr += w * src[i];
          sg += w * src[i + 1];
          sb += w * src[i + 2];
          sa += w;
        }
        i = (r1 + x1) * 4;
        al = src[i + 3];
        if (al !== 0 && w11 !== 0) {
          const w = w11 * (al / 255);
          sr += w * src[i];
          sg += w * src[i + 1];
          sb += w * src[i + 2];
          sa += w;
        }
      }
      const di = (y * W + x) * 4;
      const pa = sa / n;
      if (pa <= 1e-6) {
        data[di] = 0;
        data[di + 1] = 0;
        data[di + 2] = 0;
        data[di + 3] = 0;
      } else {
        const a01 = pa > 1 ? 1 : pa;
        let r = sr / sa;
        let g = sg / sa;
        let b = sb / sa;
        if (r < 0) r = 0;
        else if (r > 255) r = 255;
        if (g < 0) g = 0;
        else if (g > 255) g = 255;
        if (b < 0) b = 0;
        else if (b > 255) b = 255;
        data[di] = r;
        data[di + 1] = g;
        data[di + 2] = b;
        data[di + 3] = a01 * 255;
      }
    }
  }
  return mixBlend(img, { data, width: W, height: H }, mix);
}

// ---------- радиальное (зум) размытие ----------

export interface ZoomBlurOptions {
  amount?: number; // 0..0.5, default 0.08
  samples?: number; // 2..32, default 12
  cx?: number;
  cy?: number; // 0..1, default 0.5, 0.5
  mix?: number; // default 1
}

export function zoomBlurPhoto(img: PixelImage, opts: ZoomBlurOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const amount = optClamp(opts.amount, 0, 0.5, 0.08);
  if (amount < 1e-4) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const n0 = Math.round(optClamp(opts.samples, 2, MAX_BLUR_TAPS, 12));
  const budgeted = Math.max(2, Math.floor(BLUR_TAP_BUDGET / Math.max(1, W * H)));
  const n = Math.min(n0, budgeted);
  const Cx = optClamp(opts.cx, 0, 1, 0.5) * W;
  const Cy = optClamp(opts.cy, 0, 1, 0.5) * H;
  // Координаты выборки в индексах пикселей (центр пикселя — целое + 0.5 не нужен):
  // X = s_k·x + bx[k], Y = s_k·y + by[k], где s_k = 1 − amount·k/(n−1).
  const s = new Float64Array(n);
  const bx = new Float64Array(n);
  const by = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const sk = 1 - (amount * k) / (n - 1);
    s[k] = sk;
    bx[k] = sk * 0.5 + (1 - sk) * Cx - 0.5;
    by[k] = sk * 0.5 + (1 - sk) * Cy - 0.5;
  }
  const wMax = W - 1;
  const hMax = H - 1;
  const src = img.data;
  const data = new Uint8ClampedArray(W * H * 4);
  const y0a = new Int32Array(n);
  const y1a = new Int32Array(n);
  const wy0a = new Float64Array(n);
  const wy1a = new Float64Array(n);

  let opaque = true;
  for (let i = 3; i < src.length; i += 4) {
    if (src[i] !== 255) {
      opaque = false;
      break;
    }
  }
  if (opaque) {
    // Быстрый путь: непрозрачные пиксели читаются 32-битным словом
    // (little-endian: R — младший байт). Горизонтальные индексы и веса
    // зависят только от (k, x) — считаются один раз.
    const bytes = src.byteOffset % 4 === 0 ? src : new Uint8ClampedArray(src);
    const u32 = new Uint32Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, W * H);
    const invN = 1 / n;
    const x0a = new Int32Array(n * W);
    const x1a = new Int32Array(n * W);
    const wx0a = new Float64Array(n * W);
    const fxa = new Float64Array(n * W);
    for (let k = 0; k < n; k++) {
      const sk = s[k];
      const b = bx[k];
      const base = k * W;
      for (let x = 0; x < W; x++) {
        let X = sk * x + b;
        if (X < 0) X = 0;
        else if (X > wMax) X = wMax;
        const x0 = X | 0;
        let x1 = x0 + 1;
        if (x1 > wMax) x1 = wMax;
        x0a[base + x] = x0;
        x1a[base + x] = x1;
        const f = X - x0;
        wx0a[base + x] = 1 - f;
        fxa[base + x] = f;
      }
    }
    for (let y = 0; y < H; y++) {
      for (let k = 0; k < n; k++) {
        let Y = s[k] * y + by[k];
        if (Y < 0) Y = 0;
        else if (Y > hMax) Y = hMax;
        const y0 = Y | 0;
        let y1 = y0 + 1;
        if (y1 > hMax) y1 = hMax;
        y0a[k] = y0 * W;
        y1a[k] = y1 * W;
        const fy = Y - y0;
        wy0a[k] = 1 - fy;
        wy1a[k] = fy;
      }
      const outRow = y * W * 4;
      for (let x = 0; x < W; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let kb = x;
        for (let k = 0; k < n; k++, kb += W) {
          const x0 = x0a[kb];
          const x1 = x1a[kb];
          const wx0 = wx0a[kb];
          const fx = fxa[kb];
          const wy0 = wy0a[k];
          const wy1 = wy1a[k];
          const r0 = y0a[k];
          const r1 = y1a[k];
          const w00 = wx0 * wy0;
          const w10 = fx * wy0;
          const w01 = wx0 * wy1;
          const w11 = fx * wy1;
          let p = u32[r0 + x0];
          sr += w00 * (p & 255);
          sg += w00 * ((p >>> 8) & 255);
          sb += w00 * ((p >>> 16) & 255);
          p = u32[r0 + x1];
          sr += w10 * (p & 255);
          sg += w10 * ((p >>> 8) & 255);
          sb += w10 * ((p >>> 16) & 255);
          p = u32[r1 + x0];
          sr += w01 * (p & 255);
          sg += w01 * ((p >>> 8) & 255);
          sb += w01 * ((p >>> 16) & 255);
          p = u32[r1 + x1];
          sr += w11 * (p & 255);
          sg += w11 * ((p >>> 8) & 255);
          sb += w11 * ((p >>> 16) & 255);
        }
        const di = outRow + x * 4;
        data[di] = sr * invN;
        data[di + 1] = sg * invN;
        data[di + 2] = sb * invN;
        data[di + 3] = 255;
      }
    }
    return mixBlend(img, { data, width: W, height: H }, mix);
  }

  // Общий путь: премультиплицированная выборка с учётом альфы.
  const p = new Float64Array(4);
  for (let y = 0; y < H; y++) {
    const py = y + 0.5;
    for (let x = 0; x < W; x++) {
      const px = x + 0.5;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let k = 0; k < n; k++) {
        const sk = s[k];
        sampleClamp(src, W, H, Cx + (px - Cx) * sk, Cy + (py - Cy) * sk, p);
        sr += p[0];
        sg += p[1];
        sb += p[2];
        sa += p[3];
      }
      p[0] = sr / n;
      p[1] = sg / n;
      p[2] = sb / n;
      p[3] = sa / n;
      writePremul(data, (y * W + x) * 4, p);
    }
  }
  return mixBlend(img, { data, width: W, height: H }, mix);
}

// ---------- tilt-shift ----------

export interface TiltShiftOptions {
  focus?: number; // 0.05..0.5, default 0.2 (половина высоты резкой полосы в долях H)
  position?: number; // 0..1, default 0.5
  radius?: number; // px, 1..32, default 12
  mix?: number; // default 1
}

export function tiltShiftPhoto(img: PixelImage, opts: TiltShiftOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const focus = optClamp(opts.focus, 0.05, 0.5, 0.2);
  const position = optClamp(opts.position, 0, 1, 0.5);
  const radius = Math.round(optClamp(opts.radius, 1, 32, 12));
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  if (focus === 0.5 && position === 0.5) return cloneImage(img);

  const n = W * H;
  const src = img.data;
  const chan: Float32Array[] = [
    new Float32Array(n),
    new Float32Array(n),
    new Float32Array(n),
    new Float32Array(n)
  ];
  for (let i = 0, j = 0; i < n * 4; i += 4, j++) {
    chan[0][j] = src[i];
    chan[1][j] = src[i + 1];
    chan[2][j] = src[i + 2];
    chan[3][j] = src[i + 3];
  }
  const blurred = boxBlur3(chan, W, H, radius);
  const br = blurred[0];
  const bg = blurred[1];
  const bb = blurred[2];
  const ba = blurred[3];

  const data = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < H; y++) {
    const yn = (y + 0.5) / H;
    const dist = Math.abs(yn - position);
    let z = (dist - focus) / Math.max(0.02, focus);
    if (z < 0) z = 0;
    else if (z > 1) z = 1;
    const w = z * z * (3 - 2 * z);
    const row = y * W * 4;
    if (w <= 0) {
      data.set(src.subarray(row, row + W * 4), row);
      continue;
    }
    const k = 1 - w;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4;
      const j = y * W + x;
      data[i] = src[i] * k + br[j] * w;
      data[i + 1] = src[i + 1] * k + bg[j] * w;
      data[i + 2] = src[i + 2] * k + bb[j] * w;
      data[i + 3] = src[i + 3] * k + ba[j] * w;
    }
  }
  return mixBlend(img, { data, width: W, height: H }, mix);
}

// ---------- виньетка ----------

export type VignetteShape = 'ellipse' | 'rect' | 'roundrect';

export interface LensVignetteOptions {
  amount?: number; // −1..1, default 0.6 (>0 темнит края)
  radius?: number; // 0.2..1.5, default 0.85
  softness?: number; // 0..1, default 0.5
  shape?: VignetteShape; // default 'ellipse'
  cx?: number;
  cy?: number; // 0..1, default 0.5, 0.5
  mix?: number; // default 1
}

export function lensVignettePhoto(img: PixelImage, opts: LensVignetteOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const amount = optClamp(opts.amount, -1, 1, 0.6);
  const radius = optClamp(opts.radius, 0.2, 1.5, 0.85);
  const softness = optClamp(opts.softness, 0, 1, 0.5);
  const shape: VignetteShape =
    opts.shape === 'rect' || opts.shape === 'roundrect' ? opts.shape : 'ellipse';
  const cx = optClamp(opts.cx, 0, 1, 0.5);
  const cy = optClamp(opts.cy, 0, 1, 0.5);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (Math.abs(amount) < 1e-4) return cloneImage(img);
  if (mix <= 0) return cloneImage(img);

  const src = img.data;
  const data = new Uint8ClampedArray(W * H * 4);
  const soft = Math.max(0.02, softness);
  const rrDen = 0.8 + 0.2 * Math.SQRT2;
  for (let y = 0; y < H; y++) {
    const yn = (y + 0.5) / H;
    const dy = Math.abs(yn - cy) * 2;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3] === 0) {
        data[i] = src[i];
        data[i + 1] = src[i + 1];
        data[i + 2] = src[i + 2];
        data[i + 3] = 0;
        continue;
      }
      const xn = (x + 0.5) / W;
      const dx = Math.abs(xn - cx) * 2;
      let d: number;
      if (shape === 'rect') {
        d = dx > dy ? dx : dy;
      } else if (shape === 'roundrect') {
        const q = dx > dy ? dx : dy;
        if (q <= 0.8) d = q;
        else {
          const ax = dx - 0.8 > 0 ? dx - 0.8 : 0;
          const ay = dy - 0.8 > 0 ? dy - 0.8 : 0;
          d = (0.8 + Math.hypot(ax, ay)) / rrDen;
        }
      } else {
        d = Math.hypot(dx, dy) / Math.SQRT2;
      }
      const t = d / radius;
      let z = (t - (1 - softness)) / soft;
      if (z < 0) z = 0;
      else if (z > 1) z = 1;
      const e = z * z * (3 - 2 * z);
      let mult = amount >= 0 ? 1 - 0.9 * amount * e : 1 + 1.5 * -amount * e;
      if (mult < 0.05) mult = 0.05;
      else if (mult > 2.5) mult = 2.5;
      data[i] = src[i] * mult;
      data[i + 1] = src[i + 1] * mult;
      data[i + 2] = src[i + 2] * mult;
      data[i + 3] = src[i + 3];
    }
  }
  return mixBlend(img, { data, width: W, height: H }, mix);
}

// ---------- зерно ----------

export interface GrainOptions {
  amount?: number; // 0..1, default 0.18 (амплитуда ±amount·48 уровней)
  size?: number; // 1..4 px, default 1
  color?: boolean; // default false (моно)
  seed?: number; // default 1337
  mix?: number; // default 1
}

export function grainPhoto(img: PixelImage, opts: GrainOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const amount = optClamp(opts.amount, 0, 1, 0.18);
  if (amount < 1e-4) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const size = Math.round(optClamp(opts.size, 1, 4, 1));
  const color = opts.color === true;
  const seed = Math.trunc(optNum(opts.seed, 1337));
  const amp = amount * 48;
  const src = img.data;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const by = Math.floor(y / size);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3] === 0) {
        data[i] = src[i];
        data[i + 1] = src[i + 1];
        data[i + 2] = src[i + 2];
        data[i + 3] = 0;
        continue;
      }
      const bx = Math.floor(x / size);
      let dr: number;
      let dg: number;
      let db: number;
      if (color) {
        dr = (hash01(bx, by, seed) - 0.5) * 2 * amp;
        dg = (hash01(bx, by, seed + 101) - 0.5) * 2 * amp;
        db = (hash01(bx, by, seed + 202) - 0.5) * 2 * amp;
      } else {
        dr = (hash01(bx, by, seed) - 0.5) * 2 * amp;
        dg = dr;
        db = dr;
      }
      let r = src[i] + dr;
      let g = src[i + 1] + dg;
      let b = src[i + 2] + db;
      if (r < 0) r = 0;
      else if (r > 255) r = 255;
      if (g < 0) g = 0;
      else if (g > 255) g = 255;
      if (b < 0) b = 0;
      else if (b > 255) b = 255;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = src[i + 3];
    }
  }
  return mixBlend(img, { data, width: W, height: H }, mix);
}
