/**
 * Фокус и фон: маска субъекта, портретное размытие фона с боке,
 * размытие по глубине, смаз движения и зум-размытие.
 *
 * Фон размывается «как только фон»: взвешенное размытие по (1 − S),
 * поэтому цвет и тёмный контур субъекта не утекают в фон.
 */
import { clamp, cloneImage, type PixelImage } from './photo';
import { buildMask } from './photoFx';
import {
  boxBlurPlane,
  dimsOf,
  gaussianBlurPlane,
  guidedFilterMask,
  optClamp,
  optNum,
  shapeSelectionMask,
  type Mask
} from './photoSelect';
import { smartBackgroundMask, transparentShare } from './photoSmart';

export type FocusMode = 'portrait' | 'depth' | 'motion' | 'zoom';

export interface FocusOptions {
  mode?: FocusMode;
  blur?: number;
  bokeh?: number;
  bokehBright?: number;
  subject?: 'auto' | 'ellipse';
  coord?: 'px' | 'pct';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  edge?: number;
  preserveSubject?: boolean;
  angle?: number;
  from?: number;
  to?: number;
  length?: number;
  strength?: number;
  shape?: 'gradient' | 'ellipse';
}

export interface FocusResult {
  image: PixelImage;
  subject: Mask | null;
  skipped?: string;
}

const ALPHA_MIN = 8;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (!(span > 0)) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Чёткая/мягкая граница: smoothstep вокруг 0.5 и box-размытие по edge. */
function edgeSmooth(S: Mask, width: number, height: number, edge: number): Mask {
  const soft = 0.04 + 0.12 * edge;
  const lo = 0.5 - soft;
  const hi = 0.5 + soft;
  const out = new Float32Array(width * height);
  for (let p = 0; p < out.length; p++) out[p] = smoothstep(lo, hi, S[p]);
  const r = Math.round(edge * 4);
  return r > 0 ? boxBlurPlane(out, width, height, r) : out;
}

/**
 * Маска субъекта: 1 — субъект, 0 — фон.
 * Прозрачная картинка даёт субъект по альфе, непрозрачная — по умному
 * снятию фона (цвета периметра), либо эллипс, если так задано.
 */
export function subjectMask(
  img: PixelImage,
  opts: {
    subject?: 'auto' | 'ellipse';
    x?: number;
    y?: number;
    w?: number;
    h?: number;
    coord?: 'px' | 'pct';
    edge?: number;
  } = {}
): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const o = opts ?? {};
  const edge = optClamp(o.edge, 0, 1, 0.5);

  if (o.subject === 'ellipse') {
    const pct = o.coord === 'pct';
    const x0 = optNum(o.x, 0);
    const y0 = optNum(o.y, 0);
    const w0 = optNum(o.w, width);
    const h0 = optNum(o.h, height);
    const rect = pct
      ? { x: (x0 / 100) * width, y: (y0 / 100) * height, w: (w0 / 100) * width, h: (h0 / 100) * height }
      : { x: x0, y: y0, w: w0, h: h0 };
    let S = shapeSelectionMask(width, height, 'ellipse', rect, { feather: 0 });
    if (edge > 0) S = edgeSmooth(S, width, height, edge);
    return S;
  }

  let S: Mask;
  if (transparentShare(img) >= 0.01) {
    const data = img.data;
    S = new Float32Array(total);
    for (let p = 0; p < total; p++) S[p] = data[p * 4 + 3] / 255;
    S = guidedFilterMask(img, S, 4, 0.01);
  } else {
    const bg = smartBackgroundMask(img, {});
    S = new Float32Array(total);
    for (let p = 0; p < total; p++) S[p] = clamp(1 - (p < bg.length ? bg[p] : 0), 0, 1);
    S = guidedFilterMask(img, S, 5, 0.015);
  }
  return edge > 0 ? edgeSmooth(S, width, height, edge) : S;
}

interface BlurFields {
  /** Премультиплицированный (по alpha и весу) размытый цвет, 0..255. */
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  /** Нормированная альфа размытия 0..1. */
  a: Float32Array;
}

/** Билинейная выборка плоскости с зажимом краёв. */
function samplePlane(plane: Float32Array, w: number, h: number, x: number, y: number): number {
  const cx = clamp(x, 0, w - 1);
  const cy = clamp(y, 0, h - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const a = plane[y0 * w + x0];
  const b = plane[y0 * w + x1];
  const c = plane[y1 * w + x0];
  const d = plane[y1 * w + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Усреднение плоскости по блокам d×d (даунсэмпл для боке). */
function downsamplePlane(plane: Float32Array, w: number, h: number, d: number): { data: Float32Array; w: number; h: number } {
  const dw = Math.ceil(w / d);
  const dh = Math.ceil(h / d);
  const out = new Float32Array(dw * dh);
  for (let j = 0; j < dh; j++) {
    for (let i = 0; i < dw; i++) {
      let sum = 0;
      let n = 0;
      for (let y = j * d; y < Math.min(h, j * d + d); y++) {
        for (let x = i * d; x < Math.min(w, i * d + d); x++) {
          sum += plane[y * w + x];
          n++;
        }
      }
      out[j * dw + i] = n ? sum / n : 0;
    }
  }
  return { data: out, w: dw, h: dh };
}

/**
 * Взвешенное размытие «только по весу»: num = blur(I_premult·w),
 * den = blur(w), bg = num/den. При малом den — средний цвет фона кадра.
 * Опционально — дисковое боке с усилением бликов.
 */
function weightedBlurred(
  img: PixelImage,
  wPlane: Float32Array,
  blur: number,
  bokeh: number,
  bokehBright: number
): BlurFields {
  const { width, height, total } = dimsOf(img);
  const data = img.data;
  const pr = new Float32Array(total);
  const pg = new Float32Array(total);
  const pb = new Float32Array(total);
  const pa = new Float32Array(total);
  const pw = new Float32Array(total);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumA = 0;
  let sumW = 0;
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const a = data[i + 3] / 255;
    const w = wPlane[p];
    pw[p] = w;
    pr[p] = data[i] * a * w;
    pg[p] = data[i + 1] * a * w;
    pb[p] = data[i + 2] * a * w;
    pa[p] = a * w;
    sumR += pr[p];
    sumG += pg[p];
    sumB += pb[p];
    sumA += pa[p];
    sumW += w;
  }
  const meanR = sumW > 0 ? sumR / sumW : 0;
  const meanG = sumW > 0 ? sumG / sumW : 0;
  const meanB = sumW > 0 ? sumB / sumW : 0;
  const meanA = sumW > 0 ? sumA / sumW : 0;

  const br = gaussianBlurPlane(pr, width, height, blur);
  const bg = gaussianBlurPlane(pg, width, height, blur);
  const bb = gaussianBlurPlane(pb, width, height, blur);
  const ba = gaussianBlurPlane(pa, width, height, blur);
  const bw = gaussianBlurPlane(pw, width, height, blur);

  const out: BlurFields = {
    r: new Float32Array(total),
    g: new Float32Array(total),
    b: new Float32Array(total),
    a: new Float32Array(total)
  };
  for (let p = 0; p < total; p++) {
    const den = bw[p];
    if (den < 0.02) {
      out.r[p] = meanR;
      out.g[p] = meanG;
      out.b[p] = meanB;
      out.a[p] = meanA;
    } else {
      const inv = 1 / den;
      out.r[p] = br[p] * inv;
      out.g[p] = bg[p] * inv;
      out.b[p] = bb[p] * inv;
      out.a[p] = ba[p] * inv;
    }
  }

  if (bokeh > 0 && blur > 3) {
    // Диаметр диска ≈ blur (как у гаусса), поэтому радиус в отсчётах — blur/(2d),
    // и размах боке совпадает с гауссовым размытием той же силы.
    const d = Math.max(1, Math.ceil(blur / 8));
    const rho = Math.max(1, Math.min(8, Math.ceil(blur / (2 * d))));
    const dsR = downsamplePlane(pr, width, height, d);
    const dsG = downsamplePlane(pg, width, height, d);
    const dsB = downsamplePlane(pb, width, height, d);
    const dsA = downsamplePlane(pa, width, height, d);
    const dsW = downsamplePlane(pw, width, height, d);
    const dsW_ = dsR.w;
    const dsH_ = dsR.h;
    const n = dsW.data.length;
    const kWeight = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const den = dsW.data[i];
      let lum = 0;
      if (den > 1e-3) {
        const cr = dsR.data[i] / den;
        const cg = dsG.data[i] / den;
        const cb = dsB.data[i] / den;
        lum = (0.2126 * cr + 0.7152 * cg + 0.0722 * cb) / 255;
      }
      const l = clamp(lum, 0, 1);
      kWeight[i] = 1 + bokehBright * l * l * 4;
    }
    // Смещения диска.
    const offs: number[] = [];
    for (let oy = -rho; oy <= rho; oy++) {
      for (let ox = -rho; ox <= rho; ox++) {
        if (ox * ox + oy * oy <= rho * rho) offs.push(ox, oy);
      }
    }
    const bkR = new Float32Array(n);
    const bkG = new Float32Array(n);
    const bkB = new Float32Array(n);
    const bkA = new Float32Array(n);
    for (let j = 0; j < dsH_; j++) {
      for (let i = 0; i < dsW_; i++) {
        let ar = 0;
        let ag = 0;
        let ab = 0;
        let aa = 0;
        let aw = 0;
        for (let o = 0; o < offs.length; o += 2) {
          const sx = Math.max(0, Math.min(dsW_ - 1, i + offs[o]));
          const sy = Math.max(0, Math.min(dsH_ - 1, j + offs[o + 1]));
          const q = sy * dsW_ + sx;
          const k = kWeight[q];
          ar += k * dsR.data[q];
          ag += k * dsG.data[q];
          ab += k * dsB.data[q];
          aa += k * dsA.data[q];
          aw += k * dsW.data[q];
        }
        const idx = j * dsW_ + i;
        if (aw > 1e-4) {
          const inv = 1 / aw;
          bkR[idx] = ar * inv;
          bkG[idx] = ag * inv;
          bkB[idx] = ab * inv;
          bkA[idx] = aa * inv;
        } else {
          bkR[idx] = meanR;
          bkG[idx] = meanG;
          bkB[idx] = meanB;
          bkA[idx] = meanA;
        }
      }
    }
    const band = blur / 2;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const nearBorder = x < band || y < band || x > width - 1 - band || y > height - 1 - band;
        const mix = nearBorder ? 0 : bokeh;
        if (mix <= 0) continue;
        const sx = (x + 0.5) / d - 0.5;
        const sy = (y + 0.5) / d - 0.5;
        const vR = samplePlane(bkR, dsW_, dsH_, sx, sy);
        const vG = samplePlane(bkG, dsW_, dsH_, sx, sy);
        const vB = samplePlane(bkB, dsW_, dsH_, sx, sy);
        const vA = samplePlane(bkA, dsW_, dsH_, sx, sy);
        out.r[p] = out.r[p] * (1 - mix) + vR * mix;
        out.g[p] = out.g[p] * (1 - mix) + vG * mix;
        out.b[p] = out.b[p] * (1 - mix) + vB * mix;
        out.a[p] = out.a[p] * (1 - mix) + vA * mix;
      }
    }
  }
  return out;
}

/** Полностью ли картинка прозрачна. */
function isFullyTransparent(img: PixelImage): boolean {
  const { total } = dimsOf(img);
  const d = img.data;
  for (let p = 0; p < total; p++) if (d[p * 4 + 3] >= ALPHA_MIN) return false;
  return true;
}

/** Портретное размытие фона: субъект резкий, фон размыт только как фон. */
export function portraitBlur(img: PixelImage, opts: FocusOptions = {}): FocusResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total || width < 8 || height < 8) {
    return { image: copy, subject: null, skipped: 'Картинка слишком маленькая — размытие пропущено.' };
  }
  const o = opts ?? {};
  const blur = optClamp(o.blur, 0, 64, 14);
  if (!(blur > 0)) return { image: copy, subject: null, skipped: 'blur=0' };
  if (isFullyTransparent(img)) return { image: copy, subject: null, skipped: 'transparent' };

  const edge = optClamp(o.edge, 0, 1, 0.5);
  const bokeh = optClamp(o.bokeh, 0, 1, 0.5);
  const bokehBright = optClamp(o.bokehBright, 0, 1, 0.4);
  const preserve = o.preserveSubject !== false;
  let S = subjectMask(img, {
    subject: o.subject === 'ellipse' ? 'ellipse' : 'auto',
    x: o.x,
    y: o.y,
    w: o.w,
    h: o.h,
    coord: o.coord,
    edge
  });
  let maxS = 0;
  for (let p = 0; p < total; p++) if (S[p] > maxS) maxS = S[p];
  if (!(maxS > 0.02)) {
    return { image: copy, subject: S, skipped: 'Не найден объект в фокусе: картинка прозрачна или сливается с фоном.' };
  }

  const b = Math.min(64, Math.round(blur));
  // Лёгкое расширение размытия внутрь субъекта; preserveSubject ограничивает 2 px.
  let r = Math.round(edge * b * 0.25);
  if (preserve) r = Math.min(r, 2);
  if (r > 0) S = boxBlurPlane(S, width, height, r);

  const wPlane = new Float32Array(total);
  for (let p = 0; p < total; p++) wPlane[p] = 1 - S[p];
  const bg = weightedBlurred(img, wPlane, b, bokeh, bokehBright);

  const data = img.data;
  const out = new Uint8ClampedArray(total * 4);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const a = data[i + 3] / 255;
    const s = S[p];
    const inv = 1 - s;
    out[i + 3] = data[i + 3];
    if (a <= 0) {
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      continue;
    }
    const invA = 1 / a;
    out[i] = clamp((data[i] * a * s + bg.r[p] * inv) * invA, 0, 255);
    out[i + 1] = clamp((data[i + 1] * a * s + bg.g[p] * inv) * invA, 0, 255);
    out[i + 2] = clamp((data[i + 2] * a * s + bg.b[p] * inv) * invA, 0, 255);
  }
  return { image: { data: out, width, height }, subject: S };
}

/** Размытие по глубине: маска-градиент (или эллипс) решает, где резко. */
function depthBlur(img: PixelImage, opts: FocusOptions): FocusResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total || width < 8 || height < 8) {
    return { image: copy, subject: null, skipped: 'Картинка слишком маленькая — размытие пропущено.' };
  }
  const o = opts ?? {};
  const blur = optClamp(o.blur, 0, 64, 14);
  if (!(blur > 0)) return { image: copy, subject: null, skipped: 'blur=0' };
  if (isFullyTransparent(img)) return { image: copy, subject: null, skipped: 'transparent' };
  const bokeh = optClamp(o.bokeh, 0, 1, 0.5);
  const bokehBright = optClamp(o.bokehBright, 0, 1, 0.4);
  const angle = optNum(o.angle, 0);
  const from = optClamp(o.from, 0, 1, 0.35);
  const to = optClamp(o.to, 0, 1, 0.85);

  let D: Mask;
  if (o.shape === 'ellipse') {
    const pct = o.coord === 'pct';
    const x0 = optNum(o.x, 0);
    const y0 = optNum(o.y, 0);
    const w0 = optNum(o.w, width);
    const h0 = optNum(o.h, height);
    const rect = pct
      ? { x: (x0 / 100) * width, y: (y0 / 100) * height, w: (w0 / 100) * width, h: (h0 / 100) * height }
      : { x: x0, y: y0, w: w0, h: h0 };
    D = buildMask(img, { kind: 'shape', shape: 'ellipse', rect, feather: 0 });
    D = edgeSmooth(D, width, height, optClamp(o.edge, 0, 1, 0.5));
  } else {
    D = buildMask(img, { kind: 'gradient', angle, from, to, feather: 0 });
  }

  const b = Math.min(64, Math.round(blur));
  const bg = weightedBlurred(img, D, b, bokeh, bokehBright);
  const data = img.data;
  const out = new Uint8ClampedArray(total * 4);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const a = data[i + 3] / 255;
    const d = D[p];
    out[i + 3] = data[i + 3];
    if (a <= 0) {
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      continue;
    }
    const invA = 1 / a;
    out[i] = clamp((data[i] * a * (1 - d) + bg.r[p] * d) * invA, 0, 255);
    out[i + 1] = clamp((data[i + 1] * a * (1 - d) + bg.g[p] * d) * invA, 0, 255);
    out[i + 2] = clamp((data[i + 2] * a * (1 - d) + bg.b[p] * d) * invA, 0, 255);
  }
  return { image: { data: out, width, height }, subject: D };
}

/** Бикубическая не нужна: билинейная выборка премультиплицированного буфера. */
interface PremulBuffer {
  /** Цвет: 3 канала (R,G,B) или 4 (R,G,B,A), премультиплицировано по альфе. */
  data: Float32Array;
  width: number;
  height: number;
  stride: 3 | 4;
  opaque: boolean;
}

/** Собирает премультиплицированный буфер картинки (3 канала, если альфа полная). */
function premulBuffer(img: PixelImage, width: number, height: number): PremulBuffer {
  const { total } = dimsOf(img);
  const data = img.data;
  let opaque = true;
  for (let p = 0; p < total; p++) {
    if (data[p * 4 + 3] !== 255) {
      opaque = false;
      break;
    }
  }
  const stride: 3 | 4 = opaque ? 3 : 4;
  const buf = new Float32Array(total * stride);
  if (opaque) {
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      buf[p * 3] = data[i];
      buf[p * 3 + 1] = data[i + 1];
      buf[p * 3 + 2] = data[i + 2];
    }
  } else {
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      const a = data[i + 3] / 255;
      buf[p * 4] = data[i] * a;
      buf[p * 4 + 1] = data[i + 1] * a;
      buf[p * 4 + 2] = data[i + 2] * a;
      buf[p * 4 + 3] = a;
    }
  }
  return { data: buf, width, height, stride, opaque };
}

/** Смаз движения: 1D-ядро вдоль угла, треугольные веса, билинейная выборка. */
function motionBlur(img: PixelImage, opts: FocusOptions): FocusResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total || width < 8 || height < 8) {
    return { image: copy, subject: null, skipped: 'Картинка слишком маленькая — размытие пропущено.' };
  }
  const o = opts ?? {};
  const length = optClamp(o.length, 0, 64, 24);
  if (!(length > 0)) return { image: copy, subject: null, skipped: 'length=0' };
  const angle = (optNum(o.angle, 0) * Math.PI) / 180;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const buf = premulBuffer(img, width, height);
  const stride = buf.stride;
  const bd = buf.data;
  const opaque = buf.opaque;

  const step = Math.max(1, Math.ceil(length / 12));
  const offsets: number[] = [];
  const weights: number[] = [];
  const half = length / 2;
  for (let t = -half; t <= half + 1e-9; t += step) {
    offsets.push(t);
    weights.push(Math.max(0.001, 1 - Math.abs(t) / (half + 1e-6)));
  }
  let wsum = 0;
  for (const w of weights) wsum += w;

  const acc = new Float32Array(total * 3);
  const rowStep = width * stride;
  for (let k = 0; k < offsets.length; k++) {
    const w = weights[k] / wsum;
    const tx = offsets[k] * ux;
    const ty = offsets[k] * uy;
    for (let y = 0; y < height; y++) {
      let sy = y + ty;
      if (sy < 0) sy = 0;
      else if (sy > height - 1) sy = height - 1;
      const y0 = Math.floor(sy);
      const y1 = Math.min(height - 1, y0 + 1);
      const fy = sy - y0;
      const fy0 = 1 - fy;
      const row0 = y0 * rowStep;
      const row1 = y1 * rowStep;
      for (let x = 0; x < width; x++) {
        let sx = x + tx;
        if (sx < 0) sx = 0;
        else if (sx > width - 1) sx = width - 1;
        const x0 = Math.floor(sx);
        const x1 = Math.min(width - 1, x0 + 1);
        const fx = sx - x0;
        const fx0 = 1 - fx;
        const i00 = row0 + x0 * stride;
        const i10 = row0 + x1 * stride;
        const i01 = row1 + x0 * stride;
        const i11 = row1 + x1 * stride;
        const w00 = fx0 * fy0 * w;
        const w10 = fx * fy0 * w;
        const w01 = fx0 * fy * w;
        const w11 = fx * fy * w;
        const q = (y * width + x) * 3;
        acc[q] += bd[i00] * w00 + bd[i10] * w10 + bd[i01] * w01 + bd[i11] * w11;
        acc[q + 1] += bd[i00 + 1] * w00 + bd[i10 + 1] * w10 + bd[i01 + 1] * w01 + bd[i11 + 1] * w11;
        acc[q + 2] += bd[i00 + 2] * w00 + bd[i10 + 2] * w10 + bd[i01 + 2] * w01 + bd[i11 + 2] * w11;
      }
    }
  }

  const data = img.data;
  const out = new Uint8ClampedArray(total * 4);
  if (opaque) {
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      const q = p * 3;
      out[i] = clamp(acc[q], 0, 255);
      out[i + 1] = clamp(acc[q + 1], 0, 255);
      out[i + 2] = clamp(acc[q + 2], 0, 255);
      out[i + 3] = 255;
    }
  } else {
    // Альфа смазывается тем же ядром: считаем её четвёртым каналом.
    const alpha = new Float32Array(total);
    for (let k = 0; k < offsets.length; k++) {
      const w = weights[k] / wsum;
      const tx = offsets[k] * ux;
      const ty = offsets[k] * uy;
      for (let y = 0; y < height; y++) {
        let sy = y + ty;
        if (sy < 0) sy = 0;
        else if (sy > height - 1) sy = height - 1;
        const y0 = Math.floor(sy);
        const y1 = Math.min(height - 1, y0 + 1);
        const fy = sy - y0;
        const fy0 = 1 - fy;
        for (let x = 0; x < width; x++) {
          let sx = x + tx;
          if (sx < 0) sx = 0;
          else if (sx > width - 1) sx = width - 1;
          const x0 = Math.floor(sx);
          const x1 = Math.min(width - 1, x0 + 1);
          const fx = sx - x0;
          const fx0 = 1 - fx;
          const a00 = bd[(y0 * width + x0) * stride + 3];
          const a10 = bd[(y0 * width + x1) * stride + 3];
          const a01 = bd[(y1 * width + x0) * stride + 3];
          const a11 = bd[(y1 * width + x1) * stride + 3];
          alpha[y * width + x] +=
            (a00 * fx0 * fy0 + a10 * fx * fy0 + a01 * fx0 * fy + a11 * fx * fy) * w;
        }
      }
    }
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      const q = p * 3;
      const a = alpha[p];
      out[i + 3] = Math.round(clamp(a, 0, 1) * 255);
      if (a > 1e-3) {
        out[i] = clamp(acc[q] / a, 0, 255);
        out[i + 1] = clamp(acc[q + 1] / a, 0, 255);
        out[i + 2] = clamp(acc[q + 2] / a, 0, 255);
      } else {
        out[i] = data[i];
        out[i + 1] = data[i + 1];
        out[i + 2] = data[i + 2];
      }
    }
  }
  return { image: { data: out, width, height }, subject: null };
}

/** Зум-размытие: 16 шагов масштаба вокруг центра, тяжёлые кадры — даунсэмпл. */
function zoomBlur(img: PixelImage, opts: FocusOptions): FocusResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total || width < 8 || height < 8) {
    return { image: copy, subject: null, skipped: 'Картинка слишком маленькая — размытие пропущено.' };
  }
  const o = opts ?? {};
  const strength = optClamp(o.strength, 0, 1, 0.5);
  if (!(strength > 0)) return { image: copy, subject: null, skipped: 'strength=0' };
  const pct = o.coord !== 'px';
  const xr = optNum(o.x, 50);
  const yr = optNum(o.y, 50);
  const cx = pct ? (xr / 100) * width : xr;
  const cy = pct ? (yr / 100) * height : yr;
  const steps = 16;
  const maxScale = 1 + 0.3 * strength;
  const data = img.data;

  // Тяжёлый кадр (> 3 Мп) обрабатываем в уменьшенном разрешении и поднимаем обратно.
  const d = total > 3e6 ? Math.ceil(Math.sqrt(total / 3e6)) : 1;
  let sw = width;
  let sh = height;
  let workImg = img;
  if (d > 1) {
    sw = Math.ceil(width / d);
    sh = Math.ceil(height / d);
    const wd = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sa = 0;
        let n = 0;
        for (let yy = y * d; yy < Math.min(height, y * d + d); yy++) {
          for (let xx = x * d; xx < Math.min(width, x * d + d); xx++) {
            const i = (yy * width + xx) * 4;
            sr += data[i];
            sg += data[i + 1];
            sb += data[i + 2];
            sa += data[i + 3];
            n++;
          }
        }
        const i = (y * sw + x) * 4;
        wd[i] = n ? sr / n : 0;
        wd[i + 1] = n ? sg / n : 0;
        wd[i + 2] = n ? sb / n : 0;
        wd[i + 3] = n ? sa / n : 0;
      }
    }
    workImg = { data: wd, width: sw, height: sh };
  }
  const sn = sw * sh;
  const buf = premulBuffer(workImg, sw, sh);
  const stride = buf.stride;
  const bd = buf.data;
  const cxD = cx / d;
  const cyD = cy / d;
  const acc = new Float32Array(sn * 3);
  const accA = buf.opaque ? null : new Float32Array(sn);

  // Шаг k=0 (масштаб 1) — сам исходник, остальные сдвиги — билинейная выборка.
  for (let p = 0; p < sn; p++) {
    acc[p * 3] = bd[p * stride];
    acc[p * 3 + 1] = bd[p * stride + 1];
    acc[p * 3 + 2] = bd[p * stride + 2];
    if (accA) accA[p] = bd[p * stride + 3];
  }
  const rowStep = sw * stride;
  for (let k = 1; k < steps; k++) {
    const s = 1 + (maxScale - 1) * (k / (steps - 1));
    const inv = 1 / s;
    const ox = cxD * (1 - inv);
    const oy = cyD * (1 - inv);
    for (let y = 0; y < sh; y++) {
      let sy = y * inv + oy;
      if (sy < 0) sy = 0;
      else if (sy > sh - 1) sy = sh - 1;
      const y0 = Math.floor(sy);
      const y1 = Math.min(sh - 1, y0 + 1);
      const fy = sy - y0;
      const fy0 = 1 - fy;
      const r0 = y0 * rowStep;
      const r1 = y1 * rowStep;
      for (let x = 0; x < sw; x++) {
        let sx = x * inv + ox;
        if (sx < 0) sx = 0;
        else if (sx > sw - 1) sx = sw - 1;
        const x0 = Math.floor(sx);
        const x1 = Math.min(sw - 1, x0 + 1);
        const fx = sx - x0;
        const fx0 = 1 - fx;
        const i00 = r0 + x0 * stride;
        const i10 = r0 + x1 * stride;
        const i01 = r1 + x0 * stride;
        const i11 = r1 + x1 * stride;
        const w00 = fx0 * fy0;
        const w10 = fx * fy0;
        const w01 = fx0 * fy;
        const w11 = fx * fy;
        const p = y * sw + x;
        const q = p * 3;
        acc[q] += bd[i00] * w00 + bd[i10] * w10 + bd[i01] * w01 + bd[i11] * w11;
        acc[q + 1] += bd[i00 + 1] * w00 + bd[i10 + 1] * w10 + bd[i01 + 1] * w01 + bd[i11 + 1] * w11;
        acc[q + 2] += bd[i00 + 2] * w00 + bd[i10 + 2] * w10 + bd[i01 + 2] * w01 + bd[i11 + 2] * w11;
        if (accA) {
          accA[p] +=
            bd[i00 + 3] * w00 + bd[i10 + 3] * w10 + bd[i01 + 3] * w01 + bd[i11 + 3] * w11;
        }
      }
    }
  }
  const invSteps = 1 / steps;
  const out = new Uint8ClampedArray(total * 4);
  if (d === 1) {
    if (buf.opaque) {
      for (let p = 0; p < total; p++) {
        const i = p * 4;
        const q = p * 3;
        out[i] = clamp(acc[q] * invSteps, 0, 255);
        out[i + 1] = clamp(acc[q + 1] * invSteps, 0, 255);
        out[i + 2] = clamp(acc[q + 2] * invSteps, 0, 255);
        out[i + 3] = 255;
      }
    } else {
      for (let p = 0; p < total; p++) {
        const i = p * 4;
        const q = p * 3;
        const a = (accA ? accA[p] : 1) * invSteps;
        out[i + 3] = Math.round(clamp(a, 0, 1) * 255);
        if (a > 1e-3) {
          out[i] = clamp((acc[q] * invSteps) / a, 0, 255);
          out[i + 1] = clamp((acc[q + 1] * invSteps) / a, 0, 255);
          out[i + 2] = clamp((acc[q + 2] * invSteps) / a, 0, 255);
        } else {
          out[i] = data[i];
          out[i + 1] = data[i + 1];
          out[i + 2] = data[i + 2];
        }
      }
    }
    return { image: { data: out, width, height }, subject: null };
  }

  // Поднимаем уменьшенный результат билинейной выборкой.
  const accR = new Float32Array(sn);
  const accG = new Float32Array(sn);
  const accB = new Float32Array(sn);
  const accAl = new Float32Array(sn);
  for (let p = 0; p < sn; p++) {
    const q = p * 3;
    const a = buf.opaque ? 1 : (accA ? accA[p] : 1) * invSteps;
    const invA = a > 1e-3 ? 1 / a : 0;
    accR[p] = invA ? acc[q] * invSteps * invA : 0;
    accG[p] = invA ? acc[q + 1] * invSteps * invA : 0;
    accB[p] = invA ? acc[q + 2] * invSteps * invA : 0;
    accAl[p] = a;
  }
  for (let y = 0; y < height; y++) {
    const sy = (y + 0.5) / d - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < width; x++) {
      const sx = (x + 0.5) / d - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const p00 = y0 * sw + x0;
      const p10 = y0 * sw + x1;
      const p01 = y1 * sw + x0;
      const p11 = y1 * sw + x1;
      const i = (y * width + x) * 4;
      const r = accR[p00] * w00 + accR[p10] * w10 + accR[p01] * w01 + accR[p11] * w11;
      const gg = accG[p00] * w00 + accG[p10] * w10 + accG[p01] * w01 + accG[p11] * w11;
      const bb = accB[p00] * w00 + accB[p10] * w10 + accB[p01] * w01 + accB[p11] * w11;
      const a = accAl[p00] * w00 + accAl[p10] * w10 + accAl[p01] * w01 + accAl[p11] * w11;
      out[i + 3] = Math.round(clamp(a, 0, 1) * 255);
      out[i] = clamp(r, 0, 255);
      out[i + 1] = clamp(gg, 0, 255);
      out[i + 2] = clamp(bb, 0, 255);
    }
  }
  return { image: { data: out, width, height }, subject: null };
}

/** Фокус и фон: выбирает режим по opts.mode (по умолчанию portrait). */
export function focusEffect(img: PixelImage, opts: FocusOptions = {}): FocusResult {
  const o = opts ?? {};
  const mode: FocusMode = o.mode === 'depth' || o.mode === 'motion' || o.mode === 'zoom' ? o.mode : 'portrait';
  if (mode === 'depth') return depthBlur(img, o);
  if (mode === 'motion') return motionBlur(img, o);
  if (mode === 'zoom') return zoomBlur(img, o);
  return portraitBlur(img, o);
}
