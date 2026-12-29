/**
 * Геометрия фотографии: поворот, отражение, кроп, выравнивание горизонта,
 * перспектива (гомография четырёх точек), коррекция объектива и ликвация.
 *
 * Всё считается над буфером RGBA без внешних библиотек. Выборка —
 * премультиплицированная (билинейная или бикубическая Catmull-Rom), поэтому
 * полупрозрачные края не дают тёмной каймы. Нулевые параметры и повороты на
 * 0/90/180/270 градусов возвращают исходник точной перестановкой байтов.
 */
import { clamp, cloneImage, type PixelImage } from './photo';

export type Point = { x: number; y: number };
export type Sampling = 'bilinear' | 'bicubic';
export type RotateMode = 'expand' | 'trim';

export interface RotateOptions {
  /** Угол в градусах, по часовой стрелке. NaN/±∞ → 0. */
  angle?: number;
  /** expand (default): холст растёт до описанного прямоугольника, углы прозрачные/фон.
   *  trim: авто-обрезка — максимальный вписанный прямоугольник той же пропорции, без пустых углов. */
  mode?: RotateMode;
  /** 'bilinear' (default) | 'bicubic' (только для кадра ≤ 4 Мп, иначе молча bilinear). */
  sampling?: Sampling;
  /** Заливка непокрытых пикселей (#rgb/#rrggbb); null/undefined/мусор → прозрачные. */
  background?: string | null;
}

export interface FlipOptions {
  /** 'h' (default) | 'v' | 'both'; неизвестное → 'h'. */
  dir?: 'h' | 'v' | 'both';
}

export interface CropOptions {
  /** Доли 0..1 (unit='fraction', default) или пиксели (unit='px'). Дефолты: x=0, y=0, w=1, h=1. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  unit?: 'fraction' | 'px';
  /** Соотношение сторон w/h (например 16/9). NaN/≤0 → игнорируется. */
  aspect?: number;
}

export interface HorizonOptions {
  /** Максимальное отклонение от горизонтали/вертикали, градусы: 1..45, default 15. */
  maxAngle?: number;
}

export interface HorizonResult {
  /** Угол поворота (как в rotatePhoto: + по часовой), который надо применить, чтобы выровнять. */
  angle: number;
  /** Уверенность 0..1: (пик − среднее)/пик по гистограмме ориентаций. */
  confidence: number;
}

export interface StraightenOptions {
  /** Ручной угол поворота (уже со знаком «как повернуть»); 0/нет → авто. */
  angle?: number;
  /** Авто-определение по линиям кадра (default true). */
  auto?: boolean;
  maxAngle?: number; // default 15
  minConfidence?: number; // default 0.25
  mode?: RotateMode; // default 'trim'
  sampling?: Sampling;
  background?: string | null;
}

export interface PerspectiveOptions {
  /** Вертикальный keystone −1..1 (0): >0 — расширяет верх кадра (съёмка снизу), <0 — расширяет низ. */
  keystoneV?: number;
  /** Горизонтальный keystone −1..1 (0): >0 — расширяет левую часть. */
  keystoneH?: number;
  /** Явный квад в исходнике (доли кадра, порядок TL, TR, BR, BL): 4 точки {x,y} или 8 чисел. */
  corners?: Point[] | number[] | null;
  /** Обрезать прозрачные края после исправления (default false; плагин передаёт true). */
  autoCrop?: boolean;
  sampling?: Sampling;
  background?: string | null;
}

export interface LensCorrectOptions {
  /** Радиальный коэффициент k1: −0.5..0.5 (0). Отрицательный исправляет бочку, положительный — подушку. */
  k1?: number;
  /** Коэффициент k2 при r⁴: −0.2..0.2 (0). */
  k2?: number;
  /** Подгонять масштаб 1/(1+k1+k2), чтобы углы остались заполнены (default true). */
  keepFraming?: boolean;
  /** Коррекция виньетки объектива: −0.8..0.8 (0). >0 — высветлить углы, <0 — затемнить. */
  vignetteFix?: number;
  sampling?: Sampling;
  background?: string | null;
}

export type LiquifyMode = 'twirl' | 'bulge' | 'pucker';

export interface LiquifyOptions {
  mode?: LiquifyMode; // default 'twirl'
  /** Сила 0..1 (0.5): twirl → угол amount·180°; bulge/pucker → a = amount·0.8. */
  amount?: number;
  /** Радиус круга как доля min(W,H): 0.05..1, default 0.35. */
  radius?: number;
  /** Центр круга, доли кадра 0..1: default 0.5, 0.5. */
  x?: number;
  y?: number;
  sampling?: Sampling;
}

// ---------- ёмкости ----------

const MAX_OUTPUT_PIXELS = 16_000_000;
const MAX_OUTPUT_SIDE = 8192;
const BICUBIC_MAX_PIXELS = 4_000_000;
const HORIZON_MAX_SIDE = 256;

type RGB = [number, number, number];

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

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Размеры картинки: конечные целые > 0, иначе 0. */
function dims(img: PixelImage): { width: number; height: number } {
  const w = img && typeof img.width === 'number' && Number.isFinite(img.width) && img.width >= 1 ? Math.floor(img.width) : 0;
  const h = img && typeof img.height === 'number' && Number.isFinite(img.height) && img.height >= 1 ? Math.floor(img.height) : 0;
  if (w < 1 || h < 1) return { width: 0, height: 0 };
  return { width: w, height: h };
}

function normAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Строгий цвет: только #rgb или #rrggbb, иначе null. */
const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function parseStrictColor(color: unknown): RGB | null {
  if (typeof color !== 'string') return null;
  const m = HEX_RE.exec(color.trim());
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16)
    ];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// ---------- выборка ----------

/**
 * Премультиплицированная выборка пикселя. Возвращает в out:
 * [pr, pg, pb, pa], где pr/pg/pb — цвет·альфа в шкале 0..255, pa — альфа 0..1.
 * Пиксель вне кадра при edge='transparent' не даёт вклада, при edge='clamp'
 * координата (или индекс тапа у бикубика) упирается в край.
 */
function samplePx(
  data: Uint8ClampedArray,
  W: number,
  H: number,
  px: number,
  py: number,
  clampEdge: boolean,
  bicubic: boolean,
  out: Float64Array
): void {
  let x = px;
  let y = py;
  if (clampEdge) {
    if (x < 0.5) x = 0.5;
    else if (x > W - 0.5) x = W - 0.5;
    if (y < 0.5) y = 0.5;
    else if (y > H - 0.5) y = H - 0.5;
  }
  const X = x - 0.5;
  const Y = y - 0.5;
  const x0 = Math.floor(X);
  const y0 = Math.floor(Y);
  const fx = X - x0;
  const fy = Y - y0;
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let pa = 0;

  if (!bicubic) {
    const wx0 = 1 - fx;
    const wy0 = 1 - fy;
    for (let dy = 0; dy < 2; dy++) {
      const yy = y0 + dy;
      const wy = dy === 0 ? wy0 : fy;
      if (wy === 0 || yy < 0 || yy >= H) continue;
      const row = yy * W * 4;
      for (let dx = 0; dx < 2; dx++) {
        const xx = x0 + dx;
        const wx = dx === 0 ? wx0 : fx;
        const w = wx * wy;
        if (w === 0 || xx < 0 || xx >= W) continue;
        const i = row + xx * 4;
        const al = data[i + 3];
        if (al === 0) continue;
        const wa = w * (al / 255);
        pr += wa * data[i];
        pg += wa * data[i + 1];
        pb += wa * data[i + 2];
        pa += wa;
      }
    }
  } else {
    // Catmull-Rom (a = −0.5) для 4 тапов по каждой оси.
    const t2 = fx * fx;
    const t3 = t2 * fx;
    const wx0 = -0.5 * t3 + t2 - 0.5 * fx;
    const wx1 = 1.5 * t3 - 2.5 * t2 + 1;
    const wx2 = -1.5 * t3 + 2 * t2 + 0.5 * fx;
    const wx3 = 0.5 * t3 - 0.5 * t2;
    const u2 = fy * fy;
    const u3 = u2 * fy;
    const wy0 = -0.5 * u3 + u2 - 0.5 * fy;
    const wy1 = 1.5 * u3 - 2.5 * u2 + 1;
    const wy2 = -1.5 * u3 + 2 * u2 + 0.5 * fy;
    const wy3 = 0.5 * u3 - 0.5 * u2;
    for (let j = 0; j < 4; j++) {
      const wy = j === 0 ? wy0 : j === 1 ? wy1 : j === 2 ? wy2 : wy3;
      if (wy === 0) continue;
      let yy = y0 - 1 + j;
      if (yy < 0 || yy >= H) {
        if (!clampEdge) continue;
        yy = yy < 0 ? 0 : H - 1;
      }
      const row = yy * W * 4;
      for (let k = 0; k < 4; k++) {
        const wx = k === 0 ? wx0 : k === 1 ? wx1 : k === 2 ? wx2 : wx3;
        if (wx === 0) continue;
        let xx = x0 - 1 + k;
        if (xx < 0 || xx >= W) {
          if (!clampEdge) continue;
          xx = xx < 0 ? 0 : W - 1;
        }
        const i = row + xx * 4;
        const al = data[i + 3];
        if (al === 0) continue;
        const wa = wx * wy * (al / 255);
        pr += wa * data[i];
        pg += wa * data[i + 1];
        pb += wa * data[i + 2];
        pa += wa;
      }
    }
  }
  out[0] = pr;
  out[1] = pg;
  out[2] = pb;
  out[3] = pa;
}

/**
 * Запись премультиплицированного результата в байты: цвет = pr/pa,
 * альфа = pa. При pa <= 1e-6 — прозрачный (или фон, если он задан).
 * Полупрозрачные пиксели композитятся поверх фона, альфа становится 255.
 */
function writePixel(
  dst: Uint8ClampedArray,
  i: number,
  p: Float64Array,
  bg: RGB | null
): void {
  const pa = p[3];
  if (pa <= 1e-6) {
    if (bg) {
      dst[i] = bg[0];
      dst[i + 1] = bg[1];
      dst[i + 2] = bg[2];
      dst[i + 3] = 255;
    } else {
      dst[i] = 0;
      dst[i + 1] = 0;
      dst[i + 2] = 0;
      dst[i + 3] = 0;
    }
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
  if (bg) {
    const k = 1 - a01;
    dst[i] = r * a01 + bg[0] * k;
    dst[i + 1] = g * a01 + bg[1] * k;
    dst[i + 2] = b * a01 + bg[2] * k;
    dst[i + 3] = 255;
  } else {
    dst[i] = r;
    dst[i + 1] = g;
    dst[i + 2] = b;
    dst[i + 3] = a01 * 255;
  }
}

// ---------- поворот ----------

interface RotatePlan {
  outW: number;
  outH: number;
  /** Масштаб каппа (1, если кап не сработал). */
  k: number;
  /** 0/90/180/270 — точная перестановка, −1 — общий путь с выборкой. */
  quick: -1 | 0 | 90 | 180 | 270;
}

function rotatePlan(W: number, H: number, a: number, mode: RotateMode): RotatePlan {
  if (a < 1e-9) return { outW: W, outH: H, k: 1, quick: 0 };
  if (Math.abs(a - 90) < 1e-9) return { outW: H, outH: W, k: 1, quick: 90 };
  if (Math.abs(a - 180) < 1e-9) return { outW: W, outH: H, k: 1, quick: 180 };
  if (Math.abs(a - 270) < 1e-9) return { outW: H, outH: W, k: 1, quick: 270 };
  const rad = (a * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const bw = W * Math.abs(c) + H * Math.abs(s);
  const bh = W * Math.abs(s) + H * Math.abs(c);
  if (mode === 'trim') {
    // Максимальный масштаб центрированного прямоугольника, который целиком
    // лежит внутри повёрнутого исходника: все 4 угла после обратного
    // вращения должны остаться в кадре.
    const fit = (sc: number): boolean => {
      const hw = (bw * sc) / 2;
      const hh = (bh * sc) / 2;
      for (let i = 0; i < 4; i++) {
        const u = i === 0 || i === 3 ? -hw : hw;
        const v = i < 2 ? -hh : hh;
        const xr = u * c + v * s;
        const yr = -u * s + v * c;
        if (Math.abs(xr) > W / 2 + 1e-9 || Math.abs(yr) > H / 2 + 1e-9) return false;
      }
      return true;
    };
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fit(mid)) lo = mid;
      else hi = mid;
    }
    const sUse = lo * 0.995;
    return {
      outW: Math.max(1, Math.floor(bw * sUse)),
      outH: Math.max(1, Math.floor(bh * sUse)),
      k: 1,
      quick: -1
    };
  }
  const rawW = Math.max(1, Math.ceil(bw - 1e-6));
  const rawH = Math.max(1, Math.ceil(bh - 1e-6));
  const k = Math.max(
    1,
    rawW / MAX_OUTPUT_SIDE,
    rawH / MAX_OUTPUT_SIDE,
    Math.sqrt((rawW * rawH) / MAX_OUTPUT_PIXELS)
  );
  if (k > 1) {
    return {
      outW: Math.max(1, Math.floor(rawW / k)),
      outH: Math.max(1, Math.floor(rawH / k)),
      k,
      quick: -1
    };
  }
  return { outW: rawW, outH: rawH, k: 1, quick: -1 };
}

/** Фактический размер выхода поворота с учётом trim и каппов expand. */
export function rotateOutputSize(
  width: number,
  height: number,
  angle: number,
  mode: RotateMode = 'expand'
): { width: number; height: number } {
  const W = Number.isFinite(width) && width >= 1 ? Math.floor(width) : 0;
  const H = Number.isFinite(height) && height >= 1 ? Math.floor(height) : 0;
  if (W < 1 || H < 1) return { width: 0, height: 0 };
  const a = normAngle(optNum(angle, 0));
  const m: RotateMode = mode === 'trim' ? 'trim' : 'expand';
  const plan = rotatePlan(W, H, a, m);
  return { width: plan.outW, height: plan.outH };
}

export function rotatePhoto(img: PixelImage, opts: RotateOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const a = normAngle(optNum(opts.angle, 0));
  const mode: RotateMode = opts.mode === 'trim' ? 'trim' : 'expand';
  const bicubic = opts.sampling === 'bicubic';
  const bg = parseStrictColor(opts.background);
  const plan = rotatePlan(W, H, a, mode);
  if (plan.quick === 0) return cloneImage(img);
  const src = img.data;
  const outW = plan.outW;
  const outH = plan.outH;
  const out = new Uint8ClampedArray(outW * outH * 4);

  if (plan.quick === 90) {
    // dest(x,y) = src(y, H−1−x)
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const si = ((H - 1 - x) * W + y) * 4;
        const di = (y * outW + x) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = src[si + 3];
      }
    }
    return { data: out, width: outW, height: outH };
  }
  if (plan.quick === 180) {
    // dest(x,y) = src(W−1−x, H−1−y)
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const si = ((H - 1 - y) * W + (W - 1 - x)) * 4;
        const di = (y * outW + x) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = src[si + 3];
      }
    }
    return { data: out, width: outW, height: outH };
  }
  if (plan.quick === 270) {
    // dest(x,y) = src(W−1−y, x)
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const si = (x * W + (W - 1 - y)) * 4;
        const di = (y * outW + x) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = src[si + 3];
      }
    }
    return { data: out, width: outW, height: outH };
  }

  const rad = (a * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const k = plan.k;
  const useBicubic = bicubic && outW * outH <= BICUBIC_MAX_PIXELS;
  const p = new Float64Array(4);
  const halfW = W / 2;
  const halfH = H / 2;
  const ocx = outW / 2;
  const ocy = outH / 2;
  for (let y = 0; y < outH; y++) {
    const dy = (y + 0.5 - ocy) * k;
    for (let x = 0; x < outW; x++) {
      const dx = (x + 0.5 - ocx) * k;
      const sx = halfW + dx * c + dy * s;
      const sy = halfH - dx * s + dy * c;
      samplePx(src, W, H, sx, sy, false, useBicubic, p);
      writePixel(out, (y * outW + x) * 4, p, bg);
    }
  }
  return { data: out, width: outW, height: outH };
}

// ---------- отражение ----------

export function flipPhoto(img: PixelImage, opts: FlipOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const dir = opts.dir === 'v' || opts.dir === 'both' ? opts.dir : 'h';
  const fh = dir === 'h' || dir === 'both';
  const fv = dir === 'v' || dir === 'both';
  const src = img.data;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = fv ? H - 1 - y : y;
    for (let x = 0; x < W; x++) {
      const sx = fh ? W - 1 - x : x;
      const si = (sy * W + sx) * 4;
      const di = (y * W + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = src[si + 3];
    }
  }
  return { data: out, width: W, height: H };
}

// ---------- кроп ----------

export function cropPhoto(img: PixelImage, opts: CropOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const unitPx = opts.unit === 'px';
  const sx = unitPx ? 1 : W;
  const sy = unitPx ? 1 : H;
  let x0 = optNum(opts.x, 0) * sx;
  let y0 = optNum(opts.y, 0) * sy;
  let rw = optNum(opts.w, unitPx ? W : 1) * sx;
  let rh = optNum(opts.h, unitPx ? H : 1) * sy;
  if (rw < 0) {
    x0 += rw;
    rw = -rw;
  }
  if (rh < 0) {
    y0 += rh;
    rh = -rh;
  }
  let ix0 = clampInt(Math.round(x0), 0, W - 1);
  let ix1 = Math.round(x0 + rw);
  if (ix1 < ix0 + 1) ix1 = ix0 + 1;
  if (ix1 > W) ix1 = W;
  let iy0 = clampInt(Math.round(y0), 0, H - 1);
  let iy1 = Math.round(y0 + rh);
  if (iy1 < iy0 + 1) iy1 = iy0 + 1;
  if (iy1 > H) iy1 = H;
  let outW = ix1 - ix0;
  let outH = iy1 - iy0;

  const aspect =
    typeof opts.aspect === 'number' && Number.isFinite(opts.aspect) && opts.aspect > 0
      ? opts.aspect
      : null;
  if (aspect !== null) {
    if (outW / outH > aspect) {
      const nw = Math.max(1, Math.round(outH * aspect));
      ix0 += Math.floor((outW - nw) / 2);
      outW = nw;
    } else {
      const nh = Math.max(1, Math.round(outW / aspect));
      iy0 += Math.floor((outH - nh) / 2);
      outH = nh;
    }
  }

  const out = new Uint8ClampedArray(outW * outH * 4);
  const src = img.data;
  for (let y = 0; y < outH; y++) {
    const from = ((iy0 + y) * W + ix0) * 4;
    out.set(src.subarray(from, from + outW * 4), y * outW * 4);
  }
  return { data: out, width: outW, height: outH };
}

// ---------- горизонт ----------

export function detectHorizon(img: PixelImage, opts: HorizonOptions = {}): HorizonResult {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return { angle: 0, confidence: 0 };
  const maxAngle = optClamp(opts.maxAngle, 1, 45, 15);
  const step = Math.max(1, Math.ceil(Math.max(W, H) / HORIZON_MAX_SIDE));
  const lw = Math.floor(W / step);
  const lh = Math.floor(H / step);
  if (lw < 2 || lh < 2) return { angle: 0, confidence: 0 };

  // Рабочая сетка: средняя яркость блока step×step.
  const grid = new Float64Array(lw * lh);
  const data = img.data;
  for (let gy = 0; gy < lh; gy++) {
    const y0 = gy * step;
    const y1 = Math.min(H, y0 + step);
    for (let gx = 0; gx < lw; gx++) {
      const x0 = gx * step;
      const x1 = Math.min(W, x0 + step);
      let sum = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        let i = (y * W + x0) * 4;
        for (let x = x0; x < x1; x++, i += 4) {
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          n++;
        }
      }
      grid[gy * lw + gx] = n > 0 ? sum / n : 0;
    }
  }

  const at = (x: number, y: number): number => {
    const xx = x < 0 ? 0 : x >= lw ? lw - 1 : x;
    const yy = y < 0 ? 0 : y >= lh ? lh - 1 : y;
    return grid[yy * lw + xx];
  };

  const hist = new Float64Array(180);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const gx =
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
          at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / 4;
      const gy =
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
          at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / 4;
      const m = Math.hypot(gx, gy);
      if (m < 1e-6) continue;
      let phi = (Math.atan2(gy, gx) + Math.PI / 2) % Math.PI;
      if (phi < 0) phi += Math.PI;
      let bin = Math.floor((phi * 180) / Math.PI);
      if (bin > 179) bin = 179;
      if (bin < 0) bin = 0;
      hist[bin] += m;
    }
  }

  let total = 0;
  for (let i = 0; i < 180; i++) total += hist[i];
  if (total < 1e-6) return { angle: 0, confidence: 0 };

  // Круговое сглаживание дважды.
  let h = hist;
  for (let pass = 0; pass < 2; pass++) {
    const nxt = new Float64Array(180);
    for (let i = 0; i < 180; i++) {
      const im2 = (i + 178) % 180;
      const im1 = (i + 179) % 180;
      const ip1 = (i + 1) % 180;
      const ip2 = (i + 2) % 180;
      nxt[i] = (h[im2] + 2 * h[im1] + 3 * h[i] + 2 * h[ip1] + h[ip2]) / 9;
    }
    h = nxt;
  }
  let mean = 0;
  for (let i = 0; i < 180; i++) mean += h[i];
  mean /= 180;

  let bestP = -1;
  let bestTilt = 0;
  for (let i = 0; i < 180; i++) {
    const a = i < 90 ? i : i - 180;
    const dH = a;
    const dV = a > 0 ? a - 90 : a + 90;
    if (Math.abs(dH) <= maxAngle) {
      if (h[i] > bestP) {
        bestP = h[i];
        bestTilt = dH;
      }
    } else if (Math.abs(dV) <= maxAngle) {
      if (h[i] > bestP) {
        bestP = h[i];
        bestTilt = dV;
      }
    }
  }
  if (bestP < 0) return { angle: 0, confidence: 0 };

  let angle = -bestTilt;
  if (Math.abs(angle) < 0.5) angle = 0;
  const confidence = clamp((bestP - mean) / (bestP + 1e-9), 0, 1);
  return { angle, confidence };
}

export function straightenPhoto(img: PixelImage, opts: StraightenOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mode: RotateMode = opts.mode === 'expand' ? 'expand' : 'trim';
  const angle = optNum(opts.angle, 0);
  const sampling = opts.sampling;
  const background = opts.background;
  if (Math.abs(angle) > 0.05) {
    return rotatePhoto(img, { angle, mode, sampling, background });
  }
  if (opts.auto !== false) {
    const det = detectHorizon(img, { maxAngle: opts.maxAngle });
    const minConf = optClamp(opts.minConfidence, 0, 1, 0.25);
    if (det.confidence < minConf || det.angle === 0) return cloneImage(img);
    return rotatePhoto(img, { angle: det.angle, mode, sampling, background });
  }
  return cloneImage(img);
}

// ---------- перспектива (гомография четырёх точек) ----------

/** Решение линейной системы 8×8 методом Гаусса с выбором главного элемента. */
function solve8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const m: number[][] = [];
  for (let i = 0; i < n; i++) m.push([...A[i], b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    let maxAbs = Math.abs(m[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(m[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        piv = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (piv !== col) {
      const t = m[piv];
      m[piv] = m[col];
      m[col] = t;
    }
    const pv = m[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / pv;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i][n];
    for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j];
    const v = s / m[i][i];
    if (!Number.isFinite(v)) return null;
    x[i] = v;
  }
  for (const v of x) if (!Number.isFinite(v)) return null;
  return x;
}

/** Гомография unitSquare → квад (TL, TR, BR, BL), row-major 3×3, h22 = 1. */
function unitToQuad(quad: Point[]): number[] | null {
  const us = [0, 1, 1, 0];
  const vs = [0, 0, 1, 1];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const u = us[i];
    const v = vs[i];
    const x = quad[i].x;
    const y = quad[i].y;
    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }
  const h = solve8(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function matMul(a: number[], b: number[]): number[] {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = s;
    }
  }
  return r;
}

const UNIT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function isIdentityMatrix(m: number[]): boolean {
  for (let i = 0; i < 9; i++) if (m[i] !== UNIT[i]) return false;
  return true;
}

/** Проверка матрицы: конечность, невырожденность, конечные образы углов. */
function validMatrix(m: number[]): boolean {
  if (m.length !== 9) return false;
  for (const v of m) if (!Number.isFinite(v)) return false;
  const det =
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6]);
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12) return false;
  const us = [0, 1, 1, 0];
  const vs = [0, 0, 1, 1];
  for (let i = 0; i < 4; i++) {
    const p0 = m[0] * us[i] + m[1] * vs[i] + m[2];
    const p1 = m[3] * us[i] + m[4] * vs[i] + m[5];
    const p2 = m[6] * us[i] + m[7] * vs[i] + m[8];
    if (!Number.isFinite(p0) || !Number.isFinite(p1) || !Number.isFinite(p2) || Math.abs(p2) < 1e-12) {
      return false;
    }
    if (!Number.isFinite(p0 / p2) || !Number.isFinite(p1 / p2)) return false;
  }
  return true;
}

/**
 * Разбор и проверка явного квада: undefined/null → undefined (берём keystone),
 * некорректный квад → null.
 */
function parseCorners(corners: unknown): Point[] | null | undefined {
  if (corners === undefined || corners === null) return undefined;
  if (!Array.isArray(corners)) return null;
  const pts: Point[] = [];
  if (
    corners.length === 4 &&
    corners.every((p) => p !== null && typeof p === 'object')
  ) {
    for (const p of corners as Array<{ x?: unknown; y?: unknown }>) {
      const x = p.x;
      const y = p.y;
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
        return null;
      }
      pts.push({ x, y });
    }
  } else if (corners.length === 8) {
    for (let i = 0; i < 8; i += 2) {
      const x = corners[i];
      const y = corners[i + 1];
      if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
        return null;
      }
      pts.push({ x, y });
    }
  } else {
    return null;
  }
  for (const p of pts) {
    if (Math.abs(p.x) > 4 || Math.abs(p.y) > 4) return null;
  }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) <= 1e-3) return null;
    }
  }
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % 4];
    area2 += p.x * q.y - q.x * p.y;
  }
  if (Math.abs(area2) / 2 < 1e-4) return null;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % 4];
    const p2 = pts[(i + 2) % 4];
    const cr = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
    const s = cr > 0 ? 1 : cr < 0 ? -1 : 0;
    if (s === 0) return null;
    if (sign === 0) sign = s;
    else if (sign !== s) return null;
  }
  return pts;
}

/** 3×3 гомография dest→src (row-major, 9 чисел, h22=1) или null для вырожденного квада. */
export function perspectiveMatrix(opts: PerspectiveOptions = {}): number[] | null {
  const corners = parseCorners(opts.corners);
  if (corners === null) return null;
  if (corners) {
    const m = unitToQuad(corners);
    if (!m || !validMatrix(m)) return null;
    return m;
  }
  const sV = optClamp(opts.keystoneV, -1, 1, 0) * 0.35;
  const sH = optClamp(opts.keystoneH, -1, 1, 0) * 0.35;
  if (sV === 0 && sH === 0) return UNIT.slice();
  let mv: number[] = UNIT;
  let mh: number[] = UNIT;
  if (sV !== 0) {
    const q: Point[] = [
      { x: sV, y: 0 },
      { x: 1 - sV, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 }
    ];
    const m = unitToQuad(q);
    if (!m) return null;
    mv = m;
  }
  if (sH !== 0) {
    const q: Point[] = [
      { x: 0, y: sH },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 - sH }
    ];
    const m = unitToQuad(q);
    if (!m) return null;
    mh = m;
  }
  let m = sV !== 0 && sH !== 0 ? matMul(mv, mh) : sV !== 0 ? mv : mh;
  if (Math.abs(m[8]) > 1e-12) {
    const z = m[8];
    m = m.map((v) => v / z);
  }
  if (!validMatrix(m)) return null;
  return m;
}

const ZERO4 = new Float64Array(4);

export function perspectivePhoto(img: PixelImage, opts: PerspectiveOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const bicubic = opts.sampling === 'bicubic';
  const bg = parseStrictColor(opts.background);
  const m = perspectiveMatrix(opts);
  if (!m) return cloneImage(img);
  if (isIdentityMatrix(m)) return cloneImage(img);

  const useBicubic = bicubic && W * H <= BICUBIC_MAX_PIXELS;
  const out = new Uint8ClampedArray(W * H * 4);
  const src = img.data;
  const p = new Float64Array(4);
  const m0 = m[0];
  const m1 = m[1];
  const m2 = m[2];
  const m3 = m[3];
  const m4 = m[4];
  const m5 = m[5];
  const m6 = m[6];
  const m7 = m[7];
  const m8 = m[8];
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const b1 = m1 * v + m2;
    const b4 = m4 * v + m5;
    const b7 = m7 * v + m8;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const p0 = m0 * u + b1;
      const p1 = m3 * u + b4;
      const p2 = m6 * u + b7;
      const di = (y * W + x) * 4;
      if (!Number.isFinite(p2) || Math.abs(p2) < 1e-9 || !Number.isFinite(p0) || !Number.isFinite(p1)) {
        writePixel(out, di, ZERO4, bg);
        continue;
      }
      const sx = (p0 / p2) * W;
      const sy = (p1 / p2) * H;
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
        writePixel(out, di, ZERO4, bg);
        continue;
      }
      samplePx(src, W, H, sx, sy, false, useBicubic, p);
      writePixel(out, di, p, bg);
    }
  }
  let result: PixelImage = { data: out, width: W, height: H };
  if (opts.autoCrop === true) {
    let minX = W;
    let minY = H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < H; y++) {
      const rowBase = y * W * 4;
      for (let x = 0; x < W; x++) {
        if (out[rowBase + x * 4 + 3] >= 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= 0) {
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw >= 16 && bh >= 16 && bw * bh >= 0.05 * W * H) {
        const cropped = new Uint8ClampedArray(bw * bh * 4);
        for (let y = 0; y < bh; y++) {
          const from = ((minY + y) * W + minX) * 4;
          cropped.set(out.subarray(from, from + bw * 4), y * bw * 4);
        }
        result = { data: cropped, width: bw, height: bh };
      }
    }
  }
  return result;
}

// ---------- коррекция объектива ----------

export function lensCorrectPhoto(img: PixelImage, opts: LensCorrectOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  let k1 = optClamp(opts.k1, -0.5, 0.5, 0);
  let k2 = optClamp(opts.k2, -0.2, 0.2, 0);
  const vignetteFix = optClamp(opts.vignetteFix, -0.8, 0.8, 0);
  const keepFraming = opts.keepFraming !== false;
  const bicubic = opts.sampling === 'bicubic';
  const bg = parseStrictColor(opts.background);
  if (k1 === 0 && k2 === 0 && vignetteFix === 0) return cloneImage(img);

  // Защита монотонности: g'(r) = 1 + 3k1r² + 5k2r⁴ не должна уходить в минус,
  // иначе лучи «заворачиваются» и выборка ломается.
  for (let it = 0; it < 8; it++) {
    let minG = Infinity;
    for (let i = 0; i <= 20; i++) {
      const r = i * 0.05;
      const r2 = r * r;
      const g = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2;
      if (g < minG) minG = g;
    }
    if (minG >= 0.05) break;
    k1 /= 2;
    k2 /= 2;
  }

  const cx = W / 2;
  const cy = H / 2;
  const R = Math.hypot(W, H) / 2;
  let out: PixelImage;
  if (k1 !== 0 || k2 !== 0) {
    // Рамка: масштаб по максимуму f(r) = 1 + k1r² + k2r⁴ на r ∈ [0,1].
    // Для k1,k2 ≥ 0 максимум в углу (f(1) = 1 + k1 + k2) — как в формуле
    // 1/(1+k1+k2). Для отрицательных k максимум равен 1: масштаб 1 не даёт
    // пустых краёв (масштаб > 1 увёл бы середины сторон за пределы исходника).
    let maxF = 0;
    for (let i = 0; i <= 20; i++) {
      const r = i * 0.05;
      const r2 = r * r;
      const f = 1 + k1 * r2 + k2 * r2 * r2;
      if (f > maxF) maxF = f;
    }
    const scale = keepFraming ? 1 / Math.max(0.2, maxF) : 1;
    const useBicubic = bicubic && W * H <= BICUBIC_MAX_PIXELS;
    const data = new Uint8ClampedArray(W * H * 4);
    const src = img.data;
    const p = new Float64Array(4);
    for (let y = 0; y < H; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < W; x++) {
        const dx = x + 0.5 - cx;
        const rn = Math.hypot(dx, dy) / R;
        const r2 = rn * rn;
        const f = 1 + k1 * r2 + k2 * r2 * r2;
        const s = f * scale;
        samplePx(src, W, H, cx + dx * s, cy + dy * s, false, useBicubic, p);
        writePixel(data, (y * W + x) * 4, p, bg);
      }
    }
    out = { data, width: W, height: H };
  } else {
    out = cloneImage(img);
  }

  if (vignetteFix !== 0) {
    const d = out.data;
    for (let y = 0; y < H; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] === 0) continue;
        const dx = x + 0.5 - cx;
        const rn = Math.hypot(dx, dy) / R;
        const fv = clamp(1 + vignetteFix * rn * rn, 0.05, 4);
        if (fv === 1) continue;
        d[i] = d[i] * fv;
        d[i + 1] = d[i + 1] * fv;
        d[i + 2] = d[i + 2] * fv;
      }
    }
  }
  return out;
}

// ---------- ликвация ----------

export function liquifyPhoto(img: PixelImage, opts: LiquifyOptions = {}): PixelImage {
  const { width: W, height: H } = dims(img);
  if (W < 1 || H < 1) return cloneImage(img);
  const mode: LiquifyMode =
    opts.mode === 'bulge' || opts.mode === 'pucker' ? opts.mode : 'twirl';
  const amount = optClamp(opts.amount, 0, 1, 0.5);
  const radius = optClamp(opts.radius, 0.05, 1, 0.35);
  const cx = optNum(opts.x, 0.5) * W;
  const cy = optNum(opts.y, 0.5) * H;
  const R = radius * Math.min(W, H);
  if (R < 1 || amount < 1e-4) return cloneImage(img);
  const x0 = Math.max(0, Math.floor(cx - R));
  const x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R));
  const y1 = Math.min(H - 1, Math.ceil(cy + R));
  const out = cloneImage(img);
  if (x0 > x1 || y0 > y1) return out;

  const src = img.data;
  const dst = out.data;
  const useBicubic = opts.sampling === 'bicubic' && W * H <= BICUBIC_MAX_PIXELS;
  const p = new Float64Array(4);
  const isTwirl = mode === 'twirl';
  const aBp = (mode === 'bulge' ? 1 : -1) * amount * 0.8;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    const dy = py - cy;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const dx = px - cx;
      const t = Math.hypot(dx, dy) / R;
      if (t >= 1) continue;
      const wBase = 1 - t * t;
      const w = wBase * wBase;
      let sx: number;
      let sy: number;
      if (isTwirl) {
        const theta = amount * Math.PI * w;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        sx = cx + dx * ct + dy * st;
        sy = cy - dx * st + dy * ct;
      } else {
        const g = 1 - aBp * w;
        sx = cx + dx * g;
        sy = cy + dy * g;
      }
      samplePx(src, W, H, sx, sy, false, useBicubic, p);
      writePixel(dst, (y * W + x) * 4, p, null);
    }
  }
  return out;
}
