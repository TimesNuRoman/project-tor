/**
 * Попиксельные операции над фотографией.
 *
 * Алгоритмы работают на буфере RGBA без всяких внешних библиотек:
 * так их можно тестировать обычными тестами, а в приложении они
 * применяются к картинке через canvas.
 */

export interface PixelImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RemoveBgOptions {
  /**
   * 'auto' — снимаем фон по краям картинки (заливка от границы).
   * 'color' — снимаем всё, что близко к указанному цвету.
   */
  mode?: 'auto' | 'color';
  /** Цвет, если mode = 'color': #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() или rgba(). */
  color?: string;
  /** Допуск по расстоянию до цвета, 0..255 (обрезается в этот диапазон). */
  tolerance?: number;
  /**
   * Сглаживание маски фона: число проходов размытия 3×3, 0..8 (округляется
   * и обрезается, по умолчанию 1). 0 — резкий край, 2 — край ровнее.
   * Альфа на выходе бинарная: пиксель фона либо полностью прозрачный,
   * либо остаётся непрозрачным.
   */
  feather?: number;
}

export interface HealOptions {
  /** Центр пятна в пикселях картинки (округляется; не-число — операция ничего не меняет). */
  x: number;
  y: number;
  /** Радиус пятна в пикселях, минимум 2. */
  radius: number;
  /**
   * Смешивание у края пятна 0..1: 0 — к краю пятно растворяется в исходном
   * цвете, 1 — заменяется на цвет образца целиком, без перехода.
   */
  softness?: number;
  /**
   * Как лечить пятно: 'auto' (дефолт) — мелкие пятна прежним healSpot,
   * крупные — заполнением по образцам; 'color' — всегда healSpot;
   * 'content' — всегда заполнение по образцам. Сам healSpot этот режим
   * не читает — выбор делается уровнем выше (photoTool).
   */
  mode?: 'auto' | 'color' | 'content';
}

export interface CloneOptions {
  /** Откуда берём кусок (пиксели картинки, округляется; не-число — операция ничего не меняет). */
  sourceX: number;
  sourceY: number;
  /** Куда вставляем (пиксели картинки, округляется). */
  destX: number;
  destY: number;
  /** Радиус штампа в пикселях, минимум 2. */
  radius: number;
  /**
   * Смешивание у края штампа 0..1: 0 — край плавно уходит в исходник,
   * 1 — копия ставится целиком, с резкой границей.
   */
  softness?: number;
}

/**
 * Параметры коррекции. Каждое значение обрезается в свой диапазон;
 * NaN (и любое не-число) означает «значение по умолчанию».
 */
export interface AdjustOptions {
  /** Экспозиция: -1..1, 0 — без изменений. */
  exposure?: number;
  /** Контраст: -1..1, 0 — без изменений. */
  contrast?: number;
  /** Насыщенность: -1..1, 0 — без изменений. */
  saturation?: number;
  /** Температура: -1..1 (холоднее — теплее). */
  temperature?: number;
  /** Резкость: 0..2. */
  sharpen?: number;
  /** Размытие: 0..10 px. */
  blur?: number;
  /** Виньетка: 0..1. */
  vignette?: number;
  /** Зерно: 0..1 (детерминированное — при одном входе шум всегда один и тот же). */
  grain?: number;
}

export interface UpscaleOptions {
  /** Во сколько раз больше: обрезается в 1..8. */
  factor: number;
}

// ---------- базовые помощники ----------

function idx(x: number, y: number, width: number): number {
  return (y * width + x) * 4;
}

/**
 * Обрезает число в диапазон lo..hi.
 * NaN не проходит ни одно сравнение, поэтому для него возвращается нижняя
 * граница: так ошибка в опции не расползается NaN по всему буферу.
 */
export function clamp(v: number, lo: number, hi: number): number {
  if (Number.isNaN(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

/** Число из опций: undefined и NaN заменяются значением по умолчанию. */
function option(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && !Number.isNaN(v) ? v : fallback;
}

/**
 * Координата в пикселях: округляется. Для не-числа (NaN/Infinity/undefined)
 * возвращает null — операция тогда ничего не меняет.
 */
function coord(v: number | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

export function parseHex(color: string): [number, number, number] {
  const s = typeof color === 'string' ? color.trim() : '';
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (/^[0-9a-fA-F]+$/.test(h)) {
      // #rgb и #rgba разворачиваем в пары, у #rrggbb[aa] берём первые три канала.
      if (h.length === 3 || h.length === 4) {
        const r = parseInt(h[0] + h[0], 16);
        const g = parseInt(h[1] + h[1], 16);
        const b = parseInt(h[2] + h[2], 16);
        return [r, g, b];
      }
      if (h.length >= 6) {
        return [
          parseInt(h.slice(0, 2), 16),
          parseInt(h.slice(2, 4), 16),
          parseInt(h.slice(4, 6), 16)
        ];
      }
    }
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x));
    const ch = (v: number) => clamp(Number.isFinite(v) ? v : 0, 0, 255);
    return [ch(p[0]), ch(p[1]), ch(p[2])];
  }
  return [255, 255, 255];
}

function colorDistance(
  d: Uint8ClampedArray,
  i: number,
  r: number,
  g: number,
  b: number
): number {
  const dr = d[i] - r;
  const dg = d[i + 1] - g;
  const db = d[i + 2] - b;
  // «Перцептивное» расстояние: зелёный весит больше.
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/** Копия буфера. */
export function cloneImage(img: PixelImage): PixelImage {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
}

/**
 * Размытие маски: даёт мягкий край после удаления фона.
 * Маска хранится в шкале 0..255, где 255 — точно фон.
 */
function featherMask(mask: Uint8Array, width: number, height: number, passes: number): void {
  if (!(passes > 0)) return;
  const tmp = new Uint8Array(mask.length);
  for (let p = 0; p < passes; p++) {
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
            sum += mask[yy * width + xx];
            n++;
          }
        }
        tmp[y * width + x] = n ? Math.round(sum / n) : 0;
      }
    }
    mask.set(tmp);
  }
}

/** Заливка от границы: снимает связанный с краем фон. */
function floodFromEdges(
  d: Uint8ClampedArray,
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  tolerance: number
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const visited = new Uint8Array(width * height);
  // Стек на Int32Array: каждый пиксель попадает в него максимум один раз,
  // поэтому фиксированной ёмкости хватает и нет роста обычного массива.
  const stack = new Int32Array(width * height);
  let top = 0;

  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;
    if (colorDistance(d, p * 4, r, g, b) > tolerance) return;
    mask[p] = 255;
    stack[top++] = p;
  };

  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }

  while (top > 0) {
    const p = stack[--top];
    const x = p % width;
    const y = (p / width) | 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  return mask;
}

// ---------- удаление фона ----------

/**
 * Убирает фон: в режиме 'auto' — заливкой от краёв,
 * в режиме 'color' — по всему кадру.
 * Всегда возвращает новую картинку, исходник не меняет.
 */
export function removeBackground(img: PixelImage, opts: RemoveBgOptions = {}): PixelImage {
  const { data, width, height } = img;
  const out = cloneImage(img);
  if (!(width > 0) || !(height > 0)) return out;
  const o = opts ?? {};
  const tolerance = clamp(option(o.tolerance, 42), 0, 255);
  const feather = Math.round(clamp(option(o.feather, 1), 0, 8));

  let mask: Uint8Array;
  if (o.mode === 'color') {
    const [r, g, b] = parseHex(o.color ?? '#ffffff');
    mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      let p = y * width;
      for (let x = 0; x < width; x++, p++) {
        if (colorDistance(data, p * 4, r, g, b) <= tolerance) mask[p] = 255;
      }
    }
  } else {
    // Опорный цвет — среднее по рамке картинки.
    const step = Math.max(1, Math.floor(Math.min(width, height) / 40));
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let count = 0;
    const add = (x: number, y: number) => {
      const i = idx(x, y, width);
      sr += data[i];
      sg += data[i + 1];
      sb += data[i + 2];
      count++;
    };
    for (let x = 0; x < width; x += step) {
      add(x, 0);
      add(x, height - 1);
    }
    for (let y = 0; y < height; y += step) {
      add(0, y);
      add(width - 1, y);
    }
    const mr = Math.round(sr / count);
    const mg = Math.round(sg / count);
    const mb = Math.round(sb / count);
    mask = floodFromEdges(data, width, height, mr, mg, mb, tolerance);
  }

  featherMask(mask, width, height, feather);

  for (let p = 0; p < mask.length; p++) {
    if (mask[p] > 128) out.data[p * 4 + 3] = 0;
  }
  return out;
}

// ---------- ретушь ----------

/**
 * Лечит пятно: берёт цвет и текстуру кольца вокруг и мягко
 * подставляет её в центр. Грубый, но честный «spot healing».
 */
export function healSpot(img: PixelImage, opts: HealOptions): PixelImage {
  const { data, width, height } = img;
  const out = cloneImage(img);
  if (!(width > 0) || !(height > 0)) return out;
  const cx = coord(opts?.x);
  const cy = coord(opts?.y);
  if (cx === null || cy === null) return out;
  const radius = Math.max(2, Math.round(option(opts.radius, 18)));
  const softness = clamp(option(opts.softness, 0.6), 0, 1);

  // Кольцо-образец: пиксели чуть дальше пятна. Сумму считаем на лету
  // (без списка точек), а границы цикла режем по кадру — иначе радиус
  // больше картинки прогонял бы миллионы пустых итераций.
  const r0 = radius;
  const r1 = radius + Math.max(3, Math.round(radius * 0.6));
  const ry0 = Math.max(0, cy - r1);
  const ry1 = Math.min(height - 1, cy + r1);
  const rx0 = Math.max(0, cx - r1);
  const rx1 = Math.min(width - 1, cx + r1);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r0 || d > r1) continue;
      const i = idx(x, y, width);
      // Прозрачный пиксель цвета не задаёт: иначе «пустой» чёрный из
      // прозрачной рамки лечил пятно в чёрный.
      if (!(data[i + 3] >= 8)) continue;
      sr += data[i];
      sg += data[i + 1];
      sb += data[i + 2];
      n++;
    }
  }
  if (!n) return out;
  const mr = Math.round(sr / n);
  const mg = Math.round(sg / n);
  const mb = Math.round(sb / n);

  const hy0 = Math.max(0, cy - radius);
  const hy1 = Math.min(height - 1, cy + radius);
  const hx0 = Math.max(0, cx - radius);
  const hx1 = Math.min(width - 1, cx + radius);
  for (let y = hy0; y <= hy1; y++) {
    for (let x = hx0; x <= hx1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > radius) continue;
      // Мягкий край: к краю пятна смешиваем с исходным цветом.
      const t = 1 - (d / radius) * (1 - softness);
      const i = idx(x, y, width);
      out.data[i] = data[i] * (1 - t) + mr * t;
      out.data[i + 1] = data[i + 1] * (1 - t) + mg * t;
      out.data[i + 2] = data[i + 2] * (1 - t) + mb * t;
    }
  }
  return out;
}

/**
 * Штамп: копирует круглый кусок из одной точки в другую.
 * Основа клонирования — для ретуши кожи и текстур.
 */
export function cloneStamp(img: PixelImage, opts: CloneOptions): PixelImage {
  const { data, width, height } = img;
  const out = cloneImage(img);
  if (!(width > 0) || !(height > 0)) return out;
  const sx = coord(opts?.sourceX);
  const sy = coord(opts?.sourceY);
  const dx = coord(opts?.destX);
  const dy = coord(opts?.destY);
  if (sx === null || sy === null || dx === null || dy === null) return out;
  const radius = Math.max(2, Math.round(option(opts.radius, 20)));
  const softness = clamp(option(opts.softness, 0.5), 0, 1);

  // Границы цикла — сразу по кадру, чтобы огромный радиус не крутил пустые итерации.
  const yStart = Math.max(0, dy - radius);
  const yEnd = Math.min(height - 1, dy + radius);
  const xStart = Math.max(0, dx - radius);
  const xEnd = Math.min(width - 1, dx + radius);
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xStart; x <= xEnd; x++) {
      const d = Math.hypot(x - dx, y - dy);
      if (d > radius) continue;
      const srcX = sx + (x - dx);
      const srcY = sy + (y - dy);
      if (srcX < 0 || srcY < 0 || srcX >= width || srcY >= height) continue;
      const si = idx(srcX, srcY, width);
      const di = idx(x, y, width);
      const t = 1 - (d / radius) * (1 - softness);
      out.data[di] = data[si] * t + out.data[di] * (1 - t);
      out.data[di + 1] = data[si + 1] * t + out.data[di + 1] * (1 - t);
      out.data[di + 2] = data[si + 2] * t + out.data[di + 2] * (1 - t);
      out.data[di + 3] = data[si + 3] * t + out.data[di + 3] * (1 - t);
    }
  }
  return out;
}

// ---------- коррекция ----------

/** Резкость по методу нерезкой маски (unsharp mask). */
function unsharp(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const a = clamp(amount, 0, 2);
  if (!(a > 0)) return;
  const src = new Uint8ClampedArray(data);
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    let i = (y * width + 1) * 4;
    for (let x = 1; x < width - 1; x++, i += 4) {
      for (let c = 0; c < 3; c++) {
        const blur = (src[i - 4 + c] + src[i + 4 + c] + src[i - row + c] + src[i + row + c]) / 4;
        data[i + c] = src[i + c] + (src[i + c] - blur) * a;
      }
    }
  }
}

/** Размытие по Гауссу (радиус 1–10). */
function gaussianBlur(data: Uint8ClampedArray, width: number, height: number, radius: number): void {
  if (!(radius > 0)) return;
  const r = Math.round(clamp(radius, 0, 10));
  if (!r) return;
  const kernel = new Float64Array(2 * r + 1);
  let sum = 0;
  const sigma = r / 2;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;

  // Таблицы соседей с повтором крайних пикселей — считаются один раз на кадр.
  const cols = new Int32Array(width + 2 * r);
  for (let t = 0; t < cols.length; t++) cols[t] = clamp(t - r, 0, width - 1) * 4;
  const rows = new Int32Array(height + 2 * r);
  for (let t = 0; t < rows.length; t++) rows[t] = clamp(t - r, 0, height - 1) * width * 4;

  // Горизонтальный проход читает исходник и пишет в промежуточный буфер,
  // вертикальный — читает промежуточный и пишет в data: одной копии хватает.
  const mid = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    const base = y * width * 4;
    for (let x = 0; x < width; x++) {
      const outI = base + x * 4;
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let k = 0; k < kernel.length; k++) {
          acc += data[base + cols[x + k] + c] * kernel[k];
        }
        mid[outI + c] = acc;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const outI = (y * width + x) * 4;
      const col = x * 4;
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let k = 0; k < kernel.length; k++) {
          acc += mid[rows[y + k] + col + c] * kernel[k];
        }
        data[outI + c] = acc;
      }
    }
  }
}

/**
 * Детерминированный генератор 0..1 (mulberry32): один и тот же вход
 * всегда даёт одно и то же зерно, без мигания между пересборками.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Общая коррекция: экспозиция, контраст, насыщенность, температура,
 * резкость, размытие, виньетка, зерно.
 */
export function adjustPhoto(img: PixelImage, opts: AdjustOptions = {}): PixelImage {
  const { width, height } = img;
  const out = cloneImage(img);
  const data = out.data;
  const o = opts ?? {};
  const exposure = clamp(option(o.exposure, 0), -1, 1);
  const contrast = clamp(option(o.contrast, 0), -1, 1);
  const saturation = clamp(option(o.saturation, 0), -1, 1);
  const temperature = clamp(option(o.temperature, 0), -1, 1);
  const sharpen = clamp(option(o.sharpen, 0), 0, 2);
  const blur = clamp(option(o.blur, 0), 0, 10);
  const vignette = clamp(option(o.vignette, 0), 0, 1);
  const grain = clamp(option(o.grain, 0), 0, 1);

  // Ничего не задано — возвращаем копию как есть, не гоняя буфер впустую.
  if (
    exposure === 0 &&
    contrast === 0 &&
    saturation === 0 &&
    temperature === 0 &&
    sharpen === 0 &&
    blur === 0 &&
    vignette === 0 &&
    grain === 0
  ) {
    return out;
  }

  const exposureFactor = Math.pow(2, exposure * 1.6);
  const contrastK = contrast >= 0 ? 1 + contrast * 1.6 : 1 + contrast;
  const satFactor = 1 + saturation;
  const tempShift = temperature * 0.09;

  for (let y = 0; y < height; y++) {
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      let r = data[i] / 255;
      let g = data[i + 1] / 255;
      let b = data[i + 2] / 255;

      if (exposure !== 0) {
        r *= exposureFactor;
        g *= exposureFactor;
        b *= exposureFactor;
      }

      if (contrast !== 0) {
        r = (r - 0.5) * contrastK + 0.5;
        g = (g - 0.5) * contrastK + 0.5;
        b = (b - 0.5) * contrastK + 0.5;
      }

      if (saturation !== 0) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = lum + (r - lum) * satFactor;
        g = lum + (g - lum) * satFactor;
        b = lum + (b - lum) * satFactor;
      }

      if (temperature !== 0) {
        r += tempShift;
        b -= tempShift;
      }

      data[i] = clamp(r * 255, 0, 255);
      data[i + 1] = clamp(g * 255, 0, 255);
      data[i + 2] = clamp(b * 255, 0, 255);
    }
  }

  if (sharpen > 0) unsharp(data, width, height, sharpen);
  if (blur > 0) gaussianBlur(data, width, height, blur);

  if (vignette > 0) {
    const cx = width / 2;
    const cy = height / 2;
    const maxD = Math.hypot(cx, cy);
    if (maxD > 0) {
      for (let y = 0; y < height; y++) {
        const dy = y - cy;
        let i = y * width * 4;
        for (let x = 0; x < width; x++, i += 4) {
          const d = Math.hypot(x - cx, dy) / maxD;
          const f = 1 - vignette * Math.pow(d, 2.2) * 0.9;
          data[i] = clamp(data[i] * f, 0, 255);
          data[i + 1] = clamp(data[i + 1] * f, 0, 255);
          data[i + 2] = clamp(data[i + 2] * f, 0, 255);
        }
      }
    }
  }

  if (grain > 0) {
    const rnd = mulberry32(0x2f6e2b1);
    for (let i = 0; i < data.length; i += 4) {
      const n = (rnd() - 0.5) * grain * 46;
      data[i] = clamp(data[i] + n, 0, 255);
      data[i + 1] = clamp(data[i + 1] + n, 0, 255);
      data[i + 2] = clamp(data[i + 2] + n, 0, 255);
    }
  }

  return out;
}

// ---------- прочее ----------

/**
 * Увеличение разрешения: картинка пересобирается с растяжкой
 * через canvas (в приложении), здесь — только расчёт размеров.
 * Фактор обрезается в 1..8, размеры не бывают отрицательными.
 */
export function upscaleSize(width: number, height: number, factor: number): { w: number; h: number } {
  const f = clamp(option(factor, 1), 1, 8);
  const w = Math.round((Number.isFinite(width) ? width : 0) * f);
  const h = Math.round((Number.isFinite(height) ? height : 0) * f);
  return { w: Math.max(0, w), h: Math.max(0, h) };
}

/**
 * Гистограмма яркости: по умолчанию 16 корзин — для оценки света на фото.
 * bins округляется вниз и обрезается в 1..256; прозрачные пиксели не считаются.
 */
export function toneHistogram(img: PixelImage, bins = 16): number[] {
  const b = Math.max(1, Math.min(256, Math.floor(option(bins, 16))));
  const hist = new Array<number>(b).fill(0);
  const { data, width, height } = img;
  const total = Math.max(0, Math.min(Math.floor(width * height), data.length >> 2));
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (!(data[i + 3] >= 8)) continue;
    const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    hist[Math.min(b - 1, Math.floor(lum * b))] += 1;
  }
  return hist;
}

/** Доля фона: сколько пикселей почти прозрачно. */
export function backgroundShare(img: PixelImage): number {
  const { data, width, height } = img;
  const total = Math.max(0, Math.min(Math.floor(width * height), data.length >> 2));
  if (!total) return 0;
  let empty = 0;
  for (let p = 0; p < total; p++) if (!(data[p * 4 + 3] >= 16)) empty++;
  return empty / total;
}
