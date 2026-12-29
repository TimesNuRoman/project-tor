/**
 * Стилизация фотографии и маски.
 *
 * Всё считается попиксельно над буфером RGBA: пресеты стилей,
 * ручная тональная правка, сплит-тонирование, дуотон, блум и
 * маски — по форме, градиенту, свету и цвету.
 */
import { clamp, type PixelImage } from './photo';

/** Тоновая правка: тени, полутона, света. */
export interface GradeOptions {
  /** Общая экспозиция: -1..1 (темнее — светлее). */
  exposure?: number;
  /** Тени: -1..1 (темнее — светлее). */
  shadows?: number;
  /** Полутона: -1..1. */
  midtones?: number;
  /** Света: -1..1. */
  highlights?: number;
  /** Общий контраст: -1..1. */
  contrast?: number;
  /** Насыщенность: -1..1. */
  saturation?: number;
  /** Температура: -1..1 (холоднее — теплее). */
  temperature?: number;
  /** Тёплый оттенок теней: -1..1. */
  shadowTint?: number;
  /** Тёплый оттенок светов: -1..1. */
  highlightTint?: number;
  /** Сила цвета тонирования: 0..1. */
  tintStrength?: number;
}

export interface DuotoneOptions {
  /** Цвет теней. */
  shadow: string;
  /** Цвет светов. */
  highlight: string;
  /** Сила: 0..1 (0 — исходное фото, 1 — полный дуотон). */
  strength?: number;
}

export interface BwOptions {
  /** Доли каналов в ч/Б: красный, зелёный, синий. */
  red?: number;
  green?: number;
  blue?: number;
  /** Тон изображения: -1..1. */
  tone?: number;
}

export interface BloomOptions {
  /** Сила свечения: 0..1. */
  strength?: number;
  /** Радиус свечения в пикселях (не больше размера картинки). */
  radius?: number;
  /** Порог, с которого начинает светиться: 0..1. */
  threshold?: number;
}

export interface AberrationOptions {
  /** Сдвиг каналов в пикселях. */
  amount?: number;
}

export type MaskKind = 'shape' | 'gradient' | 'luminance' | 'color';

export interface MaskOptions {
  kind: MaskKind;
  /** Форма: ellipse | rect | roundrect. */
  shape?: 'ellipse' | 'rect' | 'roundrect';
  /** Радиус скругления для roundrect. */
  radius?: number;
  /** Угол линейного градиента в градусах: 0 — вправо, 90 — вниз. */
  angle?: number;
  /** Положение начала градиента 0..1. */
  from?: number;
  /** Положение конца градиента 0..1. */
  to?: number;
  /**
   * Мягкость края маски: у формы — в пикселях, у градиента и маски по свету —
   * сила сглаживания 0..1 (у света по умолчанию 0.08).
   */
  feather?: number;
  /** Порог по свету для маски по свету: 0..1 (по умолчанию 0.5). */
  threshold?: number;
  /** Цвет для маски по цвету (по умолчанию #ffffff). */
  color?: string;
  /** Допуск по цвету: 0..255 (по умолчанию 40). */
  tolerance?: number;
  /** Что оставляем: true — оставляем выбранное, false — убираем. */
  keep?: boolean;
  /**
   * Область маски в пикселях картинки: x, y, w, h.
   * Отрицательные w/h разворачиваются, часть за краями кадра просто обрезается.
   */
  rect?: { x: number; y: number; w: number; h: number };
}

/** Пресет стиля — как готовый фильтр в фоторедакторе. */
export interface StylePreset {
  id: string;
  label: string;
  hint: string;
  /** Иконка-эмодзи. */
  icon: string;
  /** Параметры стиля. */
  params: GradeOptions & {
    duotone?: DuotoneOptions;
    bw?: BwOptions;
    bloom?: BloomOptions;
    /** Зерно: 0..1. Шум детерминированный — одинаков от запуска к запуску. */
    grain?: number;
    /** Виньетка: 0..1. */
    vignette?: number;
    temperature?: number;
    /** Резкость и размытие в applyStyle не применяются — это отдельный шаг adjustPhoto. */
    sharpen?: number;
    blur?: number;
  };
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'editorial',
    label: 'Редакционный',
    hint: 'нейтральная правка света и мягкий контраст',
    icon: '📰',
    params: { shadows: 0.12, midtones: 0.05, highlights: -0.06, contrast: 0.12, saturation: 0.06 }
  },
  {
    id: 'noir',
    label: 'Нуар',
    hint: 'чёрно-белое с глубоким контрастом',
    icon: '🖤',
    params: {
      contrast: 0.3,
      grain: 0.12,
      vignette: 0.45,
      bw: { red: 0.28, green: 0.6, blue: 0.12, tone: -0.1 }
    }
  },
  {
    id: 'sepia',
    label: 'Сепия',
    hint: 'тёплый монохром',
    icon: '📜',
    params: {
      saturation: -0.55,
      temperature: 0.35,
      contrast: 0.1,
      duotone: { shadow: '#2A1C12', highlight: '#F0DCB4', strength: 0.65 }
    }
  },
  {
    id: 'bleach',
    label: 'Белила',
    hint: 'высокий контраст и низкая насыщенность',
    icon: '🩶',
    params: { saturation: -0.8, contrast: 0.35, shadows: -0.15 }
  },
  {
    id: 'faded',
    label: 'Выцветшее',
    hint: 'поднятые тени и мягкий тон',
    icon: '🌫️',
    params: { shadows: 0.3, midtones: 0.12, contrast: -0.15, saturation: -0.2 }
  },
  {
    id: 'warm',
    label: 'Тёплое',
    hint: 'тёплый свет и сочные цвета',
    icon: '🌅',
    params: { temperature: 0.4, saturation: 0.18, highlights: 0.08 }
  },
  {
    id: 'cold',
    label: 'Холодное',
    hint: 'синеватый тон, спокойные цвета',
    icon: '❄️',
    params: { temperature: -0.4, saturation: -0.08, contrast: 0.08 }
  },
  {
    id: 'cinematic',
    label: 'Кинематограф',
    hint: 'глубокие тени, лёгкий bloom и плёнка',
    icon: '🎬',
    params: {
      shadows: -0.22,
      highlights: -0.05,
      contrast: 0.2,
      saturation: 0.05,
      tintStrength: 0.35,
      shadowTint: 0.5,
      highlightTint: 0.2,
      bloom: { strength: 0.35, radius: 8, threshold: 0.75 },
      grain: 0.08,
      vignette: 0.35
    }
  },
  {
    id: 'dreamy',
    label: 'Мечта',
    hint: 'мягкий свет, bloom и немного тепла',
    icon: '💭',
    params: {
      shadows: 0.25,
      highlights: 0.15,
      contrast: -0.1,
      temperature: 0.2,
      bloom: { strength: 0.5, radius: 14, threshold: 0.6 },
      saturation: 0.1
    }
  },
  {
    id: 'retro',
    label: 'Ретро',
    hint: 'плёночное зерно, приглушённый тон',
    icon: '📼',
    params: {
      saturation: -0.25,
      contrast: -0.08,
      shadows: 0.2,
      grain: 0.2,
      vignette: 0.3,
      temperature: 0.15
    }
  }
];

// ---------- вспомогательное ----------

function hexToRgb(hex: string): [number, number, number] {
  const s = typeof hex === 'string' ? hex.trim() : '';
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    // Только корректный hex: иначе parseInt даёт NaN и цвет превращается в чёрный.
    if (full.length >= 6 && /^[0-9a-f]{6}$/i.test(full.slice(0, 6))) {
      return [
        parseInt(full.slice(0, 2), 16),
        parseInt(full.slice(2, 4), 16),
        parseInt(full.slice(4, 6), 16)
      ];
    }
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    const channel = (v: number | undefined): number => {
      const n = v ?? 0;
      return Number.isFinite(n) ? clamp(n, 0, 255) : 0;
    };
    return [channel(p[0]), channel(p[1]), channel(p[2])];
  }
  return [128, 128, 128];
}

/** Число из опций: NaN не проходит дальше, а заменяется значением по умолчанию. */
function numOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && !Number.isNaN(value) ? value : fallback;
}

/** Обрезка в 0..1 с устойчивостью к NaN (NaN → 0). */
function unit(v: number): number {
  return v > 0 ? (v < 1 ? v : 1) : 0;
}

/** Размеры картинки в целых пикселях; нулевые/некорректные дают 0. */
function dims(img: PixelImage): { width: number; height: number; total: number } {
  const width = Number.isFinite(img.width) && img.width > 0 ? Math.floor(img.width) : 0;
  const height = Number.isFinite(img.height) && img.height > 0 ? Math.floor(img.height) : 0;
  return { width, height, total: width * height };
}

/** Детерминированный шум 0..1 по индексу пикселя: зерно одинаково от запуска к запуску. */
function noiseAt(index: number): number {
  let h = (index + 0x6d2b79f5) | 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

function copy(img: PixelImage): PixelImage {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
}

/**
 * Сдвигает часть диапазона яркости value (0..1), ограниченного lo..hi.
 * amount — сила и знак сдвига (положительный светлит), mode — где вес максимален.
 */
function applyRange(
  value: number,
  lo: number,
  hi: number,
  amount: number,
  /** Где вес максимален: 'low' — тёмный край, 'high' — светлый, 'mid' — середина. */
  mode: 'low' | 'high' | 'mid'
): number {
  if (amount === 0) return value;
  const mid = (lo + hi) / 2;
  const span = Math.max(0.001, (hi - lo) / 2);
  const t = clamp((value - mid) / span, -1, 1);
  const weight =
    mode === 'low' ? (1 + t) / 2 : mode === 'high' ? (1 - t) / 2 : 1 - Math.abs(t);
  // Положительный amount всегда светлит, отрицательный затемняет.
  const delta = amount * span * 0.6 * weight;
  return clamp(value + delta, 0, 1);
}

// ---------- стили ----------

/** Тоновая правка: тени, полутона, света, контраст, насыщенность. */
export function gradePhoto(img: PixelImage, opts: GradeOptions = {}): PixelImage {
  const out = copy(img);
  const data = out.data;
  const exposure = clamp(numOr(opts.exposure, 0), -1, 1);
  const shadows = clamp(numOr(opts.shadows, 0), -1, 1);
  const midtones = clamp(numOr(opts.midtones, 0), -1, 1);
  const highlights = clamp(numOr(opts.highlights, 0), -1, 1);
  const contrast = clamp(numOr(opts.contrast, 0), -1, 1);
  const saturation = clamp(numOr(opts.saturation, 0), -1, 1);
  const temperature = clamp(numOr(opts.temperature, 0), -1, 1);
  const shadowTint = clamp(numOr(opts.shadowTint, 0), -1, 1);
  const highlightTint = clamp(numOr(opts.highlightTint, 0), -1, 1);
  const tintStrength = clamp(numOr(opts.tintStrength, 0), 0, 1);
  // Нулевые шаги не вызываем — поведение то же, а цикл в два раза дешевле.
  const hasShadows = shadows !== 0;
  const hasMidtones = midtones !== 0;
  const hasHighlights = highlights !== 0;

  for (let p = 0; p + 3 < data.length; p += 4) {
    let r = data[p] / 255;
    let g = data[p + 1] / 255;
    let b = data[p + 2] / 255;

    // Экспозиция: положительное значение светлит, отрицательное затемняет.
    if (exposure !== 0) {
      r = clamp(r + exposure * 0.35, 0, 1);
      g = clamp(g + exposure * 0.35, 0, 1);
      b = clamp(b + exposure * 0.35, 0, 1);
    }

    // Тени: положительное значение поднимает их.
    if (hasShadows) {
      r = applyRange(r, 0, 0.5, shadows, 'low');
      g = applyRange(g, 0, 0.5, shadows, 'low');
      b = applyRange(b, 0, 0.5, shadows, 'low');
    }

    // Полутона: положительное светлит, отрицательное затемняет.
    if (hasMidtones) {
      r = applyRange(r, 0.25, 0.75, midtones, 'mid');
      g = applyRange(g, 0.25, 0.75, midtones, 'mid');
      b = applyRange(b, 0.25, 0.75, midtones, 'mid');
    }

    // Света: положительное значение приподнимает.
    if (hasHighlights) {
      r = applyRange(r, 0.5, 1, highlights, 'high');
      g = applyRange(g, 0.5, 1, highlights, 'high');
      b = applyRange(b, 0.5, 1, highlights, 'high');
    }

    if (contrast !== 0) {
      const k = 1 + contrast * 1.4;
      r = (r - 0.5) * k + 0.5;
      g = (g - 0.5) * k + 0.5;
      b = (b - 0.5) * k + 0.5;
    }

    if (saturation !== 0) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const f = 1 + saturation;
      r = lum + (r - lum) * f;
      g = lum + (g - lum) * f;
      b = lum + (b - lum) * f;
    }

    // Температура: тепло добавляет красный и убирает синий.
    if (temperature !== 0) {
      const t = temperature * 0.18;
      r = clamp(r + t, 0, 1);
      b = clamp(b - t, 0, 1);
    }

    if (tintStrength > 0) {
      // Тени уходят в холод, света — в тёплый.
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const cool = 1 - lum;
      const warm = lum;
      r += (shadowTint * cool - highlightTint * warm) * 0.09 * tintStrength;
      g += (shadowTint * cool * 0.2 + highlightTint * warm * 0.3) * tintStrength;
      b += (-shadowTint * cool * 0.25 + highlightTint * warm * 0.1) * tintStrength;
    }

    data[p] = clamp(r * 255, 0, 255);
    data[p + 1] = clamp(g * 255, 0, 255);
    data[p + 2] = clamp(b * 255, 0, 255);
  }
  return out;
}

/** Дуотон: тени и света красятся в два цвета. */
export function duotonePhoto(img: PixelImage, opts: DuotoneOptions): PixelImage {
  const out = copy(img);
  const strength = clamp(numOr(opts.strength, 1), 0, 1);
  if (strength <= 0) return out;
  const data = out.data;
  const { total } = dims(img);
  const [sr, sg, sb] = hexToRgb(opts.shadow);
  const [hr, hg, hb] = hexToRgb(opts.highlight);
  // Смешиваем в одной шкале 0..255: исходник и цвет дуотона.
  const keep = 1 - strength;
  const limit = Math.min(total * 4, data.length);
  for (let p = 0; p + 3 < limit; p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const tr = sr + (hr - sr) * lum;
    const tg = sg + (hg - sg) * lum;
    const tb = sb + (hb - sb) * lum;
    data[p] = clamp(r * keep + tr * strength, 0, 255);
    data[p + 1] = clamp(g * keep + tg * strength, 0, 255);
    data[p + 2] = clamp(b * keep + tb * strength, 0, 255);
  }
  return out;
}

/** Чёрно-белое по каналам. */
export function blackWhitePhoto(img: PixelImage, opts: BwOptions = {}): PixelImage {
  const out = copy(img);
  const data = out.data;
  const kr = clamp(numOr(opts.red, 0.299), 0, 1);
  const kg = clamp(numOr(opts.green, 0.587), 0, 1);
  const kb = clamp(numOr(opts.blue, 0.114), 0, 1);
  const sum = kr + kg + kb || 1;
  const tone = clamp(numOr(opts.tone, 0), -1, 1);
  const { total } = dims(img);
  const limit = Math.min(total * 4, data.length);
  for (let p = 0; p + 3 < limit; p += 4) {
    const lum =
      (data[p] * kr + data[p + 1] * kg + data[p + 2] * kb) / (255 * sum);
    const v = clamp((lum - 0.5) * (1 + tone * 1.2) + 0.5, 0, 1) * 255;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
  }
  return out;
}

/** Свечение вокруг ярких мест. */
export function bloomPhoto(img: PixelImage, opts: BloomOptions = {}): PixelImage {
  const strength = clamp(numOr(opts.strength, 0.3), 0, 1);
  const { width, height, total } = dims(img);
  if (strength <= 0 || !total) return copy(img);
  // Радиус больше картинки ничего не даёт, но заставляет перебирать
  // миллионы пустых отсчётов (и бесконечно крутиться при Infinity).
  const radius = clamp(Math.round(numOr(opts.radius, 8)), 1, Math.max(width, height));
  const threshold = clamp(numOr(opts.threshold, 0.75), 0, 1);
  const src = img.data;
  const denom = 1 - threshold || 1;
  const r = radius;

  // Квадратное окно с шагом 2 разделимо на горизонталь и вертикаль:
  // сумма по области равна произведению сумм по строке и столбцу.
  // Считаем через префиксные суммы — O(width*height) вместо O(width*height*radius²),
  // при этом результат тот же, что и у двойного цикла по (x+dx, y+dy).
  const rowSum = new Float32Array(total);
  const rowBuf = new Float32Array(width);
  const pref = new Float64Array(Math.max(width, height) + 2);

  // Границы окна и число отсчётов по каждой оси (одинаковые для всех строк/столбцов).
  const fillAxis = (n: number): { lo: Int32Array; hi: Int32Array; count: Int32Array } => {
    const lo = new Int32Array(n);
    const hi = new Int32Array(n);
    const count = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const parity = (i - r) & 1;
      let a = Math.max(0, i - r);
      if ((a & 1) !== parity) a++;
      let b = Math.min(n - 1, i + r);
      if ((b & 1) !== parity) b--;
      lo[i] = a;
      hi[i] = b;
      count[i] = b >= a ? ((b - a) >> 1) + 1 : 0;
    }
    return { lo, hi, count };
  };
  const axisX = fillAxis(width);
  const axisY = fillAxis(height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = (row + x) * 4;
      const lum = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
      rowBuf[x] = lum > threshold ? (lum - threshold) / denom : 0;
    }
    pref[0] = 0;
    pref[1] = 0;
    for (let x = 0; x < width; x++) pref[x + 2] = pref[x] + rowBuf[x];
    for (let x = 0; x < width; x++) {
      const lo = axisX.lo[x];
      const hi = axisX.hi[x];
      rowSum[row + x] = hi >= lo ? pref[hi + 2] - pref[lo] : 0;
    }
  }

  const out = copy(img);
  for (let x = 0; x < width; x++) {
    const cx = axisX.count[x];
    if (!cx) continue;
    pref[0] = 0;
    pref[1] = 0;
    for (let y = 0; y < height; y++) pref[y + 2] = pref[y] + rowSum[y * width + x];
    for (let y = 0; y < height; y++) {
      const cy = axisY.count[y];
      if (!cy) continue;
      const lo = axisY.lo[y];
      const hi = axisY.hi[y];
      if (hi < lo) continue;
      const sum = pref[hi + 2] - pref[lo];
      const n = cx * cy;
      // Та же точность, что и при хранении размытой маски во Float32Array.
      const g = Math.fround(sum / n) * strength * 255;
      const i = (y * width + x) * 4;
      out.data[i] = clamp(out.data[i] + g, 0, 255);
      out.data[i + 1] = clamp(out.data[i + 1] + g, 0, 255);
      out.data[i + 2] = clamp(out.data[i + 2] + g, 0, 255);
    }
  }
  return out;
}

/** Хроматическая аберрация: каналы расходятся по краям. */
export function aberrationPhoto(img: PixelImage, opts: AberrationOptions = {}): PixelImage {
  const { width, height } = dims(img);
  // Сдвиг больше ширины неотличим от ширины-1, но Infinity ломал индексы.
  const amount = Math.min(Math.max(0, Math.round(numOr(opts.amount, 1))), Math.max(0, width - 1));
  if (!amount || !width || !height) return copy(img);
  const out = copy(img);
  const data = img.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const rx = Math.min(width - 1, x + amount);
      const bx = Math.max(0, x - amount);
      out.data[i] = data[(y * width + rx) * 4];
      out.data[i + 2] = data[(y * width + bx) * 4 + 2];
    }
  }
  return out;
}

// ---------- маски ----------

/**
 * Строит маску: 1 — область маски, 0 — вне её.
 * Виды: форма, градиент, свет, цвет. Длина маски всегда width*height.
 * Неизвестный вид даёт пустую маску.
 */
export function buildMask(img: PixelImage, opts: MaskOptions): Float32Array {
  const { width, height, total } = dims(img);
  const mask = new Float32Array(total);
  if (!total) return mask;
  const kind = opts.kind;
  const feather = Math.max(0, numOr(opts.feather, 0));
  const keep = opts.keep !== false;

  if (kind === 'shape') {
    const rect = opts.rect;
    let x0 = numOr(rect?.x, 0);
    let y0 = numOr(rect?.y, 0);
    let rw = numOr(rect?.w, width);
    let rh = numOr(rect?.h, height);
    // Отрицательные размеры разворачиваем: rect {x:10, w:-5} — та же полоса, что {x:5, w:5}.
    if (rw < 0) {
      x0 += rw;
      rw = -rw;
    }
    if (rh < 0) {
      y0 += rh;
      rh = -rh;
    }
    const shape = opts.shape ?? 'ellipse';
    const cx = x0 + rw / 2;
    const cy = y0 + rh / 2;
    const rx = Math.max(1, rw / 2);
    const ry = Math.max(1, rh / 2);
    const corner = Math.max(0, Math.min(numOr(opts.radius, 24), rx, ry));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let edge: number;
        if (shape === 'rect') {
          const dx = Math.abs(x - cx) - rx;
          const dy = Math.abs(y - cy) - ry;
          edge = Math.max(dx, dy);
        } else if (shape === 'roundrect') {
          const dx = Math.abs(x - cx) - (rx - corner);
          const dy = Math.abs(y - cy) - (ry - corner);
          edge = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - corner;
        } else {
          edge = (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
        }
        // Расстояние в пикселях от края формы.
        let v = edge <= 0 ? 1 : 0;
        if (feather > 0 && edge > -feather) {
          v = clamp((feather - edge) / (feather * 2), 0, 1);
        }
        mask[y * width + x] = keep ? v : 1 - v;
      }
    }
    return mask;
  }

  if (kind === 'gradient') {
    const angle = (numOr(opts.angle, 0) * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const from = clamp(numOr(opts.from, 0), 0, 1);
    const to = clamp(numOr(opts.to, 1), 0, 1);
    const span = Math.max(0.0001, to - from);
    const cx = width / 2;
    const cy = height / 2;
    const half = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const proj = ((x - cx) * dx + (y - cy) * dy) / (half || 1);
        let v = clamp((proj + 0.5 - from) / span, 0, 1);
        if (feather > 0) v = clamp(v * (1 + feather * 2) - feather, 0, 1);
        mask[y * width + x] = keep ? v : 1 - v;
      }
    }
    return mask;
  }

  const data = img.data;
  const limit = Math.min(total, data.length >> 2);

  if (kind === 'luminance') {
    const threshold = clamp(numOr(opts.threshold, 0.5), 0, 1);
    const soft = Math.max(0.01, feather || 0.08);
    for (let p = 0; p < limit; p++) {
      const i = p * 4;
      const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      const v = clamp((lum - (threshold - soft)) / (soft * 2), 0, 1);
      mask[p] = keep ? v : 1 - v;
    }
    return mask;
  }

  if (kind !== 'color') return mask;

  // По цвету.
  const [r0, g0, b0] = hexToRgb(opts.color ?? '#ffffff');
  const tolerance = clamp(numOr(opts.tolerance, 40), 0, 255);
  for (let p = 0; p < limit; p++) {
    const i = p * 4;
    const dr = data[i] - r0;
    const dg = data[i + 1] - g0;
    const db = data[i + 2] - b0;
    const dist = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
    const v = dist <= tolerance ? 1 : 0;
    mask[p] = keep ? v : 1 - v;
  }
  return mask;
}

/**
 * Применяет правку только внутри маски: за пределами маски пиксели
 * остаются нетронутыми. Альфа-канал не меняется. Если длина маски
 * не совпадает с размером картинки, лишние пиксели игнорируются.
 */
export function applyMasked(
  img: PixelImage,
  mask: Float32Array,
  edit: (src: PixelImage) => PixelImage
): PixelImage {
  const out = copy(img);
  const edited = edit(copy(img));
  // Маска и результат правки могут не совпадать с картинкой по длине —
  // смешиваем только там, где данные есть у всех трёх буферов.
  const limit = Math.min(mask.length, out.data.length >> 2, edited.data.length >> 2);
  for (let p = 0; p < limit; p++) {
    const m = unit(mask[p]);
    if (m <= 0) continue;
    const i = p * 4;
    if (m >= 1) {
      out.data[i] = edited.data[i];
      out.data[i + 1] = edited.data[i + 1];
      out.data[i + 2] = edited.data[i + 2];
      continue;
    }
    out.data[i] = img.data[i] * (1 - m) + edited.data[i] * m;
    out.data[i + 1] = img.data[i + 1] * (1 - m) + edited.data[i + 1] * m;
    out.data[i + 2] = img.data[i + 2] * (1 - m) + edited.data[i + 2] * m;
  }
  return out;
}

/** Маска как отдельный слой: белое поле, прозрачность по маске. */
export function maskToLayer(img: PixelImage, mask: Float32Array): PixelImage {
  const { total } = dims(img);
  const data = new Uint8ClampedArray(total * 4);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    // RGB белый на всей картинке, даже если маска короче размера кадра.
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = p < mask.length ? unit(mask[p]) * 255 : 0;
  }
  return { data, width: img.width, height: img.height };
}

/** Применяет стиль по пресету. */
export function applyStyle(img: PixelImage, preset: StylePreset): PixelImage {
  let out = img;
  const p = preset.params;
  if (p.bw) out = blackWhitePhoto(out, p.bw);
  if (p.duotone) out = duotonePhoto(out, p.duotone);
  const hasGrade =
    p.exposure !== undefined ||
    p.shadows !== undefined ||
    p.midtones !== undefined ||
    p.highlights !== undefined ||
    p.contrast !== undefined ||
    p.saturation !== undefined ||
    p.temperature !== undefined ||
    p.shadowTint !== undefined ||
    p.highlightTint !== undefined ||
    p.tintStrength !== undefined;
  if (hasGrade) {
    out = gradePhoto(out, {
      exposure: p.exposure,
      shadows: p.shadows,
      midtones: p.midtones,
      highlights: p.highlights,
      contrast: p.contrast,
      saturation: p.saturation,
      temperature: p.temperature,
      shadowTint: p.shadowTint,
      highlightTint: p.highlightTint,
      tintStrength: p.tintStrength
    });
  }
  if (p.bloom) out = bloomPhoto(out, p.bloom);
  // Шаги зерна и виньетки правят буфер на месте — нужна своя копия.
  // Если до них ничего не применялось, out указывает на исходник.
  if (out === img) out = copy(img);
  const grain = numOr(p.grain, 0);
  if (grain !== 0) {
    const data = out.data;
    for (let p2 = 0, i = 0; i + 3 < data.length; p2++, i += 4) {
      // Детерминированный шум: стиль с зерном даёт один и тот же результат.
      const n = (noiseAt(p2) - 0.5) * grain * 46;
      data[i] = clamp(data[i] + n, 0, 255);
      data[i + 1] = clamp(data[i + 1] + n, 0, 255);
      data[i + 2] = clamp(data[i + 2] + n, 0, 255);
    }
  }
  const vignette = numOr(p.vignette, 0);
  if (vignette !== 0) {
    const { width, height } = dims(img);
    const data = out.data;
    const cx = width / 2;
    const cy = height / 2;
    const maxD = Math.hypot(cx, cy);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const d = Math.hypot(x - cx, y - cy) / (maxD || 1);
        const f = 1 - vignette * Math.pow(d, 2.2) * 0.9;
        const i = (y * width + x) * 4;
        data[i] = clamp(data[i] * f, 0, 255);
        data[i + 1] = clamp(data[i + 1] * f, 0, 255);
        data[i + 2] = clamp(data[i + 2] * f, 0, 255);
      }
    }
  }
  return out;
}
