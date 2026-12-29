/**
 * Детали и шум фотографии: шумоподавление (guided по яркости и box по цвету),
 * умная резкость с порогом и защитой от ореолов, микроконтраст и общий
 * композит detailPhoto.
 *
 * Всё считается детерминированно над буфером RGBA, без внешних библиотек.
 * Вход не мутируется, полностью прозрачные пиксели (alpha = 0) остаются
 * как были.
 */
import { clamp, cloneImage, type PixelImage } from './photo';
import {
  blurLumaFast,
  boxBlurFloat,
  buildLuma,
  imgDims,
  numOpt,
  scaleOf,
  scanAlphaWeights
} from './photoTone';

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && !Number.isNaN(v);
}

// ---------- шумодав ----------

export interface DenoiseOptions {
  luminance?: number;
  color?: number;
  detail?: number;
}

/** Guided-фильтр по яркости: Y заменяется на сглаженную версию с сохранением краёв. */
function guidedLuma(
  y: Float32Array,
  w: number,
  h: number,
  total: number,
  minSide: number,
  luminance: number,
  detail: number,
  weights: Float32Array | null
): void {
  const aL = luminance / 100;
  const rL = clamp(Math.round(1 + aL * (2 + (6 * minSide) / 1500)), 1, 12);
  const eps = Math.pow(0.01 + 0.08 * aL, 2);
  const meanI = boxBlurFloat(y, w, h, rL, 1, weights);
  const buf = new Float32Array(total);
  for (let i = 0; i < total; i++) buf[i] = y[i] * y[i];
  const meanII = boxBlurFloat(buf, w, h, rL, 1, weights);
  const aArr = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const variance = Math.max(meanII[i] - meanI[i] * meanI[i], 0);
    const a = variance / (variance + eps);
    aArr[i] = a;
    buf[i] = meanI[i] * (1 - a);
  }
  const blurA = boxBlurFloat(aArr, w, h, rL, 1, weights);
  const blurB = boxBlurFloat(buf, w, h, rL, 1, weights);
  const dKeep = (detail / 100) * 0.6;
  for (let i = 0; i < total; i++) {
    const y0 = y[i];
    const q = blurA[i] * y0 + blurB[i];
    const yp = y0 + aL * (q - y0);
    y[i] = yp + dKeep * (y0 - yp);
  }
}

/**
 * Шумодав: яркостный — edge-preserving guided-фильтр, цветовой — box-размытие
 * по Cb/Cr, чтобы цветной шум ушёл, а яркостные детали не поплыли.
 */
export function denoisePhoto(img: PixelImage, opts: DenoiseOptions = {}): PixelImage {
  const o: DenoiseOptions = isRecord(opts) ? (opts as DenoiseOptions) : {};
  const luminance = numOpt(o.luminance, 0, 0, 100);
  const color = numOpt(o.color, 0, 0, 100);
  const detail = numOpt(o.detail, 50, 0, 100);
  if (luminance === 0 && color === 0) return cloneImage(img);
  const out = cloneImage(img);
  const { width: w, height: h, total } = imgDims(out);
  if (total === 0) return out;
  const data = out.data;
  const weights = scanAlphaWeights(data, total);
  const minSide = Math.min(w, h);
  const Y = new Float32Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    Y[i] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
  }
  if (color > 0) {
    const Cb = new Float32Array(total);
    const Cr = new Float32Array(total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      Cb[i] = (data[p + 2] / 255 - Y[i]) * 0.564;
      Cr[i] = (data[p] / 255 - Y[i]) * 0.713;
    }
    const aC = color / 100;
    const rC = clamp(Math.round(1 + (3 * minSide) / 1500), 1, 8);
    let bl = boxBlurFloat(Cb, w, h, rC, 2, weights);
    for (let i = 0; i < total; i++) Cb[i] += aC * (bl[i] - Cb[i]);
    bl = boxBlurFloat(Cr, w, h, rC, 2, weights);
    for (let i = 0; i < total; i++) Cr[i] += aC * (bl[i] - Cr[i]);
    if (luminance > 0) guidedLuma(Y, w, h, total, minSide, luminance, detail, weights);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      if (data[p + 3] === 0) continue;
      const y = Y[i];
      const r = clamp(y + Cr[i] / 0.713, 0, 1);
      const b = clamp(y + Cb[i] / 0.564, 0, 1);
      const g = clamp((y - 0.2126 * r - 0.0722 * b) / 0.7152, 0, 1);
      data[p] = r * 255;
      data[p + 1] = g * 255;
      data[p + 2] = b * 255;
    }
  } else if (luminance > 0) {
    const Y0 = new Float32Array(Y);
    guidedLuma(Y, w, h, total, minSide, luminance, detail, weights);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      if (data[p + 3] === 0) continue;
      const delta = (Y[i] - Y0[i]) * 255;
      if (delta === 0) continue;
      data[p] = clamp(data[p] + delta, 0, 255);
      data[p + 1] = clamp(data[p + 1] + delta, 0, 255);
      data[p + 2] = clamp(data[p + 2] + delta, 0, 255);
    }
  }
  return out;
}

// ---------- резкость ----------

export interface SharpenOptions {
  amount?: number;
  radius?: number;
  threshold?: number;
  halo?: number;
}

/**
 * Умная резкость (unsharp по яркости): мягкий порог не даёт усиливать шум
 * в ровных местах, ограничение ореолов и защита от клиппинга — без белых
 * и чёрных каёмок.
 */
export function sharpenPhoto(img: PixelImage, opts: SharpenOptions = {}): PixelImage {
  const o: SharpenOptions = isRecord(opts) ? (opts as SharpenOptions) : {};
  const amount = numOpt(o.amount, 0, 0, 2);
  const out0 = cloneImage(img);
  if (amount === 0) return out0;
  const radius = numOpt(o.radius, 1, 0.5, 8);
  const threshold = numOpt(o.threshold, 0.01, 0, 0.2);
  const halo = numOpt(o.halo, 0.3, 0, 1);
  const { width: w, height: h, total } = imgDims(out0);
  if (total === 0) return out0;
  const data = out0.data;
  const weights = scanAlphaWeights(data, total);
  const sc = scaleOf(out0);
  const r = clamp(Math.round(radius * sc), 1, 24);
  const Y = buildLuma(data, total);
  const blur = boxBlurFloat(Y, w, h, r, 2, weights);
  const limit = halo > 0 ? halo * 0.2 : Infinity;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const y = Y[i];
    let diff = y - blur[i];
    if (Math.abs(diff) <= threshold) diff = 0;
    else diff = diff - (diff > 0 ? threshold : -threshold);
    if (diff === 0) continue;
    let delta = amount * diff;
    delta = clamp(delta, -limit, limit);
    delta = clamp(delta, -y * 0.9, (1 - y) * 0.9);
    if (delta === 0) continue;
    const db = delta * 255;
    data[p] = clamp(data[p] + db, 0, 255);
    data[p + 1] = clamp(data[p + 1] + db, 0, 255);
    data[p + 2] = clamp(data[p + 2] + db, 0, 255);
  }
  return out0;
}

// ---------- микроконтраст ----------

export interface MicroContrastOptions {
  amount?: number;
  radius?: number;
}

/** Микроконтраст малого радиуса с мягким ограничением: фактура без галло. */
export function microContrast(img: PixelImage, opts: MicroContrastOptions = {}): PixelImage {
  const o: MicroContrastOptions = isRecord(opts) ? (opts as MicroContrastOptions) : {};
  const amount = numOpt(o.amount, 0, 0, 1);
  const out0 = cloneImage(img);
  if (amount === 0) return out0;
  const { width: w, height: h, total } = imgDims(out0);
  if (total === 0) return out0;
  const minSide = Math.min(w, h);
  const radiusIn = numOpt(o.radius, 0.01 * minSide, 1, 48);
  const sc = scaleOf(out0);
  const rM = clamp(Math.round(radiusIn * sc), 2, 48);
  const data = out0.data;
  const weights = scanAlphaWeights(data, total);
  const Y = buildLuma(data, total);
  const base = blurLumaFast(Y, w, h, rM, weights);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const k = (Y[i] - base[i]) / 0.25;
    if (k === 0) continue;
    const delta = (amount * 0.25 * k) / (1 + Math.abs(k));
    if (delta === 0) continue;
    const db = delta * 255;
    data[p] = clamp(data[p] + db, 0, 255);
    data[p + 1] = clamp(data[p + 1] + db, 0, 255);
    data[p + 2] = clamp(data[p + 2] + db, 0, 255);
  }
  return out0;
}

// ---------- композит и пресеты ----------

export type DetailPresetId = 'portrait_soft' | 'landscape' | 'night' | 'architecture' | 'film';

export interface DetailOptions {
  preset?: DetailPresetId | 'none';
  denoise?: number;
  denoiseColor?: number;
  detail?: number;
  sharpen?: number;
  radius?: number;
  threshold?: number;
  halo?: number;
  micro?: number;
  microRadius?: number;
}

export interface DetailPreset {
  id: DetailPresetId;
  label: string;
  hint: string;
  values: Omit<DetailOptions, 'preset'>;
}

export const DETAIL_PRESETS: DetailPreset[] = [
  {
    id: 'portrait_soft',
    label: 'Портрет мягкий',
    hint: 'умеренный шумодав и мягкая резкость — кожа без песчинок и галло',
    values: {
      denoise: 35,
      denoiseColor: 30,
      detail: 60,
      sharpen: 0.35,
      radius: 1,
      threshold: 0.02,
      halo: 0.25
    }
  },
  {
    id: 'landscape',
    label: 'Пейзаж чёткий',
    hint: 'тонкий шумодав, микроконтраст и уверенная резкость без каёмок',
    values: {
      denoise: 10,
      denoiseColor: 10,
      detail: 50,
      sharpen: 0.9,
      radius: 1,
      threshold: 0.008,
      halo: 0.35,
      micro: 0.35,
      microRadius: 12
    }
  },
  {
    id: 'night',
    label: 'Ночь',
    hint: 'сильный шумодав яркости и цвета, бережная резкость',
    values: {
      denoise: 70,
      denoiseColor: 60,
      detail: 35,
      sharpen: 0.25,
      radius: 1,
      threshold: 0.03,
      halo: 0.2
    }
  },
  {
    id: 'architecture',
    label: 'Архитектура',
    hint: 'чистые линии: микроконтраст и резкость с защитой от ореолов',
    values: {
      denoise: 15,
      denoiseColor: 15,
      detail: 50,
      sharpen: 0.7,
      radius: 1,
      threshold: 0.01,
      halo: 0.4,
      micro: 0.3,
      microRadius: 6
    }
  },
  {
    id: 'film',
    label: 'Киноплёнка',
    hint: 'плёночная мягкость: лёгкий шумодав, широкая резкость и фактура',
    values: {
      denoise: 25,
      denoiseColor: 20,
      detail: 55,
      sharpen: 0.45,
      radius: 1.2,
      threshold: 0.02,
      halo: 0.3,
      micro: 0.2,
      microRadius: 18
    }
  }
];

interface ResolvedDetail {
  denoise: number;
  denoiseColor: number;
  detail: number;
  sharpen: number;
  radius: number;
  threshold: number;
  halo: number;
  micro: number;
  microRadius: number | undefined;
}

function resolveDetail(opts: DetailOptions): ResolvedDetail {
  const o: DetailOptions = isRecord(opts) ? (opts as DetailOptions) : {};
  const presetRaw = typeof o.preset === 'string' ? o.preset : 'none';
  const found = DETAIL_PRESETS.find((p) => p.id === presetRaw);
  const base: Omit<DetailOptions, 'preset'> = found ? { ...found.values } : {};
  const pick = (k: keyof Omit<DetailOptions, 'preset'>): number | undefined => {
    const v = o[k];
    if (isNum(v)) return v;
    const b = base[k];
    return typeof b === 'number' ? b : undefined;
  };
  const microRadiusRaw = pick('microRadius');
  return {
    denoise: numOpt(pick('denoise'), 0, 0, 100),
    denoiseColor: numOpt(pick('denoiseColor'), 0, 0, 100),
    detail: numOpt(pick('detail'), 50, 0, 100),
    sharpen: numOpt(pick('sharpen'), 0, 0, 2),
    radius: numOpt(pick('radius'), 1, 0.5, 8),
    threshold: numOpt(pick('threshold'), 0.01, 0, 0.2),
    halo: numOpt(pick('halo'), 0.3, 0, 1),
    micro: numOpt(pick('micro'), 0, 0, 1),
    microRadius: microRadiusRaw === undefined ? undefined : numOpt(microRadiusRaw, 12, 1, 48)
  };
}

/**
 * Композит деталей: шумодав → микроконтраст → резкость.
 * Каждый шаг получает результат предыдущего; все нейтральные — копия входа.
 */
export function detailPhoto(img: PixelImage, opts: DetailOptions = {}): PixelImage {
  const r = resolveDetail(opts);
  if (r.denoise === 0 && r.denoiseColor === 0 && r.sharpen === 0 && r.micro === 0) return cloneImage(img);
  let cur: PixelImage = img;
  if (r.denoise > 0 || r.denoiseColor > 0) {
    cur = denoisePhoto(cur, { luminance: r.denoise, color: r.denoiseColor, detail: r.detail });
  }
  if (r.micro > 0) {
    cur = microContrast(cur, r.microRadius === undefined ? { amount: r.micro } : { amount: r.micro, radius: r.microRadius });
  }
  if (r.sharpen > 0) {
    cur = sharpenPhoto(cur, {
      amount: r.sharpen,
      radius: r.radius,
      threshold: r.threshold,
      halo: r.halo
    });
  }
  return cur;
}

/** Применяет готовый пресет деталей; неизвестный id — копия входа. */
export function applyDetailPreset(img: PixelImage, id: DetailPresetId): PixelImage {
  if (!DETAIL_PRESETS.some((p) => p.id === id)) return cloneImage(img);
  return detailPhoto(img, { preset: id });
}
