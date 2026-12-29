import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import {
  DETAIL_PRESETS,
  applyDetailPreset,
  denoisePhoto,
  detailPhoto,
  microContrast,
  sharpenPhoto,
  type DetailOptions
} from '../src/photoDetail';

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

function solid(w: number, h: number, v: number, a = 255): PixelImage {
  return img(w, h, () => [v, v, v, a]);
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

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lumas(im: PixelImage): number[] {
  const out: number[] = [];
  for (let p = 0; p < im.data.length; p += 4) {
    out.push(0.2126 * im.data[p] + 0.7152 * im.data[p + 1] + 0.0722 * im.data[p + 2]);
  }
  return out;
}

function std(vals: number[]): number {
  let m = 0;
  for (const v of vals) m += v;
  m /= vals.length;
  let s = 0;
  for (const v of vals) s += (v - m) * (v - m);
  return Math.sqrt(s / vals.length);
}

function variance(vals: number[]): number {
  let m = 0;
  for (const v of vals) m += v;
  m /= vals.length;
  let s = 0;
  for (const v of vals) s += (v - m) * (v - m);
  return s / vals.length;
}

function noisyGray(seed: number, amp: number): PixelImage {
  const rnd = mulberry32(seed);
  return img(64, 64, () => {
    const v = 128 + (rnd() * 2 - 1) * amp;
    return [v, v, v];
  });
}

// ---------- шумодав ----------

describe('denoisePhoto', () => {
  it('константа остаётся точной копией при максимальных силах', () => {
    const src = solid(32, 32, 120);
    const out = denoisePhoto(src, { luminance: 100, color: 100, detail: 50 });
    expect(same(out, src)).toBe(true);
  });

  it('яркостный шумодав снижает СКО яркости', () => {
    const noisy = noisyGray(12345, 20);
    const s0 = std(lumas(noisy));
    // detail: 0 — максимум гладкости; при detail 50 часть фактуры возвращается
    const s1 = std(lumas(denoisePhoto(noisy, { luminance: 60, detail: 0 })));
    expect(s1).toBeLessThanOrEqual(s0 * 0.65);
    const s2 = std(lumas(denoisePhoto(noisy, { luminance: 60 })));
    expect(s2).toBeLessThan(s0 * 0.85);
  });

  it('ступенька 40/200 сохраняет край (edge-preserving)', () => {
    const step = img(64, 64, (x) => (x < 32 ? [40, 40, 40] : [200, 200, 200]));
    const l0 = lumas(step);
    const l1 = lumas(denoisePhoto(step, { luminance: 60, detail: 0 }));
    const grad0 = l0[32] - l0[31];
    const grad1 = l1[32] - l1[31];
    expect(grad1).toBeGreaterThanOrEqual(grad0 * 0.7);
  });

  it('нули силы — копия входа даже при detail 100', () => {
    const src = noisyGray(99, 20);
    expect(same(denoisePhoto(src, { luminance: 0, color: 0, detail: 100 }), src)).toBe(true);
    expect(same(denoisePhoto(src, { detail: 100 }), src)).toBe(true);
    expect(same(denoisePhoto(src, {}), src)).toBe(true);
  });

  it('цветной шумодав гасит Cb/Cr и не меняет яркость', () => {
    // шахматка по цветности при постоянной яркости Y = 0.5
    const cnoise = img(64, 64, (x, y) => {
      const s = (x + y) % 2 === 0 ? 1 : -1;
      const Y = 0.5;
      const Cr = 0.1 * s;
      const Cb = 0.1 * s;
      const r = Y + Cr / 0.713;
      const b = Y + Cb / 0.564;
      const g = (Y - 0.2126 * r - 0.0722 * b) / 0.7152;
      return [r * 255, g * 255, b * 255];
    });
    const chroma = (im: PixelImage): number[] => {
      const cb: number[] = [];
      const cr: number[] = [];
      for (let p = 0; p < im.data.length; p += 4) {
        const y = (0.2126 * im.data[p] + 0.7152 * im.data[p + 1] + 0.0722 * im.data[p + 2]) / 255;
        cb.push((im.data[p + 2] / 255 - y) * 0.564);
        cr.push((im.data[p] / 255 - y) * 0.713);
      }
      return [std(cb), std(cr)];
    };
    const before = chroma(cnoise);
    const out = denoisePhoto(cnoise, { luminance: 0, color: 80 });
    const after = chroma(out);
    expect(after[0]).toBeLessThanOrEqual(before[0] * 0.5);
    expect(after[1]).toBeLessThanOrEqual(before[1] * 0.5);
    // яркость не поплыла
    const y0 = lumas(cnoise);
    const y1 = lumas(out);
    let diff = 0;
    for (let i = 0; i < y0.length; i++) diff += Math.abs(y0[i] - y1[i]);
    expect(diff / y0.length).toBeLessThan(0.5);
  });

  it('прозрачные пиксели не меняются, альфа сохраняется', () => {
    const src = img(16, 16, (x, y) => {
      const a = x === 0 && y === 0 ? 0 : x === 1 && y === 0 ? 128 : 255;
      return [100, 120, 140, a];
    });
    const out = denoisePhoto(src, { luminance: 70, color: 70 });
    expect(at(out, 0, 0)).toEqual([100, 120, 140, 0]);
    expect(at(out, 1, 0)[3]).toBe(128);
    for (let p = 3; p < out.data.length; p += 4) expect(out.data[p]).toBe(src.data[p]);
  });
});

// ---------- резкость ----------

describe('sharpenPhoto', () => {
  it('константа остаётся точной копией при любых параметрах', () => {
    const src = solid(32, 32, 120);
    const variants = [
      { amount: 1 },
      { amount: 2, radius: 8, threshold: 0, halo: 0 },
      { amount: 0.5, radius: 0.5, threshold: 0, halo: 1 }
    ];
    for (const v of variants) expect(same(sharpenPhoto(src, v), src)).toBe(true);
  });

  it('ступенька 80/180: ореол ограничен и не выходит за 0..255', () => {
    const step = img(32, 16, (x) => (x < 16 ? [80, 80, 80] : [180, 180, 180]));
    const def = sharpenPhoto(step, { amount: 1 });
    const limit = 180 + 0.3 * 0.2 * 255 + 1;
    let max = 0;
    let min = 255;
    for (let p = 0; p < def.data.length; p += 4) {
      if (def.data[p] > max) max = def.data[p];
      if (def.data[p] < min) min = def.data[p];
    }
    expect(max).toBeLessThanOrEqual(limit);
    expect(min).toBeGreaterThanOrEqual(0);
    // светлая сторона стыка усилилась
    expect(at(def, 16, 8)[0]).toBeGreaterThan(180);
    // тёмная сторона стыка поджалась
    expect(at(def, 15, 8)[0]).toBeLessThan(80);
  });

  it('halo: 0 снимает ограничение, но клиппинг держит 0..255', () => {
    const step = img(32, 16, (x) => (x < 16 ? [80, 80, 80] : [180, 180, 180]));
    const def = sharpenPhoto(step, { amount: 1 });
    const free = sharpenPhoto(step, { amount: 1, halo: 0 });
    expect(at(free, 16, 8)[0]).toBeGreaterThan(at(def, 16, 8)[0]);
    for (let p = 0; p < free.data.length; p += 4) {
      expect(free.data[p]).toBeGreaterThanOrEqual(0);
      expect(free.data[p]).toBeLessThanOrEqual(255);
    }
  });

  it('порог не даёт усиливать мелкий шум на ровном фоне', () => {
    const rnd = mulberry32(7);
    const flatNoise = img(32, 32, () => {
      const n = Math.round((rnd() * 2 - 1) * 3);
      return [128 + n, 128 + n, 128 + n];
    });
    const out = sharpenPhoto(flatNoise, { amount: 1, threshold: 0.02 });
    expect(same(out, flatNoise)).toBe(true);
  });

  it('amount 0 — копия входа', () => {
    const src = noisyGray(5, 30);
    expect(same(sharpenPhoto(src, { amount: 0 }), src)).toBe(true);
    expect(same(sharpenPhoto(src, {}), src)).toBe(true);
  });

  it('альфа сохраняется, прозрачные пиксели не трогаются', () => {
    const src = img(16, 16, (x, y) => (x === 0 && y === 0 ? [100, 100, 100, 0] : [x < 8 ? 80 : 180, x < 8 ? 80 : 180, x < 8 ? 80 : 180, 200]));
    const out = sharpenPhoto(src, { amount: 1 });
    expect(at(out, 0, 0)).toEqual([100, 100, 100, 0]);
    for (let p = 3; p < out.data.length; p += 4) expect(out.data[p]).toBe(src.data[p]);
  });
});

// ---------- микроконтраст ----------

describe('microContrast', () => {
  it('константа — копия входа', () => {
    const src = solid(32, 32, 90);
    expect(same(microContrast(src, { amount: 1 }), src)).toBe(true);
  });

  it('на шахматке усиливает контраст в пределах мягкого лимита', () => {
    const checker = img(64, 64, (x, y) => ((x + y) % 2 === 0 ? [40, 40, 40] : [200, 200, 200]));
    const v0 = variance(lumas(checker));
    const out = microContrast(checker, { amount: 0.5 });
    const v1 = variance(lumas(out));
    expect(v1).toBeGreaterThan(v0);
    const cap = 0.25 * 0.5 * 255 + 1;
    for (let p = 0; p < out.data.length; p += 4) {
      expect(Math.abs(out.data[p] - checker.data[p])).toBeLessThanOrEqual(cap);
    }
  });

  it('amount 0 — копия входа', () => {
    const src = noisyGray(3, 20);
    expect(same(microContrast(src, { amount: 0 }), src)).toBe(true);
    expect(same(microContrast(src, {}), src)).toBe(true);
  });
});

// ---------- композит и пресеты ----------

describe('detailPhoto и пресеты', () => {
  it('композит равен последовательности шумодав → микроконтраст → резкость', () => {
    const src = noisyGray(2024, 18);
    const comp = detailPhoto(src, {
      denoise: 60,
      denoiseColor: 40,
      detail: 55,
      micro: 0.3,
      microRadius: 10,
      sharpen: 0.8,
      radius: 1.2,
      threshold: 0.01,
      halo: 0.3
    });
    const seq = sharpenPhoto(
      microContrast(denoisePhoto(src, { luminance: 60, color: 40, detail: 55 }), { amount: 0.3, radius: 10 }),
      { amount: 0.8, radius: 1.2, threshold: 0.01, halo: 0.3 }
    );
    expect(same(comp, seq)).toBe(true);
  });

  it('все нули и detail без шумодава — копия входа', () => {
    const src = noisyGray(11, 20);
    const cases: DetailOptions[] = [
      {},
      { preset: 'none' },
      { denoise: 0, denoiseColor: 0, sharpen: 0, micro: 0, detail: 100 }
    ];
    for (const o of cases) {
      const out = detailPhoto(src, o);
      expect(same(out, src)).toBe(true);
      expect(out.data).not.toBe(src.data);
    }
  });

  it('DETAIL_PRESETS: пять пресетов с подписями', () => {
    expect(DETAIL_PRESETS.map((p) => p.id)).toEqual(['portrait_soft', 'landscape', 'night', 'architecture', 'film']);
    for (const p of DETAIL_PRESETS) {
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.hint.length).toBeGreaterThan(8);
    }
    const night = DETAIL_PRESETS.find((p) => p.id === 'night')!;
    expect(night.values.denoise).toBe(70);
    expect(night.values.denoiseColor).toBe(60);
    const land = DETAIL_PRESETS.find((p) => p.id === 'landscape')!;
    expect(land.values.micro).toBe(0.35);
    expect(land.values.microRadius).toBe(12);
  });

  it('applyDetailPreset совпадает с detailPhoto preset и не мутирует вход', () => {
    const src = noisyGray(55, 16);
    const before = snap(src);
    for (const p of DETAIL_PRESETS) {
      const a = applyDetailPreset(src, p.id);
      const b = detailPhoto(src, { preset: p.id });
      expect(same(a, b)).toBe(true);
      expect(same(a, src)).toBe(false);
    }
    expect(same(applyDetailPreset(src, 'nope' as never), src)).toBe(true);
    expect(Array.from(src.data)).toEqual(Array.from(before));
  });

  it('прозрачность переживает композит', () => {
    const src = img(24, 24, (x, y) => (x === 0 ? [90, 110, 130, 0] : [x < 12 ? 70 : 190, x < 12 ? 70 : 190, x < 12 ? 70 : 190, 255]));
    const out = detailPhoto(src, { denoise: 40, denoiseColor: 30, micro: 0.3, microRadius: 4, sharpen: 0.6 });
    for (let p = 0; p < out.data.length; p += 4) {
      if (src.data[p + 3] === 0) expect(Array.from(out.data.slice(p, p + 4))).toEqual(Array.from(src.data.slice(p, p + 4)));
      else expect(out.data[p + 3]).toBe(255);
    }
  });
});

// ---------- границы, детерминизм, производительность ----------

describe('границы и инварианты detailPhoto', () => {
  it('NaN → дефолт, ±Infinity → граница', () => {
    const src = noisyGray(8, 15);
    expect(same(denoisePhoto(src, { luminance: NaN, color: NaN, detail: NaN }), src)).toBe(true);
    expect(same(sharpenPhoto(src, { amount: Infinity }), sharpenPhoto(src, { amount: 2 }))).toBe(true);
    expect(same(sharpenPhoto(src, { amount: NaN }), src)).toBe(true);
    expect(same(microContrast(src, { amount: Infinity }), microContrast(src, { amount: 1 }))).toBe(true);
    expect(same(denoisePhoto(src, { luminance: Infinity, color: 0 }), denoisePhoto(src, { luminance: 100, color: 0 }))).toBe(true);
    expect(same(detailPhoto(src, { denoise: 'abc' as unknown as number }), src)).toBe(true);
  });

  it('0×0, 1×1 и короткий буфер не падают', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    for (const fn of [denoisePhoto, sharpenPhoto, microContrast, detailPhoto]) {
      expect(fn(empty, { denoise: 50, luminance: 50, amount: 1, micro: 0.5, sharpen: 0.5 } as never).data.length).toBe(0);
    }
    const one = solid(1, 1, 100);
    expect(same(denoisePhoto(one, { luminance: 100, color: 100 }), one)).toBe(true);
    expect(same(sharpenPhoto(one, { amount: 1 }), one)).toBe(true);
    const short: PixelImage = { data: new Uint8ClampedArray(20), width: 4, height: 4 };
    const out = detailPhoto(short, { denoise: 50, denoiseColor: 50, micro: 0.4, sharpen: 1 });
    expect(out.data.length).toBe(20);
  });

  it('вход не мутируется и результат детерминирован', () => {
    const src = noisyGray(321, 17);
    const before = snap(src);
    const opts = [
      () => denoisePhoto(src, { luminance: 50, color: 40, detail: 60 }),
      () => sharpenPhoto(src, { amount: 0.8, radius: 1.5, threshold: 0.01, halo: 0.3 }),
      () => microContrast(src, { amount: 0.4, radius: 8 }),
      () => detailPhoto(src, { denoise: 30, denoiseColor: 20, micro: 0.3, microRadius: 6, sharpen: 0.5 })
    ];
    for (const fn of opts) {
      const a = fn();
      const b = fn();
      expect(same(a, b)).toBe(true);
    }
    expect(Array.from(src.data)).toEqual(Array.from(before));
  });
});

describe('производительность photoDetail (1000×1000)', () => {
  const big = () => {
    const rnd = mulberry32(4242);
    return img(1000, 1000, (x, y) => {
      const base = (x * 0.6 + y * 0.4) * (255 / 1000);
      const n = (rnd() * 2 - 1) * 12;
      return [base + n, ((base * 0.7) % 256) + n, 255 - base + n];
    });
  };

  it('denoisePhoto(luminance 60, color 50) < 900 мс', () => {
    const im = big();
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      denoisePhoto(im, { luminance: 60, color: 50 });
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(900);
  }, 30000);

  it('sharpenPhoto(amount 1) < 500 мс', () => {
    const im = big();
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      sharpenPhoto(im, { amount: 1 });
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(500);
  }, 30000);

  it('microContrast(amount 0.5) < 400 мс', () => {
    const im = big();
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      microContrast(im, { amount: 0.5 });
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(400);
  }, 30000);

  it('detailPhoto полный < 2000 мс', () => {
    const im = big();
    const opts = {
      denoise: 60,
      denoiseColor: 50,
      detail: 50,
      micro: 0.3,
      microRadius: 12,
      sharpen: 1,
      radius: 1,
      threshold: 0.01,
      halo: 0.3
    };
    let best = Infinity;
    let out = detailPhoto(im, opts);
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      out = detailPhoto(im, opts);
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(2000);
    expect(out.data.length).toBe(im.data.length);
  }, 30000);
});
