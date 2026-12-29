import { describe, expect, it } from 'vitest';
import type { PixelImage } from '../src/photo';
import { focusEffect, portraitBlur, subjectMask } from '../src/photoFocus';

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

function lum(im: PixelImage, x: number, y: number): number {
  const p = px(im, x, y);
  return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
}

function variance(values: number[]): number {
  const n = values.length;
  if (!n) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  return values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
}

/** Пёстрая текстура без случайности: различается и по x, и по y. */
function texture(w: number, h: number): PixelImage {
  return img(w, h, (x, y) => {
    const v = 90 + ((x * 53 + y * 31 + ((x ^ y) % 7) * 11) % 110);
    return [v, v, v, 255];
  });
}

describe('subjectMask', () => {
  it('синий фон и красный квадрат: квадрат — субъект, фон — нет', () => {
    const src = img(60, 60, (x, y) =>
      x >= 20 && x < 40 && y >= 20 && y < 40 ? [220, 30, 30, 255] : [20, 40, 200, 255]
    );
    const m = subjectMask(src, { edge: 0.5 });
    expect(m.length).toBe(3600);
    expect(m[30 * 60 + 30]).toBeGreaterThan(0.9);
    expect(m[5 * 60 + 5]).toBeLessThan(0.05);
    expect(m[55 * 60 + 55]).toBeLessThan(0.05);
  });

  it('прозрачная картинка с квадратом: субъект равен альфе', () => {
    const src = img(60, 60, (x, y) =>
      x >= 15 && x < 45 && y >= 15 && y < 45 ? [200, 100, 50, 255] : [0, 0, 0, 0]
    );
    const m = subjectMask(src, { edge: 0 });
    // Внутри (вдали от края) — единица, снаружи — ноль.
    expect(m[30 * 60 + 30]).toBeCloseTo(1, 3);
    expect(m[2 * 60 + 2]).toBeCloseTo(0, 3);
  });

  it('эллипс-субъект с мягким краем', () => {
    const src = img(60, 60, () => [100, 100, 100, 255]);
    const m = subjectMask(src, { subject: 'ellipse', x: 10, y: 10, w: 40, h: 40, coord: 'px', edge: 0.9 });
    expect(m.length).toBe(3600);
    expect(m[30 * 60 + 30]).toBeGreaterThan(0.95);
    expect(m[2 * 60 + 2]).toBe(0);
    // На границе эллипса маска полупрозрачная — край мягкий.
    let soft = 0;
    for (let x = 0; x < 60; x++) {
      const v = m[30 * 60 + x];
      if (v > 0.05 && v < 0.95) soft++;
    }
    expect(soft).toBeGreaterThan(2);
  });

  it('постоянная картинка даёт пустую маску', () => {
    const src = img(30, 30, () => [120, 140, 160, 255]);
    const m = subjectMask(src);
    let mx = 0;
    for (let i = 0; i < m.length; i++) mx = Math.max(mx, m[i]);
    expect(mx).toBeLessThan(0.05);
  });
});

describe('portraitBlur', () => {
  const subjectOpts = { subject: 'ellipse' as const, x: 20, y: 20, w: 20, h: 20, coord: 'px' as const, edge: 0 };

  it('размывает фон, центр субъекта остаётся побайтно равным исходнику', () => {
    const src = texture(60, 60);
    const out = portraitBlur(src, { blur: 20, bokeh: 0, subject: subjectOpts.subject, x: 20, y: 20, w: 20, h: 20, coord: 'px', edge: 0 });
    expect(out.skipped).toBeUndefined();
    expect(out.image.width).toBe(60);
    // Центр субъекта не тронут.
    expect(px(out.image, 30, 30)).toEqual(px(src, 30, 30));
    // Дисперсия фона упала.
    const bgBefore: number[] = [];
    const bgAfter: number[] = [];
    for (let y = 2; y < 60; y += 2) {
      for (let x = 2; x < 60; x += 2) {
        if (Math.hypot(x - 30, y - 30) < 18) continue;
        bgBefore.push(lum(src, x, y));
        bgAfter.push(lum(out.image, x, y));
      }
    }
    expect(variance(bgAfter)).toBeLessThan(variance(bgBefore) * 0.7);
  });

  it('нет тёмного ореола рядом с белым субъектом', () => {
    const src = img(60, 60, (x, y) => {
      const inSubj = Math.hypot(x - 30, y - 30) < 14;
      return inSubj ? [255, 255, 255, 255] : [100, 100, 100, 255];
    });
    const out = portraitBlur(src, { blur: 20, bokeh: 0, subject: 'ellipse', x: 16, y: 16, w: 28, h: 28, coord: 'px', edge: 0 });
    // Средняя яркость фона.
    let sum = 0;
    let n = 0;
    for (let y = 0; y < 60; y++) {
      for (let x = 0; x < 60; x++) {
        if (Math.hypot(x - 30, y - 30) < 24) continue;
        sum += lum(out.image, x, y);
        n++;
      }
    }
    const meanBg = sum / n;
    expect(meanBg).toBeCloseTo(100, 0);
    // Пиксель сразу за контуром субъекта не темнее среднего фона.
    const near = lum(out.image, 30, 12);
    expect(near).toBeGreaterThanOrEqual(meanBg - 3);
  });

  it('blur=0 — копия со skipped', () => {
    const src = texture(30, 30);
    const out = portraitBlur(src, { blur: 0 });
    expect(out.skipped).toBe('blur=0');
    expect(hashImage(out.image)).toBe(hashImage(src));
  });

  it('полностью прозрачная — skipped', () => {
    const src = img(30, 30, () => [200, 100, 50, 0]);
    const out = portraitBlur(src, { blur: 10 });
    expect(out.skipped).toBeTruthy();
    expect(hashImage(out.image)).toBe(hashImage(src));
  });

  it('постоянная картинка — субъект не найден, skipped', () => {
    const src = img(40, 40, () => [120, 140, 160, 255]);
    const out = portraitBlur(src, { blur: 14 });
    expect(out.skipped).toBeTruthy();
    expect(hashImage(out.image)).toBe(hashImage(src));
  });
});

describe('боке', () => {
  function dots(): PixelImage {
    return img(60, 60, (x, y) => {
      const dot = (Math.abs(x - 15) <= 1 && Math.abs(y - 15) <= 1) || (Math.abs(x - 45) <= 1 && Math.abs(y - 15) <= 1);
      if (dot) return [255, 255, 255, 255];
      return [128, 128, 128, 255];
    });
  }
  const opts = (bokeh: number, bokehBright = 0.6) => ({
    blur: 16,
    bokeh,
    bokehBright,
    subject: 'ellipse' as const,
    x: 0,
    y: 40,
    w: 10,
    h: 10,
    coord: 'px' as const,
    edge: 0
  });

  it('боке усиливает яркие точки и меняет фон', () => {
    const src = dots();
    const gauss = portraitBlur(src, opts(0));
    const bok = portraitBlur(src, opts(1));
    expect(gauss.skipped).toBeUndefined();
    expect(bok.skipped).toBeUndefined();
    // Пиксель рядом с яркой точкой при боке ярче.
    const g = lum(gauss.image, 18, 15);
    const b = lum(bok.image, 18, 15);
    expect(b).toBeGreaterThan(g);
    expect(hashImage(gauss.image)).not.toBe(hashImage(bok.image));
  });

  it('bokehBright усиливает блики, переход по bokeh монотонен', () => {
    const src = dots();
    const bright0 = portraitBlur(src, opts(1, 0));
    const bright1 = portraitBlur(src, opts(1, 1));
    expect(lum(bright1.image, 18, 15)).toBeGreaterThan(lum(bright0.image, 18, 15));
    let prev = -1;
    for (const k of [0, 0.25, 0.5, 0.75, 1]) {
      const v = lum(portraitBlur(src, opts(k)).image, 18, 15);
      expect(v).toBeGreaterThanOrEqual(prev - 0.01);
      prev = v;
    }
  });

  it('детерминизм', () => {
    const src = dots();
    const a = portraitBlur(src, opts(0.7));
    const b = portraitBlur(src, opts(0.7));
    expect(hashImage(a.image)).toBe(hashImage(b.image));
  });
});

describe('depth', () => {
  it('angle 90: верх в фокусе, низ размыт', () => {
    const src = texture(60, 60);
    const out = focusEffect(src, { mode: 'depth', blur: 10, angle: 90, from: 0.4, to: 0.9, bokeh: 0 });
    expect(out.skipped).toBeUndefined();
    expect(px(out.image, 30, 0)).toEqual(px(src, 30, 0));
    expect(px(out.image, 30, 1)).toEqual(px(src, 30, 1));
    expect(px(out.image, 30, 59)).not.toEqual(px(src, 30, 59));
    // Дисперсия в нижней части упала.
    const before: number[] = [];
    const after: number[] = [];
    for (let x = 0; x < 60; x++) {
      before.push(lum(src, x, 55));
      after.push(lum(out.image, x, 55));
    }
    expect(variance(after)).toBeLessThan(variance(before) * 0.8);
  });

  it('from=to не делит на ноль и не даёт NaN', () => {
    const src = texture(30, 30);
    const out = focusEffect(src, { mode: 'depth', blur: 8, angle: 0, from: 0.5, to: 0.5 });
    expect(out.image.width).toBe(30);
    for (let i = 0; i < out.image.data.length; i++) expect(Number.isFinite(out.image.data[i])).toBe(true);
  });

  it('blur=0 — копия со skipped', () => {
    const src = texture(30, 30);
    const out = focusEffect(src, { mode: 'depth', blur: 0 });
    expect(out.skipped).toBe('blur=0');
    expect(hashImage(out.image)).toBe(hashImage(src));
  });
});

describe('motion', () => {
  function stripes(w: number, h: number): PixelImage {
    // Период 3 по обеим осям, чтобы шаг сэмплов ядра (2 px) не попадал
    // в ту же фазу полос и не давал ложного «несмазанного» результата.
    return img(w, h, (x, y) => {
      const fx = x % 3 === 0 ? 50 : x % 3 === 1 ? -20 : -30;
      const fy = y % 3 === 0 ? 25 : y % 3 === 1 ? -10 : -15;
      const v = 128 + fx + fy;
      return [v, v, v, 255];
    });
  }

  function contrastX(im: PixelImage, y: number): number {
    const vals: number[] = [];
    for (let x = 10; x < 50; x++) vals.push(lum(im, x, y));
    return variance(vals);
  }
  function contrastY(im: PixelImage, x: number): number {
    const vals: number[] = [];
    for (let y = 10; y < 50; y++) vals.push(lum(im, x, y));
    return variance(vals);
  }

  it('angle 0: горизонтальный контраст падает, вертикальный сохраняется', () => {
    const src = stripes(60, 60);
    const out = focusEffect(src, { mode: 'motion', angle: 0, length: 20 });
    expect(out.skipped).toBeUndefined();
    expect(contrastX(out.image, 30)).toBeLessThan(contrastX(src, 30) * 0.6);
    expect(contrastY(out.image, 30)).toBeGreaterThan(contrastY(src, 30) * 0.8);
  });

  it('angle 90 — наоборот', () => {
    const src = stripes(60, 60);
    const out = focusEffect(src, { mode: 'motion', angle: 90, length: 20 });
    expect(contrastY(out.image, 30)).toBeLessThan(contrastY(src, 30) * 0.6);
    expect(contrastX(out.image, 30)).toBeGreaterThan(contrastX(src, 30) * 0.8);
  });

  it('length 0 — копия со skipped', () => {
    const src = stripes(30, 30);
    const out = focusEffect(src, { mode: 'motion', length: 0 });
    expect(out.skipped).toBe('length=0');
    expect(hashImage(out.image)).toBe(hashImage(src));
  });
});

describe('zoom', () => {
  function rings(w: number, h: number): PixelImage {
    return img(w, h, (x, y) => {
      const d = Math.hypot(x - w / 2, y - h / 2);
      const v = Math.floor(d / 2) % 2 === 0 ? 200 : 60;
      return [v, v, v, 255];
    });
  }

  it('strength 0.5: центр близок к исходному, периферия размыта', () => {
    const src = rings(60, 60);
    const out = focusEffect(src, { mode: 'zoom', strength: 0.5, x: 50, y: 50 });
    expect(out.skipped).toBeUndefined();
    // Центр — неподвижная точка зума.
    expect(Math.abs(lum(out.image, 30, 30) - lum(src, 30, 30))).toBeLessThan(12);
    // Периферия — кольца размылись.
    const before: number[] = [];
    const after: number[] = [];
    for (let x = 40; x < 58; x++) {
      before.push(lum(src, x, 30));
      after.push(lum(out.image, x, 30));
    }
    expect(variance(after)).toBeLessThan(variance(before) * 0.8);
  });

  it('strength 0 — копия со skipped', () => {
    const src = rings(30, 30);
    const out = focusEffect(src, { mode: 'zoom', strength: 0 });
    expect(out.skipped).toBe('strength=0');
    expect(hashImage(out.image)).toBe(hashImage(src));
  });
});

describe('граничные случаи фокуса', () => {
  it('4×4 — skip для всех режимов', () => {
    const src = texture(4, 4);
    for (const mode of ['portrait', 'depth', 'motion', 'zoom'] as const) {
      const out = focusEffect(src, { mode, blur: 8, length: 16, strength: 0.5 });
      expect(out.skipped).toBeTruthy();
      expect(hashImage(out.image)).toBe(hashImage(src));
    }
  });

  it('NaN/Infinity опций и прозрачная картинка', () => {
    const src = texture(30, 30);
    const out = focusEffect(src, {
      mode: 'portrait',
      blur: Infinity,
      bokeh: NaN,
      bokehBright: Infinity,
      edge: NaN,
      x: NaN,
      y: NaN,
      w: Infinity,
      h: -Infinity
    });
    expect(out.image.width).toBe(30);
    for (let i = 0; i < out.image.data.length; i++) expect(Number.isFinite(out.image.data[i])).toBe(true);
    const clear = img(30, 30, () => [200, 100, 50, 0]);
    const z = focusEffect(clear, { mode: 'depth', blur: 10 });
    expect(z.skipped).toBeTruthy();
    expect(hashImage(z.image)).toBe(hashImage(clear));
  });

  it('альфа сохраняется при размытии фона', () => {
    const src = img(40, 40, (x, y) => (Math.hypot(x - 20, y - 20) < 8 ? [200, 100, 50, 255] : [0, 0, 0, 0]));
    const out = portraitBlur(src, { blur: 10, bokeh: 0 });
    expect(out.skipped).toBeUndefined();
    expect(px(out.image, 20, 20)[3]).toBe(255);
    expect(px(out.image, 2, 2)[3]).toBe(0);
  });
});

describe('производительность фокуса 1000×1000', () => {
  function big(n: number): PixelImage {
    return img(n, n, (x, y) => {
      const v = 60 + ((x * 31 + y * 17 + ((x * y) % 23) * 5) % 160);
      const inSubj = Math.hypot(x - n / 2, y - n / 2) < n * 0.3;
      return inSubj ? [220, 160, 130, 255] : [v, v, v, 255];
    });
  }

  it('portrait blur 20 bokeh 0.7', () => {
    const s = big(1000);
    const t0 = Date.now();
    const out = portraitBlur(s, { blur: 20, bokeh: 0.7, edge: 0.5 });
    const dt = Date.now() - t0;
    expect(out.skipped).toBeUndefined();
    expect(dt).toBeLessThan(6000);
  });

  it('depth', () => {
    const s = big(1000);
    const t0 = Date.now();
    const out = focusEffect(s, { mode: 'depth', blur: 14, bokeh: 0.3, angle: 90, from: 0.4, to: 0.9 });
    const dt = Date.now() - t0;
    expect(out.skipped).toBeUndefined();
    expect(dt).toBeLessThan(4000);
  });

  it('motion', () => {
    const s = big(1000);
    const t0 = Date.now();
    const out = focusEffect(s, { mode: 'motion', angle: 0, length: 32 });
    const dt = Date.now() - t0;
    expect(out.skipped).toBeUndefined();
    expect(dt).toBeLessThan(3000);
  });

  it('zoom', () => {
    const s = big(1000);
    const t0 = Date.now();
    const out = focusEffect(s, { mode: 'zoom', strength: 0.55, x: 50, y: 50 });
    const dt = Date.now() - t0;
    expect(out.skipped).toBeUndefined();
    expect(dt).toBeLessThan(3500);
  });
});
