import { describe, expect, it } from 'vitest';
import {
  cropPhoto,
  detectHorizon,
  flipPhoto,
  lensCorrectPhoto,
  liquifyPhoto,
  perspectiveMatrix,
  perspectivePhoto,
  rotateOutputSize,
  rotatePhoto,
  straightenPhoto
} from '../src/photoGeometry';
import { hash01 } from '../src/photoLens';
import type { PixelImage } from '../src/photo';

// ---------- фикстуры ----------

function makeImg(
  w: number,
  h: number,
  fn: (x: number, y: number) => [number, number, number, number]
): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = p[0];
      data[i + 1] = p[1];
      data[i + 2] = p[2];
      data[i + 3] = p[3];
    }
  }
  return { data, width: w, height: h };
}

function solid(w: number, h: number, r: number, g: number, b: number, a = 255): PixelImage {
  return makeImg(w, h, () => [r, g, b, a]);
}

/** Каждый пиксель уникален по всем четырём байтам. */
function uniqueImg(w: number, h: number): PixelImage {
  return makeImg(w, h, (x, y) => [
    (x * 37 + y * 11) % 256,
    (x * 13 + y * 53 + 7) % 256,
    (x * y * 7 + x + y) % 256,
    255
  ]);
}

/** Горизонтальный градиент по R (x) и G (y), B — константа. */
function gradient(w: number, h: number): PixelImage {
  return makeImg(w, h, (x, y) => [
    Math.round((x / (w - 1)) * 255),
    Math.round((y / (h - 1)) * 255),
    64,
    255
  ]);
}

function px(img: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function snapshot(img: PixelImage): Uint8ClampedArray {
  return new Uint8ClampedArray(img.data);
}

function samePixels(a: PixelImage, b: PixelImage): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/**
 * Синусоидальные полосы (период 20 px), повёрнутые на deg градусов по часовой:
 * плавный градиент даёт честную ориентацию линий (без ступенек растра).
 * vertical — вертикальные полосы.
 */
function rotatedStripes(w: number, h: number, deg: number, vertical: boolean, period = 32): PixelImage {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return makeImg(w, h, (x, y) => {
    const dx = x + 0.5 - w / 2;
    const dy = y + 0.5 - h / 2;
    const sx = w / 2 + dx * c + dy * s;
    const sy = h / 2 - dx * s + dy * c;
    const coord = vertical ? sx : sy;
    const v = Math.round(128 + 100 * Math.sin((2 * Math.PI * coord) / period));
    return [v, v, v, 255];
  });
}

// ---------- rotate ----------

describe('rotatePhoto / rotateOutputSize', () => {
  it('углы 0 / 360 / −360 → байт-в-байт, вход не меняется', () => {
    const img = uniqueImg(5, 4);
    const before = snapshot(img);
    for (const angle of [0, 360, -360, -0]) {
      const out = rotatePhoto(img, { angle });
      expect(out.width).toBe(5);
      expect(out.height).toBe(4);
      expect(out.data).toEqual(img.data);
    }
    expect(img.data).toEqual(before);
  });

  it('90 / 180 / 270 — точная перестановка пикселей и размеры H×W', () => {
    const img = uniqueImg(4, 3); // W=4, H=3
    const r90 = rotatePhoto(img, { angle: 90 });
    expect(r90.width).toBe(3);
    expect(r90.height).toBe(4);
    for (let y = 0; y < r90.height; y++) {
      for (let x = 0; x < r90.width; x++) {
        // dest(x,y) = src(y, H−1−x)
        expect(px(r90, x, y)).toEqual(px(img, y, 3 - 1 - x));
      }
    }
    const r180 = rotatePhoto(img, { angle: 180 });
    expect([r180.width, r180.height]).toEqual([4, 3]);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) {
        expect(px(r180, x, y)).toEqual(px(img, 4 - 1 - x, 3 - 1 - y));
      }
    }
    const r270 = rotatePhoto(img, { angle: 270 });
    expect([r270.width, r270.height]).toEqual([3, 4]);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 3; x++) {
        expect(px(r270, x, y)).toEqual(px(img, 4 - 1 - y, x));
      }
    }
  });

  it('45° expand: размер ceil(W√2), прозрачные углы, центр на месте, фон композитится', () => {
    const img = gradient(100, 100);
    const before = snapshot(img);
    const size = rotateOutputSize(100, 100, 45, 'expand');
    expect(size).toEqual({ width: 142, height: 142 });
    const out = rotatePhoto(img, { angle: 45, mode: 'expand' });
    expect(out.width).toBe(142);
    expect(out.height).toBe(142);
    // Углы пустые.
    for (const [x, y] of [
      [0, 0],
      [141, 0],
      [0, 141],
      [141, 141]
    ]) {
      expect(px(out, x, y)[3]).toBe(0);
    }
    // Центр совпадает с центром исходника.
    const c = px(out, 70, 70);
    const cs = px(img, 50, 50);
    expect(Math.abs(c[0] - cs[0])).toBeLessThanOrEqual(3);
    expect(Math.abs(c[1] - cs[1])).toBeLessThanOrEqual(3);
    expect(c[3]).toBe(255);
    // Фон.
    const bg = rotatePhoto(img, { angle: 45, background: '#f00' });
    expect(px(bg, 0, 0)).toEqual([255, 0, 0, 255]);
    // Мусорный фон игнорируется.
    const bad = rotatePhoto(img, { angle: 45, background: 'red' });
    expect(px(bad, 0, 0)[3]).toBe(0);
    expect(img.data).toEqual(before);
  });

  it('45° trim на 100×100 → 70×70, без прозрачных пикселей', () => {
    expect(rotateOutputSize(100, 100, 45, 'trim')).toEqual({ width: 70, height: 70 });
    const img = gradient(100, 100);
    const out = rotatePhoto(img, { angle: 45, mode: 'trim' });
    expect([out.width, out.height]).toEqual([70, 70]);
    for (let i = 3; i < out.data.length; i += 4) expect(out.data[i]).toBe(255);
    expect(rotateOutputSize(100, 100, 0, 'trim')).toEqual({ width: 100, height: 100 });
    const zero = rotatePhoto(img, { angle: 0, mode: 'trim' });
    expect(zero.data).toEqual(img.data);
  });

  it('rotateOutputSize: точные перестановки, 0, cap 16 Мп / 8192', () => {
    expect(rotateOutputSize(400, 300, 90, 'expand')).toEqual({ width: 300, height: 400 });
    expect(rotateOutputSize(400, 300, 90, 'trim')).toEqual({ width: 300, height: 400 });
    expect(rotateOutputSize(400, 300, 0, 'expand')).toEqual({ width: 400, height: 300 });
    expect(rotateOutputSize(400, 300, 0, 'trim')).toEqual({ width: 400, height: 300 });
    expect(rotateOutputSize(0, 0, 45)).toEqual({ width: 0, height: 0 });
    const capped = rotateOutputSize(7000, 7000, 45, 'expand');
    expect(capped.width).toBeLessThanOrEqual(8192);
    expect(capped.height).toBeLessThanOrEqual(8192);
    expect(capped.width * capped.height).toBeLessThanOrEqual(16_000_000);
    // Фактический выход совпадает с планом.
    const img = solid(40, 20, 10, 20, 30);
    const out = rotatePhoto(img, { angle: 33, mode: 'expand' });
    expect([out.width, out.height]).toEqual([
      rotateOutputSize(40, 20, 33, 'expand').width,
      rotateOutputSize(40, 20, 33, 'expand').height
    ]);
  });

  it('NaN / ±Infinity → как 0; 1e9 нормализуется по модулю 360', () => {
    const img = uniqueImg(24, 16);
    for (const angle of [NaN, Infinity, -Infinity]) {
      const out = rotatePhoto(img, { angle });
      expect(out.data).toEqual(img.data);
      expect([out.width, out.height]).toEqual([24, 16]);
    }
    const a = rotatePhoto(img, { angle: 1e9 });
    const b = rotatePhoto(img, { angle: 1e9 % 360 });
    expect(a.data).toEqual(b.data);
    expect([a.width, a.height]).toEqual([b.width, b.height]);
  });

  it('bicubic отличается от bilinear, размеры и детерминизм сохраняются', () => {
    const img = makeImg(64, 64, (x, y) => {
      const v = (x * 3 + y * 5) % 256;
      return [v, (255 - v + x) % 256, (x * y) % 256, 255];
    });
    const lin = rotatePhoto(img, { angle: 33, mode: 'trim', sampling: 'bilinear' });
    const cub = rotatePhoto(img, { angle: 33, mode: 'trim', sampling: 'bicubic' });
    expect([cub.width, cub.height]).toEqual([lin.width, lin.height]);
    let diff = 0;
    for (let i = 0; i < lin.data.length; i++) if (lin.data[i] !== cub.data[i]) diff++;
    expect(diff).toBeGreaterThan(0);
    // Бикубик не падает и детерминирован.
    const cub2 = rotatePhoto(img, { angle: 33, mode: 'trim', sampling: 'bicubic' });
    expect(cub2.data).toEqual(cub.data);
  });
});

// ---------- flip / crop ----------

describe('flipPhoto', () => {
  it('h / v / both, двойное отражение = исходник, неизвестный dir = h', () => {
    const img = uniqueImg(5, 3);
    const before = snapshot(img);
    const h = flipPhoto(img, { dir: 'h' });
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 5; x++) expect(px(h, x, y)).toEqual(px(img, 5 - 1 - x, y));
    }
    const v = flipPhoto(img, { dir: 'v' });
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 5; x++) expect(px(v, x, y)).toEqual(px(img, x, 3 - 1 - y));
    }
    const both = flipPhoto(img, { dir: 'both' });
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 5; x++) expect(px(both, x, y)).toEqual(px(img, 5 - 1 - x, 3 - 1 - y));
    }
    expect(flipPhoto(flipPhoto(img, { dir: 'h' }), { dir: 'h' }).data).toEqual(img.data);
    expect(flipPhoto(flipPhoto(img, { dir: 'both' }), { dir: 'both' }).data).toEqual(img.data);
    // Неизвестное направление → h.
    const weird = flipPhoto(img, { dir: 'diagonal' as unknown as 'h' });
    expect(weird.data).toEqual(h.data);
    expect(img.data).toEqual(before);
  });
});

describe('cropPhoto', () => {
  it('доли кадра и пиксели', () => {
    const img = uniqueImg(400, 200);
    const before = snapshot(img);
    const c = cropPhoto(img, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
    expect([c.width, c.height]).toEqual([200, 100]);
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 200; x++) expect(px(c, x, y)).toEqual(px(img, 100 + x, 50 + y));
    }
    const p = cropPhoto(img, { x: 10, y: 20, w: 30, h: 40, unit: 'px' });
    expect([p.width, p.height]).toEqual([30, 40]);
    expect(px(p, 0, 0)).toEqual(px(img, 10, 20));
    expect(px(p, 29, 39)).toEqual(px(img, 39, 59));
    expect(img.data).toEqual(before);
  });

  it('отрицательные w/h, выход за границы, нулевая ширина → 1 px', () => {
    const img = uniqueImg(100, 100);
    const neg = cropPhoto(img, { x: 100, y: 30, w: -40, h: -10, unit: 'px' });
    expect([neg.width, neg.height]).toEqual([40, 10]);
    expect(px(neg, 0, 0)).toEqual(px(img, 60, 20));
    const oob = cropPhoto(img, { x: 0.9, y: 0.9, w: 0.5, h: 0.5 });
    expect([oob.width, oob.height]).toEqual([10, 10]);
    expect(px(oob, 0, 0)).toEqual(px(img, 90, 90));
    const zero = cropPhoto(img, { x: 0.5, y: 0.5, w: 0, h: 0.2 });
    expect(zero.width).toBe(1);
    expect(zero.height).toBe(20);
    // NaN координат → 0.
    const nan = cropPhoto(img, { x: NaN, y: NaN, w: 0.5, h: 0.5 });
    expect([nan.width, nan.height]).toEqual([50, 50]);
    expect(px(nan, 0, 0)).toEqual(px(img, 0, 0));
  });

  it('aspect вписывает центрированный прямоугольник', () => {
    const img = uniqueImg(400, 200);
    const sq = cropPhoto(img, { aspect: 1 });
    expect([sq.width, sq.height]).toEqual([200, 200]);
    expect(px(sq, 0, 0)).toEqual(px(img, 100, 0));
    expect(px(sq, 199, 199)).toEqual(px(img, 299, 199));
    const wide = cropPhoto(img, { aspect: 2 });
    expect([wide.width, wide.height]).toEqual([400, 200]);
    expect(wide.data).toEqual(img.data);
    const left = cropPhoto(img, { x: 0, y: 0, w: 0.5, h: 0.5, aspect: 1 });
    expect([left.width, left.height]).toEqual([100, 100]);
    expect(px(left, 0, 0)).toEqual(px(img, 50, 0));
    // NaN / ≤0 игнорируются.
    expect(cropPhoto(img, { aspect: NaN }).data).toEqual(img.data);
    expect(cropPhoto(img, { aspect: -1 }).data).toEqual(img.data);
  });

  it('crop {} → байт-в-байт, вход не изменён', () => {
    const img = uniqueImg(33, 17);
    const before = snapshot(img);
    const out = cropPhoto(img, {});
    expect([out.width, out.height]).toEqual([33, 17]);
    expect(out.data).toEqual(img.data);
    expect(img.data).toEqual(before);
  });
});

// ---------- горизонт / straighten ----------

describe('detectHorizon / straightenPhoto', () => {
  it('наклонные горизонтальные линии: угол ≈ −3°, уверенность высокая', () => {
    // Период 32 px: гладкие линии попадают точно в бин 3°.
    const img = rotatedStripes(200, 200, 3, false, 32);
    const det = detectHorizon(img);
    expect(Math.abs(det.angle - -3)).toBeLessThanOrEqual(0.7);
    expect(det.confidence).toBeGreaterThanOrEqual(0.25);
    expect(det.confidence).toBeLessThanOrEqual(1);
    // 10 линий (период 20 px): точность ограничена шагом гистограммы в 1°.
    const ten = detectHorizon(rotatedStripes(200, 200, 3, false, 20));
    expect(Math.abs(ten.angle - -3)).toBeLessThanOrEqual(1);
    expect(ten.confidence).toBeGreaterThanOrEqual(0.25);
  });

  it('наклонные вертикальные линии: угол ≈ −3°', () => {
    const img = rotatedStripes(200, 200, 3, true, 32);
    const det = detectHorizon(img);
    expect(Math.abs(det.angle - -3)).toBeLessThanOrEqual(0.7);
    expect(det.confidence).toBeGreaterThanOrEqual(0.25);
  });

  it('пустая картинка и шум: уверенность мала', () => {
    expect(detectHorizon(solid(100, 100, 255, 255, 255))).toEqual({ angle: 0, confidence: 0 });
    const noise = makeImg(200, 200, (x, y) => {
      const v = Math.floor(hash01(x, y, 7) * 256);
      return [v, v, v, 255];
    });
    const det = detectHorizon(noise);
    expect(det.confidence < 0.25 || det.angle === 0).toBe(true);
    // maxAngle влияет на поиск кандидатов, но не ломает результат.
    const det1 = detectHorizon(rotatedStripes(120, 120, 3, false, 32), { maxAngle: 10 });
    expect(Number.isFinite(det1.angle)).toBe(true);
  });

  it('straightenPhoto: ручной угол, авто, auto:false → копия', () => {
    const img = gradient(120, 80);
    const before = snapshot(img);
    const noop = straightenPhoto(img, { auto: false });
    expect(noop.data).toEqual(img.data);
    const manual = straightenPhoto(img, { angle: -3, mode: 'trim' });
    expect(manual.width * manual.height).toBeLessThan(120 * 80);
    for (let i = 3; i < manual.data.length; i += 4) expect(manual.data[i]).toBe(255);
    // Ровное поле → авто ничего не меняет.
    const flat = solid(120, 80, 200, 200, 200);
    const autoFlat = straightenPhoto(flat, {});
    expect(autoFlat.data).toEqual(flat.data);
    // Наклонённые линии → авто-обрезка без прозрачных углов.
    const stripes = rotatedStripes(160, 160, 3, false, 32);
    const auto = straightenPhoto(stripes, {});
    expect(auto.width * auto.height).toBeLessThan(160 * 160);
    for (let i = 3; i < auto.data.length; i += 4) expect(auto.data[i]).toBe(255);
    expect(img.data).toEqual(before);
  });
});

// ---------- перспектива ----------

describe('perspectiveMatrix / perspectivePhoto', () => {
  it('единичные и вырожденные квады', () => {
    expect(perspectiveMatrix()).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const m = perspectiveMatrix({
      corners: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 }
      ]
    });
    expect(m).not.toBeNull();
    const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let i = 0; i < 9; i++) expect(Math.abs((m as number[])[i] - id[i])).toBeLessThan(1e-9);
    // Три точки на одной прямой — вырожденный квад.
    expect(perspectiveMatrix({ corners: [0, 0, 0.5, 0, 1, 0, 0.5, 1] })).toBeNull();
    // Самопересечение (бабочка).
    expect(perspectiveMatrix({ corners: [0, 0, 1, 1, 1, 0, 0, 1] })).toBeNull();
    // Нечисловые координаты.
    expect(perspectiveMatrix({ corners: [0, 0, NaN, 0, 1, 1, 0, 1] })).toBeNull();
    // Координата за пределами ±4.
    expect(perspectiveMatrix({ corners: [0, 0, 9, 0, 1, 1, 0, 1] })).toBeNull();
    // Не 4 точек и не 8 чисел.
    expect(perspectiveMatrix({ corners: [0, 0, 1, 0, 1, 1] })).toBeNull();
    // Выпуклый квад (трапеция) — валидная гомография.
    const trap = perspectiveMatrix({ corners: [0, 0, 0.5, 0, 1, 0.5, 0.5, 1] });
    expect(trap).not.toBeNull();
    for (const v of trap as number[]) expect(Number.isFinite(v)).toBe(true);
  });

  it('identity: {} и keystone 0 → байт-в-байт, вход не меняется', () => {
    const img = gradient(60, 40);
    const before = snapshot(img);
    expect(perspectivePhoto(img, {}).data).toEqual(img.data);
    expect(perspectivePhoto(img, { keystoneV: 0, keystoneH: 0 }).data).toEqual(img.data);
    expect(perspectivePhoto(img, { keystoneV: NaN, keystoneH: NaN }).data).toEqual(img.data);
    // ±Infinity упирается в границу диапазона: keystoneH = Infinity → как 1.
    expect(perspectivePhoto(img, { keystoneH: Infinity }).data).toEqual(
      perspectivePhoto(img, { keystoneH: 1 }).data
    );
    expect(img.data).toEqual(before);
  });

  it('keystoneV 0.35: центр на месте, верхняя строка тянется на сжатый верх исходника', () => {
    const img = gradient(100, 100);
    const out = perspectivePhoto(img, { keystoneV: 0.35 });
    expect([out.width, out.height]).toEqual([100, 100]);
    // Пиксель (50,50) выбирается ровно в точке, которую даёт гомография
    // (по вертикали перспектива нелинейна, поэтому это не ровно центр исходника).
    const m = perspectiveMatrix({ keystoneV: 0.35 }) as number[];
    const u = 50.5 / 100;
    const v = 50.5 / 100;
    const p2 = m[6] * u + m[7] * v + m[8];
    const mx = ((m[0] * u + m[1] * v + m[2]) / p2) * 100;
    const my = ((m[3] * u + m[4] * v + m[5]) / p2) * 100;
    const c = px(out, 50, 50);
    expect(Math.abs(c[0] - (255 * (mx - 0.5)) / 99)).toBeLessThanOrEqual(4);
    expect(Math.abs(c[1] - (255 * (my - 0.5)) / 99)).toBeLessThanOrEqual(4);
    expect(c[3]).toBe(255);
    // s_v = 0.35·0.35 = 0.1225 → верхняя строка покрывает исходник x ∈ [12.25, 87.75].
    const topL = px(out, 0, 0)[0];
    const topR = px(out, 99, 0)[0];
    expect(Math.abs(topL - (255 * 12.25) / 99)).toBeLessThanOrEqual(4);
    expect(Math.abs(topR - (255 * 87.75) / 99)).toBeLessThanOrEqual(4);
    // При максимальном keystoneV=1 верх сжат до x ∈ [35, 65].
    const out1 = perspectivePhoto(img, { keystoneV: 1 });
    expect(Math.abs(px(out1, 0, 0)[0] - (255 * 35) / 99)).toBeLessThanOrEqual(4);
    expect(Math.abs(px(out1, 99, 0)[0] - (255 * 65) / 99)).toBeLessThanOrEqual(4);
    for (const v of out.data) expect(Number.isFinite(v)).toBe(true);
  });

  it('композиция V×H отличается от чистого V и H; размеры как у входа', () => {
    const img = makeImg(90, 70, (x, y) => [
      Math.round((x / 89) * 180),
      Math.round((y / 69) * 200),
      (x * y) % 200,
      255
    ]);
    const v = perspectivePhoto(img, { keystoneV: 0.35 });
    const h = perspectivePhoto(img, { keystoneH: 0.35 });
    const vh = perspectivePhoto(img, { keystoneV: 0.35, keystoneH: 0.35 });
    expect([vh.width, vh.height]).toEqual([90, 70]);
    expect(vh.data).not.toEqual(v.data);
    expect(vh.data).not.toEqual(h.data);
    expect(v.data).not.toEqual(h.data);
  });

  it('autoCrop обрезает пустые края; невалидный квад → копия', () => {
    const img = gradient(100, 100);
    const corners = [
      { x: -0.5, y: -0.5 },
      { x: 1.5, y: -0.5 },
      { x: 1, y: 1 },
      { x: 0, y: 1 }
    ];
    const raw = perspectivePhoto(img, { corners });
    expect([raw.width, raw.height]).toEqual([100, 100]);
    // Верхняя строка отображения целиком вне исходника.
    expect(px(raw, 50, 0)[3]).toBe(0);
    const cropped = perspectivePhoto(img, { corners, autoCrop: true });
    expect(cropped.width).toBe(100);
    expect(cropped.height).toBeLessThan(100);
    expect(cropped.height).toBeGreaterThanOrEqual(16);
    // Верхняя строка обрезанного результата уже не пустая.
    let topOpaque = 0;
    for (let x = 0; x < cropped.width; x++) if (px(cropped, x, 0)[3] >= 8) topOpaque++;
    expect(topOpaque).toBeGreaterThan(0);
    // Невалидный квад → копия.
    const bad = perspectivePhoto(img, { corners: [0, 0, 1, 1, 1, 0, 0, 1], autoCrop: true });
    expect(bad.data).toEqual(img.data);
    expect([bad.width, bad.height]).toEqual([100, 100]);
    // keystoneV < 0 даёт прозрачные углы; autoCrop не выходит за рамки входа.
    const kneg = perspectivePhoto(img, { keystoneV: -0.5 });
    expect(px(kneg, 0, 0)[3]).toBe(0);
    const knegCrop = perspectivePhoto(img, { keystoneV: -0.5, autoCrop: true });
    expect(knegCrop.width).toBeLessThanOrEqual(100);
    expect(knegCrop.height).toBeLessThanOrEqual(100);
  });
});

// ---------- объектив / ликвация ----------

describe('lensCorrectPhoto', () => {
  it('нулевые параметры → байт-в-байт; k1 без пустых углов при keepFraming', () => {
    const img = gradient(80, 60);
    const before = snapshot(img);
    expect(lensCorrectPhoto(img, {}).data).toEqual(img.data);
    expect(lensCorrectPhoto(img, { k1: 0, k2: 0, vignetteFix: 0 }).data).toEqual(img.data);
    const barrel = lensCorrectPhoto(img, { k1: -0.2 });
    expect([barrel.width, barrel.height]).toEqual([80, 60]);
    for (let i = 3; i < barrel.data.length; i += 4) expect(barrel.data[i]).toBe(255);
    const noFrame = lensCorrectPhoto(img, { k1: 0.2, keepFraming: false });
    expect(px(noFrame, 0, 0)[3]).toBe(0);
    expect(img.data).toEqual(before);
  });

  it('vignetteFix высветляет углы и не трогает центр', () => {
    const gray = solid(100, 100, 128, 128, 128);
    const out = lensCorrectPhoto(gray, { vignetteFix: 0.5 });
    // rn ≈ 0.99 в углу: множитель ≈ 1.49 → ≈ 128·1.5 = 192.
    expect(px(out, 0, 0)[0]).toBeGreaterThanOrEqual(189);
    expect(px(out, 0, 0)[0]).toBeLessThanOrEqual(193);
    expect(px(out, 50, 50)[0]).toBe(128);
    expect(px(out, 0, 0)[3]).toBe(255);
    const dark = lensCorrectPhoto(gray, { vignetteFix: -0.5 });
    expect(px(dark, 0, 0)[0]).toBeLessThan(128);
  });

  it('экстремальные k1/k2 обрабатываются без исключений и детерминированы', () => {
    const img = gradient(64, 48);
    for (const opts of [
      { k1: -0.5, k2: -0.2 },
      { k1: 0.5, k2: 0.2 }
    ]) {
      const a = lensCorrectPhoto(img, opts);
      const b = lensCorrectPhoto(img, opts);
      expect([a.width, a.height]).toEqual([64, 48]);
      expect(a.data).toEqual(b.data);
      expect(a.data).not.toEqual(img.data);
    }
  });
});

describe('liquifyPhoto', () => {
  const srcImg = (): PixelImage =>
    makeImg(65, 65, (x, y) => [
      Math.round((x / 64) * 255),
      Math.round((y / 64) * 255),
      (x * 7 + y * 13) % 256,
      255
    ]);

  it('amount 0 → копия; twirl: центр и внешняя зона не меняются, внутри — да', () => {
    const img = srcImg();
    const before = snapshot(img);
    expect(liquifyPhoto(img, { amount: 0 }).data).toEqual(img.data);
    const out = liquifyPhoto(img, { mode: 'twirl', amount: 0.5, radius: 0.35 });
    expect([out.width, out.height]).toEqual([65, 65]);
    // Центр (32,32) — ровно в центре вихря.
    expect(px(out, 32, 32)).toEqual(px(img, 32, 32));
    // Угол (0,0): расстояние > R = 0.35·65 = 22.75.
    expect(px(out, 0, 0)).toEqual(px(img, 0, 0));
    // Точка внутри круга (40,32): dx = 8 < R, w > 0 → меняется.
    let changed = 0;
    for (let x = 36; x <= 46; x++) {
      if (px(out, x, 32).slice(0, 3).join() !== px(img, x, 32).slice(0, 3).join()) changed++;
    }
    expect(changed).toBeGreaterThan(0);
    expect(img.data).toEqual(before);
  });

  it('bulge и pucker различаются и отличаются от исходника', () => {
    const img = srcImg();
    const bulge = liquifyPhoto(img, { mode: 'bulge', amount: 0.5 });
    const pucker = liquifyPhoto(img, { mode: 'pucker', amount: 0.5 });
    expect(bulge.data).not.toEqual(img.data);
    expect(pucker.data).not.toEqual(img.data);
    expect(bulge.data).not.toEqual(pucker.data);
    expect([bulge.width, bulge.height]).toEqual([65, 65]);
  });

  it('центр вне кадра и слишком малый радиус → копия', () => {
    const img = solid(64, 64, 50, 80, 110);
    expect(liquifyPhoto(img, { x: -5 }).data).toEqual(img.data);
    const small = solid(16, 16, 50, 80, 110);
    // radius 0.001 → clamp 0.05 → R = 0.8 < 1 → копия.
    expect(liquifyPhoto(small, { radius: 0.001 }).data).toEqual(small.data);
    // Неизвестный режим → twirl.
    const a = liquifyPhoto(srcImg(), { mode: 'unknown' as unknown as 'twirl', amount: 0.5 });
    const b = liquifyPhoto(srcImg(), { mode: 'twirl', amount: 0.5 });
    expect(a.data).toEqual(b.data);
  });
});

// ---------- инварианты и перфоманс ----------

describe('детерминизм и перфоманс', () => {
  it('повторные вызовы дают побайтно одинаковый результат', () => {
    const img = gradient(64, 48);
    const pairs: Array<[PixelImage, PixelImage]> = [
      [rotatePhoto(img, { angle: 17 }), rotatePhoto(img, { angle: 17 })],
      [perspectivePhoto(img, { keystoneV: 0.3 }), perspectivePhoto(img, { keystoneV: 0.3 })],
      [lensCorrectPhoto(img, { k1: -0.15 }), lensCorrectPhoto(img, { k1: -0.15 })],
      [liquifyPhoto(img, { amount: 0.4 }), liquifyPhoto(img, { amount: 0.4 })]
    ];
    for (const [a, b] of pairs) {
      expect(a.data).toEqual(b.data);
    }
    expect(detectHorizon(img)).toEqual(detectHorizon(img));
  });

  it('1000×1000: геометрия укладывается в 800 мс на операцию и 4 с на блок', () => {
    const img = makeImg(1000, 1000, (x, y) => {
      const v = Math.round((x / 999) * 255);
      const n = Math.floor(hash01(x, y, 3) * 40);
      return [v, Math.round((y / 999) * 255), (v + n) % 256, 255];
    });
    const times: Record<string, number> = {};
    const time = (name: string, fn: () => unknown) => {
      const t0 = performance.now();
      fn();
      times[name] = Math.round(performance.now() - t0);
    };
    time('rotate expand 15', () => rotatePhoto(img, { angle: 15, mode: 'expand' }));
    time('rotate trim 30', () => rotatePhoto(img, { angle: 30, mode: 'trim' }));
    time('perspective 0.3', () => perspectivePhoto(img, { keystoneV: 0.3 }));
    time('lensCorrect -0.2', () => lensCorrectPhoto(img, { k1: -0.2 }));
    time('liquify twirl 0.6', () => liquifyPhoto(img, { amount: 0.6 }));
    time('detectHorizon', () => detectHorizon(img));
    const total = Object.values(times).reduce((s, v) => s + v, 0);
    console.log('photoGeometry perf (ms):', JSON.stringify(times), 'total', total);
    for (const [name, ms] of Object.entries(times)) {
      expect(ms, name).toBeLessThan(800);
    }
    expect(total).toBeLessThan(4000);
  }, 60000);
});
