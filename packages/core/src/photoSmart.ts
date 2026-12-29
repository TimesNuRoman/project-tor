/**
 * Умные операции с фотографией: умное удаление фона, умная коррекция цвета
 * и умная тень объекта. Работают на буфере RGBA, без внешних библиотек.
 */
import { clamp, parseHex, type PixelImage } from './photo';

/** Перцептивное расстояние между цветом пикселя и цветом-центром. */
function distColor(r: number, g: number, b: number, c: number[]): number {
  return distRgb(r, g, b, c[0], c[1], c[2]);
}

/** То же расстояние по каналам — без создания промежуточного массива. */
function distRgb(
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

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Конечное число из опции: не-число, NaN и ±Infinity заменяются значением по умолчанию. */
function optNum(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

/** Опция с диапазоном: ±Infinity упирается в границу, NaN и не-число — значение по умолчанию. */
function optClamp(v: unknown, lo: number, hi: number, def: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return clamp(def, lo, hi);
  return clamp(v, lo, hi);
}

// ---------- умное удаление фона ----------

export interface SmartBgOptions {
  /** Дополнительный допуск к цветам фона, 0..100 (по умолчанию 6). */
  tolerance?: number;
  /** Мягкость края: число проходов сглаживания маски 0..6 (по умолчанию 2). */
  feather?: number;
  /** Убирать цветную кайму фона на полупрозрачных пикселях (по умолчанию да). */
  defringe?: boolean;
}

export interface MatteOptions {
  /** Убирать цветную кайму фона на полупрозрачных пикселях (по умолчанию да). */
  defringe?: boolean;
}

interface Cluster {
  center: number[];
  spread: number;
  share: number;
}

/**
 * Цвета по периметру картинки — из них собирается палитра фона.
 * Четвёртое число — сторона периметра (0 верх, 1 низ, 2 лево, 3 право):
 * по ней видно, лежит ли цвет на нескольких сторонах или только на одной
 * (например, одежда человека, упирающегося в нижний край кадра).
 */
function sampleBorder(data: Uint8ClampedArray, width: number, height: number): number[][] {
  const step = Math.max(1, Math.floor(Math.min(width, height) / 60));
  const out: number[][] = [];
  const add = (x: number, y: number, edge: number) => {
    const i = (y * width + x) * 4;
    out.push([data[i], data[i + 1], data[i + 2], edge]);
  };
  for (let x = 0; x < width; x += step) {
    add(x, 0, 0);
    add(x, height - 1, 1);
  }
  for (let y = step; y < height - step; y += step) {
    add(0, y, 2);
    add(width - 1, y, 3);
  }
  return out;
}

/** Кластеризация цветов периметра: k-средних с детерминированным стартом. */
function clusterColors(samples: number[][], k: number): Cluster[] {
  if (!samples.length) return [];
  const centers: number[][] = [samples[0].slice()];
  const kk = Math.min(k, samples.length);
  while (centers.length < kk) {
    let best = 0;
    let bestD = -1;
    for (let s = 0; s < samples.length; s++) {
      let dmin = Infinity;
      for (const c of centers) dmin = Math.min(dmin, distColor(samples[s][0], samples[s][1], samples[s][2], c));
      if (dmin > bestD) {
        bestD = dmin;
        best = s;
      }
    }
    if (bestD < 6) break;
    centers.push(samples[best].slice());
  }
  const assign = new Array<number>(samples.length).fill(0);
  for (let it = 0; it < 10; it++) {
    let changed = false;
    for (let s = 0; s < samples.length; s++) {
      let bi = 0;
      let bd = Infinity;
      for (let j = 0; j < centers.length; j++) {
        const d = distColor(samples[s][0], samples[s][1], samples[s][2], centers[j]);
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      if (assign[s] !== bi) {
        assign[s] = bi;
        changed = true;
      }
    }
    if (!changed && it > 0) break;
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let s = 0; s < samples.length; s++) {
      const a = assign[s];
      sums[a][0] += samples[s][0];
      sums[a][1] += samples[s][1];
      sums[a][2] += samples[s][2];
      sums[a][3]++;
    }
    for (let j = 0; j < centers.length; j++) {
      if (sums[j][3]) centers[j] = [sums[j][0] / sums[j][3], sums[j][1] / sums[j][3], sums[j][2] / sums[j][3]];
    }
  }
  const spread = centers.map(() => 0);
  const share = centers.map(() => 0);
  const edges = centers.map(() => new Set<number>());
  for (let s = 0; s < samples.length; s++) {
    const a = assign[s];
    share[a]++;
    spread[a] += distColor(samples[s][0], samples[s][1], samples[s][2], centers[a]);
    edges[a].add(samples[s][3] ?? 0);
  }
  const total = samples.length;
  const out: Cluster[] = [];
  for (let j = 0; j < centers.length; j++) {
    if (!share[j]) continue;
    const sh = share[j] / total;
    // Фон либо занимает почти весь периметр, либо встречается на нескольких
    // его сторонах. Цвет, зажатый на одной стороне (одежда в кадре), — объект.
    const isBg = sh >= 0.4 || (sh >= 0.12 && edges[j].size >= 2);
    if (!isBg) continue;
    out.push({ center: centers[j], spread: spread[j] / share[j], share: sh });
  }
  if (!out.length) {
    // Совсем пёстрый периметр — берём самый частый цвет как фон.
    let best = 0;
    for (let j = 1; j < centers.length; j++) if (share[j] > share[best]) best = j;
    if (share[best]) out.push({ center: centers[best], spread: spread[best] / share[best], share: 1 });
  }
  return out.sort((a, b) => b.share - a.share).slice(0, 4);
}

interface BackgroundCore {
  /** Маска фона: 1 — фон, 0 — объект. */
  mask: Float32Array;
  /** Палитра цветов периметра. */
  clusters: Cluster[];
  /** Допуск на каждый кластер палитры. */
  tol: number[];
}

/**
 * Общая часть умного снятия фона: заливка фона от краёв и мягкая маска края.
 * Возвращает маску фона (1 — фон) и палитру периметра — по ней
 * smartRemoveBackground чистит цветную кайму.
 */
function backgroundMaskCore(img: PixelImage, opts: SmartBgOptions): BackgroundCore {
  const { data, width, height } = img;
  if (!(width >= 2) || !(height >= 2)) {
    const n = width > 0 && height > 0 ? width * height : 0;
    return { mask: new Float32Array(n), clusters: [], tol: [] };
  }

  const samples = sampleBorder(data, width, height);
  const clusters = clusterColors(samples, 4);
  if (!clusters.length) return { mask: new Float32Array(width * height), clusters: [], tol: [] };
  const extra = optClamp(opts.tolerance, 0, 100, 6);
  // База допуска невелика: светлый объект на светлом фоне не должен попадать
  // в фон только потому, что он «чуть-чуть» отличается от периметра.
  const tol = clusters.map((c) => clamp(10 + c.spread * 1.4 + extra, 10, 100));

  // 1. Заливка от краёв: пиксель — фон, если близок к одному из цветов периметра.
  const bg = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const isBg = (p: number): boolean => {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    for (let k = 0; k < clusters.length; k++) {
      if (distColor(r, g, b, clusters[k].center) <= tol[k]) return true;
    }
    return false;
  };
  // Локальный перепад на границе: даже близкий к фону цвет не заливаем,
  // если соседние пиксели резко различаются — это край светлого объекта.
  const baseSpread = clusters.reduce((s, c) => s + c.spread * c.share, 0);
  const stepTol = clamp(6 + baseSpread * 2.2, 6, 20);
  const near = (p: number, q: number): number => {
    const ip = p * 4;
    const iq = q * 4;
    return distRgb(data[ip], data[ip + 1], data[ip + 2], data[iq], data[iq + 1], data[iq + 2]);
  };
  const push = (p: number, from: number) => {
    if (bg[p]) return;
    if (from >= 0 && near(p, from) > stepTol) return;
    if (!isBg(p)) return;
    bg[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < width; x++) {
    push(x, -1);
    push((height - 1) * width + x, -1);
  }
  for (let y = 0; y < height; y++) {
    push(y * width, -1);
    push(y * width + width - 1, -1);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p / width) | 0;
    if (x > 0) push(p - 1, p);
    if (x < width - 1) push(p + 1, p);
    if (y > 0) push(p - width, p);
    if (y < height - 1) push(p + width, p);
  }

  // 2. Граница объекта: пиксели вплотную к снятому фону получают мягкую альфу.
  const soft = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (bg[p]) {
        soft[p] = 1;
        continue;
      }
      const edge =
        (x > 0 && bg[p - 1]) ||
        (x < width - 1 && bg[p + 1]) ||
        (y > 0 && bg[p - width]) ||
        (y < height - 1 && bg[p + width]) ||
        (x > 0 && y > 0 && bg[p - width - 1]) ||
        (x < width - 1 && y > 0 && bg[p - width + 1]) ||
        (x > 0 && y < height - 1 && bg[p + width - 1]) ||
        (x < width - 1 && y < height - 1 && bg[p + width + 1]);
      if (!edge) continue;
      const i = p * 4;
      let m = 0;
      for (let k = 0; k < clusters.length; k++) {
        const d = distColor(data[i], data[i + 1], data[i + 2], clusters[k].center);
        const v = clamp((tol[k] - d) / Math.max(8, tol[k] * 0.9), 0, 1);
        if (v > m) m = v;
      }
      soft[p] = m * 0.9;
    }
  }

  // 3. Сглаживание маски — мягкий край без ступенек.
  const passes = clampInt(Math.round(optClamp(opts.feather, 0, 6, 2)), 0, 6);
  if (passes > 0) {
    const tmp = new Float32Array(soft.length);
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = 0;
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= width) continue;
              sum += soft[yy * width + xx];
              n++;
            }
          }
          tmp[y * width + x] = n ? sum / n : 0;
        }
      }
      soft.set(tmp);
    }
  }

  return { mask: soft, clusters, tol };
}

/**
 * Маска фона умного снятия фона: 1 — фон, 0 — объект, длина width*height.
 * Тот же расчёт, что в smartRemoveBackground, но без изменения картинки —
 * маску используют «Фокус и фон» и ручное выделение.
 */
export function smartBackgroundMask(
  img: PixelImage,
  opts: { tolerance?: number; feather?: number } = {}
): Float32Array {
  return backgroundMaskCore(img, { tolerance: opts?.tolerance, feather: opts?.feather }).mask;
}

/**
 * Умное удаление фона.
 *
 * В отличие от простой заливки от краёв: фон оценивается по нескольким
 * цветам периметра (например, небо и земля, свет и тень), допуск подбирается
 * под шум периметра, а край объекта получает мягкую маску и очистку от
 * цветной каймы фона.
 */
export function smartRemoveBackground(img: PixelImage, opts: SmartBgOptions = {}): PixelImage {
  const { data, width, height } = img;
  const out: PixelImage = { data: new Uint8ClampedArray(data), width, height };
  if (width < 2 || height < 2) return out;

  const { mask: soft, clusters } = backgroundMaskCore(img, opts ?? {});
  if (!clusters.length) return out;

  // 4. Применение: альфа и очистка каймы от цвета фона.
  // 4. Применение: альфа и очистка каймы от цвета фона.
  const defringe = opts.defringe !== false;
  for (let p = 0; p < soft.length; p++) {
    const i = p * 4;
    const a = (data[i + 3] / 255) * (1 - soft[p]);
    out.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
    if (defringe && a > 0.05 && a < 0.95) {
      let best = 0;
      let bd = Infinity;
      for (let k = 0; k < clusters.length; k++) {
        const d = distColor(data[i], data[i + 1], data[i + 2], clusters[k].center);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      const c = clusters[best].center;
      out.data[i] = clamp((data[i] - (1 - a) * c[0]) / a, 0, 255);
      out.data[i + 1] = clamp((data[i + 1] - (1 - a) * c[1]) / a, 0, 255);
      out.data[i + 2] = clamp((data[i + 2] - (1 - a) * c[2]) / a, 0, 255);
    }
  }
  return out;
}

/**
 * Наложение готовой маски объекта на картинку: matte[p] = 1 — объект, 0 — фон.
 * Маску даёт нейросеть (или любой внешний источник), вход не мутируется.
 * При defringe цветная кайма на полупрозрачных пикселях снимается оценкой
 * цвета фона по соседним удалённым пикселям — край не светится фоном.
 */
export function applyBackgroundMatte(
  img: PixelImage,
  matte: ArrayLike<number>,
  opts: MatteOptions = {}
): PixelImage {
  const { data, width, height } = img;
  const out: PixelImage = { data: new Uint8ClampedArray(data), width, height };
  const n = width * height;
  if (!(width > 0) || !(height > 0) || n <= 0) return out;
  if (!matte || typeof (matte as { length?: unknown }).length !== 'number' || matte.length < n) return out;
  const keep = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const m = Number(matte[p]);
    keep[p] = Number.isFinite(m) ? clamp(m, 0, 1) : 0;
  }
  const defringe = opts.defringe !== false;
  const R = 6;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      const k = keep[p];
      out.data[i + 3] = Math.round(clamp((data[i + 3] / 255) * k, 0, 1) * 255);
      if (!defringe || k < 0.12 || k > 0.95) continue;
      // цвет фона рядом: среднее по удалённым пикселям вокруг
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sn = 0;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const q = yy * width + xx;
          if (keep[q] > 0.04) continue;
          const qi = q * 4;
          sr += data[qi];
          sg += data[qi + 1];
          sb += data[qi + 2];
          sn++;
        }
      }
      if (sn < 3) continue;
      const inv = 1 - k;
      out.data[i] = clamp((data[i] - inv * (sr / sn)) / k, 0, 255);
      out.data[i + 1] = clamp((data[i + 1] - inv * (sg / sn)) / k, 0, 255);
      out.data[i + 2] = clamp((data[i + 2] - inv * (sb / sn)) / k, 0, 255);
    }
  }
  return out;
}

// ---------- умная коррекция цвета ----------

export interface SmartColorOptions {
  /** Сила коррекции 0..1 (по умолчанию 0.85). */
  strength?: number;
  /** Подтянуть приглушённые цвета (vibrance), по умолчанию да. */
  vibrance?: boolean;
}

/**
 * Умная коррекция цвета: баланс белого по серому миру, автоуровни по
 * яркости (0.5% и 99.5% перцентили), гамма по медианной яркости к 0.46 и
 * аккуратный vibrance для приглушённых снимков.
 */
export function smartColorCorrect(img: PixelImage, opts: SmartColorOptions = {}): PixelImage {
  const { data, width, height } = img;
  const out: PixelImage = { data: new Uint8ClampedArray(data), width, height };
  const strength = optClamp(opts.strength, 0, 1, 0.85);
  if (!(width > 0) || !(height > 0) || strength <= 0) return out;
  const n = width * height;

  const hist = new Float64Array(256);
  let count = 0;
  let mr = 0;
  let mg = 0;
  let mb = 0;
  let midCount = 0;
  let satSum = 0;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    hist[clampInt(Math.round(L * 255), 0, 255)]++;
    count++;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    satSum += mx > 0 ? (mx - mn) / mx : 0;
    if (L >= 0.12 && L <= 0.88) {
      mr += r;
      mg += g;
      mb += b;
      midCount++;
    }
  }
  if (count < 16 || !midCount) return out;
  mr /= midCount;
  mg /= midCount;
  mb /= midCount;
  const meanSat = satSum / count;

  // Баланс белого: средний цвет полутонов тянем к серому.
  const gray = (mr + mg + mb) / 3;
  let fr = clamp(gray / Math.max(mr, 0.02), 0.78, 1.3);
  let fg = clamp(gray / Math.max(mg, 0.02), 0.78, 1.3);
  let fb = clamp(gray / Math.max(mb, 0.02), 0.78, 1.3);
  fr = 1 + (fr - 1) * strength;
  fg = 1 + (fg - 1) * strength;
  fb = 1 + (fb - 1) * strength;

  // Автоуровни и гамма по яркости.
  let acc = 0;
  let lo = 0;
  let hi = 255;
  let median = 128;
  let loFound = false;
  let medFound = false;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (!loFound && acc >= count * 0.005) {
      lo = i;
      loFound = true;
    }
    if (!medFound && acc >= count * 0.5) {
      median = i;
      medFound = true;
    }
    if (acc >= count * 0.995) {
      hi = i;
      break;
    }
  }
  if (hi <= lo + 10) {
    lo = 0;
    hi = 255;
  }
  const loN = lo / 255;
  const span = Math.max(0.05, hi / 255 - loN);
  const medianT = clamp((median / 255 - loN) / span, 0.03, 0.97);
  const gamma = clamp(Math.log(0.46) / Math.log(medianT), 0.6, 1.75);
  const gEff = 1 + (gamma - 1) * strength;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const L = i / 255;
    const t = clamp((L - loN) / span, 0, 1);
    const mapped = Math.pow(t, gEff);
    lut[i] = L * (1 - strength) + mapped * strength;
  }

  const boost = opts.vibrance === false ? 0 : clamp((0.5 - meanSat) * 1.3, 0, 0.45) * strength;

  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (data[i + 3] < 8) continue;
    let r = clamp((data[i] / 255) * fr, 0, 1);
    let g = clamp((data[i + 1] / 255) * fg, 0, 1);
    let b = clamp((data[i + 2] / 255) * fb, 0, 1);
    let L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const target = lut[clampInt(Math.round(L * 255), 0, 255)];
    if (L > 0.0005) {
      const k = target / L;
      r *= k;
      g *= k;
      b *= k;
    }
    if (boost > 0) {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const f = 1 + boost * (1 - sat);
      L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = L + (r - L) * f;
      g = L + (g - L) * f;
      b = L + (b - L) * f;
    }
    out.data[i] = Math.round(clamp(r, 0, 1) * 255);
    out.data[i + 1] = Math.round(clamp(g, 0, 1) * 255);
    out.data[i + 2] = Math.round(clamp(b, 0, 1) * 255);
  }
  return out;
}

// ---------- умная тень объекта ----------

export interface ObjectShadowOptions {
  /** Сдвиг тени по X, px (приоритетнее dxPct). */
  dx?: number;
  /** Сдвиг тени по Y, px (приоритетнее dyPct). */
  dy?: number;
  /** Радиус размытия тени, px (приоритетнее blurPct). */
  blur?: number;
  /** Сдвиг тени по X в процентах от base = max(8, min(w, h)) объекта: -50..50, по умолчанию 0. */
  dxPct?: number;
  /** Сдвиг тени по Y в процентах от base: -50..50, по умолчанию 5. */
  dyPct?: number;
  /** Размытие тени в процентах от base: 0..50, по умолчанию 3.5. */
  blurPct?: number;
  /** Прозрачность тени 0..1 (по умолчанию 0.42). */
  opacity?: number;
  /** Цвет тени: hex или rgb(); невалидная строка — чёрный. */
  color?: string;
}

interface AlphaStats {
  /** Доля прозрачных пикселей 0..1. */
  share: number;
  /** Границы непрозрачной части; null, если её нет. */
  box: { x: number; y: number; w: number; h: number } | null;
}

/** Доля прозрачных пикселей и границы непрозрачной части за один проход. */
function alphaStats(img: PixelImage): AlphaStats {
  const { data, width, height } = img;
  let t = 0;
  let total = 0;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const a = data[(row + x) * 4 + 3];
      total++;
      if (a < 128) t++;
      if (a < 8) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return {
    share: total ? t / total : 0,
    box: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
  };
}

/** Доля прозрачных пикселей 0..1: 0 — картинка непрозрачная. */
export function transparentShare(img: PixelImage): number {
  return alphaStats(img).share;
}

/** Границы непрозрачной части; null, если её нет. */
export function alphaBounds(
  img: PixelImage
): { x: number; y: number; w: number; h: number } | null {
  return alphaStats(img).box;
}

/** Горизонтальный проход размытия скользящим окном: src → dst. */
function boxBlurRow(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[row + clampInt(x, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      dst[row + x] = sum / win;
      sum += src[row + clampInt(x + r + 1, 0, w - 1)] - src[row + clampInt(x - r, 0, w - 1)];
    }
  }
}

/** Вертикальный проход размытия скользящим окном: src → dst. */
function boxBlurCol(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const win = 2 * r + 1;
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += src[clampInt(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / win;
      sum += src[clampInt(y + r + 1, 0, h - 1) * w + x] - src[clampInt(y - r, 0, h - 1) * w + x];
    }
  }
}

/** Цвет тени в допустимом формате: hex (#rgb/#rgba/#rrggbb/#rrggbbaa) или rgb()/rgba(). */
const SHADOW_COLOR_RE = /^(#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|rgba?\([^)]*\))$/;

/** Каналы цвета тени: невалидная строка — чёрный (а не белый по умолчанию parseHex). */
function shadowColor(v: unknown): [number, number, number] {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || !SHADOW_COLOR_RE.test(s)) return [0, 0, 0];
  const hex = parseHex(s);
  return [clamp(hex[0], 0, 255), clamp(hex[1], 0, 255), clamp(hex[2], 0, 255)];
}

/**
 * Умная тень объекта.
 *
 * Берёт вырезанный объект (картинка с прозрачным фоном), строит его силуэт,
 * размывает и сдвигает вниз — получается мягкая падающая тень под объектом.
 * Холст немного расширяется, чтобы тень не обрезалась; если blur/dx/dy заданы
 * абсурдно большими, отступ ограничивается, чтобы холст не разрастался
 * бесконечно. Если прозрачности нет — картинка возвращается как есть
 * (сначала нужно снять фон).
 */
export function objectShadow(img: PixelImage, opts: ObjectShadowOptions = {}): PixelImage {
  const { data, width, height } = img;
  const clone = (): PixelImage => ({ data: new Uint8ClampedArray(data), width, height });
  if (width < 2 || height < 2) return clone();
  const stats = alphaStats(img);
  const box = stats.box;
  if (stats.share < 0.005 || !box) return clone();

  const base = Math.max(8, Math.min(box.w, box.h));
  // Сдвиг и размытие в процентах от меньшей стороны объекта: один пресет
  // выглядит одинаково на 800 и 4000 px. Явные пиксельные dx/dy/blur важнее.
  const dxPct = optClamp(opts.dxPct, -50, 50, 0);
  const dyPct = optClamp(opts.dyPct, -50, 50, 5);
  const blurPct = optClamp(opts.blurPct, 0, 50, 3.5);
  let dx = Math.round(optNum(opts.dx, (base * dxPct) / 100));
  let dy = Math.round(optNum(opts.dy, (base * dyPct) / 100));
  let blur = Math.max(0, Math.round(optNum(opts.blur, (base * blurPct) / 100)));
  const opacity = optClamp(opts.opacity, 0, 1, 0.42);
  const [sr, sg, sb] = shadowColor(opts.color);

  // Отступ вокруг картинки: тень не должна обрезаться, но и холст не должен
  // разрастаться бесконечно, если blur/dx/dy заданы абсурдно большими —
  // такие значения пропорционально сжимаются под допустимый отступ.
  const marginFor = (b: number, sx: number, sy: number): number =>
    Math.max(4, Math.round(b * 2 + Math.max(Math.abs(sx), Math.abs(sy)) + 2));
  const marginCap = Math.max(64, Math.round(Math.max(width, height) * 0.25));
  let margin = marginFor(blur, dx, dy);
  if (margin > marginCap) {
    const k = marginCap / margin;
    blur = Math.round(blur * k);
    dx = Math.round(dx * k);
    dy = Math.round(dy * k);
    margin = Math.min(marginCap, marginFor(blur, dx, dy));
  }
  const outW = width + margin * 2;
  const outH = height + margin * 2;

  let mask: Float32Array = new Float32Array(outW * outH);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3] / 255;
      if (a <= 0) continue;
      const tx = x + margin + dx;
      const ty = y + margin + dy;
      if (tx < 0 || ty < 0 || tx >= outW || ty >= outH) continue;
      const p = ty * outW + tx;
      if (a > mask[p]) mask[p] = a;
    }
  }
  if (blur > 0) {
    // Три прохода коробкой ≈ гауссово размытие; буферы переиспользуются.
    const rowTmp = new Float32Array(outW * outH);
    const buf = new Float32Array(outW * outH);
    for (let i = 0; i < 3; i++) {
      boxBlurRow(mask, rowTmp, outW, outH, blur);
      boxBlurCol(rowTmp, buf, outW, outH, blur);
      mask = buf;
    }
  }

  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = y * outW + x;
      const i = p * 4;
      const sx = x - margin;
      const sy = y - margin;
      let sa = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      if (sx >= 0 && sy >= 0 && sx < width && sy < height) {
        const si = (sy * width + sx) * 4;
        sa = data[si + 3] / 255;
        r = data[si];
        g = data[si + 1];
        b = data[si + 2];
      }
      const sh = Math.min(1, mask[p] * opacity);
      const oa = sa + sh * (1 - sa);
      if (oa <= 0.0001) continue;
      out[i] = Math.round((r * sa + sr * sh * (1 - sa)) / oa);
      out[i + 1] = Math.round((g * sa + sg * sh * (1 - sa)) / oa);
      out[i + 2] = Math.round((b * sa + sb * sh * (1 - sa)) / oa);
      out[i + 3] = Math.round(clamp(oa, 0, 1) * 255);
    }
  }
  return { data: out, width: outW, height: outH };
}
