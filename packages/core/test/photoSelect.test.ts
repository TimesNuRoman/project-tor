import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import { buildMask } from '../src/photoFx';
import {
  applySelectionEffect,
  buildSelection,
  colorRangeMask,
  combineMask,
  decontaminateImage,
  featherSelection,
  magicWandMask,
  parsePoints,
  polygonMask,
  refineMask,
  shapeSelectionMask
} from '../src/photoSelect';

function img(w: number, h: number, fill: (x: number, y: number) => [number, number, number, number]): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width: w, height: h };
}

function solid(w: number, h: number, rgba: [number, number, number, number]): PixelImage {
  return img(w, h, () => rgba);
}

function sumMask(m: Float32Array): number {
  let s = 0;
  for (let i = 0; i < m.length; i++) s += m[i];
  return s;
}

function at(m: Float32Array, w: number, x: number, y: number): number {
  return m[y * w + x];
}

function hashImage(im: PixelImage): number {
  let h = 2166136261;
  for (let i = 0; i < im.data.length; i++) {
    h ^= im.data[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hashMask(m: Float32Array): number {
  const bytes = new Uint8Array(m.buffer, m.byteOffset, m.byteLength);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function px(im: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * im.width + x) * 4;
  return [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]];
}

function whiteSquareOnBlack(n = 5): PixelImage {
  return img(n, n, (x, y) => {
    const w = x >= 2 && x <= 3 && y >= 2 && y <= 3;
    return w ? [255, 255, 255, 255] : [0, 0, 0, 255];
  });
}

describe('magic wand', () => {
  it('выделяет связанную белую область по точке', () => {
    const src = whiteSquareOnBlack();
    const m = magicWandMask(src, { x: 2, y: 2, tolerance: 20 });
    expect(m.length).toBe(25);
    expect(sumMask(m)).toBeCloseTo(4, 6);
    expect(at(m, 5, 2, 2)).toBe(1);
    expect(at(m, 5, 0, 0)).toBe(0);
  });

  it('tolerance 0 выделяет только точное совпадение цвета', () => {
    const src = img(5, 5, (x, y) => {
      const inner = x >= 2 && x <= 3 && y >= 2 && y <= 3;
      // внутри чуть-чуть отличается, но не точно
      return inner ? [250, 250, 250, 255] : [0, 0, 0, 255];
    });
    const exact = magicWandMask(src, { x: 2, y: 2, tolerance: 0 });
    expect(sumMask(exact)).toBeCloseTo(4, 6);
    const off = img(5, 5, (x, y) => (x === 2 && y === 2 ? [250, 250, 250, 255] : [255, 255, 255, 255]));
    const m = magicWandMask(off, { x: 0, y: 0, tolerance: 5 });
    expect(at(m, 5, 2, 2)).toBe(0);
  });

  it('contiguous=false берёт все одинаковые области кадра', () => {
    const src = img(8, 4, (x, y) => {
      const spot = (x <= 1 && y <= 1) || (x >= 6 && x <= 7 && y >= 2 && y <= 3);
      return spot ? [255, 255, 255, 255] : [0, 0, 0, 255];
    });
    const local = magicWandMask(src, { x: 0, y: 0, tolerance: 10 });
    expect(sumMask(local)).toBeCloseTo(4, 6);
    const global = magicWandMask(src, { x: 0, y: 0, tolerance: 10, contiguous: false });
    expect(sumMask(global)).toBeCloseTo(8, 6);
  });

  it('4-связность: диагональные пиксели не соединяются', () => {
    const src = img(5, 5, (x, y) => (x === y ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const m = magicWandMask(src, { x: 1, y: 1, tolerance: 10 });
    expect(sumMask(m)).toBeCloseTo(1, 6);
  });

  it('stepTolerance останавливает заливку на градиенте', () => {
    const src = img(16, 4, (x) => {
      const v = 100 + x * 6;
      return [v, v, v, 255];
    });
    const m = magicWandMask(src, { x: 0, y: 0, tolerance: 200, stepTolerance: 4 });
    // Остаётся только столбец сида (4 px): шаг 6 между столбцами больше допуска шага.
    expect(sumMask(m)).toBeCloseTo(4, 6);
    const loose = magicWandMask(src, { x: 0, y: 0, tolerance: 200, stepTolerance: 64 });
    expect(sumMask(loose)).toBeGreaterThan(16);
  });

  it('сид на прозрачном даёт пустую маску', () => {
    const src = img(4, 4, () => [255, 255, 255, 0]);
    expect(sumMask(magicWandMask(src, { x: 1, y: 1 }))).toBe(0);
  });

  it('invert даёт дополнение, вход не меняется', () => {
    const src = whiteSquareOnBlack();
    const h0 = hashImage(src);
    const m = magicWandMask(src, { x: 2, y: 2, tolerance: 0, invert: true });
    expect(sumMask(m)).toBeCloseTo(21, 6);
    expect(hashImage(src)).toBe(h0);
  });
});

describe('полигон', () => {
  it('треугольник: площадь, центр и внешняя точка', () => {
    const m = polygonMask(10, 10, [[0, 0], [8, 0], [0, 8]]);
    expect(sumMask(m)).toBeGreaterThanOrEqual(30);
    expect(sumMask(m)).toBeLessThanOrEqual(34);
    expect(at(m, 10, 1, 1)).toBeGreaterThan(0.5);
    expect(at(m, 10, 8, 8)).toBe(0);
  });

  it('самопересекающаяся «бабочка» даёт even-odd с дыркой в центре', () => {
    const m = polygonMask(10, 10, [[0, 0], [8, 8], [8, 0], [0, 8]]);
    expect(at(m, 10, 2, 4)).toBe(1);
    expect(at(m, 10, 6, 4)).toBe(1);
    // В центре «бабочки» — пересечение диагоналей: пиксель не залит целиком.
    expect(at(m, 10, 4, 4)).toBeLessThan(0.9);
  });

  it('меньше трёх точек — нулевая маска', () => {
    expect(sumMask(polygonMask(10, 10, []))).toBe(0);
    expect(sumMask(polygonMask(10, 10, [[1, 1], [5, 5]]))).toBe(0);
  });

  it('точки вне кадра обрезаются', () => {
    const m = polygonMask(10, 10, [[-5, -5], [15, -5], [5, 15]]);
    expect(sumMask(m)).toBeGreaterThan(20);
    expect(sumMask(m)).toBeLessThanOrEqual(100);
  });

  it('coord pct эквивалентен пересчёту', () => {
    const src = solid(20, 10, [0, 0, 0, 255]);
    const a = buildSelection(src, { mode: 'polygon', coord: 'pct', points: '10,10 80,10 10,80' });
    const b = polygonMask(20, 10, [[2, 1], [16, 1], [2, 8]]);
    expect(hashMask(a)).toBe(hashMask(b));
  });
});

describe('прямоугольник и эллипс', () => {
  it('совпадают с buildMask до 1e-6', () => {
    const w = 20;
    const h = 15;
    const stub: PixelImage = { data: new Uint8ClampedArray(0), width: w, height: h };
    const rect = { x: 2, y: 3, w: 10, h: 8 };
    const ref = buildMask(stub, { kind: 'shape', shape: 'ellipse', rect, feather: 3 });
    const got = shapeSelectionMask(w, h, 'ellipse', rect, { feather: 3 });
    let maxDiff = 0;
    for (let i = 0; i < ref.length; i++) maxDiff = Math.max(maxDiff, Math.abs(ref[i] - got[i]));
    expect(maxDiff).toBeLessThanOrEqual(1e-6);
    const rectRef = buildMask(stub, { kind: 'shape', shape: 'rect', rect, feather: 2 });
    const rectGot = shapeSelectionMask(w, h, 'rect', rect, { feather: 2 });
    let maxDiff2 = 0;
    for (let i = 0; i < rectRef.length; i++) maxDiff2 = Math.max(maxDiff2, Math.abs(rectRef[i] - rectGot[i]));
    expect(maxDiff2).toBeLessThanOrEqual(1e-6);
  });

  it('buildSelection: rect нулевой ширины даёт нулевую маску', () => {
    const src = solid(10, 10, [0, 0, 0, 255]);
    expect(sumMask(buildSelection(src, { mode: 'rect', x: 2, y: 2, w: 0, h: 5 }))).toBe(0);
    expect(sumMask(buildSelection(src, { mode: 'ellipse', x: 2, y: 2, w: 6, h: 6 }))).toBeGreaterThan(10);
  });
});

describe('цветовой диапазон', () => {
  it('глобальный режим находит оба пятна, tolerance 0 — точное совпадение', () => {
    const src = img(10, 10, (x, y) => {
      const spot = (x < 2 && y < 2) || (x > 7 && y > 7);
      return spot ? [200, 30, 30, 255] : [240, 240, 240, 255];
    });
    const m = colorRangeMask(src, { color: '#c81e1e', tolerance: 10 });
    expect(sumMask(m)).toBeCloseTo(8, 6);
    const exact = colorRangeMask(src, { color: '#c81e1e', tolerance: 0 });
    expect(sumMask(exact)).toBeCloseTo(8, 6);
    const other = colorRangeMask(src, { color: '#c81e1f', tolerance: 0 });
    expect(sumMask(other)).toBe(0);
  });

  it('прозрачные пиксели игнорируются', () => {
    const src = img(6, 6, (x, y) => (x < 3 ? [255, 255, 255, 0] : [255, 255, 255, 255]));
    const m = colorRangeMask(src, { color: '#ffffff', tolerance: 5 });
    expect(sumMask(m)).toBeCloseTo(18, 6);
  });
});

describe('операции над масками', () => {
  it('add/subtract/intersect на 0.5-масках', () => {
    const a = new Float32Array([0.5, 0.5, 1, 0]);
    const b = new Float32Array([0.5, 0.5, 0, 1]);
    expect(combineMask(a, b, 'add')[0]).toBeCloseTo(0.75, 6);
    expect(combineMask(a, b, 'subtract')[0]).toBeCloseTo(0.25, 6);
    expect(combineMask(a, b, 'intersect')[0]).toBeCloseTo(0.25, 6);
    expect(Array.from(combineMask(a, b, 'replace'))).toEqual([0.5, 0.5, 0, 1]);
    expect(combineMask(a, b, 'add')[2]).toBe(1);
    expect(combineMask(a, b, 'add')[3]).toBe(1);
  });

  it('разные длины: хвост берётся из a', () => {
    const a = new Float32Array([0.5, 0.5, 0.7, 0.9]);
    const b = new Float32Array([0.5, 0.5]);
    const out = combineMask(a, b, 'add');
    expect(out.length).toBe(4);
    expect(out[2]).toBeCloseTo(0.7, 6);
    expect(out[3]).toBeCloseTo(0.9, 6);
  });
});

describe('featherSelection', () => {
  it('radius 0 — точная копия', () => {
    const m = new Float32Array([0, 1, 0, 0.5]);
    const f = featherSelection(m, 2, 2, 0);
    expect(Array.from(f)).toEqual(Array.from(m));
    expect(Array.from(featherSelection(m, 2, 2, NaN))).toEqual(Array.from(m));
  });

  it('импульс в центре 9×9: сумма сохраняется, центр мягче и симметричен', () => {
    const m = new Float32Array(81);
    m[4 * 9 + 4] = 1;
    const f = featherSelection(m, 9, 9, 4);
    // Зажим краёв у слегка теряет массу на границе 9×9 (~3%), поэтому допуск 5%.
    expect(sumMask(f)).toBeGreaterThan(0.95);
    expect(sumMask(f)).toBeLessThan(1.05);
    const c = at(f, 9, 4, 4);
    expect(c).toBeLessThan(1);
    expect(c).toBeGreaterThan(at(f, 9, 4, 3));
    expect(f[2 * 9 + 2]).toBeCloseTo(f[6 * 9 + 6], 6);
    expect(f[4 * 9 + 3]).toBeCloseTo(f[4 * 9 + 5], 6);
  });
});

describe('refineMask', () => {
  it('подтягивает сдвинутую маску к цветовой границе', () => {
    const src = img(40, 10, (x) => (x < 20 ? [250, 250, 250, 255] : [10, 10, 10, 255]));
    const m = new Float32Array(400);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 21; x++) m[y * 40 + x] = 1; // сдвиг на 1 px вправо
    const r = refineMask(src, m, { radius: 4, eps: 0.0016, shift: 0 });
    // граница должна совпасть с цветовой (±1 колонка): в колонке 19 — выделено, в 20 — край, в 22 — нет
    const mid = 5 * 40;
    expect(r[mid + 18]).toBeGreaterThan(0.5);
    expect(r[mid + 22]).toBeLessThan(0.5);
    let edge = 0;
    for (let x = 0; x < 40; x++) if (r[mid + x] >= 0.5) edge = x;
    expect(Math.abs(edge - 19)).toBeLessThanOrEqual(2);
  });

  it('постоянное изображение — маска не меняется', () => {
    const src = solid(10, 10, [128, 128, 128, 255]);
    const m = new Float32Array(100);
    for (let i = 0; i < 50; i++) m[i] = 1;
    const r = refineMask(src, m, { radius: 4, shift: 0 });
    expect(Array.from(r)).toEqual(Array.from(m));
  });

  it('shift=+1 расширяет, shift=-1 сжимает', () => {
    const src = img(30, 6, (x) => (x < 15 ? [250, 250, 250, 255] : [10, 10, 10, 255]));
    const m = new Float32Array(180);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 14; x++) m[y * 30 + x] = 1;
    const grow = refineMask(src, m, { radius: 4, shift: 1 });
    const shrink = refineMask(src, m, { radius: 4, shift: -1 });
    expect(sumMask(grow)).toBeGreaterThan(sumMask(m));
    expect(sumMask(shrink)).toBeLessThan(sumMask(m));
  });

  it('равномерная маска не меняется', () => {
    const src = img(30, 6, (x) => (x < 15 ? [250, 250, 250, 255] : [10, 10, 10, 255]));
    const ones = new Float32Array(180).fill(1);
    const r = refineMask(src, ones, { radius: 4 });
    expect(sumMask(r)).toBeCloseTo(180, 4);
  });
});

describe('decontaminateImage', () => {
  it('снимает цвет фона с полупрозрачного края, уверенные пиксели не трогает', () => {
    // Белый фон, на нём две точки объекта: край полупрозрачный и уверенный.
    const src = img(12, 12, (x, y) => {
      if ((x === 6 && y === 6) || (x === 7 && y === 6)) return [255, 120, 120, 255];
      return [255, 255, 255, 255];
    });
    const m = new Float32Array(144);
    m[6 * 12 + 6] = 0.5;
    m[6 * 12 + 7] = 1;
    const h0 = hashImage(src);
    const out = decontaminateImage(src, m);
    const edge = px(out, 6, 6);
    expect(edge[0]).toBe(255);
    expect(edge[1]).toBeLessThan(120);
    expect(edge[2]).toBeLessThan(120);
    // альфа не меняется
    expect(edge[3]).toBe(255);
    // α=1 и α=0 не тронуты
    expect(px(out, 7, 6)).toEqual([255, 120, 120, 255]);
    expect(px(out, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(hashImage(src)).toBe(h0);
  });

  it('при mask=0 и mask=1 — копия', () => {
    const src = img(8, 8, () => [200, 100, 50, 255]);
    const zero = decontaminateImage(src, new Float32Array(64));
    const one = decontaminateImage(src, new Float32Array(64).fill(1));
    expect(hashImage(zero)).toBe(hashImage(src));
    expect(hashImage(one)).toBe(hashImage(src));
  });
});

describe('applySelectionEffect', () => {
  const src = solid(9, 9, [200, 200, 200, 255]);

  it('darken: 200 → 50 внутри маски, снаружи не меняется', () => {
    const m = new Float32Array(81);
    m[4 * 9 + 4] = 1;
    const out = applySelectionEffect(src, m, { effect: 'darken', strength: 1 });
    expect(px(out, 4, 4)[0]).toBe(50);
    expect(px(out, 0, 0)[0]).toBe(200);
    expect(px(out, 4, 4)[3]).toBe(255);
  });

  it('desaturate: внутри R=G=B', () => {
    const colored = solid(5, 5, [200, 60, 20, 255]);
    const m = new Float32Array(25);
    m[12] = 1;
    const out = applySelectionEffect(colored, m, { effect: 'desaturate', strength: 1 });
    const p = px(out, 2, 2);
    expect(p[0]).toBe(p[1]);
    expect(p[1]).toBe(p[2]);
    expect(px(out, 0, 0)[0]).toBe(200);
  });

  it('fill: точный цвет и микс 50%', () => {
    const m = new Float32Array(81).fill(1);
    m[0] = 0;
    const full = applySelectionEffect(src, m, { effect: 'fill', color: '#ff0000', strength: 1 });
    expect(px(full, 4, 4)).toEqual([255, 0, 0, 255]);
    const half = applySelectionEffect(src, m, { effect: 'fill', color: '#ff0000', strength: 0.5 });
    expect(px(half, 4, 4)[0]).toBe(228);
    expect(px(half, 4, 4)[1]).toBe(100);
    expect(px(half, 4, 4)[3]).toBe(255);
  });

  it('blur: вне маски пиксель не меняется, альфа сохраняется', () => {
    const s = img(9, 9, (x) => (x < 4 ? [20, 20, 20, 255] : [220, 220, 220, 255]));
    const h0 = hashImage(s);
    const m = new Float32Array(81);
    for (let y = 0; y < 9; y++) for (let x = 0; x < 3; x++) m[y * 9 + x] = 1;
    const out = applySelectionEffect(s, m, { effect: 'blur', blur: 2 });
    expect(px(out, 0, 0)).toEqual(px(s, 0, 0));
    expect(px(out, 8, 8)).toEqual(px(s, 8, 8));
    const p = px(out, 2, 4);
    expect(p[3]).toBe(255);
    expect(hashImage(s)).toBe(h0);
  });

  it('sharpen: контраст на границе растёт, вне маски нет', () => {
    const s = img(9, 9, (x) => (x < 4 ? [80, 80, 80, 255] : [180, 180, 180, 255]));
    const m = new Float32Array(81).fill(1);
    const out = applySelectionEffect(s, m, { effect: 'sharpen', sharpen: 1 });
    expect(px(out, 3, 4)[0]).toBeLessThan(80);
    expect(px(out, 4, 4)[0]).toBeGreaterThan(180);
    const m2 = new Float32Array(81);
    const out2 = applySelectionEffect(s, m2, { effect: 'sharpen', sharpen: 1 });
    expect(hashImage(out2)).toBe(hashImage(s));
  });

  it('cutout/delete меняют только альфу, mask_layer — белый слой', () => {
    const m = new Float32Array(81);
    m[4 * 9 + 4] = 1;
    const cut = applySelectionEffect(src, m, { effect: 'cutout' });
    expect(px(cut, 4, 4)[3]).toBe(255);
    expect(px(cut, 0, 0)[3]).toBe(0);
    expect(px(cut, 4, 4)[0]).toBe(200);
    const del = applySelectionEffect(src, m, { effect: 'delete' });
    expect(px(del, 4, 4)[3]).toBe(0);
    expect(px(del, 0, 0)[3]).toBe(255);
    const layer = applySelectionEffect(src, m, { effect: 'mask_layer' });
    expect(px(layer, 4, 4)).toEqual([255, 255, 255, 255]);
    expect(px(layer, 0, 0)).toEqual([255, 255, 255, 0]);
  });

  it('cutout при маске почти на весь кадр пропускается', () => {
    const m = new Float32Array(81).fill(1);
    expect(hashImage(applySelectionEffect(src, m, { effect: 'cutout' }))).toBe(hashImage(src));
  });
});

describe('buildSelection и граничные случаи', () => {
  it('invert, feather, refine и combine собираются по порядку', () => {
    const s = solid(20, 20, [128, 128, 128, 255]);
    const a = buildSelection(s, { mode: 'rect', x: 0, y: 0, w: 6, h: 6 });
    const b = buildSelection(s, { mode: 'rect', x: 10, y: 10, w: 6, h: 6 });
    const sa = sumMask(a);
    const sb = sumMask(b);
    expect(sa).toBeGreaterThan(30);
    expect(sb).toBeGreaterThan(30);
    const inv = buildSelection(s, { mode: 'rect', x: 0, y: 0, w: 6, h: 6, invert: true });
    expect(sumMask(inv)).toBeCloseTo(400 - sa, 5);
    const add = buildSelection(s, { mode: 'rect', x: 10, y: 10, w: 6, h: 6, combine: 'add', baseMask: a });
    expect(sumMask(add)).toBeCloseTo(sa + sb, 5);
    const sub = buildSelection(s, { mode: 'rect', x: 10, y: 10, w: 6, h: 6, combine: 'subtract', baseMask: a });
    expect(sumMask(sub)).toBeCloseTo(sa, 5);
    const inter = buildSelection(s, { mode: 'rect', x: 10, y: 10, w: 6, h: 6, combine: 'intersect', baseMask: a });
    expect(sumMask(inter)).toBeCloseTo(0, 5);
    const interSelf = buildSelection(s, { mode: 'rect', x: 0, y: 0, w: 6, h: 6, combine: 'intersect', baseMask: a });
    expect(sumMask(interSelf)).toBeCloseTo(sa, 5);
  });

  it('NaN/Infinity опций не ломают маску', () => {
    const s = solid(8, 8, [128, 128, 128, 255]);
    const m = buildSelection(s, {
      mode: 'point',
      x: NaN,
      y: NaN,
      tolerance: Infinity,
      feather: -5,
      refine: Infinity
    });
    expect(m.length).toBe(64);
    for (let i = 0; i < m.length; i++) {
      expect(m[i]).toBeGreaterThanOrEqual(0);
      expect(m[i]).toBeLessThanOrEqual(1);
    }
    const m2 = buildSelection(s, { mode: 'rect', x: 0, y: 0, w: Infinity, h: Infinity, feather: Infinity });
    expect(m2.length).toBe(64);
    for (let i = 0; i < m2.length; i++) expect(Number.isFinite(m2[i])).toBe(true);
  });

  it('0×0 и 1×1', () => {
    const empty = buildSelection({ data: new Uint8ClampedArray(0), width: 0, height: 0 }, { mode: 'rect', x: 0, y: 0, w: 1, h: 1 });
    expect(empty.length).toBe(0);
    const one = solid(1, 1, [90, 90, 90, 255]);
    const m = buildSelection(one, { mode: 'point', x: 0, y: 0 });
    expect(m.length).toBe(1);
    expect(m[0]).toBeCloseTo(1, 6);
  });

  it('parsePoints: строка, JSON и объекты', () => {
    expect(parsePoints('10,20 80,20 80,90')).toEqual([[10, 20], [80, 20], [80, 90]]);
    expect(parsePoints('[[1,2],[3,4]]')).toEqual([[1, 2], [3, 4]]);
    expect(parsePoints([{ x: 5, y: 6 }])).toEqual([[5, 6]]);
    expect(parsePoints('')).toEqual([]);
  });

  it('детерминизм: два вызова дают одинаковую маску', () => {
    const s = img(30, 30, (x, y) => [(x * 7) % 256, (y * 11) % 256, ((x + y) * 5) % 256, 255]);
    const a = buildSelection(s, { mode: 'point', x: 10, y: 10, tolerance: 60, feather: 2, refine: 0.4 });
    const b = buildSelection(s, { mode: 'point', x: 10, y: 10, tolerance: 60, feather: 2, refine: 0.4 });
    expect(hashMask(a)).toBe(hashMask(b));
  });
});

describe('производительность выделения 1000×1000', () => {
  function noisy(n: number): PixelImage {
    return img(n, n, (x, y) => {
      const v = (x * 37 + y * 91 + ((x * y) % 13) * 17) % 256;
      return [v, (v * 3) % 256, 255 - v, 255];
    });
  }

  it('wand по шуму', () => {
    const s = noisy(1000);
    const t0 = Date.now();
    const m = magicWandMask(s, { x: 500, y: 500, tolerance: 40 });
    const dt = Date.now() - t0;
    expect(m.length).toBe(1000000);
    expect(dt).toBeLessThan(1500);
  });

  it('rect + feather 20', () => {
    const s = solid(1000, 1000, [120, 120, 120, 255]);
    const t0 = Date.now();
    const m = buildSelection(s, { mode: 'rect', x: 100, y: 100, w: 500, h: 400, feather: 20 });
    const dt = Date.now() - t0;
    expect(m.length).toBe(1000000);
    expect(dt).toBeLessThan(2000);
  });

  it('полигон 20 вершин', () => {
    const s = solid(1000, 1000, [120, 120, 120, 255]);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push([500 + Math.cos(a) * 400, 500 + Math.sin(a) * 400]);
    }
    const t0 = Date.now();
    const m = polygonMask(1000, 1000, pts);
    const dt = Date.now() - t0;
    expect(sumMask(m)).toBeGreaterThan(400000);
    expect(dt).toBeLessThan(800);
  });

  it('refine края', () => {
    const s = img(1000, 1000, (x) => (x < 500 ? [240, 240, 240, 255] : [20, 20, 20, 255]));
    const m = new Float32Array(1000000);
    for (let y = 0; y < 1000; y++) for (let x = 0; x < 500; x++) m[y * 1000 + x] = 1;
    const t0 = Date.now();
    const r = refineMask(s, m, { radius: 4, eps: 0.0016, shift: 0 });
    const dt = Date.now() - t0;
    expect(r.length).toBe(1000000);
    expect(dt).toBeLessThan(4000);
  });
});
