/**
 * Восстановление фото: content-aware fill, удаление объектов, heal региона.
 *
 * Классический exemplar inpainting (Criminisi, «приоритет границы») и
 * диффузионный fallback. Всё детерминированно: порядковые обходы, строгие
 * сравнения, tie-break по индексу, никакого Math.random.
 */
import { clamp, cloneImage, type PixelImage } from './photo';
import { buildMask } from './photoFx';
import {
  colorRangeMask,
  combineMask,
  dimsOf,
  featherSelection,
  optClamp,
  optNum,
  parsePoints,
  polygonMask,
  shapeSelectionMask,
  type Mask
} from './photoSelect';

export type FillMethod = 'auto' | 'exemplar' | 'diffuse';

export interface ContentFillOptions {
  /** Размер патча: 5..15, нечётный (по умолчанию 9). */
  patch?: number;
  /** Окно поиска образцов, 16..128 px (по умолчанию 48). */
  search?: number;
  /** Метод: auto — по размеру области, exemplar — по образцам, diffuse — диффузия. */
  method?: FillMethod;
  /** Зерно заполнения 0..1 (только diffuse, детерминированное). */
  noise?: number;
  /** Максимальная площадь exemplar-заполнения, 0..200000 (по умолчанию 60000). */
  maxArea?: number;
  /** Бюджет «пиксельных сравнений» (по умолчанию 2.5e8). */
  maxWork?: number;
}

export interface FillResult {
  image: PixelImage;
  /** Сколько пикселей области заполнено. */
  filled: number;
  method: 'exemplar' | 'diffuse' | 'none';
  /** Почему операция пропущена (если пропущена). */
  skipped?: string;
}

export type AreaShape = 'rect' | 'ellipse' | 'polygon' | 'point' | 'color';

export interface AreaSpec {
  shape?: AreaShape;
  coord?: 'px' | 'pct';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: string | Array<[number, number] | { x: number; y: number }>;
  color?: string;
  tolerance?: number;
  margin?: number;
  feather?: number;
}

export interface ObjectRemoveOptions extends ContentFillOptions {
  areas?: AreaSpec[];
  shape?: AreaShape;
  coord?: 'px' | 'pct';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: AreaSpec['points'];
  color?: string;
  tolerance?: number;
  margin?: number;
  feather?: number;
}

const ALPHA_MIN = 8;
const ALPHA_SOURCE = 250;
const WORK_DEFAULT = 2.5e8;
const QMAX = 4096;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finiteCoord(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// ---------- область ----------

/** Маска области: rect / ellipse / point / polygon / color, с margin и feather. */
export function areaMask(img: PixelImage, spec: AreaSpec): Mask {
  const { width, height, total } = dimsOf(img);
  if (!total) return new Float32Array(0);
  const s = spec ?? {};
  const shape: AreaShape = s.shape ?? 'rect';
  const pct = s.coord === 'pct';
  const margin = clamp(optNum(s.margin, 4), 0, 64);
  const feather = clamp(optNum(s.feather, 0), 0, 16);
  const tolerance = optClamp(s.tolerance, 0, 255, 40);
  const xRaw = finiteCoord(s.x);
  const yRaw = finiteCoord(s.y);
  const wRaw = finiteCoord(s.w);
  const hRaw = finiteCoord(s.h);
  const x = xRaw === null ? 0 : pct ? (xRaw / 100) * width : xRaw;
  const y = yRaw === null ? 0 : pct ? (yRaw / 100) * height : yRaw;
  let w = wRaw === null ? 0 : pct ? (wRaw / 100) * width : wRaw;
  let h = hRaw === null ? 0 : pct ? (hRaw / 100) * height : hRaw;

  if (shape === 'polygon') {
    const pts = parsePoints(s.points ?? []);
    if (pts.length < 3) return new Float32Array(total);
    const scaled: Array<[number, number]> = pct
      ? pts.map((p): [number, number] => [(p[0] / 100) * width, (p[1] / 100) * height])
      : pts;
    let m = polygonMask(width, height, scaled, { aa: true });
    if (feather > 0) m = featherSelection(m, width, height, feather);
    return m;
  }

  if (shape === 'color') {
    const seeded = xRaw !== null && yRaw !== null;
    let m = colorRangeMask(img, {
      color: s.color,
      tolerance,
      contiguous: seeded,
      x: seeded ? x : undefined,
      y: seeded ? y : undefined,
      invert: false
    });
    if (feather > 0) m = featherSelection(m, width, height, feather);
    return m;
  }

  if (xRaw === null || yRaw === null) return new Float32Array(total);
  const stub: PixelImage = { data: new Uint8ClampedArray(0), width, height };

  if (shape === 'point') {
    // Круг с центром (x, y) и диаметром w (в pct — от меньшей стороны кадра).
    const d = wRaw === null ? 0 : pct ? (wRaw / 100) * Math.min(width, height) : wRaw;
    if (!(d > 0)) return new Float32Array(total);
    const r = d / 2 + margin;
    return buildMask(stub, {
      kind: 'shape',
      shape: 'ellipse',
      rect: { x: x - r, y: y - r, w: 2 * r, h: 2 * r },
      feather
    });
  }

  if (!(wRaw !== null && hRaw !== null)) return new Float32Array(total);
  // Отрицательные размеры разворачиваются: rect {x:6, w:-4} — та же полоса.
  if (!(w !== 0) || !(h !== 0)) return new Float32Array(total);
  const wide = Math.abs(w) + 2 * margin;
  const tall = Math.abs(h) + 2 * margin;
  const rx = Math.min(x, x + w) - margin;
  const ry = Math.min(y, y + h) - margin;
  return buildMask(stub, {
    kind: 'shape',
    shape: shape === 'ellipse' ? 'ellipse' : 'rect',
    rect: { x: rx, y: ry, w: wide, h: tall },
    feather
  });
}

// ---------- content-aware fill ----------

interface FillState {
  img: PixelImage;
  hole: Uint8Array;
  out: Uint8ClampedArray;
  width: number;
  height: number;
  total: number;
  holeCount: number;
}

/** Диффузионное заполнение по Гауссу—Зайтелю: O(iter·A·8), до 64 итераций. */
function diffuseFill(st: FillState, noise: number): void {
  const { img, hole, out, width, height, total } = st;
  const data = img.data;
  // Инициализация: средний цвет известных непрозрачных пикселей.
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (hole[p]) continue;
    if (!(data[i + 3] >= ALPHA_MIN)) continue;
    sr += data[i];
    sg += data[i + 1];
    sb += data[i + 2];
    n++;
  }
  const mr = n ? sr / n : 128;
  const mg = n ? sg / n : 128;
  const mb = n ? sb / n : 128;
  for (let p = 0; p < total; p++) {
    if (!hole[p]) continue;
    const i = p * 4;
    if (!(data[i + 3] >= ALPHA_MIN)) continue;
    out[i] = mr;
    out[i + 1] = mg;
    out[i + 2] = mb;
  }

  // Полностью непрозрачная картинка — соседей не нужно проверять на альфу.
  let allOpaque = true;
  for (let p = 0; p < total; p++) {
    if (!(out[p * 4 + 3] >= ALPHA_MIN)) {
      allOpaque = false;
      break;
    }
  }
  const row4 = width * 4;

  for (let it = 0; it < 64; it++) {
    let maxDiff = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (!hole[p]) continue;
        const i = p * 4;
        if (!allOpaque && !(out[i + 3] >= ALPHA_MIN)) continue;
        if (allOpaque && y > 0 && y < height - 1 && x > 0 && x < width - 1) {
          // Быстрый путь: все 8 соседей в кадре, все непрозрачные.
          // Вес 4-соседей 1, диагоналей 0.5 → сумма весов 6.
          const u = i - row4;
          const d = i + row4;
          const r = out[i - 4] + out[i + 4] + out[u] + out[d] +
            0.5 * (out[u - 4] + out[u + 4] + out[d - 4] + out[d + 4]);
          const g = out[i - 3] + out[i + 5] + out[u + 1] + out[d + 1] +
            0.5 * (out[u - 3] + out[u + 5] + out[d - 3] + out[d + 5]);
          const b = out[i - 2] + out[i + 6] + out[u + 2] + out[d + 2] +
            0.5 * (out[u - 2] + out[u + 6] + out[d - 2] + out[d + 6]);
          const nr = r / 6;
          const ng = g / 6;
          const nb = b / 6;
          const diff = Math.max(Math.abs(nr - out[i]), Math.abs(ng - out[i + 1]), Math.abs(nb - out[i + 2])) / 255;
          if (diff > maxDiff) maxDiff = diff;
          out[i] = nr;
          out[i + 1] = ng;
          out[i + 2] = nb;
          continue;
        }
        let sw = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            const q = yy * width + xx;
            const qi = q * 4;
            if (!(out[qi + 3] >= ALPHA_MIN)) continue;
            const w = dx !== 0 && dy !== 0 ? 0.5 : 1;
            sw += w;
            r += out[qi] * w;
            g += out[qi + 1] * w;
            b += out[qi + 2] * w;
          }
        }
        if (!(sw > 0)) continue;
        const nr = r / sw;
        const ng = g / sw;
        const nb = b / sw;
        const d = Math.max(Math.abs(nr - out[i]), Math.abs(ng - out[i + 1]), Math.abs(nb - out[i + 2])) / 255;
        if (d > maxDiff) maxDiff = d;
        out[i] = nr;
        out[i + 1] = ng;
        out[i + 2] = nb;
      }
    }
    if (maxDiff < 0.5 / 255) break;
  }

  if (noise > 0) {
    const rnd = mulberry32(0x9e3779b9);
    for (let p = 0; p < total; p++) {
      if (!hole[p]) continue;
      const n2 = (rnd() - 0.5) * 2 * noise * 12;
      const i = p * 4;
      if (!(out[i + 3] >= ALPHA_MIN)) continue;
      out[i] = clamp(out[i] + n2, 0, 255);
      out[i + 1] = clamp(out[i + 1] + n2, 0, 255);
      out[i + 2] = clamp(out[i + 2] + n2, 0, 255);
    }
  }
}

/**
 * Exemplar inpainting (Criminisi): приоритет фронта по уверенности и силе
 * изофоты, поиск лучшего патча по SSD среди исходно известных непрозрачных
 * образцов, синтез патча. Возвращает false, если бюджет исчерпан.
 */
function exemplarFill(
  st: FillState,
  patch: number,
  search: number,
  maxWork: number,
  budgetExceeded: { hit: boolean; empty?: boolean }
): void {
  const { img, hole, out, width, height, total } = st;
  const data = img.data;
  const half = (patch - 1) >> 1;
  const p2 = patch * patch;

  const known = new Uint8Array(total);
  const source = new Uint8Array(total);
  const conf = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    if (!hole[p]) {
      known[p] = 1;
      conf[p] = 1;
      if (data[p * 4 + 3] >= ALPHA_SOURCE) source[p] = 1;
    }
  }

  // Интегральная картина «не источник»: центр патча валиден, если весь патч — источник.
  const integral = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += source[y * width + x] ? 0 : 1;
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + rowSum;
    }
  }
  const rectSum = (x0: number, y0: number, x1: number, y1: number): number => {
    const w1 = width + 1;
    return (
      integral[(y1 + 1) * w1 + x1 + 1] -
      integral[y0 * w1 + x1 + 1] -
      integral[(y1 + 1) * w1 + x0] +
      integral[y0 * w1 + x0]
    );
  };
  const validCenter = new Uint8Array(total);
  for (let cy = half; cy < height - half; cy++) {
    for (let cx = half; cx < width - half; cx++) {
      if (rectSum(cx - half, cy - half, cx + half, cy + half) === 0) validCenter[cy * width + cx] = 1;
    }
  }
  // Префикс по валидным центрам — для оценки объёма работы.
  const vInt = new Int32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += validCenter[y * width + x];
      vInt[(y + 1) * (width + 1) + x + 1] = vInt[y * (width + 1) + x + 1] + rowSum;
    }
  }
  const validIn = (x0: number, y0: number, x1: number, y1: number): number => {
    const ax = Math.max(half, Math.min(x0, x1));
    const bx = Math.min(width - 1 - half, Math.max(x0, x1));
    const ay = Math.max(half, Math.min(y0, y1));
    const by = Math.min(height - 1 - half, Math.max(y0, y1));
    if (ax > bx || ay > by) return 0;
    const w1 = width + 1;
    return (
      vInt[(by + 1) * w1 + bx + 1] - vInt[ay * w1 + bx + 1] - vInt[(by + 1) * w1 + ax] + vInt[ay * w1 + ax]
    );
  };

  // Фронт: дыр-пиксели с известным 4-соседом.
  const inFrontier = new Uint8Array(total);
  let frontier: number[] = [];
  const hasKnownNeighbour = (p: number): boolean => {
    const x = p % width;
    const y = (p / width) | 0;
    return (
      (x > 0 && known[p - 1] === 1) ||
      (x < width - 1 && known[p + 1] === 1) ||
      (y > 0 && known[p - width] === 1) ||
      (y < height - 1 && known[p + width] === 1)
    );
  };
  for (let p = 0; p < total; p++) {
    if (hole[p] && hasKnownNeighbour(p)) {
      inFrontier[p] = 1;
      frontier.push(p);
    }
  }

  const lum = (q: number): number =>
    0.2126 * out[q * 4] + 0.7152 * out[q * 4 + 1] + 0.0722 * out[q * 4 + 2];

  // Уверенность C(p): средняя уверенность пикселей патча вокруг p.
  const confidence = (p: number): number => {
    const px = p % width;
    const py = (p / width) | 0;
    let sum = 0;
    for (let y = Math.max(0, py - half); y <= Math.min(height - 1, py + half); y++) {
      const row = y * width;
      for (let x = Math.max(0, px - half); x <= Math.min(width - 1, px + half); x++) sum += conf[row + x];
    }
    return sum / p2;
  };
  // D(p) = |∇I_⊥(p)·n(p)| / 255: сила изофоты вдоль нормали к фронту.
  const isoStrength = (p: number): number => {
    const px = p % width;
    const py = (p / width) | 0;
    const l = px > 0 && known[p - 1] ? lum(p - 1) : 0;
    const r = px < width - 1 && known[p + 1] ? lum(p + 1) : 0;
    const u = py > 0 && known[p - width] ? lum(p - width) : 0;
    const d = py < height - 1 && known[p + width] ? lum(p + width) : 0;
    if (!hasKnownNeighbour(p)) return 0.001;
    const gx = (r - l) / 2;
    const gy = (d - u) / 2;
    let nx = 0;
    let ny = 0;
    if (px > 0 && !known[p - 1]) nx -= 1;
    if (px < width - 1 && !known[p + 1]) nx += 1;
    if (py > 0 && !known[p - width]) ny -= 1;
    if (py < height - 1 && !known[p + width]) ny += 1;
    const len = Math.hypot(nx, ny);
    if (!(len > 0)) return 0.001;
    return Math.abs((-gy * nx + gx * ny) / len) / 255;
  };

  let work = 0;
  for (;;) {
    // Убираем заполненные из фронта.
    let fCount = 0;
    for (let i = 0; i < frontier.length; i++) {
      const p = frontier[i];
      if (known[p]) {
        inFrontier[p] = 0;
      } else if (hasKnownNeighbour(p)) {
        frontier[fCount++] = p;
      } else {
        inFrontier[p] = 0;
      }
    }
    frontier.length = fCount;
    if (!frontier.length) break;

    // Выбор пикселя с максимальным приоритетом; при равенстве — меньший индекс.
    let bestPix = -1;
    let bestP = -1;
    let bestC = 0;
    for (let i = 0; i < frontier.length; i++) {
      const p = frontier[i];
      const C = confidence(p);
      const pr = C * isoStrength(p);
      if (
        bestPix < 0 ||
        pr > bestP + 1e-12 ||
        (Math.abs(pr - bestP) <= 1e-12 && p < bestPix)
      ) {
        bestPix = p;
        bestP = pr;
        bestC = C;
      }
    }
    if (bestPix < 0) break;
    const px = bestPix % width;
    const py = (bestPix / width) | 0;

    // Окно поиска образцов.
    let wx0 = px - search;
    let wx1 = px + search;
    let wy0 = py - search;
    let wy1 = py + search;
    let K = validIn(wx0, wy0, wx1, wy1);
    if (K === 0) {
      wx0 = half;
      wx1 = width - 1 - half;
      wy0 = half;
      wy1 = height - 1 - half;
      K = validIn(wx0, wy0, wx1, wy1);
      if (K === 0) {
        // Образцов нет вовсе — остаток добиваем диффузией.
        budgetExceeded.hit = true;
        budgetExceeded.empty = true;
        break;
      }
    }
    const stride = K > QMAX ? Math.ceil(Math.sqrt(K / QMAX)) : 1;

    // Известные пиксели патча вокруг p — один раз на шаг (без проверок в цикле).
    const tIdx: number[] = [];
    const qOff: number[] = [];
    for (let dy = -half; dy <= half; dy++) {
      const ty = py + dy;
      if (ty < 0 || ty >= height) continue;
      for (let dx = -half; dx <= half; dx++) {
        const tx = px + dx;
        if (tx < 0 || tx >= width) continue;
        const tp = ty * width + tx;
        if (!known[tp] || !(data[tp * 4 + 3] >= ALPHA_MIN)) continue;
        tIdx.push(tp * 4);
        qOff.push(dy * width + dx);
      }
    }
    const tCount = tIdx.length;

    let bestQ = -1;
    let bestSsd = Infinity;
    let bestDist = 0;
    let stop = false;
    const evalCand = (qx: number, qy: number) => {
      if (!validCenter[qy * width + qx]) return;
      let ssd = 0;
      const qBase = qy * width + qx;
      for (let j = 0; j < tCount; j++) {
        const qp = (qBase + qOff[j]) * 4;
        const ti = tIdx[j];
        const dr = data[ti] - data[qp];
        const dg = data[ti + 1] - data[qp + 1];
        const db = data[ti + 2] - data[qp + 2];
        ssd += 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
      }
      work += tCount;
      if (work > maxWork) {
        stop = true;
        return;
      }
      const score = tCount ? ssd / tCount : 0;
      const dist = Math.abs(qx - px) + Math.abs(qy - py);
      const near = Math.abs(score - bestSsd) <= 0.02 * Math.max(bestSsd, score);
      if (bestQ < 0) {
        bestQ = qy * width + qx;
        bestSsd = score;
        bestDist = dist;
      } else if (score < bestSsd) {
        if (!near || dist < bestDist) {
          bestQ = qy * width + qx;
          bestSsd = score;
          bestDist = dist;
        }
      } else if (near && dist < bestDist) {
        bestQ = qy * width + qx;
        bestSsd = score;
        bestDist = dist;
      }
    };

    if (stride === 1) {
      for (let qy = wy0; qy <= wy1 && !stop; qy++) {
        for (let qx = wx0; qx <= wx1 && !stop; qx++) evalCand(qx, qy);
      }
    } else {
      for (let qy = wy0; qy <= wy1 && !stop; qy += stride) {
        for (let qx = wx0; qx <= wx1 && !stop; qx += stride) evalCand(qx, qy);
      }
      // Близкие патчи участвуют всегда, даже если не попали на шаг.
      const bx0 = Math.max(wx0, px - 2 * patch);
      const bx1 = Math.min(wx1, px + 2 * patch);
      const by0 = Math.max(wy0, py - 2 * patch);
      const by1 = Math.min(wy1, py + 2 * patch);
      for (let qy = by0; qy <= by1 && !stop; qy++) {
        for (let qx = bx0; qx <= bx1 && !stop; qx++) {
          if ((qy - wy0) % stride === 0 && (qx - wx0) % stride === 0) continue;
          evalCand(qx, qy);
        }
      }
    }

    if (bestQ < 0) {
      budgetExceeded.hit = true;
      if (!stop) budgetExceeded.empty = true;
      break;
    }

    // Синтез: переносим неизвестные пиксели патча из образца.
    const qxBest = bestQ % width;
    const qyBest = (bestQ / width) | 0;
    const filledNow: number[] = [];
    for (let dy = -half; dy <= half; dy++) {
      const ty = py + dy;
      if (ty < 0 || ty >= height) continue;
      const qyy = qyBest + dy;
      for (let dx = -half; dx <= half; dx++) {
        const tx = px + dx;
        if (tx < 0 || tx >= width) continue;
        const tp = ty * width + tx;
        if (known[tp]) continue;
        const ti = tp * 4;
        if (data[ti + 3] >= ALPHA_MIN) {
          const qi = (qyy * width + qxBest + dx) * 4;
          out[ti] = data[qi];
          out[ti + 1] = data[qi + 1];
          out[ti + 2] = data[qi + 2];
        }
        known[tp] = 1;
        conf[tp] = bestC;
        if (inFrontier[tp]) inFrontier[tp] = 0;
        filledNow.push(tp);
      }
    }
    // Новые пиксели фронта — дыры рядом с только что заполненными.
    for (const tp of filledNow) {
      const tx = tp % width;
      const ty = (tp / width) | 0;
      const add = (q: number) => {
        if (!hole[q] || known[q] || inFrontier[q]) return;
        inFrontier[q] = 1;
        frontier.push(q);
      };
      if (tx > 0) add(tp - 1);
      if (tx < width - 1) add(tp + 1);
      if (ty > 0) add(tp - width);
      if (ty < height - 1) add(tp + width);
    }
    if (stop) {
      budgetExceeded.hit = true;
      break;
    }
  }
}

/**
 * Content-aware fill: заполняет дыру (mask > 0.5) текстурой из окружения.
 * Маленькие области — exemplar inpainting, большие — диффузия; всё под
 * жёсткими капами (`maxArea`, `maxWork`), лимит гарантирует время работы.
 */
export function contentAwareFill(
  img: PixelImage,
  mask: Mask,
  opts: ContentFillOptions = {}
): FillResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return { image: copy, filled: 0, method: 'none' };
  const o = opts ?? {};
  let patch = Math.round(optClamp(o.patch, 5, 15, 9));
  if (patch % 2 === 0) patch = patch >= 15 ? patch - 1 : patch + 1;
  const search = Math.round(optClamp(o.search, 16, 128, 48));
  const method: FillMethod = o.method === 'exemplar' || o.method === 'diffuse' ? o.method : 'auto';
  const noise = optClamp(o.noise, 0, 1, 0);
  const maxArea = Math.round(optClamp(o.maxArea, 0, 200000, 60000));
  const maxWork = Math.max(0, optNum(o.maxWork, WORK_DEFAULT));
  const data = img.data;

  const hole = new Uint8Array(total);
  let holeCount = 0;
  let transparentHole = 0;
  for (let p = 0; p < total; p++) {
    const mv = p < mask.length ? mask[p] : 0;
    if (mv > 0.5) {
      hole[p] = 1;
      holeCount++;
      if (!(data[p * 4 + 3] >= ALPHA_MIN)) transparentHole++;
    }
  }
  if (!holeCount) return { image: copy, filled: 0, method: 'none' };
  if (width < patch || height < patch) {
    return { image: copy, filled: 0, method: 'none', skipped: 'Картинка меньше размера патча.' };
  }
  if (transparentHole * 2 > holeCount) {
    return {
      image: copy,
      filled: 0,
      method: 'none',
      skipped: 'В области нет картинки для восстановления (прозрачность).'
    };
  }
  let sources = 0;
  for (let p = 0; p < total; p++) {
    if (!hole[p] && data[p * 4 + 3] >= ALPHA_SOURCE) sources++;
  }
  if (sources < patch * patch) {
    return {
      image: copy,
      filled: 0,
      method: 'none',
      skipped: 'Слишком мало соседних пикселей для заполнения — увеличь область картинки или уменьши патч.'
    };
  }

  let useMethod: FillMethod = method;
  if (holeCount > maxArea) {
    if (useMethod === 'exemplar') {
      return {
        image: copy,
        filled: 0,
        method: 'none',
        skipped: `Область больше допустимой (${holeCount} px при лимите ${maxArea}) — уменьши область или выбери режим «Диффузия».`
      };
    }
    useMethod = 'diffuse';
  }

  // Предварительная оценка объёма работы exemplar: steps·patch²·Q.
  if (useMethod === 'auto') {
    let cx = 0;
    let cy = 0;
    let cn = 0;
    for (let p = 0; p < total; p++) {
      if (hole[p]) {
        cx += p % width;
        cy += (p / width) | 0;
        cn++;
      }
    }
    cx = cn ? Math.round(cx / cn) : width >> 1;
    cy = cn ? Math.round(cy / cn) : height >> 1;
    void cx;
    void cy;
    // Грубая оценка числа валидных центров в окне поиска: площадь окна.
    const side = 2 * search + 1;
    const qEst = Math.min(QMAX, side * side);
    const steps = Math.max(1, Math.ceil(holeCount / Math.max(1, (patch * patch) / 2)));
    const estWork = steps * patch * patch * qEst;
    if (estWork > maxWork) useMethod = 'diffuse';
  }

  const out = new Uint8ClampedArray(data);
  const st: FillState = { img, hole, out, width, height, total, holeCount };
  let used: 'exemplar' | 'diffuse' = 'diffuse';

  if (useMethod === 'exemplar' || useMethod === 'auto') {
    used = 'exemplar';
    const flag: { hit: boolean; empty?: boolean } = { hit: false };
    exemplarFill(st, patch, search, maxWork, flag);
    if (flag.hit) {
      // Бюджет исчерпан или образцов не осталось — дыру добиваем диффузией
      // (она перезапишет область целиком, плавно по границе с исходником).
      diffuseFill(st, noise);
      if (flag.empty) used = 'diffuse';
    }
  } else {
    used = 'diffuse';
    diffuseFill(st, noise);
  }

  // Композитинг по маске: мягкий край маски даёт стыковку без шва.
  const res = cloneImage(img);
  for (let p = 0; p < total; p++) {
    const mv = p < mask.length ? mask[p] : 0;
    if (!(mv > 0)) continue;
    const m = clamp(mv, 0, 1);
    const i = p * 4;
    res.data[i] = data[i] * (1 - m) + out[i] * m;
    res.data[i + 1] = data[i + 1] * (1 - m) + out[i + 1] * m;
    res.data[i + 2] = data[i + 2] * (1 - m) + out[i + 2] * m;
  }
  return { image: res, filled: holeCount, method: used };
}

// ---------- удаление объектов ----------

/** Удаляет одну или несколько областей (до 16) объединённой маской. */
export function removeObjects(img: PixelImage, opts: ObjectRemoveOptions): FillResult {
  const copy = cloneImage(img);
  const { width, height, total } = dimsOf(img);
  if (!total) return { image: copy, filled: 0, method: 'none' };
  const o = opts ?? {};
  const specs: AreaSpec[] = [];
  if (Array.isArray(o.areas) && o.areas.length) {
    for (const a of o.areas) {
      if (!a || typeof a !== 'object') continue;
      specs.push(a);
      if (specs.length >= 16) break;
    }
  }
  if (!specs.length) {
    specs.push({
      shape: o.shape ?? 'ellipse',
      coord: o.coord,
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      points: o.points,
      color: o.color,
      tolerance: o.tolerance,
      margin: o.margin ?? 6,
      feather: o.feather ?? 0
    });
  }
  if (!specs.length) return { image: copy, filled: 0, method: 'none' };

  let union: Mask = new Float32Array(total);
  let maxFeather = 0;
  for (const sp of specs) {
    const hard = areaMask(img, { ...sp, feather: 0 });
    union = combineMask(union, hard, 'add');
    const f = clamp(optNum(sp.feather, 0), 0, 16);
    if (f > maxFeather) maxFeather = f;
  }
  const fill = contentAwareFill(img, union, {
    patch: o.patch,
    search: o.search,
    method: o.method,
    noise: o.noise,
    maxArea: o.maxArea,
    maxWork: o.maxWork
  });
  if (fill.skipped || fill.method === 'none' || !(maxFeather > 0)) return fill;

  // Мягкая стыковка: заполненное смешиваем с исходником по сглаженной маске.
  const soft = featherSelection(union, width, height, maxFeather);
  const out = cloneImage(img);
  const data = img.data;
  const filled = fill.image.data;
  for (let p = 0; p < total; p++) {
    const m = soft[p];
    if (!(m > 0)) continue;
    const i = p * 4;
    out.data[i] = data[i] * (1 - m) + filled[i] * m;
    out.data[i + 1] = data[i + 1] * (1 - m) + filled[i + 1] * m;
    out.data[i + 2] = data[i + 2] * (1 - m) + filled[i + 2] * m;
  }
  return { ...fill, image: out };
}

/** Улучшенный heal для больших пятен: content-aware fill по области. */
export function healRegion(
  img: PixelImage,
  mask: Mask,
  opts: { patch?: number; search?: number; noise?: number } = {}
): FillResult {
  const o = opts ?? {};
  return contentAwareFill(img, mask, {
    patch: o.patch,
    search: o.search,
    noise: o.noise,
    method: 'auto'
  });
}
