import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import {
  TONE_PRESETS,
  applyTonePreset,
  autoTone,
  blurLumaFast,
  boxBlurFloat,
  buildCurveLut,
  evalCurve,
  tonePhoto,
  type ToneOptions
} from '../src/photoTone';

// ---------- хелперы ----------

function img(
  w: number,
  h: number,
  fn: (x: number, y: number) => [number, number, number] | [number, number, number, number]
): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const c = fn(x, y);
      data[p] = c[0];
      data[p + 1] = c[1];
      data[p + 2] = c[2];
      data[p + 3] = c.length > 3 ? (c[3] ?? 255) : 255;
    }
  }
  return { data, width: w, height: h };
}

function solid(w: number, h: number, r: number, g = r, b = r, a = 255): PixelImage {
  return img(w, h, () => [r, g, b, a]);
}

function at(im: PixelImage, x = 0, y = 0): [number, number, number, number] {
  const p = (y * im.width + x) * 4;
  return [im.data[p], im.data[p + 1], im.data[p + 2], im.data[p + 3]];
}

function snap(im: PixelImage): Uint8ClampedArray {
  return new Uint8ClampedArray(im.data);
}

function same(a: PixelImage, b: PixelImage): boolean {
  if (a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

function lumaVals(im: PixelImage): number[] {
  const out: number[] = [];
  for (let p = 0; p < im.data.length; p += 4) {
    out.push(0.2126 * im.data[p] + 0.7152 * im.data[p + 1] + 0.0722 * im.data[p + 2]);
  }
  return out;
}

function variance(vals: number[]): number {
  let m = 0;
  for (const v of vals) m += v;
  m /= vals.length;
  let s = 0;
  for (const v of vals) s += (v - m) * (v - m);
  return s / vals.length;
}

function stats(im: PixelImage): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let p = 0; p < im.data.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      const v = im.data[p + c];
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { min, max };
}

// ---------- кривые и LUT ----------

describe('кривые и LUT', () => {
  it('единичная кривая даёт точное тождество', () => {
    for (let k = 0; k < 256; k++) expect(evalCurve([{ x: 0, y: 0 }, { x: 255, y: 255 }], k)).toBe(k);
  });

  it('buildCurveLut без точек и с одной точкой — таблица идентичности', () => {
    for (const lut of [buildCurveLut(undefined), buildCurveLut([]), buildCurveLut([{ x: 10, y: 10 }])]) {
      for (let i = 0; i < 256; i++) expect(lut[i]).toBe(i);
    }
  });

  it('монотонная интерполяция без выбросов и проходит через узлы', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 64, y: 80 },
      { x: 128, y: 120 },
      { x: 192, y: 210 },
      { x: 255, y: 255 }
    ];
    const lut = buildCurveLut(pts);
    for (let i = 0; i < 255; i++) expect(lut[i + 1]).toBeGreaterThanOrEqual(lut[i]);
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(255);
    expect(Math.abs(lut[64] - 80)).toBeLessThanOrEqual(2);
    expect(Math.abs(lut[128] - 120)).toBeLessThanOrEqual(2);
    for (let i = 64; i <= 128; i++) {
      expect(lut[i]).toBeGreaterThanOrEqual(80);
      expect(lut[i]).toBeLessThanOrEqual(120);
    }
  });

  it('неупорядоченные точки и дубли x дают тот же LUT', () => {
    const sorted = buildCurveLut([
      { x: 0, y: 0 },
      { x: 128, y: 200 },
      { x: 255, y: 255 }
    ]);
    const shuffled = buildCurveLut([
      { x: 255, y: 255 },
      { x: 0, y: 0 },
      { x: 128, y: 200 }
    ]);
    expect(Array.from(shuffled)).toEqual(Array.from(sorted));
    // дубль x: побеждает последняя по порядку (y = 200)
    const dup = buildCurveLut([
      { x: 0, y: 0 },
      { x: 128, y: 10 },
      { x: 128, y: 200 },
      { x: 255, y: 255 }
    ]);
    expect(Array.from(dup)).toEqual(Array.from(sorted));
  });

  it('мусорные точки отбрасываются, ±Infinity зажимаются в границы', () => {
    const clean = buildCurveLut([
      { x: 0, y: 0 },
      { x: 255, y: 255 }
    ]);
    const garbage = buildCurveLut([
      { x: NaN, y: 50 },
      { x: 100, y: NaN },
      null as unknown as { x: number; y: number },
      'x' as unknown as { x: number; y: number },
      { x: Infinity, y: 255 },
      { x: -Infinity, y: 0 }
    ]);
    expect(Array.from(garbage)).toEqual(Array.from(clean));
    const allBad = buildCurveLut([{ x: NaN, y: NaN }, {} as { x: number; y: number }]);
    for (let i = 0; i < 256; i++) expect(allBad[i]).toBe(i);
  });

  it('tonePhoto с кривой проводит серый 128 через узел кривой', () => {
    const src = solid(4, 4, 128);
    const out = tonePhoto(src, {
      curves: { rgb: [{ x: 0, y: 0 }, { x: 128, y: 50 }, { x: 255, y: 255 }] }
    });
    expect(at(out)[0]).toBeGreaterThanOrEqual(49);
    expect(at(out)[0]).toBeLessThanOrEqual(51);
    expect(at(out)[1]).toBe(at(out)[0]);
  });

  it('кривая по яркости меняет серый 128 примерно на 50', () => {
    const src = solid(4, 4, 128);
    const out = tonePhoto(src, { curves: { luma: [{ x: 0, y: 0 }, { x: 128, y: 50 }, { x: 255, y: 255 }] } });
    expect(Math.abs(at(out)[0] - 50)).toBeLessThanOrEqual(2);
  });
});

// ---------- экспозиция, уровни, контраст ----------

describe('экспозиция, уровни, контраст', () => {
  it('экспозиция +1 стоп на 110 даёт ~151', () => {
    const out = tonePhoto(solid(2, 2, 110), { exposure: 1 });
    expect(Math.abs(at(out)[0] - 151)).toBeLessThanOrEqual(2);
  });

  it('экспозиция −1 стоп на 200 затемняет примерно вдвое по свету', () => {
    const out = tonePhoto(solid(2, 2, 200), { exposure: -1 });
    expect(at(out)[0]).toBeGreaterThanOrEqual(143);
    expect(at(out)[0]).toBeLessThanOrEqual(149);
  });

  it('экспозиция зажимается в ±2 стопа', () => {
    const src = solid(2, 2, 60, 60, 60);
    expect(same(tonePhoto(src, { exposure: 2 }), tonePhoto(src, { exposure: 8 }))).toBe(true);
    expect(same(tonePhoto(src, { exposure: -2 }), tonePhoto(src, { exposure: -8 }))).toBe(true);
    expect(same(tonePhoto(src, { exposure: 2 }), tonePhoto(src, { exposure: Infinity }))).toBe(true);
  });

  it('уровни: точки и гамма', () => {
    const src = solid(2, 2, 128);
    expect(at(tonePhoto(src, { levels: { inBlack: 32, inWhite: 224 } }))[0]).toBe(128);
    const gm = at(tonePhoto(src, { levels: { inBlack: 32, inWhite: 224, gamma: 2 } }))[0];
    expect(Math.abs(gm - 180)).toBeLessThanOrEqual(1);
    const ol = at(tonePhoto(src, { levels: { outBlack: 10, outWhite: 245 } }))[0];
    expect(Math.abs(ol - 128)).toBeLessThanOrEqual(1);
  });

  it('уровни с inWhite <= inBlack пропускаются', () => {
    const src = solid(4, 4, 90, 120, 150);
    expect(same(tonePhoto(src, { levels: { inBlack: 200, inWhite: 100 } }), src)).toBe(true);
    expect(same(tonePhoto(src, { levels: { inBlack: 100, inWhite: 100 } }), src)).toBe(true);
  });

  it('контраст: S-кривая, нули и полюса не трогает', () => {
    const src = solid(2, 2, 64);
    expect(at(tonePhoto(src, { contrast: 0.5 }))[0]).toBeLessThan(64);
    expect(at(tonePhoto(solid(2, 2, 191), { contrast: 0.5 }))[0]).toBeGreaterThan(191);
    expect(at(tonePhoto(solid(2, 2, 64), { contrast: -0.5 }))[0]).toBeGreaterThan(64);
    expect(at(tonePhoto(solid(2, 2, 0), { contrast: 0.5 }))[0]).toBe(0);
    expect(at(tonePhoto(solid(2, 2, 255), { contrast: 0.5 }))[0]).toBe(255);
    const src0 = solid(4, 4, 77);
    expect(same(tonePhoto(src0, { contrast: 0 }), src0)).toBe(true);
  });

  it('LUT контраста монотонна', () => {
    const ramp = img(256, 1, (x) => [x, x, x]);
    const out = tonePhoto(ramp, { contrast: 0.8 });
    for (let x = 1; x < 256; x++) {
      expect(out.data[x * 4]).toBeGreaterThanOrEqual(out.data[(x - 1) * 4]);
    }
  });
});

// ---------- тени и света ----------

describe('тени и света', () => {
  const block = () => img(64, 64, (x) => (x < 32 ? [20, 20, 20] : [240, 240, 240]));

  it('подъём теней поднимает тёмное и не трогает светлое', () => {
    const src = block();
    const out = tonePhoto(src, { shadows: 0.5 });
    expect(Math.abs(at(out, 10, 32)[0] - 81)).toBeLessThanOrEqual(3);
    // правая половина дальше 2·rSH от границы не изменилась
    for (let x = 40; x < 64; x++) expect(at(out, x, 5)).toEqual(at(src, x, 5));
    expect(same(out, src)).toBe(false);
  });

  it('спад светов приглушает светлое и не трогает тёмное', () => {
    const src = block();
    const out = tonePhoto(src, { highlights: -0.5 });
    expect(Math.abs(at(out, 50, 32)[0] - 186)).toBeLessThanOrEqual(4);
    for (let x = 0; x < 24; x++) expect(at(out, x, 5)).toEqual(at(src, x, 5));
  });

  it('на стыке нет выброса ярче разницы краёв', () => {
    const src = block();
    const out = tonePhoto(src, { shadows: 0.5, highlights: -0.5 });
    const st = stats(out);
    expect(st.min).toBeGreaterThanOrEqual(19);
    expect(st.max).toBeLessThanOrEqual(240 + 0.25 * (240 - 20));
    let maxJump = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 1; x < 64; x++) {
        const d = Math.abs(at(out, x, y)[0] - at(out, x - 1, y)[0]);
        if (d > maxJump) maxJump = d;
      }
    }
    expect(maxJump).toBeLessThanOrEqual(1.25 * (240 - 20));
  });

  it('прозрачный пиксель остаётся точной копией, полупрозрачный получает сдвиг без смены альфы', () => {
    const data = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < 256; i++) {
      data[i * 4] = 20;
      data[i * 4 + 1] = 20;
      data[i * 4 + 2] = 20;
      data[i * 4 + 3] = 255;
    }
    const p0 = (3 * 8 + 2) * 4;
    data[p0 + 3] = 0;
    const p1 = (3 * 8 + 4) * 4;
    data[p1 + 3] = 128;
    const src: PixelImage = { data, width: 8, height: 8 };
    const out = tonePhoto(src, { shadows: 0.8 });
    expect(Array.from(out.data.slice(p0, p0 + 4))).toEqual([20, 20, 20, 0]);
    expect(out.data[p1 + 3]).toBe(128);
    expect(out.data[p1]).toBeGreaterThan(20);
  });
});

// ---------- clarity, HDR, dehaze ----------

describe('clarity, HDR, dehaze', () => {
  it('clarity на константе — байт-в-байт вход', () => {
    const src = solid(32, 32, 100);
    expect(same(tonePhoto(src, { clarity: 0.8 }), src)).toBe(true);
  });

  it('clarity на шахматке повышает дисперсию яркости', () => {
    const checker = img(64, 64, (x, y) => ((x + y) % 2 === 0 ? [40, 40, 40] : [200, 200, 200]));
    const v0 = variance(lumaVals(checker));
    const out = tonePhoto(checker, { clarity: 0.6 });
    const v1 = variance(lumaVals(out));
    expect(v1).toBeGreaterThanOrEqual(v0 * 1.2);
  });

  it('hdr сжимает базу к середине', () => {
    const src = solid(64, 64, 51);
    const out = tonePhoto(src, { hdr: { strength: 1, detail: 0 } });
    expect(Math.abs(at(out, 30, 30)[0] - 97)).toBeLessThanOrEqual(2);
  });

  it('hdr с нулями и detail на константе — вход', () => {
    const src = solid(64, 64, 77);
    expect(same(tonePhoto(src, { hdr: { strength: 0, detail: 0 } }), src)).toBe(true);
    expect(same(tonePhoto(src, { hdr: { strength: 0, detail: 0.6 } }), src)).toBe(true);
  });

  it('hdr detail усиливает локальную фактуру на шумной картинке', () => {
    const noisy = img(64, 64, (x, y) => {
      const v = (x + y) % 2 === 0 ? 100 : 156;
      return [v, v, v];
    });
    const v0 = variance(lumaVals(noisy));
    const out = tonePhoto(noisy, { hdr: { strength: 0, detail: 0.8 } });
    const v1 = variance(lumaVals(out));
    expect(v1).toBeGreaterThan(v0 * 1.1);
  });

  it('dehaze снимает синтетическую дымку', () => {
    const A = [200, 210, 220];
    const haze = img(64, 64, (x) => {
      const j = x < 32 ? 0.2 : 0.8;
      return [0, 1, 2].map((c) => (0.6 * j + 0.4 * (A[c] / 255)) * 255) as [number, number, number];
    });
    const out = tonePhoto(haze, { dehaze: 1 });
    const dBefore = Math.abs(at(haze, 50, 30)[0] - at(haze, 10, 30)[0]);
    const dAfter = Math.abs(at(out, 50, 30)[0] - at(out, 10, 30)[0]);
    expect(dAfter).toBeGreaterThanOrEqual(dBefore * 1.3);
    const minMean = (im: PixelImage) => {
      let s = 0;
      for (let p = 0; p < im.data.length; p += 4) s += Math.min(im.data[p], im.data[p + 1], im.data[p + 2]);
      return s / (im.data.length / 4);
    };
    expect(minMean(out)).toBeLessThan(minMean(haze));
  });

  it('dehaze на ровном сером ничего не меняет', () => {
    const src = solid(64, 64, 128);
    expect(same(tonePhoto(src, { dehaze: 1 }), src)).toBe(true);
  });

  it('dehaze < 0 добавляет дымку и сближает блоки', () => {
    const contrast = img(64, 64, (x) => (x < 32 ? [40, 40, 40] : [200, 200, 200]));
    const out = tonePhoto(contrast, { dehaze: -1 });
    const dB = Math.abs(at(contrast, 50, 30)[0] - at(contrast, 10, 30)[0]);
    const dA = Math.abs(at(out, 50, 30)[0] - at(out, 10, 30)[0]);
    expect(dA).toBeLessThan(dB);
    expect(at(out, 10, 30)[0]).toBeGreaterThan(40);
  });

  it('dehaze > 0 на картинке без дымки (A < 0.05) пропускается', () => {
    const dark = solid(64, 64, 8, 10, 12);
    expect(same(tonePhoto(dark, { dehaze: 1 }), dark)).toBe(true);
  });
});

// ---------- autoTone ----------

describe('autoTone', () => {
  it('градиент 90..160: точки уровней и нейтральная гамма', () => {
    const g = img(64, 64, (x, y) => {
      const v = 90 + ((x * 7 + y * 13) % 71);
      return [v, v, v];
    });
    const r = autoTone(g);
    expect(r.inBlack).toBeGreaterThanOrEqual(88);
    expect(r.inBlack).toBeLessThanOrEqual(94);
    expect(r.inWhite).toBeGreaterThanOrEqual(156);
    expect(r.inWhite).toBeLessThanOrEqual(162);
    expect(Math.abs(r.gamma - 1)).toBeLessThan(0.2);
    expect(r.exposure).toBe(0);
    for (const v of Object.values(r)) expect(Number.isFinite(v)).toBe(true);
  });

  it('тёмный кадр получает подсказку по теням, пересвеченный — по светам', () => {
    const dark = img(64, 64, (x, y) => {
      const v = 20 + ((x * 3 + y * 5) % 31);
      return [v, v, v];
    });
    expect(autoTone(dark).shadows).toBeGreaterThan(0);
    const bright = img(64, 64, (x, y) => {
      const v = 200 + ((x * 3 + y * 5) % 56);
      return [v, v, v];
    });
    expect(autoTone(bright).highlights).toBeLessThan(0);
  });

  it('однотонный кадр — нули/дефолты, буфер не меняется', () => {
    const flat = solid(16, 16, 128);
    const snapBefore = snap(flat);
    const r = autoTone(flat);
    expect(r).toEqual({ inBlack: 0, inWhite: 255, gamma: 1, shadows: 0, highlights: 0, contrast: 0, exposure: 0 });
    expect(Array.from(flat.data)).toEqual(Array.from(snapBefore));
    expect(autoTone(solid(16, 16, 128, 128, 128, 0))).toEqual(r);
  });

  it('детерминирован и не мутирует вход', () => {
    const g = img(32, 32, (x, y) => [x * 7, y * 7, 100]);
    const before = snap(g);
    expect(autoTone(g)).toEqual(autoTone(g));
    expect(Array.from(g.data)).toEqual(Array.from(before));
  });
});

// ---------- общий слой размытия ----------

describe('boxBlurFloat и blurLumaFast', () => {
  it('константа остаётся константой, сумма импульса сохраняется', () => {
    const flat = new Float32Array(100).fill(0.5);
    const b = boxBlurFloat(flat, 10, 10, 3, 2);
    for (const v of b) expect(Math.abs(v - 0.5)).toBeLessThan(1e-4);
    const imp = new Float32Array(81);
    imp[4 * 9 + 4] = 1;
    const bi = boxBlurFloat(imp, 9, 9, 1, 1);
    let sum = 0;
    for (const v of bi) sum += v;
    expect(sum).toBeGreaterThan(0.99);
    expect(sum).toBeLessThan(1.01);
  });

  it('нулевые размеры дают пустой массив, радиус ≥ 1', () => {
    expect(boxBlurFloat(new Float32Array(0), 0, 0, 3).length).toBe(0);
    expect(boxBlurFloat(new Float32Array(4), 2, 2, 0, 2).length).toBe(4);
  });

  it('weights убирает тёмную кайму от скрытых прозрачных пикселей', () => {
    const src = new Float32Array([1, 1, 1, 0]);
    const weights = new Float32Array([1, 1, 1, 0]);
    const plain = boxBlurFloat(src, 4, 1, 1, 1);
    const weighted = boxBlurFloat(src, 4, 1, 1, 1, weights);
    expect(plain[2]).toBeLessThan(0.8);
    for (let i = 0; i < 3; i++) expect(Math.abs(weighted[i] - 1)).toBeLessThan(1e-5);
  });

  it('blurLumaFast: малый и большой радиус на константе', () => {
    const flat = new Float32Array(64 * 64).fill(0.4);
    for (const r of [2, 40]) {
      const b = blurLumaFast(flat, 64, 64, r);
      expect(b.length).toBe(64 * 64);
      for (let i = 0; i < b.length; i += 97) expect(Math.abs(b[i] - 0.4)).toBeLessThan(1e-3);
    }
    const empty = blurLumaFast(new Float32Array(0), 0, 0, 5);
    expect(empty.length).toBe(0);
  });
});

// ---------- пресеты и инварианты ----------

describe('пресеты и инварианты tonePhoto', () => {
  const sample = () => img(32, 32, (x, y) => [x * 8, y * 8, (x + y) * 4]);

  it('TONE_PRESETS: пять пресетов с подписями и подсказками', () => {
    expect(TONE_PRESETS.map((p) => p.id)).toEqual(['auto', 'hdr', 'portrait', 'film', 'soft']);
    for (const p of TONE_PRESETS) {
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.hint.length).toBeGreaterThan(8);
    }
    const hdr = TONE_PRESETS.find((p) => p.id === 'hdr')!;
    expect(hdr.values.shadows).toBe(0.45);
    expect(hdr.values.hdr).toEqual({ strength: 0.6, detail: 0.35 });
  });

  it('identity: пустые опции и все нулевые шаги — побайтовая копия', () => {
    const src = sample();
    const neutral: ToneOptions = {
      preset: 'none',
      exposure: 0,
      contrast: 0,
      shadows: 0,
      highlights: 0,
      clarity: 0,
      dehaze: 0,
      hdr: { strength: 0, detail: 0 },
      curves: { rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }] },
      levels: {}
    };
    for (const opts of [{}, { preset: 'none' as const }, neutral]) {
      const out = tonePhoto(src, opts);
      expect(same(out, src)).toBe(true);
      expect(out.data).not.toBe(src.data);
    }
  });

  it('пресеты применяются, неизвестный — не ломает', () => {
    const src = sample();
    for (const p of TONE_PRESETS) {
      const out = applyTonePreset(src, p.id);
      expect(out.data).not.toBe(src.data);
      expect(same(out, tonePhoto(src, { preset: p.id }))).toBe(true);
    }
    expect(same(applyTonePreset(src, 'auto'), tonePhoto(src, { preset: 'auto' }))).toBe(true);
    const hdr = applyTonePreset(src, 'hdr');
    expect(same(hdr, src)).toBe(false);
    expect(same(applyTonePreset(src, 'nope' as never), src)).toBe(true);
    expect(same(tonePhoto(src, { preset: 'nope' as never }), src)).toBe(true);
  });

  it('автотон на плоском кадре — без изменений', () => {
    const flat = solid(8, 8, 128);
    expect(same(applyTonePreset(flat, 'auto'), flat)).toBe(true);
  });

  it('явные поля перекрывают пресет поверх базы', () => {
    const src = sample();
    const base = tonePhoto(src, { preset: 'soft' });
    const tuned = tonePhoto(src, { preset: 'soft', clarity: 0.6 });
    expect(same(tuned, base)).toBe(false);
  });

  it('NaN и нечисловые строки берут дефолт, ±Infinity — границу', () => {
    const src = sample();
    const nanOpts = {
      exposure: NaN,
      contrast: NaN,
      shadows: NaN,
      highlights: NaN,
      clarity: NaN,
      dehaze: NaN,
      hdr: { strength: NaN, detail: NaN, radius: NaN },
      levels: { inBlack: NaN, inWhite: NaN, gamma: NaN }
    };
    expect(same(tonePhoto(src, nanOpts), src)).toBe(true);
    const junk = {
      exposure: 'abc' as unknown as number,
      clarity: '^_^' as unknown as number
    };
    expect(same(tonePhoto(src, junk), src)).toBe(true);
    expect(same(tonePhoto(src, { shadows: Infinity }), tonePhoto(src, { shadows: 1 }))).toBe(true);
    expect(same(tonePhoto(src, { highlights: -Infinity }), tonePhoto(src, { highlights: -1 }))).toBe(true);
    expect(same(tonePhoto(src, { clarity: Infinity }), tonePhoto(src, { clarity: 1 }))).toBe(true);
  });

  it('вход не мутируется, результат детерминирован', () => {
    const src = sample();
    const before = snap(src);
    const opts: ToneOptions = {
      exposure: 0.4,
      contrast: 0.2,
      shadows: 0.3,
      highlights: -0.2,
      clarity: 0.3,
      dehaze: 0.2,
      curves: { rgb: [{ x: 0, y: 8 }, { x: 255, y: 248 }] }
    };
    const a = tonePhoto(src, opts);
    const b = tonePhoto(src, opts);
    expect(same(a, b)).toBe(true);
    expect(Array.from(src.data)).toEqual(Array.from(before));
    for (const p of TONE_PRESETS) {
      applyTonePreset(src, p.id);
      autoTone(src);
    }
    expect(Array.from(src.data)).toEqual(Array.from(before));
  });

  it('битые размеры и буферы не роняют функцию', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    expect(tonePhoto(empty, { exposure: 1 }).data.length).toBe(0);
    const one = solid(1, 1, 90);
    expect(same(tonePhoto(one, { exposure: 1 }), tonePhoto(one, { exposure: 1 }))).toBe(true);
    const short: PixelImage = { data: new Uint8ClampedArray(20), width: 4, height: 4 };
    const out = tonePhoto(short, { exposure: 1, shadows: 0.5, clarity: 0.5, dehaze: 0.5 });
    expect(out.data.length).toBe(20);
    expect(out.width).toBe(4);
    expect(out.height).toBe(4);
  });
});

// ---------- производительность ----------

describe('производительность tonePhoto', () => {
  it(
    'полный набор на 1000×1000 укладывается в 1500 мс',
    () => {
      const big = img(1000, 1000, (x, y) => {
        const v = (x * 255 * 0.6) / 1000 + (y * 255 * 0.4) / 1000;
        return [v, (v * 0.8) % 256, 255 - v];
      });
      const opts: ToneOptions = {
        exposure: 0.3,
        contrast: 0.2,
        curves: {
          rgb: [{ x: 0, y: 0 }, { x: 128, y: 140 }, { x: 255, y: 255 }],
          luma: [{ x: 0, y: 5 }, { x: 255, y: 250 }]
        },
        levels: { inBlack: 5, inWhite: 250, gamma: 1.1 },
        shadows: 0.4,
        highlights: -0.3,
        clarity: 0.4,
        hdr: { strength: 0.5, detail: 0.3 },
        dehaze: 0.3
      };
      // два прогона, берём лучший: первый включает прогрев JIT, второй — пик шумов хоста
      let best = Infinity;
      let out = tonePhoto(big, opts);
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        out = tonePhoto(big, opts);
        best = Math.min(best, performance.now() - t0);
      }
      expect(out.data.length).toBe(big.data.length);
      expect(best).toBeLessThan(1500);
    },
    30000
  );
});
