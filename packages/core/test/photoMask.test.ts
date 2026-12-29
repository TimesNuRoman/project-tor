import { describe, expect, it } from 'vitest';
import {
  STYLE_PRESETS,
  applyMasked,
  applyStyle,
  blackWhitePhoto,
  buildMask,
  gradePhoto,
  maskToLayer,
  type MaskKind
} from '../src/photoFx';
import type { PixelImage } from '../src/photo';

function grayRamp(w = 10): PixelImage {
  const data = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((x / (w - 1)) * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: w };
}

describe('маски ограничивают правку', () => {
  it('правка по маске не трогает то, что вне маски', () => {
    const img = grayRamp();
    const mask = buildMask(img, {
      kind: 'shape',
      shape: 'rect',
      rect: { x: 0, y: 0, w: 5, h: 10 },
      keep: true
    });
    const out = applyMasked(img, mask, (src) => blackWhitePhoto(src, {}));
    // Внутри маски (слева) — серым, справа — как было.
    expect(out.data[0]).toBe(out.data[1]);
    const right = (5 * img.width + 9) * 4;
    expect(out.data[right]).toBe(img.data[right]);
  });

  it('маска по свету: тёмное убирается, светлое остаётся', () => {
    const img = grayRamp();
    const mask = buildMask(img, { kind: 'luminance', threshold: 0.6, feather: 0.05, keep: false });
    // keep=false — маска выбирает тёмное, значит правка идёт по тёмному.
    const out = applyMasked(img, mask, (src) => gradePhoto(src, { exposure: 0.8 }));
    const right = (5 * img.width + 9) * 4;
    // Светлый край не тронут.
    expect(out.data[right]).toBe(img.data[right]);
  });

  it('маску можно сохранить отдельным прозрачным слоем', () => {
    const img = grayRamp();
    const mask = buildMask(img, { kind: 'shape', shape: 'ellipse', rect: { x: 0, y: 0, w: 10, h: 10 } });
    const layer = maskToLayer(img, mask);
    expect(layer.data[(5 * 10 + 5) * 4 + 3]).toBeGreaterThan(200);
    expect(layer.data[3]).toBeLessThan(60);
  });

  it('каждый пресет стиля что-то меняет', () => {
    const img = grayRamp();
    for (const p of STYLE_PRESETS) {
      const out = applyStyle(img, p);
      let diff = 0;
      for (let i = 0; i < img.data.length; i += 4) if (out.data[i] !== img.data[i]) diff++;
      expect(diff).toBeGreaterThan(0);
    }
  });

  it('стиль «Нуар» обесцвечивает', () => {
    const img = grayRamp();
    const noir = STYLE_PRESETS.find((p) => p.id === 'noir')!;
    const out = applyStyle(img, noir);
    expect(out.data[0]).toBe(out.data[1]);
  });
});

/** Картинка w×h с серой шкалой слева направо. */
function grayRampWide(w: number, h: number): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((x / (w - 1)) * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

describe('маски: длина, границы и устойчивость', () => {
  it('длина маски всегда width*height для всех видов', () => {
    // Нечётный и не квадратный размер — проверка индексации.
    const img = grayRampWide(7, 5);
    const kinds: MaskKind[] = ['shape', 'gradient', 'luminance', 'color'];
    for (const kind of kinds) {
      const mask = buildMask(img, { kind });
      expect(mask.length).toBe(img.width * img.height);
      for (const v of mask) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('пустая картинка даёт пустую маску, 1×1 — одну точку', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    expect(buildMask(empty, { kind: 'shape' }).length).toBe(0);
    expect(buildMask(empty, { kind: 'gradient' }).length).toBe(0);
    expect(buildMask(empty, { kind: 'luminance' }).length).toBe(0);
    expect(buildMask(empty, { kind: 'color' }).length).toBe(0);

    const one: PixelImage = { data: new Uint8ClampedArray([200, 200, 200, 255]), width: 1, height: 1 };
    for (const kind of ['shape', 'gradient', 'luminance', 'color'] as MaskKind[]) {
      const mask = buildMask(one, { kind, color: '#c8c8c8' });
      expect(mask.length).toBe(1);
      expect(Number.isFinite(mask[0])).toBe(true);
    }
    expect(buildMask(one, { kind: 'color', color: '#c8c8c8', tolerance: 0 })[0]).toBe(1);
  });

  it('NaN в опциях маски равен значениям по умолчанию', () => {
    const img = grayRamp();
    const nan = NaN;
    const shapeBad = buildMask(img, {
      kind: 'shape',
      shape: 'ellipse',
      rect: { x: nan, y: nan, w: nan, h: nan },
      feather: nan,
      radius: nan
    });
    const shapeOk = buildMask(img, { kind: 'shape', shape: 'ellipse', rect: { x: 0, y: 0, w: 10, h: 10 } });
    expect(Array.from(shapeBad)).toEqual(Array.from(shapeOk));

    const gradBad = buildMask(img, { kind: 'gradient', angle: nan, from: nan, to: nan, feather: nan });
    const gradOk = buildMask(img, { kind: 'gradient', angle: 0, from: 0, to: 1 });
    expect(Array.from(gradBad)).toEqual(Array.from(gradOk));

    const lumBad = buildMask(img, { kind: 'luminance', threshold: nan, feather: nan });
    const lumOk = buildMask(img, { kind: 'luminance' });
    expect(Array.from(lumBad)).toEqual(Array.from(lumOk));

    const colorBad = buildMask(img, { kind: 'color', color: '#zzzzzz', tolerance: nan });
    for (const v of colorBad) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('rect за границами кадра обрезается, а отрицательные w/h разворачиваются', () => {
    const img = grayRamp();
    const outside = buildMask(img, { kind: 'shape', shape: 'rect', rect: { x: 100, y: 100, w: 50, h: 50 } });
    expect(Array.from(outside).every((v) => v === 0)).toBe(true);

    const cover = buildMask(img, { kind: 'shape', shape: 'rect', rect: { x: -100, y: -100, w: 1000, h: 1000 } });
    expect(Array.from(cover).every((v) => v === 1)).toBe(true);

    const reversed = buildMask(img, { kind: 'shape', shape: 'rect', rect: { x: 10, y: 0, w: -5, h: 10 } });
    const normal = buildMask(img, { kind: 'shape', shape: 'rect', rect: { x: 5, y: 0, w: 5, h: 10 } });
    expect(Array.from(reversed)).toEqual(Array.from(normal));
  });

  it('неизвестный вид маски даёт пустую маску, а не маску по цвету', () => {
    const img = grayRamp();
    const mask = buildMask(img, { kind: 'nope' as MaskKind, color: '#ffffff', tolerance: 255 });
    expect(mask.length).toBe(img.width * img.height);
    expect(Array.from(mask).every((v) => v === 0)).toBe(true);
  });

  it('градиент с from >= to не даёт NaN', () => {
    const img = grayRamp();
    const mask = buildMask(img, { kind: 'gradient', angle: 90, from: 1, to: 0 });
    for (const v of mask) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('applyMasked: пустая, длинная, короткая и NaN-маска не ломают картинку', () => {
    const img = grayRamp(5);
    const snapshot = Array.from(img.data);
    const edit = (src: PixelImage) => blackWhitePhoto(src, {});

    const empty = applyMasked(img, new Float32Array(0), edit);
    expect(Array.from(empty.data)).toEqual(snapshot);

    const nanMask = applyMasked(img, new Float32Array(25).fill(NaN), edit);
    expect(Array.from(nanMask.data)).toEqual(snapshot);

    const tooLong: Float32Array = new Float32Array(60).fill(1);
    const longOut = applyMasked(img, tooLong, edit);
    expect(Array.from(longOut.data)).toEqual(Array.from(blackWhitePhoto(img, {}).data));

    const shortMask: Float32Array = new Float32Array(6).fill(1);
    const shortOut = applyMasked(img, shortMask, edit);
    const edited = blackWhitePhoto(img, {});
    for (let p = 0; p < 25; p++) {
      const i = p * 4;
      const expected = p < 6 ? edited.data[i] : img.data[i];
      expect(shortOut.data[i]).toBe(expected);
    }
  });

  it('applyMasked не меняет альфа-канал даже внутри маски', () => {
    const img = grayRamp(4);
    img.data[3] = 0;
    img.data[7] = 0;
    const mask: Float32Array = new Float32Array(16).fill(1);
    const out = applyMasked(img, mask, (src) => gradePhoto(src, { exposure: 0.8 }));
    expect(out.data[3]).toBe(0);
    expect(out.data[7]).toBe(0);
  });

  it('maskToLayer: белое поле на всей картинке, даже если маска короче', () => {
    const img = grayRamp(5);
    const mask: Float32Array = new Float32Array(4).fill(1);
    const layer = maskToLayer(img, mask);
    expect(layer.data.length).toBe(25 * 4);
    expect(layer.data[3]).toBe(255);
    const last = 24 * 4;
    expect(layer.data[last]).toBe(255);
    expect(layer.data[last + 1]).toBe(255);
    expect(layer.data[last + 2]).toBe(255);
    expect(layer.data[last + 3]).toBe(0);
  });

  it('maskToLayer: лишняя длина маски и NaN не ломают слой', () => {
    const img = grayRamp(5);
    const long: Float32Array = new Float32Array(60).fill(1);
    const layer = maskToLayer(img, long);
    expect(layer.data.length).toBe(25 * 4);
    for (let p = 0; p < 25; p++) {
      expect(layer.data[p * 4 + 3]).toBe(255);
    }
    const nanLayer = maskToLayer(img, new Float32Array(25).fill(NaN));
    for (let p = 0; p < 25; p++) {
      expect(nanLayer.data[p * 4 + 3]).toBe(0);
      expect(nanLayer.data[p * 4]).toBe(255);
    }
  });
});
