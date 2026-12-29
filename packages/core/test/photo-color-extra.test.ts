import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import {
  COLOR_PRESETS,
  autoWhiteBalance,
  colorBalance,
  colorGrade,
  gradientMap,
  hslMix,
  rgbToHsv,
  splitTone,
  vibrancePhoto,
  whiteBalance,
  type ColorBalanceOptions,
  type ColorOptions,
  type HslMixOptions
} from '../src/photoColor';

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

function hueAt(im: PixelImage, x = 0, y = 0): number {
  const [r, g, b] = at(im, x, y);
  return rgbToHsv(r, g, b).h;
}

function satAt(im: PixelImage, x = 0, y = 0): number {
  const [r, g, b] = at(im, x, y);
  return rgbToHsv(r, g, b).s;
}

// ---------- баланс белого ----------

describe('whiteBalance и autoWhiteBalance', () => {
  it('temp 1 греет: r вверх, b вниз; tint 1 уводит в пурпур', () => {
    const warm = whiteBalance(solid(4, 4, 128), { temp: 1 });
    expect(Math.abs(at(warm)[0] - 163)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(warm)[2] - 100)).toBeLessThanOrEqual(1);
    expect(at(warm)[1]).toBe(128);
    const magenta = whiteBalance(solid(4, 4, 128), { tint: 1 });
    expect(Math.abs(at(magenta)[1] - 105)).toBeLessThanOrEqual(1);
    expect(at(magenta)[0]).toBe(128);
    expect(at(magenta)[2]).toBe(128);
  });

  it('нули и NaN — копия входа; прозрачные пиксели не трогаются', () => {
    const src = solid(4, 4, 100, 120, 140);
    expect(same(whiteBalance(src, {}), src)).toBe(true);
    expect(same(whiteBalance(src, { temp: 0, tint: 0 }), src)).toBe(true);
    expect(same(whiteBalance(src, { temp: NaN, tint: NaN }), src)).toBe(true);
    const clear: PixelImage = { data: new Uint8ClampedArray([10, 20, 30, 0]), width: 1, height: 1 };
    expect(Array.from(whiteBalance(clear, { temp: 1 }).data)).toEqual([10, 20, 30, 0]);
  });

  it('авто-баланс: серая картинка почти нейтральна, синий кадр — теплее', () => {
    const gray = autoWhiteBalance(solid(8, 8, 128));
    expect(Math.abs(gray.temp)).toBeLessThan(0.02);
    expect(Math.abs(gray.tint)).toBeLessThan(0.02);
    const blue = autoWhiteBalance(solid(8, 8, 100, 110, 140));
    expect(blue.temp).toBeGreaterThan(0.1);
    expect(blue.temp).toBeLessThanOrEqual(1);
    expect(autoWhiteBalance(solid(4, 4, 100, 110, 140))).toEqual({ temp: 0, tint: 0 });
  });
});

// ---------- vibrance / saturation ----------

describe('vibrancePhoto', () => {
  it('vibrance поднимает бледное сильнее, чем насыщенное', () => {
    const pale = solid(2, 2, 150, 120, 120);
    const saturated = solid(2, 2, 255, 0, 0);
    const paleOut = vibrancePhoto(pale, { vibrance: 0.5 });
    const satOut = vibrancePhoto(saturated, { vibrance: 0.5 });
    const spread = (c: [number, number, number, number]) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
    const paleGain = spread(at(paleOut)) - spread(at(pale));
    const satGain = spread(at(satOut)) - spread(at(saturated));
    expect(paleGain).toBeGreaterThan(5);
    expect(paleGain).toBeGreaterThan(satGain);
  });

  it('saturation −1 даёт чёрно-белое, нули — копия, серый — копия', () => {
    const src = solid(2, 2, 200, 100, 50);
    const bw = at(vibrancePhoto(src, { saturation: -1 }));
    expect(Math.abs(bw[0] - bw[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(bw[1] - bw[2])).toBeLessThanOrEqual(1);
    expect(same(vibrancePhoto(src, {}), src)).toBe(true);
    expect(same(vibrancePhoto(src, { vibrance: 0, saturation: 0 }), src)).toBe(true);
    const gray = solid(4, 4, 128);
    expect(same(vibrancePhoto(gray, { vibrance: 1, saturation: 0.5 }), gray)).toBe(true);
  });

  it('защита кожи: оранжево-красный оттенок получает меньше, чем синий той же насыщенности', () => {
    const skin = solid(2, 2, 200, 150, 120);
    const blue = solid(2, 2, 120, 150, 200);
    const gain = (im: PixelImage) => {
      const out = vibrancePhoto(im, { vibrance: 0.8 });
      const s0 = satAt(im);
      const s1 = satAt(out);
      return s1 - s0;
    };
    expect(gain(skin)).toBeLessThan(gain(blue));
  });
});

// ---------- HSL-миксы ----------

describe('hslMix', () => {
  it('сдвиг оттенка зелёного в сторону бирюзы, насыщенность и яркость', () => {
    const green = solid(2, 2, 0, 255, 0);
    const shifted = hslMix(green, { green: { hue: 0.5 } });
    expect(hueAt(shifted)).toBeGreaterThan(125);
    const grayOut = at(hslMix(green, { green: { saturation: -1 } }));
    expect(grayOut[0]).toBe(grayOut[1]);
    expect(grayOut[1]).toBe(grayOut[2]);
    const darker = solid(2, 2, 0, 180, 0);
    const lighter = at(hslMix(darker, { green: { luminance: 0.5 } }));
    expect(lighter[1]).toBeGreaterThan(180);
  });

  it('серый пиксель и пустые настройки не трогаются', () => {
    const gray = solid(4, 4, 128);
    expect(same(hslMix(gray, { green: { hue: 0.5, saturation: 0.5, luminance: 0.5 } }), gray)).toBe(true);
    const src = solid(4, 4, 10, 200, 90);
    expect(same(hslMix(src, {}), src)).toBe(true);
    expect(same(hslMix(src, { green: { hue: 0, saturation: 0, luminance: 0 } }), src)).toBe(true);
  });

  it('на стыке 59°/61° нет ступеньки: сдвиг оттенка почти одинаков', () => {
    const yellow = { yellow: { hue: 0.5 } };
    const c59 = hslMix(solid(1, 1, 255, 250, 0), yellow);
    const c61 = hslMix(solid(1, 1, 255, 245, 0), yellow);
    expect(Math.abs(hueAt(c59) - hueAt(c61))).toBeLessThanOrEqual(3);
  });

  it('группы: skin близок к orange, greens и sky меняют свои цвета', () => {
    const skinSrc = solid(2, 2, 230, 150, 110);
    const h0 = hueAt(skinSrc);
    const bySkin = hueAt(hslMix(skinSrc, { skin: { hue: 0.5 } }));
    const byOrange = hueAt(hslMix(skinSrc, { orange: { hue: 0.5 } }));
    expect(bySkin).toBeGreaterThan(h0);
    expect(byOrange).toBeGreaterThan(h0);
    expect(Math.abs(bySkin - byOrange)).toBeLessThanOrEqual(6);

    const greenSrc = solid(2, 2, 0, 200, 0);
    const greens = hslMix(greenSrc, { greens: { hue: -0.5 } });
    expect(hueAt(greens)).toBeLessThan(hueAt(greenSrc));

    const blueSrc = solid(2, 2, 60, 100, 220);
    const sky = hslMix(blueSrc, { sky: { saturation: 0.5 } });
    expect(satAt(sky)).toBeGreaterThan(satAt(blueSrc));
  });

  it('NaN и Infinity в настройках берут границы/дефолт', () => {
    const src = solid(2, 2, 0, 200, 0);
    expect(same(hslMix(src, { green: { hue: NaN } }), src)).toBe(true);
    expect(same(hslMix(src, { green: { hue: Infinity } }), hslMix(src, { green: { hue: 1 } }))).toBe(true);
    expect(same(hslMix(src, { green: { hue: -Infinity } }), hslMix(src, { green: { hue: -1 } }))).toBe(true);
  });
});

// ---------- split toning ----------

describe('splitTone', () => {
  it('тени тонируются, белый и strength 0 не меняются', () => {
    const dark = solid(2, 2, 30);
    const out = at(splitTone(dark, { shadowHue: 210, shadowSat: 1, strength: 1 }));
    expect(out[2]).toBeGreaterThan(30);
    expect(out[0]).toBeLessThan(30);
    const white = solid(2, 2, 255);
    expect(same(splitTone(white, { shadowHue: 210, shadowSat: 1, strength: 1 }), white)).toBe(true);
    const src = solid(4, 4, 30, 60, 90);
    expect(same(splitTone(src, { shadowHue: 210, shadowSat: 1, strength: 0 }), src)).toBe(true);
    expect(same(splitTone(src, {}), src)).toBe(true);
  });

  it('balance сдвигает точку раздела тени/света', () => {
    const mid = solid(2, 2, 160);
    const toShadows = splitTone(mid, { shadowHue: 210, shadowSat: 1, strength: 1, balance: 1 });
    const toHighlights = splitTone(mid, { shadowHue: 210, shadowSat: 1, strength: 1, balance: -1 });
    expect(at(toShadows)[2]).toBeGreaterThan(160);
    expect(same(toHighlights, mid)).toBe(true);
  });
});

// ---------- gradient map ----------

describe('gradientMap', () => {
  it('чёрный → первый цвет, белый → последний, серый 128 посередине', () => {
    const bw = gradientMap(solid(1, 1, 128), {
      stops: [
        { pos: 0, color: '#000000' },
        { pos: 1, color: '#ffffff' }
      ]
    });
    for (let c = 0; c < 3; c++) expect(Math.abs(at(bw)[c] - 128)).toBeLessThanOrEqual(1);
    const blk = at(gradientMap(solid(1, 1, 0), { stops: [{ pos: 0, color: '#000000' }, { pos: 1, color: '#ffffff' }] }));
    expect([blk[0], blk[1], blk[2]]).toEqual([0, 0, 0]);
    const wht = at(gradientMap(solid(1, 1, 255), { stops: [{ pos: 0, color: '#000000' }, { pos: 1, color: '#ffffff' }] }));
    expect([wht[0], wht[1], wht[2]]).toEqual([255, 255, 255]);

    const rg = [
      { pos: 0, color: '#ff0000' },
      { pos: 1, color: '#00ff00' }
    ];
    const red = at(gradientMap(solid(1, 1, 0), { stops: rg }));
    expect([red[0], red[1], red[2]]).toEqual([255, 0, 0]);
    const green = at(gradientMap(solid(1, 1, 255), { stops: rg }));
    expect([green[0], green[1], green[2]]).toEqual([0, 255, 0]);
  });

  it('strength 0, пустые стопы и один стоп', () => {
    const src = solid(4, 4, 100, 120, 140);
    const stops = [
      { pos: 0, color: '#141218' },
      { pos: 1, color: '#f4e8d2' }
    ];
    expect(same(gradientMap(src, { stops, strength: 0 }), src)).toBe(true);
    expect(same(gradientMap(src, { strength: 1 }), src)).toBe(true);
    expect(same(gradientMap(src, {}), src)).toBe(true);
    const flat = at(gradientMap(solid(2, 2, 100), { stops: [{ pos: 0.5, color: '#ff0000' }] }));
    expect([flat[0], flat[1], flat[2]]).toEqual([255, 0, 0]);
    const bad = at(gradientMap(solid(2, 2, 100), { stops: [{ color: 'ерунда' }] }));
    expect([bad[0], bad[1], bad[2]]).toEqual([0, 0, 0]);
  });

  it('полупрозрачные пиксели не трогаются, альфа сохраняется', () => {
    const src = img(4, 4, (x) => (x === 0 ? [100, 120, 140, 0] : [100, 120, 140, 255]));
    const out = gradientMap(src, {
      stops: [
        { pos: 0, color: '#000000' },
        { pos: 1, color: '#ffffff' }
      ]
    });
    expect(at(out, 0, 0)).toEqual([100, 120, 140, 0]);
    expect(at(out, 1, 0)[3]).toBe(255);
  });
});

// ---------- цветовой баланс по зонам ----------

describe('colorBalance', () => {
  it('нули — копия входа', () => {
    const src = solid(4, 4, 30, 60, 90);
    expect(same(colorBalance(src, {}), src)).toBe(true);
    expect(same(colorBalance(src, { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0] }), src)).toBe(true);
  });

  it('сдвиг теней без сохранения яркости даёт ожидаемый r−g', () => {
    const src = solid(2, 2, 30);
    const opts: ColorBalanceOptions = { shadows: [1, 0, 0], preserveLum: false };
    const out = at(colorBalance(src, opts));
    // wS = 1 − smoothstep(0, 0.5, 30/255)
    const l = 30 / 255;
    const t = l / 0.5;
    const wS = 1 - t * t * (3 - 2 * t);
    const expected = 0.25 * wS * 255;
    expect(Math.abs(out[0] - out[1] - expected)).toBeLessThanOrEqual(1.5);
  });

  it('preserveLum держит яркость, белый не меняется', () => {
    const src = solid(2, 2, 30);
    const out = at(colorBalance(src, { shadows: [1, 0, 0] }));
    const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    expect(Math.abs(lum(out) - lum([30, 30, 30]))).toBeLessThanOrEqual(1);
    expect(out[0]).toBeGreaterThan(out[1]);
    const white = solid(2, 2, 255);
    expect(same(colorBalance(white, { shadows: [1, 1, 1] }), white)).toBe(true);
  });
});

// ---------- общий проход и пресеты ----------

describe('colorGrade и COLOR_PRESETS', () => {
  const sample = () => img(16, 16, (x, y) => [x * 14 + 60, y * 12 + 80, 140 - x * 3]);

  it('COLOR_PRESETS: пять пресетов с подписями', () => {
    expect(COLOR_PRESETS.map((p) => p.id)).toEqual(['natural', 'portrait', 'landscape', 'cinematic', 'film']);
    for (const p of COLOR_PRESETS) {
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.hint.length).toBeGreaterThan(8);
    }
    const portrait = COLOR_PRESETS.find((p) => p.id === 'portrait')!;
    expect(portrait.values.temp).toBe(0.12);
    expect(portrait.values.hsl?.skin).toEqual({ luminance: 0.12, saturation: -0.05 });
  });

  it('identity: пустые и все нулевые опции — побайтовая копия', () => {
    const src = sample();
    const neutral: ColorOptions = {
      preset: 'none',
      temp: 0,
      tint: 0,
      vibrance: 0,
      saturation: 0,
      split: { strength: 0 },
      gradient: { strength: 0 }
    };
    for (const o of [{}, { preset: 'none' as const }, neutral]) {
      const out = colorGrade(src, o);
      expect(same(out, src)).toBe(true);
      expect(out.data).not.toBe(src.data);
    }
  });

  it('пресет «Портрет» греет нейтральный макет, но не раздувает насыщенность', () => {
    const skin = solid(16, 16, 210, 170, 140);
    const out = colorGrade(skin, { preset: 'portrait' });
    const before = at(skin);
    const after = at(out);
    expect(after[0] - after[2]).toBeGreaterThan(before[0] - before[2]);
    const satOf = (c: [number, number, number, number]) => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / Math.max(c[0], c[1], c[2]);
    expect(satOf(after)).toBeLessThan(Math.max(satOf(before) * 1.35, satOf(before) + 0.02));
  });

  it('«Естественный» с autoWb греет синий кадр; «Кино» и «Плёнка» меняют цвет', () => {
    const blue = solid(16, 16, 110, 120, 150);
    const nat = at(colorGrade(blue, { preset: 'natural' }));
    expect(nat[0] / nat[2]).toBeGreaterThan(110 / 150);
    const src = sample();
    for (const id of ['portrait', 'landscape', 'cinematic', 'film'] as const) {
      const out = colorGrade(src, { preset: id });
      expect(same(out, src)).toBe(false);
      expect(out.data).not.toBe(src.data);
    }
  });

  it('явные поля перекрывают пресет', () => {
    const src = sample();
    const base = colorGrade(src, { preset: 'portrait' });
    const tuned = colorGrade(src, { preset: 'portrait', vibrance: 0.8 });
    expect(same(base, tuned)).toBe(false);
    // autoWb: false поверх пресета natural отключает авто-баланс
    const noAuto = colorGrade(solid(8, 8, 110, 120, 150), { preset: 'natural', autoWb: false, vibrance: 0 });
    const src2 = solid(8, 8, 110, 120, 150);
    expect(same(noAuto, src2)).toBe(true);
  });

  it('NaN — дефолт, ±Infinity — граница', () => {
    const src = sample();
    const nanOpts = {
      temp: NaN,
      tint: NaN,
      vibrance: NaN,
      saturation: NaN,
      split: { strength: NaN },
      gradient: { strength: NaN },
      hsl: { skin: { hue: NaN, saturation: NaN, luminance: NaN } },
      balance: { shadows: [NaN, NaN, NaN] as [number, number, number] }
    };
    expect(same(colorGrade(src, nanOpts), src)).toBe(true);
    expect(same(colorGrade(src, { temp: Infinity }), colorGrade(src, { temp: 1 }))).toBe(true);
    expect(same(colorGrade(src, { vibrance: Infinity }), colorGrade(src, { vibrance: 1 }))).toBe(true);
  });

  it('вход не мутируется, результат детерминирован', () => {
    const src = sample();
    const before = snap(src);
    const opts: ColorOptions = {
      temp: 0.2,
      tint: 0.05,
      vibrance: 0.3,
      hsl: { skin: { luminance: 0.1 }, greens: { hue: -0.1 } } as HslMixOptions,
      balance: { shadows: [-0.1, 0, 0.1] },
      split: { shadowHue: 210, shadowSat: 0.3, highlightHue: 35, highlightSat: 0.3, strength: 0.8 },
      gradient: {
        stops: [
          { pos: 0, color: '#141218' },
          { pos: 1, color: '#f4e8d2' }
        ],
        strength: 0.2
      }
    };
    const a = colorGrade(src, opts);
    const b = colorGrade(src, opts);
    expect(same(a, b)).toBe(true);
    expect(Array.from(src.data)).toEqual(Array.from(before));
    for (const p of COLOR_PRESETS) colorGrade(src, { preset: p.id });
    autoWhiteBalance(src);
    expect(Array.from(src.data)).toEqual(Array.from(before));
  });

  it('битые размеры и короткий буфер не роняют функцию', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    for (const fn of [whiteBalance, vibrancePhoto, hslMix, splitTone, colorBalance, colorGrade]) {
      expect(fn(empty, { temp: 1, vibrance: 1, skin: { hue: 1 }, strength: 1, shadows: [1, 0, 0] } as never).data.length).toBe(0);
    }
    expect(gradientMap(empty, { stops: [{ pos: 0, color: '#000000' }] }).data.length).toBe(0);
    expect(autoWhiteBalance(empty)).toEqual({ temp: 0, tint: 0 });
    const short: PixelImage = { data: new Uint8ClampedArray(20), width: 4, height: 4 };
    const out = colorGrade(short, { temp: 0.3, vibrance: 0.4, hsl: { skin: { luminance: 0.2 } } });
    expect(out.data.length).toBe(20);
  });
});

// ---------- производительность ----------

describe('производительность colorGrade (1000×1000)', () => {
  it('полный набор укладывается в 700 мс', () => {
    const big = img(1000, 1000, (x, y) => {
      const v = (x * 255 * 0.6) / 1000 + (y * 255 * 0.4) / 1000;
      return [v, (v * 0.8) % 256, 255 - v];
    });
    const opts: ColorOptions = {
      temp: 0.2,
      tint: 0.05,
      vibrance: 0.3,
      saturation: 0.05,
      hsl: {
        skin: { luminance: 0.1 },
        greens: { hue: -0.2, saturation: 0.2 },
        sky: { saturation: 0.2 }
      },
      balance: { shadows: [-0.1, 0, 0.1], highlights: [0.1, 0, -0.1] },
      split: { shadowHue: 210, shadowSat: 0.3, highlightHue: 35, highlightSat: 0.3, strength: 0.8 },
      gradient: {
        stops: [
          { pos: 0, color: '#141218' },
          { pos: 1, color: '#f4e8d2' }
        ],
        strength: 0.2
      }
    };
    // два прогона, берём лучший: первый включает прогрев JIT, второй — пик шумов хоста
    let best = Infinity;
    let out = colorGrade(big, opts);
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      out = colorGrade(big, opts);
      best = Math.min(best, performance.now() - t0);
    }
    expect(out.data.length).toBe(big.data.length);
    expect(best).toBeLessThan(700);
  }, 30000);
});
