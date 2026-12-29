import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import {
  portraitRetouch,
  redEyeRemove,
  skinMask,
  smartSharpen,
  smoothSkin
} from '../src/photoPortrait';

const SKIN: [number, number, number, number] = [224, 172, 138, 255];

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

function hashImage(im: PixelImage): number {
  let h = 2166136261;
  for (let i = 0; i < im.data.length; i++) {
    h ^= im.data[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function px(im: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * im.width + x) * 4;
  return [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]];
}

/** Псевдослучайный детерминированный шум -amp..amp. */
function noiseAt(x: number, y: number, amp: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const v = ((h >>> 0) / 4294967296) * 2 - 1;
  return Math.round(v * amp);
}

function variance(values: number[]): number {
  const n = values.length;
  if (!n) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  return values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
}

describe('skinMask', () => {
  it('кожа, синий фон и белый разделяются', () => {
    const src = img(30, 30, (x) => (x < 10 ? SKIN : x < 20 ? [30, 60, 200, 255] : [255, 255, 255, 255]));
    const m = skinMask(src);
    expect(m[15 * 30 + 5]).toBeGreaterThan(0.9);
    expect(m[15 * 30 + 15]).toBe(0);
    expect(m[15 * 30 + 25]).toBe(0);
  });

  it('тёмная и светлая кожа распознаются, зелёный и синий — нет', () => {
    const src = img(40, 20, (x) => {
      if (x < 10) return [120, 80, 60, 255]; // тёмная кожа
      if (x < 20) return [240, 200, 175, 255]; // светлая кожа
      if (x < 30) return [60, 160, 60, 255]; // зелёный
      return [40, 80, 160, 255]; // синий
    });
    const m = skinMask(src);
    expect(m[10 * 40 + 5]).toBeGreaterThan(0.9);
    expect(m[10 * 40 + 15]).toBeGreaterThan(0.9);
    expect(m[10 * 40 + 25]).toBe(0);
    expect(m[10 * 40 + 35]).toBe(0);
  });
});

describe('smoothSkin', () => {
  it('снижает шум кожи при texture 0 и сохраняет текстуру при texture 1', () => {
    const src = img(60, 60, (x, y) => {
      const n = noiseAt(x, y, 20);
      return [224 + n, 172 + n, 138 + n, 255];
    });
    const flat = smoothSkin(src, { smooth: 1, texture: 0, skinOnly: true });
    const tex = smoothSkin(src, { smooth: 1, texture: 1, skinOnly: true });
    const collect = (im: PixelImage): number[] => {
      const vals: number[] = [];
      for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) vals.push(px(im, x, y)[0]);
      return vals;
    };
    const v0 = variance(collect(src));
    const vFlat = variance(collect(flat));
    const vTex = variance(collect(tex));
    expect(vFlat).toBeLessThan(v0 * 0.5);
    expect(vTex).toBeGreaterThanOrEqual(v0 * 0.8);
  });

  it('сохраняет контраст на границе кожа/фон', () => {
    const src = img(50, 50, (x) => (x < 25 ? SKIN : [30, 60, 200, 255]));
    const out = smoothSkin(src, { smooth: 1, texture: 0.6, skinOnly: true });
    const before = px(src, 24, 25)[1] - px(src, 25, 25)[1];
    const after = px(out, 24, 25)[1] - px(out, 25, 25)[1];
    expect(after).toBeGreaterThan(before * 0.5);
  });

  it('smooth=0 — точная копия', () => {
    const src = img(12, 12, () => SKIN);
    const out = smoothSkin(src, { smooth: 0, texture: 0.5 });
    expect(hashImage(out)).toBe(hashImage(src));
  });

  it('smooth=0 через NaN не ломает', () => {
    const src = img(12, 12, () => SKIN);
    const out = smoothSkin(src, { smooth: NaN, texture: Infinity, skinOnly: true });
    expect(out.width).toBe(12);
  });
});

describe('portraitRetouch: тон и детали', () => {
  it('положительный tone повышает R и снижает B на коже, фон не тронут', () => {
    const src = img(40, 30, (x) => (x < 20 ? SKIN : [30, 60, 200, 255]));
    const pos = portraitRetouch(src, { smooth: 0, texture: 0, tone: 1, detail: 0, sharpen: 0, redeye: false, skinOnly: true });
    const neg = portraitRetouch(src, { smooth: 0, texture: 0, tone: -1, detail: 0, sharpen: 0, redeye: false, skinOnly: true });
    const skinP = px(pos, 8, 15);
    const skinN = px(neg, 8, 15);
    expect(skinP[0]).toBeGreaterThan(224);
    expect(skinP[2]).toBeLessThan(138);
    expect(skinN[0]).toBeLessThan(224);
    expect(skinN[2]).toBeGreaterThan(138);
    expect(px(pos, 30, 15)).toEqual([30, 60, 200, 255]);
    expect(px(neg, 30, 15)).toEqual([30, 60, 200, 255]);
  });

  it('detail усиливает край на коже, плоские участки не меняет', () => {
    const src = img(40, 40, (x, y) => {
      const square = x >= 14 && x < 26 && y >= 14 && y < 26;
      if (!square) return SKIN;
      return [150, 110, 90, 255];
    });
    const out = portraitRetouch(src, { smooth: 0, texture: 0, tone: 0, detail: 1, sharpen: 0, redeye: false, skinOnly: true });
    // Градиент на краю квадрата растёт (переход резче).
    const beforeEdge = Math.abs(px(src, 14, 20)[0] - px(src, 13, 20)[0]);
    const afterEdge = Math.abs(px(out, 14, 20)[0] - px(out, 13, 20)[0]);
    expect(afterEdge).toBeGreaterThan(beforeEdge);
    // Плоский участок кожи вдали от края не меняется.
    expect(px(out, 4, 4)).toEqual(px(src, 4, 4));
  });
});

describe('smartSharpen', () => {
  it('шум ±3 при threshold 0.03 не усиливается', () => {
    const src = img(40, 40, (x, y) => {
      const v = 128 + noiseAt(x, y, 3);
      return [v, v, v, 255];
    });
    const out = smartSharpen(src, { amount: 1.2, radius: 1, threshold: 0.03 });
    expect(hashImage(out)).toBe(hashImage(src));
  });

  it('контрастный край усиливается, overshoot ≤ 0.12·255', () => {
    // Край с переходом в 2 шага: локальный диапазон 3×3 позволяет двигать
    // переходные пиксели, но не даёт выйти за соседние уровни (без ореолов).
    const src = img(30, 10, (x) => {
      const v = x < 14 ? 70 : x === 14 ? 90 : x === 15 ? 170 : 190;
      return [v, v, v, 255];
    });
    const out = smartSharpen(src, { amount: 1.5, radius: 1, threshold: 0.015 });
    expect(px(out, 14, 5)[0]).toBeLessThan(90);
    expect(px(out, 15, 5)[0]).toBeGreaterThan(170);
    expect(90 - px(out, 14, 5)[0]).toBeLessThanOrEqual(Math.round(0.12 * 255));
    expect(px(out, 15, 5)[0] - 170).toBeLessThanOrEqual(Math.round(0.12 * 255));
    // Плоские участки не меняются.
    expect(px(out, 2, 5)).toEqual(px(src, 2, 5));
    expect(px(out, 27, 5)).toEqual(px(src, 27, 5));
  });
});

describe('redEyeRemove', () => {
  /** Синтетический глаз: белок, радужка, красный зрачок и блик. */
  function eye(size = 48, cx = 16, cy = 24, pupil = 8): PixelImage {
    return img(size, size, (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= 1) return [255, 255, 255, 255]; // блик
      if (Math.abs(dx) <= pupil / 2 && Math.abs(dy) <= pupil / 2) return [220, 30, 30, 255];
      if (d2 <= pupil * pupil) return [40, 80, 140, 255];
      if (Math.abs(dy) <= 9 && Math.abs(dx) <= 18) return [240, 240, 240, 255];
      return [120, 100, 90, 255];
    });
  }

  it('исправляет зрачок, не трогая белок, блик и радужку', () => {
    const src = eye();
    const out = redEyeRemove(src, { x: 16, y: 24, radius: 8, sensitivity: 0.5, amount: 1 });
    expect(out.fixed).toBeGreaterThan(0);
    // Пиксель зрачка вдали от блика: его 3×3 целиком красный, t = 1.
    const p = px(out.image, 13, 21);
    // R зрачка около (0.55G + 0.45B), G/B не выросли
    const target = 0.55 * 30 + 0.45 * 30;
    expect(Math.abs(p[0] - target)).toBeLessThanOrEqual(6);
    expect(p[1]).toBe(30);
    expect(p[2]).toBe(30);
    // Блики, радужка и белок не тронуты.
    expect(px(out.image, 16, 24)).toEqual([255, 255, 255, 255]);
    expect(px(out.image, 16, 30)).toEqual([40, 80, 140, 255]);
    expect(px(out.image, 28, 24)).toEqual([240, 240, 240, 255]);
    expect(px(out.image, 44, 44)).toEqual([120, 100, 90, 255]);
  });

  it('авто-детекция находит два глаза', () => {
    const src = img(64, 40, (x, y) => {
      const dx1 = x - 14;
      const dy1 = y - 20;
      const dx2 = x - 46;
      const dy2 = y - 20;
      if (Math.abs(dx1) <= 3 && Math.abs(dy1) <= 3) return [220, 30, 30, 255];
      if (Math.abs(dx2) <= 3 && Math.abs(dy2) <= 3) return [220, 30, 30, 255];
      if (Math.abs(dx1) <= 6 && Math.abs(dy1) <= 5) return [240, 240, 240, 255];
      if (Math.abs(dx2) <= 6 && Math.abs(dy2) <= 5) return [240, 240, 240, 255];
      // Губы: широкие, не зрачки.
      if (y >= 32 && y <= 34 && x >= 12 && x <= 34) return [200, 60, 60, 255];
      return [120, 100, 90, 255];
    });
    const out = redEyeRemove(src, { sensitivity: 0.5, amount: 1 });
    expect(out.fixed).toBeGreaterThan(0);
    expect(px(out.image, 14, 20)[0]).toBeLessThan(100);
    expect(px(out.image, 46, 20)[0]).toBeLessThan(100);
    // Белок глаз не тронут.
    expect(px(out.image, 20, 20)).toEqual([240, 240, 240, 255]);
    // Губы (широкая область) не тронуты.
    expect(px(out.image, 20, 33)).toEqual([200, 60, 60, 255]);
  });

  it('чувствительность: 1 ловит (180,40,40), 0 — нет', () => {
    const src = img(64, 64, (x, y) => {
      const spot = x >= 28 && x < 36 && y >= 28 && y < 36;
      return spot ? [180, 40, 40, 255] : [120, 100, 90, 255];
    });
    const hi = redEyeRemove(src, { sensitivity: 1, amount: 1 });
    const lo = redEyeRemove(src, { sensitivity: 0, amount: 1 });
    expect(hi.fixed).toBeGreaterThan(0);
    expect(px(hi.image, 30, 30)[0]).toBeLessThan(180);
    expect(lo.fixed).toBe(0);
    expect(hashImage(lo.image)).toBe(hashImage(src));
  });

  it('прозрачные пиксели и amount=0 не меняются', () => {
    const src = img(20, 20, (x, y) => {
      const spot = x >= 6 && x < 10 && y >= 6 && y < 10;
      return spot ? [220, 30, 30, 0] : [120, 100, 90, 255];
    });
    const out = redEyeRemove(src, { sensitivity: 0.5 });
    expect(out.fixed).toBe(0);
    expect(hashImage(out.image)).toBe(hashImage(src));
    const opaque = eye(32, 16, 16, 6);
    const zero = redEyeRemove(opaque, { x: 16, y: 16, radius: 8, amount: 0 });
    expect(zero.fixed).toBe(0);
    expect(hashImage(zero.image)).toBe(hashImage(opaque));
  });
});

describe('portraitRetouch', () => {
  it('все нули и redeye=false — точная копия', () => {
    const src = img(20, 20, (x, y) => [100 + x, 100 + y, 120, 255]);
    const out = portraitRetouch(src, {
      smooth: 0,
      texture: 0,
      tone: 0,
      detail: 0,
      sharpen: 0,
      redeye: false
    });
    expect(hashImage(out)).toBe(hashImage(src));
  });

  it('пресет «Документы» не сглаживает плоский фон', () => {
    const src = img(60, 60, (x, y) => (x < 30 && y < 40 ? SKIN : [30, 60, 200, 255]));
    const out = portraitRetouch(src, {
      smooth: 0.05,
      texture: 0.9,
      tone: 0,
      detail: 0.2,
      sharpen: 0.6,
      skinOnly: false,
      redeye: false
    });
    // Фон вдали от границы не изменён.
    expect(px(out, 50, 10)).toEqual(px(src, 50, 10));
    expect(out.width).toBe(60);
    expect(out.height).toBe(60);
  });

  it('размер сохраняется, результат детерминирован', () => {
    const src = img(40, 30, (x, y) => {
      const n = noiseAt(x, y, 8);
      return [224 + n, 172 + n, 138 + n, 255];
    });
    const a = portraitRetouch(src, { smooth: 0.45, texture: 0.6, tone: 0.1, detail: 0.3, sharpen: 0.35 });
    const b = portraitRetouch(src, { smooth: 0.45, texture: 0.6, tone: 0.1, detail: 0.3, sharpen: 0.35 });
    expect(a.width).toBe(40);
    expect(a.height).toBe(30);
    expect(hashImage(a)).toBe(hashImage(b));
  });

  it('NaN/Infinity, 1×1 и полностью прозрачная', () => {
    const src = img(10, 10, () => SKIN);
    const weird = portraitRetouch(src, {
      smooth: NaN,
      texture: Infinity,
      tone: -Infinity,
      detail: NaN,
      sharpen: Infinity,
      redeyeSensitivity: NaN,
      redeyeAmount: Infinity
    });
    expect(weird.width).toBe(10);
    const one = img(1, 1, () => SKIN);
    const outOne = portraitRetouch(one, {});
    expect(outOne.data.length).toBe(4);
    const clear = img(10, 10, () => [224, 172, 138, 0]);
    const outClear = portraitRetouch(clear, {});
    expect(outClear.data.length).toBe(400);
    expect(hashImage(outClear)).toBe(hashImage(clear));
  });
});

describe('производительность портрета 1000×1000', () => {
  function face(n: number): PixelImage {
    return img(n, n, (x, y) => {
      const nz = noiseAt(x * 3, y * 3, 10);
      const inFace = Math.hypot(x - n / 2, y - n / 2) < n * 0.35;
      if (inFace) return [224 + nz, 172 + nz, 138 + nz, 255];
      return [40, 60 + (x % 5), 90, 255];
    });
  }

  it('полный portraitRetouch', () => {
    const s = face(1000);
    const t0 = Date.now();
    const out = portraitRetouch(s, {});
    const dt = Date.now() - t0;
    expect(out.width).toBe(1000);
    expect(dt).toBeLessThan(4000);
  });

  it('redEyeRemove auto', () => {
    const s = face(1000);
    const t0 = Date.now();
    const out = redEyeRemove(s, {});
    const dt = Date.now() - t0;
    expect(out.image.width).toBe(1000);
    expect(dt).toBeLessThan(1200);
  });
});
