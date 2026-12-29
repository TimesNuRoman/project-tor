/**
 * Портретная ретушь: маска кожи, сглаживание с возвратом текстуры, тон,
 * детали, умная резкость и удаление красных глаз.
 *
 * Всё считается над буфером RGBA без внешних библиотек и без ML:
 * маска кожи — по YCbCr и правилам каналов, сглаживание — guided filter.
 */
import { clamp, cloneImage, type PixelImage } from './photo';
import {
  boxBlurPlane,
  dimsOf,
  optClamp,
  optNum,
  type Mask
} from './photoSelect';

export interface PortraitOptions {
  /** Сглаживание кожи 0..1 (по умолчанию 0.45). */
  smooth?: number;
  /** Сохранять текстуру (поры) 0..1 (по умолчанию 0.6). */
  texture?: number;
  /** Тон кожи -1..1: плюс — теплее, минус — холоднее (по умолчанию 0.1). */
  tone?: number;
  /** Детали глаз и губ 0..1 (по умолчанию 0.3). */
  detail?: number;
  /** Умная резкость 0..1.5 (по умолчанию 0.35). */
  sharpen?: number;
  /** Только кожа (по умолчанию true). */
  skinOnly?: boolean;
  /** Убирать красные глаза (по умолчанию true). */
  redeye?: boolean;
  /** Чувствительность к красным глазам 0..1 (по умолчанию 0.5). */
  redeyeSensitivity?: number;
  /** Сила исправления красных глаз 0..1 (по умолчанию 1). */
  redeyeAmount?: number;
}

export interface RedEyeOptions {
  x?: number;
  y?: number;
  radius?: number;
  sensitivity?: number;
  amount?: number;
}

export interface RedEyeResult {
  image: PixelImage;
  /** Сколько пикселей исправлено (t > 0.1). */
  fixed: number;
}

export interface SmartSharpenOptions {
  amount?: number;
  radius?: number;
  threshold?: number;
}

const ALPHA_MIN = 8;

function lum01(d: Uint8ClampedArray, i: number): number {
  return (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
}

/**
 * Маска кожи: YCbCr-кандидаты + правила каналов, чистка одиночных пикселей
 * (3×3, ≥5 из 9) и мягкое размытие края. 1 — кожа.
 */
export function skinMask(img: PixelImage): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const data = img.data;
  const cand = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (!(data[i + 3] >= ALPHA_MIN)) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (y > 35 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && g > b && r - b > 10 && r > 45) {
      cand[p] = 1;
    }
  }
  // 3×3: оставляем пиксель, если кожа хотя бы у 5 из 9 соседей
  // (за границей кадра сосед считаем равным центру).
  const maj = new Float32Array(total);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const self = cand[p];
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) {
            sum += self;
          } else {
            sum += cand[yy * width + xx];
          }
        }
      }
      maj[p] = sum >= 5 ? 1 : 0;
    }
  }
  const r = Math.max(2, Math.round(Math.min(width, height) * 0.01));
  let cur = boxBlurPlane(maj, width, height, r);
  cur = boxBlurPlane(cur, width, height, r);
  const out = new Float32Array(total);
  for (let p = 0; p < total; p++) out[p] = clamp(cur[p], 0, 1);
  return out;
}

/** Самосогласованный guided filter по каналам: сглаживает, сохраняя края. */
function guidedSmooth(img: PixelImage, width: number, height: number, radius: number, eps: number): PixelImage {
  const { total } = dimsOf(img);
  const data = img.data;
  const out = new Uint8ClampedArray(total * 4);
  for (let p = 0; p < total; p++) out[p * 4 + 3] = data[p * 4 + 3];
  for (let k = 0; k < 3; k++) {
    const I = new Float32Array(total);
    for (let p = 0; p < total; p++) I[p] = data[p * 4 + k] / 255;
    const mI = boxBlurPlane(I, width, height, radius);
    const II = new Float32Array(total);
    for (let p = 0; p < total; p++) II[p] = I[p] * I[p];
    const mII = boxBlurPlane(II, width, height, radius);
    const a = new Float32Array(total);
    const b = new Float32Array(total);
    for (let p = 0; p < total; p++) {
      const varr = Math.max(0, mII[p] - mI[p] * mI[p]);
      const ak = varr / (varr + eps);
      a[p] = ak;
      b[p] = mI[p] - ak * mI[p];
    }
    const mA = boxBlurPlane(a, width, height, radius);
    const mB = boxBlurPlane(b, width, height, radius);
    for (let p = 0; p < total; p++) out[p * 4 + k] = clamp((mA[p] * I[p] + mB[p]) * 255, 0, 255);
  }
  return { data: out, width, height };
}

/** Амплитуда возврата высокочастотной текстуры (hp · texture · amp). */
const TEXTURE_GAIN = 1;

/**
 * Сглаживание кожи с сохранением текстуры: guided filter по цвету +
 * возврат микроконтраста (hp) одинаковой добавкой в RGB.
 */
export function smoothSkin(
  img: PixelImage,
  opts: { smooth?: number; texture?: number; skinOnly?: boolean } = {}
): PixelImage {
  const out = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return out;
  const o = opts ?? {};
  const smooth = optClamp(o.smooth, 0, 1, 0.45);
  const texture = optClamp(o.texture, 0, 1, 0.6);
  const skinOnly = o.skinOnly !== false;
  if (!(smooth > 0)) return out;

  let mask: Mask | null = null;
  if (skinOnly) {
    mask = skinMask(img);
    let mx = 0;
    for (let p = 0; p < total; p++) if (mask[p] > mx) mx = mask[p];
    if (mx < 0.02) return out;
  }

  const r = 2 + Math.round(8 * smooth);
  const eps = 0.006 + (0.035 - 0.006) * smooth;
  const q = guidedSmooth(img, width, height, r, eps);
  const data = img.data;
  const lum = new Float32Array(total);
  for (let p = 0; p < total; p++) lum[p] = lum01(data, p * 4);
  const lp = boxBlurPlane(lum, width, height, 2);
  const k = 0.25 + 0.75 * smooth;
  for (let p = 0; p < total; p++) {
    const m = mask ? mask[p] : 1;
    const w = m * k;
    if (!(w > 0)) continue;
    const i = p * 4;
    const hp = (lum[p] - lp[p]) * texture * TEXTURE_GAIN * 255;
    out.data[i] = clamp(data[i] * (1 - w) + (q.data[i] + hp) * w, 0, 255);
    out.data[i + 1] = clamp(data[i + 1] * (1 - w) + (q.data[i + 1] + hp) * w, 0, 255);
    out.data[i + 2] = clamp(data[i + 2] * (1 - w) + (q.data[i + 2] + hp) * w, 0, 255);
  }
  return out;
}

/** Тон кожи: тепло/холод и лёгкое выравнивание насыщенности по маске. */
function applySkinTone(img: PixelImage, tone: number, mask: Mask | null): PixelImage {
  const out = cloneImage(img);
  const { total } = dimsOf(img);
  if (!(tone !== 0) || !total) return out;
  const data = img.data;
  const dR = tone * 0.08 * 255;
  const dB = -tone * 0.055 * 255;
  const satK = 1 - Math.abs(tone) * 0.5 * 0.08;
  for (let p = 0; p < total; p++) {
    const m = mask ? mask[p] : 1;
    if (!(m > 0)) continue;
    const i = p * 4;
    let r = clamp(data[i] + m * dR, 0, 255);
    let g = data[i + 1];
    let b = clamp(data[i + 2] + m * dB, 0, 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const s = 1 + (satK - 1) * m;
    r = clamp(lum + (r - lum) * s, 0, 255);
    g = clamp(lum + (g - lum) * s, 0, 255);
    b = clamp(lum + (b - lum) * s, 0, 255);
    out.data[i] = r;
    out.data[i + 1] = g;
    out.data[i + 2] = b;
  }
  return out;
}

/** Локальный контраст на контрастных краях вне кожи (ресницы, губы, волосы). */
function applyDetail(img: PixelImage, detail: number, skin: Mask | null): PixelImage {
  const out = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!(detail > 0) || !total) return out;
  const data = img.data;
  const lum = new Float32Array(total);
  for (let p = 0; p < total; p++) lum[p] = lum01(data, p * 4);
  const lp = boxBlurPlane(lum, width, height, 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const l = lum[p];
      const lx = x > 0 ? lum[p - 1] : l;
      const rx = x < width - 1 ? lum[p + 1] : l;
      const uy = y > 0 ? lum[p - width] : l;
      const dy = y < height - 1 ? lum[p + width] : l;
      const grad = Math.hypot((rx - lx) / 2, (dy - uy) / 2);
      const w = clamp((grad - 0.04) / 0.08, 0, 1) * (1 - 0.85 * (skin ? skin[p] : 0));
      if (!(w > 0)) continue;
      const delta = clamp((l - lp[p]) * detail * 0.9, -0.12, 0.12) * 255 * w;
      if (delta === 0) continue;
      const i = p * 4;
      out.data[i] = clamp(data[i] + delta, 0, 255);
      out.data[i + 1] = clamp(data[i + 1] + delta, 0, 255);
      out.data[i + 2] = clamp(data[i + 2] + delta, 0, 255);
    }
  }
  return out;
}

/** Умная резкость по яркости: порог шума, ограничение локальным диапазоном. */
export function smartSharpen(img: PixelImage, opts: SmartSharpenOptions = {}): PixelImage {
  const out = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return out;
  const o = opts ?? {};
  const amount = optClamp(o.amount, 0, 1.5, 0.6);
  const radius = Math.round(optClamp(o.radius, 1, 3, 1));
  const threshold = optClamp(o.threshold, 0, 0.5, 0.015);
  if (!(amount > 0)) return out;
  const data = img.data;
  const lum = new Float32Array(total);
  for (let p = 0; p < total; p++) lum[p] = lum01(data, p * 4);
  const blur = boxBlurPlane(lum, width, height, radius);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const l = lum[p];
      const d = l - blur[p];
      if (Math.abs(d) < threshold) continue;
      let mn = l;
      let mx = l;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const v = lum[yy * width + xx];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      let dp = clamp(d * amount, -0.12, 0.12);
      dp = clamp(dp, mn - l, mx - l);
      if (!(dp !== 0)) continue;
      const i = p * 4;
      const add = dp * 255;
      out.data[i] = clamp(data[i] + add, 0, 255);
      out.data[i + 1] = clamp(data[i + 1] + add, 0, 255);
      out.data[i + 2] = clamp(data[i + 2] + add, 0, 255);
    }
  }
  return out;
}

/** Красный пиксель-кандидат в зрачки при заданной чувствительности. */
function isRedCandidate(r: number, g: number, b: number, a: number, sensitivity: number): boolean {
  if (!(a >= ALPHA_MIN)) return false;
  if (g + b > 380) return false;
  const minC = Math.min(r, g, b);
  if (minC > 200) return false;
  const redness = r - Math.max(g, b);
  const ratio = r / (g + b + 1);
  const ratioTh = 1.9 - 0.9 * sensitivity;
  // Нижняя граница красного канала растёт на низкой чувствительности:
  // тусклый бордовый зрачок ловится только при высокой чувствительности.
  const rMin = 60 + 140 * (1 - sensitivity);
  return r >= rMin && r >= 60 && redness >= 28 && ratio >= ratioTh;
}

/**
 * Удаление красных глаз: авто-поиск компактных красных областей (зрачков)
 * или заданный круг. Восстанавливает R по G/B, сохраняет блики и белок.
 */
export function redEyeRemove(img: PixelImage, opts: RedEyeOptions = {}): RedEyeResult {
  const { width, height, total } = dimsOf(img);
  const copy = cloneImage(img);
  if (!total) return { image: copy, fixed: 0 };
  const o = opts ?? {};
  const sensitivity = optClamp(o.sensitivity, 0, 1, 0.5);
  const amount = optClamp(o.amount, 0, 1, 1);
  if (!(amount > 0)) return { image: copy, fixed: 0 };
  const data = img.data;

  // Карта кандидатов.
  const cand = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (isRedCandidate(data[i], data[i + 1], data[i + 2], data[i + 3], sensitivity)) cand[p] = 1;
  }

  const manual = Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.radius);
  let eligible = cand;
  if (manual) {
    const cx = o.x as number;
    const cy = o.y as number;
    const rad = Math.max(0, o.radius as number);
    eligible = new Uint8Array(total);
    const r2 = rad * rad;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) eligible[y * width + x] = cand[y * width + x];
      }
    }
  } else {
    // Авто: связные компоненты 8-связностью, отбрасывание крупных и рыхлых.
    const seen = new Uint8Array(total);
    const stack = new Int32Array(total);
    interface Comp {
      cells: number[];
      area: number;
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
    }
    let comps: Comp[] = [];
    for (let p0 = 0; p0 < total; p0++) {
      if (!cand[p0] || seen[p0]) continue;
      let top = 0;
      stack[top++] = p0;
      seen[p0] = 1;
      const cells: number[] = [];
      let minX = width;
      let maxX = -1;
      let minY = height;
      let maxY = -1;
      while (top > 0) {
        const p = stack[--top];
        cells.push(p);
        const x = p % width;
        const y = (p / width) | 0;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            const q = yy * width + xx;
            if (!cand[q] || seen[q]) continue;
            seen[q] = 1;
            stack[top++] = q;
          }
        }
      }
      comps.push({ cells, area: cells.length, minX, maxX, minY, maxY });
    }
    const minSide = Math.min(width, height);
    const keep = (c: Comp, areaMin: number): boolean => {
      if (c.area < areaMin) return false;
      if (c.area > 0.02 * total) return false;
      const bw = c.maxX - c.minX + 1;
      const bh = c.maxY - c.minY + 1;
      if (bw > 0.25 * minSide || bh > 0.25 * minSide) return false;
      if (c.area / (bw * bh) < 0.25) return false;
      return true;
    };
    comps = comps.filter((c) => keep(c, 4));
    if (comps.length > 64) comps = comps.filter((c) => c.area >= 0.0005 * total);
    comps.sort((a, b) => {
      if (b.area !== a.area) return b.area - a.area;
      if (a.minY !== b.minY) return a.minY - b.minY;
      return a.minX - b.minX;
    });
    comps = comps.slice(0, 8);
    if (!comps.length) return { image: copy, fixed: 0 };
    eligible = new Uint8Array(total);
    for (const c of comps) for (const p of c.cells) eligible[p] = 1;
  }

  // t = сила исправления; сглаживаем box 3×3.
  const raw = new Float32Array(total);
  let any = false;
  for (let p = 0; p < total; p++) {
    if (!eligible[p]) continue;
    const i = p * 4;
    const redness = data[i] - Math.max(data[i + 1], data[i + 2]);
    const t = clamp((redness - 28) / (40 + 80 * (1 - sensitivity)), 0, 1) * amount;
    if (t > 0) {
      raw[p] = t;
      any = true;
    }
  }
  if (!any) return { image: copy, fixed: 0 };
  const tPlane = boxBlurPlane(raw, width, height, 1);

  const out = cloneImage(img);
  let fixed = 0;
  for (let p = 0; p < total; p++) {
    if (!eligible[p]) continue;
    const t = tPlane[p];
    if (!(t > 0)) continue;
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (Math.min(r, g, b) > 200) continue;
    let nr = r * (1 - t) + clamp(0.55 * g + 0.45 * b, 0, 255) * t;
    const gLimit = g * 1.15;
    if (nr > gLimit) nr = nr + (gLimit - nr) * t;
    out.data[i] = clamp(nr, 0, 255);
    if (t > 0.1) fixed++;
  }
  return { image: out, fixed };
}

/**
 * Портретная ретушь целиком: сглаживание кожи → тон → детали → резкость →
 * красные глаза. Все нули и redeye=false дают точную копию.
 */
export function portraitRetouch(img: PixelImage, opts: PortraitOptions = {}): PixelImage {
  const { total } = dimsOf(img);
  if (!total) return cloneImage(img);
  const o = opts ?? {};
  const smooth = optClamp(o.smooth, 0, 1, 0.45);
  const texture = optClamp(o.texture, 0, 1, 0.6);
  const tone = optClamp(o.tone, -1, 1, 0.1);
  const detail = optClamp(o.detail, 0, 1, 0.3);
  const sharpen = optClamp(o.sharpen, 0, 1.5, 0.35);
  const skinOnly = o.skinOnly !== false;
  const redeye = o.redeye !== false;
  const redeyeSensitivity = optClamp(o.redeyeSensitivity, 0, 1, 0.5);
  const redeyeAmount = optClamp(o.redeyeAmount, 0, 1, 1);

  if (smooth === 0 && tone === 0 && detail === 0 && sharpen === 0 && !redeye) return cloneImage(img);

  let out = cloneImage(img);
  const skin = skinMask(img);
  if (smooth > 0) out = smoothSkin(out, { smooth, texture, skinOnly });
  if (tone !== 0) out = applySkinTone(out, tone, skinOnly ? skin : null);
  if (detail > 0) out = applyDetail(out, detail, skin);
  if (sharpen > 0) out = smartSharpen(out, { amount: sharpen, radius: 1, threshold: 0.015 });
  if (redeye) {
    out = redEyeRemove(out, { sensitivity: redeyeSensitivity, amount: redeyeAmount }).image;
  }
  return out;
}
