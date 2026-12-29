/**
 * Художественная стилизация фото: масляная живопись (Kuwahara), карандаш,
 * комикс, полутон, пикселизация, постеризация, порог, соляризация, тиснение,
 * контур и глитч, плюс диспетчер stylizePhoto.
 *
 * Все эффекты возвращают кадр того же размера, сохраняют альфу и не трогают
 * полностью прозрачные пиксели. Параметр mix — смесь с оригиналом (0 —
 * исходник байт-в-байт). Алгоритмы детерминированы и не используют случайность.
 */
import { clamp, cloneImage, type PixelImage } from './photo';
import {
  boxBlur3,
  grainPhoto,
  hash01,
  lensVignettePhoto,
  mixBlend,
  motionBlurPhoto,
  tiltShiftPhoto,
  zoomBlurPhoto,
  type VignetteShape
} from './photoLens';

export type ArtEffect =
  | 'oil'
  | 'sketch'
  | 'comic'
  | 'halftone'
  | 'pixelate'
  | 'posterize'
  | 'threshold'
  | 'solarize'
  | 'emboss'
  | 'edge'
  | 'glitch'
  | 'motion_blur'
  | 'zoom_blur'
  | 'tilt_shift'
  | 'vignette'
  | 'grain';

/** Все 16 эффектов в порядке для UI/сообщений. */
export const ART_EFFECTS: readonly ArtEffect[] = [
  'oil',
  'sketch',
  'comic',
  'halftone',
  'pixelate',
  'posterize',
  'threshold',
  'solarize',
  'emboss',
  'edge',
  'glitch',
  'motion_blur',
  'zoom_blur',
  'tilt_shift',
  'vignette',
  'grain'
];

export type HalftoneShape = 'circle' | 'square' | 'line' | 'diamond';
/** Форма для стилизации: у полутона — 4 формы, у виньетки — circle/square/roundrect (line/diamond → эллипс). */
export type ArtShape = HalftoneShape | 'roundrect';

export interface OilOptions {
  radius?: number; // 1..8 (3)
  mix?: number; // 0..1 (1)
}
export interface SketchOptions {
  radius?: number; // 1..12 (4)
  mix?: number; // 0..1 (1)
}
export interface ComicOptions {
  colors?: number; // 2..8 (5)
  smooth?: number; // 0..4 (1)
  threshold?: number; // 0..1 (0.25)
  mix?: number; // 0..1 (1)
}
export interface HalftoneOptions {
  cell?: number; // 2..32 (6)
  angle?: number; // градусы, любой; период сетки 90°, default 45
  shape?: HalftoneShape; // 'circle' (default)
  ink?: string; // '#111111'
  paper?: string; // '#ffffff'
  mix?: number; // 0..1 (1)
}
export interface PixelateOptions {
  block?: number; // 2..32 (12)
  mix?: number; // 0..1 (1)
}
export interface PosterizeOptions {
  levels?: number; // 2..16 (5)
  mix?: number; // 0..1 (1)
}
export interface ThresholdOptions {
  level?: number; // 0..1 (0.5)
  mix?: number; // 0..1 (1)
}
export interface SolarizeOptions {
  level?: number; // 0..1 (0.5)
  mix?: number; // 0..1 (1)
}
export interface EmbossOptions {
  angle?: number; // −180..180 (45)
  depth?: number; // 0.2..4 (1)
  mix?: number; // 0..1 (1)
}
export interface EdgeOptions {
  threshold?: number; // 0..1 (0.08)
  depth?: number; // 0.5..4 (1)
  invert?: boolean; // false
  mix?: number; // 0..1 (1)
}
export interface GlitchOptions {
  shift?: number; // 0..64 (6)
  rows?: number; // 0..40 (6)
  seed?: number; // default 1337
  mix?: number; // 0..1 (1)
}

/** Единый вход для фото-действия stylize и плагина plug_photo_art. */
export interface StylizeOptions {
  effect: ArtEffect;
  strength?: number; // 0..1 (0.9)
  detail?: number; // 1..8 (3) — oil/sketch
  colors?: number; // 2..8 (5) — comic/posterize
  cell?: number; // 2..32 (8) — halftone/pixelate
  angle?: number; // 0..180 (45) — halftone/motion_blur/emboss
  level?: number; // 0..1 (0.5) — threshold/solarize/comic/edge
  shape?: ArtShape; // 'circle' — halftone/vignette
  shift?: number; // 0..32 (6) — glitch
  rows?: number; // 0..40 (6) — glitch
  length?: number; // 1..32 (12) — motion_blur (px), zoom_blur (×0.01), tilt_shift (px)
  focus?: number; // 0.05..0.5 (0.2) — tilt_shift
  softness?: number; // 0..1 (0.5) — vignette
  grainSize?: number; // 1..4 (1) — grain
  grainColor?: boolean; // false — grain
}

// ---------- числа из опций ----------

function optNum(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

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

function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** Строгий цвет: только #rgb/#rrggbb, иначе null. */
function parseStrictColor(color: unknown): [number, number, number] | null {
  if (typeof color !== 'string') return null;
  const m = HEX_RE.exec(color.trim());
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) {
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Копировать пиксель как есть (для альфа = 0). */
function copyPixel(src: Uint8ClampedArray, dst: Uint8ClampedArray, i: number): void {
  dst[i] = src[i];
  dst[i + 1] = src[i + 1];
  dst[i + 2] = src[i + 2];
  dst[i + 3] = src[i + 3];
}

// ---------- Kuwahara (масляная живопись) ----------

export function kuwaharaPhoto(img: PixelImage, opts: OilOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const r = Math.round(optClamp(opts.radius, 1, 8, 3));
  // Кольцевой буфер горизонтальных окон: строки нужны с лагом до 2r+1,
  // поэтому слотов чуть больше (2r+3), чтобы удаляемая строка ещё не была затёрта.
  const ROWS = 2 * r + 3;
  const ring = new Float64Array(ROWS * 12 * W);
  const prefix = new Float64Array(6 * (W + 1));
  const accUp = new Float64Array(12 * W);
  const accDown = new Float64Array(12 * W);
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);

  const fillRow = (y: number): void => {
    const pw = W + 1;
    for (let q = 0; q < 6; q++) prefix[q * pw] = 0;
    const rowBase = y * W;
    for (let x = 0; x < W; x++) {
      const i = (rowBase + x) * 4;
      let vr = 0;
      let vg = 0;
      let vb = 0;
      let vy = 0;
      let vy2 = 0;
      let vv = 0;
      if (src[i + 3] > 0) {
        vr = src[i];
        vg = src[i + 1];
        vb = src[i + 2];
        vy = luma(vr, vg, vb);
        vy2 = vy * vy;
        vv = 1;
      }
      const x1 = x + 1;
      prefix[0 * pw + x1] = prefix[0 * pw + x] + vr;
      prefix[1 * pw + x1] = prefix[1 * pw + x] + vg;
      prefix[2 * pw + x1] = prefix[2 * pw + x] + vb;
      prefix[3 * pw + x1] = prefix[3 * pw + x] + vy;
      prefix[4 * pw + x1] = prefix[4 * pw + x] + vy2;
      prefix[5 * pw + x1] = prefix[5 * pw + x] + vv;
    }
    const base = (y % ROWS) * 12 * W;
    for (let x = 0; x < W; x++) {
      const lx0 = x - r < 0 ? 0 : x - r;
      const rx1 = x + r >= W ? W - 1 : x + r;
      for (let q = 0; q < 6; q++) {
        const p = q * pw;
        ring[base + q * W + x] = prefix[p + x + 1] - prefix[p + lx0];
        ring[base + (6 + q) * W + x] = prefix[p + rx1 + 1] - prefix[p + x];
      }
    }
  };

  const accAdd = (acc: Float64Array, rowY: number, sign: number): void => {
    const base = (rowY % ROWS) * 12 * W;
    if (sign > 0) {
      for (let j = 0; j < 12 * W; j++) acc[j] += ring[base + j];
    } else {
      for (let j = 0; j < 12 * W; j++) acc[j] -= ring[base + j];
    }
  };

  const outRow = (y: number): void => {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const alpha = src[i + 3];
      if (alpha === 0) {
        copyPixel(src, effect, i);
        continue;
      }
      let bestVar = Infinity;
      let bestR = 0;
      let bestG = 0;
      let bestB = 0;
      for (let q = 0; q < 4; q++) {
        const acc = q < 2 ? accUp : accDown;
        const kind = q === 0 || q === 2 ? 0 : 1;
        const off = kind * 6 * W + x;
        const n = acc[off + 5 * W];
        if (n <= 0) continue;
        const sY = acc[off + 3 * W];
        const sY2 = acc[off + 4 * W];
        const mu = sY / n;
        let varY = sY2 / n - mu * mu;
        if (varY < 0) varY = 0;
        if (varY < bestVar) {
          bestVar = varY;
          bestR = acc[off] / n;
          bestG = acc[off + W] / n;
          bestB = acc[off + 2 * W] / n;
        }
      }
      if (bestVar === Infinity) {
        copyPixel(src, effect, i);
      } else {
        effect[i] = bestR;
        effect[i + 1] = bestG;
        effect[i + 2] = bestB;
        effect[i + 3] = alpha;
      }
    }
  };

  for (let yIn = 0; yIn < H + r; yIn++) {
    if (yIn < H) fillRow(yIn);
    // Вниз: строки [yIn−r, yIn] ∩ [0,H−1].
    if (yIn < H) accAdd(accDown, yIn, 1);
    if (yIn - r - 1 >= 0) accAdd(accDown, yIn - r - 1, -1);
    // Вверх (с лагом r): строки [yIn−2r, yIn−r] ∩ [0,H−1].
    if (yIn - r >= 0) accAdd(accUp, yIn - r, 1);
    if (yIn - 2 * r - 1 >= 0) accAdd(accUp, yIn - 2 * r - 1, -1);
    const yOut = yIn - r;
    if (yOut >= 0 && yOut < H) outRow(yOut);
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- карандаш / скетч ----------

export function sketchPhoto(img: PixelImage, opts: SketchOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const radius = Math.round(optClamp(opts.radius, 1, 12, 4));
  const n = W * H;
  const src = img.data;
  const g = new Float32Array(n);
  const inv = new Float32Array(n);
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    const l = luma(src[i], src[i + 1], src[i + 2]) / 255;
    g[j] = l;
    inv[j] = 1 - l;
  }
  const b = boxBlur3([inv], W, H, radius)[0];
  const effect = new Uint8ClampedArray(n * 4);
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    let denom = 1 - b[j];
    if (denom < 0.05) denom = 0.05;
    let v = g[j] / denom;
    if (v < 0) v = 0;
    else if (v > 1) v = 1;
    const gray = v * 255;
    effect[i] = gray;
    effect[i + 1] = gray;
    effect[i + 2] = gray;
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- комикс ----------

export function comicPhoto(img: PixelImage, opts: ComicOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const colors = Math.round(optClamp(opts.colors, 2, 8, 5));
  const smooth = Math.round(optClamp(opts.smooth, 0, 4, 1));
  const threshold = optClamp(opts.threshold, 0, 1, 0.25);
  const n = W * H;
  const src = img.data;

  let sr: Float32Array;
  let sg: Float32Array;
  let sb: Float32Array;
  if (smooth > 0) {
    const base = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let j = 0, i = 0; j < n; j++, i += 4) {
      base[0][j] = src[i];
      base[1][j] = src[i + 1];
      base[2][j] = src[i + 2];
    }
    const blurred = boxBlur3(base, W, H, smooth);
    sr = blurred[0];
    sg = blurred[1];
    sb = blurred[2];
  } else {
    sr = new Float32Array(n);
    sg = new Float32Array(n);
    sb = new Float32Array(n);
    for (let j = 0, i = 0; j < n; j++, i += 4) {
      sr[j] = src[i];
      sg[j] = src[i + 1];
      sb[j] = src[i + 2];
    }
  }

  const Y = new Float32Array(n);
  for (let j = 0; j < n; j++) Y[j] = luma(sr[j], sg[j], sb[j]);

  const K = colors;
  const step = 255 / (K - 1);
  const effect = new Uint8ClampedArray(n * 4);
  const INK = 17;
  for (let y = 0; y < H; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < H - 1 ? y + 1 : H - 1;
    for (let x = 0; x < W; x++) {
      const j = y * W + x;
      const i = j * 4;
      if (src[i + 3] === 0) {
        copyPixel(src, effect, i);
        continue;
      }
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < W - 1 ? x + 1 : W - 1;
      const gx =
        (Y[ym * W + xp] + 2 * Y[y * W + xp] + Y[yp * W + xp] -
          Y[ym * W + xm] - 2 * Y[y * W + xm] - Y[yp * W + xm]) / 4;
      const gy =
        (Y[yp * W + xm] + 2 * Y[yp * W + x] + Y[yp * W + xp] -
          Y[ym * W + xm] - 2 * Y[ym * W + x] - Y[ym * W + xp]) / 4;
      const e = Math.hypot(gx, gy) / 255;
      let r: number;
      let g2: number;
      let b: number;
      if (e >= threshold) {
        r = INK;
        g2 = INK;
        b = INK;
      } else {
        r = Math.round((sr[j] / 255) * (K - 1)) * step;
        g2 = Math.round((sg[j] / 255) * (K - 1)) * step;
        b = Math.round((sb[j] / 255) * (K - 1)) * step;
      }
      effect[i] = r;
      effect[i + 1] = g2;
      effect[i + 2] = b;
      effect[i + 3] = src[i + 3];
    }
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- полутон ----------

export function halftonePhoto(img: PixelImage, opts: HalftoneOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const cell = Math.round(optClamp(opts.cell, 2, 32, 6));
  const angleRaw = optNum(opts.angle, 45);
  const alphaDeg = ((angleRaw % 90) + 90) % 90;
  const shape: HalftoneShape =
    opts.shape === 'square' || opts.shape === 'line' || opts.shape === 'diamond'
      ? opts.shape
      : 'circle';
  const ink = parseStrictColor(opts.ink) ?? [17, 17, 17];
  const paper = parseStrictColor(opts.paper) ?? [255, 255, 255];
  const n = W * H;
  const src = img.data;
  const L = new Float32Array(n);
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    L[j] = luma(src[i], src[i + 1], src[i + 2]) / 255;
  }
  const rad = (alphaDeg * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  const h = cell / 2;
  const effect = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < H; y++) {
    const py = y + 0.5;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3] === 0) {
        copyPixel(src, effect, i);
        continue;
      }
      const px = x + 0.5;
      const u = px * ca + py * sa;
      const v = -px * sa + py * ca;
      const ci = Math.floor(u / cell);
      const cj = Math.floor(v / cell);
      const uc = (ci + 0.5) * cell;
      const vc = (cj + 0.5) * cell;
      const x0 = uc * ca - vc * sa;
      const y0 = uc * sa + vc * ca;
      let ix = Math.round(x0 - 0.5);
      let iy = Math.round(y0 - 0.5);
      if (ix < 0) ix = 0;
      else if (ix > W - 1) ix = W - 1;
      if (iy < 0) iy = 0;
      else if (iy > H - 1) iy = H - 1;
      let c = 1 - L[iy * W + ix];
      if (c < 0) c = 0;
      else if (c > 1) c = 1;
      const du = u - uc;
      const dv = v - vc;
      let d: number;
      let R: number;
      if (shape === 'square') {
        const au = du < 0 ? -du : du;
        const av = dv < 0 ? -dv : dv;
        d = au > av ? au : av;
        R = h * Math.sqrt(c);
      } else if (shape === 'diamond') {
        const au = du < 0 ? -du : du;
        const av = dv < 0 ? -dv : dv;
        d = au + av;
        R = h * Math.sqrt(2 * c);
      } else if (shape === 'line') {
        d = dv < 0 ? -dv : dv;
        R = h * c;
      } else {
        d = Math.hypot(du, dv);
        R = h * Math.sqrt(c);
      }
      let kc = R - d + 0.5;
      if (kc < 0) kc = 0;
      else if (kc > 1) kc = 1;
      effect[i] = ink[0] * kc + paper[0] * (1 - kc);
      effect[i + 1] = ink[1] * kc + paper[1] * (1 - kc);
      effect[i + 2] = ink[2] * kc + paper[2] * (1 - kc);
      effect[i + 3] = src[i + 3];
    }
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- пикселизация ----------

export function pixelatePhoto(img: PixelImage, opts: PixelateOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const block = Math.round(optClamp(opts.block, 2, 32, 12));
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let by = 0; by < H; by += block) {
    const y1 = Math.min(H, by + block);
    for (let bx = 0; bx < W; bx += block) {
      const x1 = Math.min(W, bx + block);
      let n = 0;
      let sumA = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumAlphaByte = 0;
      for (let y = by; y < y1; y++) {
        for (let x = bx; x < x1; x++) {
          const i = (y * W + x) * 4;
          const al = src[i + 3];
          n++;
          sumAlphaByte += al;
          const a01 = al / 255;
          sumA += a01;
          sumR += src[i] * a01;
          sumG += src[i + 1] * a01;
          sumB += src[i + 2] * a01;
        }
      }
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (sumA > 1e-6) {
        r = sumR / sumA;
        g = sumG / sumA;
        b = sumB / sumA;
        a = Math.round(sumAlphaByte / n);
      }
      for (let y = by; y < y1; y++) {
        for (let x = bx; x < x1; x++) {
          const i = (y * W + x) * 4;
          effect[i] = r;
          effect[i + 1] = g;
          effect[i + 2] = b;
          effect[i + 3] = a;
        }
      }
    }
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- постеризация ----------

export function posterizePhoto(img: PixelImage, opts: PosterizeOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const levels = Math.round(optClamp(opts.levels, 2, 16, 5));
  const step = 255 / (levels - 1);
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    effect[i] = Math.round((src[i] / 255) * (levels - 1)) * step;
    effect[i + 1] = Math.round((src[i + 1] / 255) * (levels - 1)) * step;
    effect[i + 2] = Math.round((src[i + 2] / 255) * (levels - 1)) * step;
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- порог и соляризация ----------

export function thresholdPhoto(img: PixelImage, opts: ThresholdOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const level = optClamp(opts.level, 0, 1, 0.5);
  const t = level * 255;
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    const yv = luma(src[i], src[i + 1], src[i + 2]);
    const v = yv >= t ? 255 : 0;
    effect[i] = v;
    effect[i + 1] = v;
    effect[i + 2] = v;
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

export function solarizePhoto(img: PixelImage, opts: SolarizeOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const level = optClamp(opts.level, 0, 1, 0.5);
  const t = level * 255;
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    effect[i] = src[i] > t ? 255 - src[i] : src[i];
    effect[i + 1] = src[i + 1] > t ? 255 - src[i + 1] : src[i + 1];
    effect[i + 2] = src[i + 2] > t ? 255 - src[i + 2] : src[i + 2];
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- тиснение и контур ----------

interface GradientField {
  gx: Float32Array;
  gy: Float32Array;
}

/** Собель по яркости с clamped-границами, нормализация на 4. */
function sobelField(src: Uint8ClampedArray, W: number, H: number): GradientField {
  const n = W * H;
  const Y = new Float32Array(n);
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    Y[j] = luma(src[i], src[i + 1], src[i + 2]);
  }
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < H - 1 ? y + 1 : H - 1;
    for (let x = 0; x < W; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < W - 1 ? x + 1 : W - 1;
      const j = y * W + x;
      gx[j] =
        (Y[ym * W + xp] + 2 * Y[y * W + xp] + Y[yp * W + xp] -
          Y[ym * W + xm] - 2 * Y[y * W + xm] - Y[yp * W + xm]) / 4;
      gy[j] =
        (Y[yp * W + xm] + 2 * Y[yp * W + x] + Y[yp * W + xp] -
          Y[ym * W + xm] - 2 * Y[ym * W + x] - Y[ym * W + xp]) / 4;
    }
  }
  return { gx, gy };
}

export function embossPhoto(img: PixelImage, opts: EmbossOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  if (W < 2 || H < 2) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const angle = optClamp(opts.angle, -180, 180, 45);
  const depth = optClamp(opts.depth, 0.2, 4, 1);
  const rad = (angle * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  const { gx, gy } = sobelField(img.data, W, H);
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let j = 0, i = 0; j < W * H; j++, i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    const gd = gx[j] * ca + gy[j] * sa;
    let v = 128 + depth * gd;
    if (v < 0) v = 0;
    else if (v > 255) v = 255;
    effect[i] = v;
    effect[i + 1] = v;
    effect[i + 2] = v;
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

export function edgePhoto(img: PixelImage, opts: EdgeOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  if (W < 2 || H < 2) return cloneImage(img);
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (mix <= 0) return cloneImage(img);
  const threshold = optClamp(opts.threshold, 0, 1, 0.08);
  const depth = optClamp(opts.depth, 0.5, 4, 1);
  const invert = opts.invert === true;
  const thr = threshold * 255;
  const { gx, gy } = sobelField(img.data, W, H);
  const src = img.data;
  const effect = new Uint8ClampedArray(W * H * 4);
  for (let j = 0, i = 0; j < W * H; j++, i += 4) {
    if (src[i + 3] === 0) {
      copyPixel(src, effect, i);
      continue;
    }
    const e = Math.hypot(gx[j], gy[j]);
    let v: number;
    if (e < thr) v = 0;
    else {
      v = e * depth;
      if (v > 255) v = 255;
    }
    if (invert) v = 255 - v;
    effect[i] = v;
    effect[i + 1] = v;
    effect[i + 2] = v;
    effect[i + 3] = src[i + 3];
  }
  return mixBlend(img, { data: effect, width: W, height: H }, mix);
}

// ---------- глитч ----------

export function glitchPhoto(img: PixelImage, opts: GlitchOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const shift = Math.round(optClamp(opts.shift, 0, 64, 6));
  const rows = Math.round(optClamp(opts.rows, 0, 40, 6));
  const seed = Math.trunc(optNum(opts.seed, 1337));
  const mix = optClamp(opts.mix, 0, 1, 1);
  if (shift === 0 && rows === 0) return cloneImage(img);
  if (mix <= 0) return cloneImage(img);
  const src = img.data;
  let tmp: Uint8ClampedArray;
  if (shift > 0) {
    tmp = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const di = (y * W + x) * 4;
        let xr = x - shift;
        if (xr < 0) xr = 0;
        let xb = x + shift;
        if (xb > W - 1) xb = W - 1;
        const ir = (y * W + xr) * 4;
        const ib = (y * W + xb) * 4;
        tmp[di] = src[ir];
        tmp[di + 1] = src[di + 1];
        tmp[di + 2] = src[ib + 2];
        tmp[di + 3] = src[di + 3];
      }
    }
  } else {
    tmp = new Uint8ClampedArray(src);
  }
  let glitched: Uint8ClampedArray;
  if (rows > 0) {
    glitched = new Uint8ClampedArray(W * H * 4);
    const span = Math.max(2, shift);
    for (let y = 0; y < H; y++) {
      const b = Math.min(rows - 1, Math.floor((y * rows) / H));
      const ub = hash01(b, 11, seed);
      const dx = Math.round((2 * ub - 1) * span);
      const rowBase = y * W * 4;
      for (let x = 0; x < W; x++) {
        const sx = (((x - dx) % W) + W) % W;
        const si = rowBase + sx * 4;
        const di = rowBase + x * 4;
        glitched[di] = tmp[si];
        glitched[di + 1] = tmp[si + 1];
        glitched[di + 2] = tmp[si + 2];
        glitched[di + 3] = tmp[si + 3];
      }
    }
  } else {
    glitched = tmp;
  }
  return mixBlend(img, { data: glitched, width: W, height: H }, mix);
}

// ---------- диспетчер ----------

/** Диспетчер: по effect вызывает нужную функцию. Неизвестный effect → копия. */
export function stylizePhoto(img: PixelImage, opts: StylizeOptions): PixelImage {
  if (!opts || typeof opts !== 'object') return cloneImage(img);
  const effect = opts.effect;
  const strength = optClamp(opts.strength, 0, 1, 0.9);
  const detail = optClamp(opts.detail, 1, 8, 3);
  const colors = optClamp(opts.colors, 2, 8, 5);
  const cell = optClamp(opts.cell, 2, 32, 8);
  const angle = optClamp(opts.angle, 0, 180, 45);
  const level = optClamp(opts.level, 0, 1, 0.5);
  const shape = opts.shape;
  const shift = optClamp(opts.shift, 0, 32, 6);
  const rows = optClamp(opts.rows, 0, 40, 6);
  const length = optClamp(opts.length, 1, 32, 12);
  const focus = optClamp(opts.focus, 0.05, 0.5, 0.2);
  const softness = optClamp(opts.softness, 0, 1, 0.5);
  const grainSize = optClamp(opts.grainSize, 1, 4, 1);
  const grainColor = opts.grainColor === true;
  if (strength <= 0) return cloneImage(img);
  switch (effect) {
    case 'oil':
      return kuwaharaPhoto(img, { radius: detail, mix: strength });
    case 'sketch':
      return sketchPhoto(img, { radius: detail, mix: strength });
    case 'comic':
      return comicPhoto(img, { colors, threshold: level * 0.6, smooth: 1, mix: strength });
    case 'halftone': {
      const hs: HalftoneShape =
        shape === 'square' || shape === 'line' || shape === 'diamond' || shape === 'circle'
          ? shape
          : 'circle';
      return halftonePhoto(img, { cell, angle, shape: hs, mix: strength });
    }
    case 'pixelate':
      return pixelatePhoto(img, { block: cell, mix: strength });
    case 'posterize':
      return posterizePhoto(img, { levels: colors, mix: strength });
    case 'threshold':
      return thresholdPhoto(img, { level, mix: strength });
    case 'solarize':
      return solarizePhoto(img, { level, mix: strength });
    case 'emboss':
      return embossPhoto(img, { angle, depth: 1, mix: strength });
    case 'edge':
      return edgePhoto(img, { threshold: level * 0.5, depth: 1, mix: strength });
    case 'glitch':
      return glitchPhoto(img, { shift, rows, seed: 1337, mix: strength });
    case 'motion_blur':
      return motionBlurPhoto(img, { angle, length, mix: strength });
    case 'zoom_blur':
      return zoomBlurPhoto(img, { amount: length / 100, samples: 12, cx: 0.5, cy: 0.5, mix: strength });
    case 'tilt_shift':
      return tiltShiftPhoto(img, { radius: length, focus, position: 0.5, mix: strength });
    case 'vignette': {
      const vs: VignetteShape =
        shape === 'square' ? 'rect' : shape === 'roundrect' ? 'roundrect' : 'ellipse';
      return lensVignettePhoto(img, {
        amount: strength,
        radius: 0.85,
        softness,
        shape: vs,
        mix: 1
      });
    }
    case 'grain':
      return grainPhoto(img, {
        amount: strength,
        size: grainSize,
        color: grainColor,
        seed: 1337,
        mix: 1
      });
    default:
      return cloneImage(img);
  }
}
