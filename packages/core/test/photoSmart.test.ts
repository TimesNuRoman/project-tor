import { describe, expect, it } from 'vitest';
import {
  alphaBounds,
  applyBackgroundMatte,
  objectShadow,
  smartColorCorrect,
  smartRemoveBackground,
  transparentShare
} from '../src/photoSmart';
import type { PixelImage } from '../src/photo';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { photoSteps } from '../src/plugins';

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

function alphaAt(im: PixelImage, x: number, y: number): number {
  return im.data[(y * im.width + x) * 4 + 3];
}

function meanLum(im: PixelImage): number {
  let s = 0;
  let n = 0;
  for (let p = 0; p < im.width * im.height; p++) {
    const i = p * 4;
    if (im.data[i + 3] < 128) continue;
    s += 0.2126 * im.data[i] + 0.7152 * im.data[i + 1] + 0.0722 * im.data[i + 2];
    n++;
  }
  return n ? s / n : 0;
}

describe('умное удаление фона', () => {
  it('снимает однотонный фон, объект остаётся нетронутым', () => {
    const src = img(20, 20, (x, y) => {
      const inner = x >= 6 && x <= 13 && y >= 6 && y <= 13;
      return inner ? [30, 60, 200, 255] : [245, 245, 245, 255];
    });
    const out = smartRemoveBackground(src);
    expect(alphaAt(out, 0, 0)).toBe(0);
    expect(alphaAt(out, 19, 19)).toBe(0);
    expect(alphaAt(out, 10, 10)).toBe(255);
    expect(out.data[(10 * 20 + 10) * 4 + 2]).toBe(200);
    // исходник не изменён
    expect(alphaAt(src, 0, 0)).toBe(255);
  });

  it('убирает фон из двух разных цветов (небо и земля)', () => {
    const src = img(30, 30, (x, y) => {
      const obj = x >= 12 && x <= 17 && y >= 12 && y <= 17;
      if (obj) return [200, 30, 30, 255];
      return y < 15 ? [170, 205, 240, 255] : [235, 225, 205, 255];
    });
    const out = smartRemoveBackground(src);
    expect(alphaAt(out, 0, 0)).toBe(0); // небо
    expect(alphaAt(out, 0, 29)).toBe(0); // земля
    expect(alphaAt(out, 29, 0)).toBe(0);
    expect(alphaAt(out, 29, 29)).toBe(0);
    expect(alphaAt(out, 14, 14)).toBe(255);
  });

  it('не боится шума на фоне', () => {
    let seed = 1;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };
    const src = img(24, 24, (x, y) => {
      const obj = x >= 8 && x <= 15 && y >= 8 && y <= 15;
      if (obj) return [20, 150, 90, 255];
      const n = rnd() * 7;
      return [230 + n, 230 + n, 230 + n, 255];
    });
    const out = smartRemoveBackground(src);
    expect(alphaAt(out, 0, 0)).toBe(0);
    expect(alphaAt(out, 23, 23)).toBe(0);
    expect(alphaAt(out, 11, 11)).toBe(255);
  });

  it('оставляет объект, упирающийся в нижний край кадра (одежда, кресло)', () => {
    const src = img(20, 20, (x, y) => {
      const obj = x >= 6 && x <= 13 && y >= 12;
      return obj ? [35, 35, 40, 255] : [250, 250, 250, 255];
    });
    const out = smartRemoveBackground(src);
    expect(alphaAt(out, 9, 16)).toBe(255); // объект у нижнего края
    expect(alphaAt(out, 2, 10)).toBe(0); // фон
    expect(alphaAt(out, 18, 18)).toBe(0);
  });
});

describe('умная коррекция цвета', () => {
  it('поднимает тёмный кадр', () => {
    const src = img(16, 16, (x, y) => [50 + x, 55 + y, 60 + x, 255]);
    const out = smartColorCorrect(src);
    expect(meanLum(out)).toBeGreaterThan(meanLum(src) + 15);
  });

  it('убирает тёплый завал — красный и синий сближаются', () => {
    const src = img(16, 16, (x, y) => [210, 160 + (x % 4), 110 + (y % 4), 255]);
    const ratio = (im: PixelImage) => {
      let r = 0;
      let b = 0;
      for (let p = 0; p < im.width * im.height; p++) {
        r += im.data[p * 4];
        b += im.data[p * 4 + 2];
      }
      return r / Math.max(1, b);
    };
    const before = ratio(src);
    const out = smartColorCorrect(src);
    expect(ratio(out)).toBeLessThan(before);
  });

  it('не портит прозрачные пиксели', () => {
    const src = img(10, 10, (x) => (x < 5 ? [120, 130, 140, 255] : [0, 0, 0, 0]));
    const out = smartColorCorrect(src);
    expect(alphaAt(out, 7, 5)).toBe(0);
    expect(out.data[(5 * 10 + 7) * 4]).toBe(0);
  });

  it('нулевая сила — картинка не меняется', () => {
    const src = img(8, 8, () => [100, 120, 140, 255]);
    const out = smartColorCorrect(src, { strength: 0 });
    expect(out.data).toEqual(src.data);
  });
});

describe('умная тень объекта', () => {
  it('добавляет тень под вырезанным объектом и расширяет холст', () => {
    const src = img(40, 40, (x, y) => {
      const obj = x >= 12 && x <= 27 && y >= 12 && y <= 27;
      return obj ? [220, 60, 40, 255] : [0, 0, 0, 0];
    });
    const out = objectShadow(src, { dx: 0, dy: 4, blur: 4, opacity: 0.5 });
    expect(out.width).toBeGreaterThan(src.width);
    expect(out.height).toBeGreaterThan(src.height);
    // объект на месте
    const cx = Math.round((out.width - src.width) / 2) + 20;
    const cy = Math.round((out.height - src.height) / 2) + 20;
    const ci = (cy * out.width + cx) * 4;
    expect(out.data[ci]).toBe(220);
    expect(out.data[ci + 3]).toBe(255);
    // под нижней кромкой объекта — тень (тёмная, полупрозрачная)
    const margin = (out.width - src.width) / 2;
    const belowY = margin + 27 + 4 + 2;
    const bi = (belowY * out.width + margin + 20) * 4;
    expect(out.data[bi + 3]).toBeGreaterThan(10);
    expect(out.data[bi]).toBeLessThan(80);
  });

  it('непрозрачную картинку не трогает', () => {
    const src = img(16, 16, () => [100, 100, 100, 255]);
    const out = objectShadow(src);
    expect(out.width).toBe(16);
    expect(out.height).toBe(16);
    expect(out.data[3]).toBe(255);
  });

  it('считает долю прозрачности и границы объекта', () => {
    const src = img(10, 10, (x, y) =>
      x >= 2 && x <= 5 && y >= 3 && y <= 6 ? [255, 0, 0, 255] : [0, 0, 0, 0]
    );
    expect(transparentShare(src)).toBeCloseTo(0.84, 2);
    expect(alphaBounds(src)).toEqual({ x: 2, y: 3, w: 4, h: 4 });
  });
});

describe('встроенные умные плагины', () => {
  it('умное удаление фона, коррекция цвета и тень объекта есть в библиотеке', () => {
    const bg = BUILTIN_PLUGINS.find((p) => p.id === 'plug_smart_bg');
    const color = BUILTIN_PLUGINS.find((p) => p.id === 'plug_smart_color');
    const shadow = BUILTIN_PLUGINS.find((p) => p.id === 'plug_object_shadow');
    expect(bg && photoSteps(bg.ops).some((s) => s.action === 'smart_bg')).toBe(true);
    expect(color && photoSteps(color.ops).some((s) => s.action === 'auto_color')).toBe(true);
    expect(shadow && photoSteps(shadow.ops).some((s) => s.action === 'object_shadow')).toBe(true);
    expect(bg?.name).toBe('Умное удаление фона');
    expect(color?.name).toBe('Умная коррекция цвета');
    expect(shadow?.name).toBe('Умная тень объекта');
  });
});


const cutout = (w = 40, h = 40) =>
  img(w, h, (x, y) => {
    const obj = x >= 12 && x <= 27 && y >= 12 && y <= 27;
    return obj ? [220, 60, 40, 255] : [0, 0, 0, 0];
  });

describe('пустые и вырожденные картинки', () => {
  const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };

  it('пустое изображение не роняет операции и остаётся пустым', () => {
    for (const fn of [smartRemoveBackground, smartColorCorrect, objectShadow]) {
      const out = fn(empty);
      expect(out.width).toBe(0);
      expect(out.height).toBe(0);
      expect(out.data.length).toBe(0);
    }
    expect(transparentShare(empty)).toBe(0);
    expect(alphaBounds(empty)).toBeNull();
  });

  it('изображение 1×1 возвращается без изменений', () => {
    const one = img(1, 1, () => [10, 20, 30, 255]);
    expect(Array.from(smartRemoveBackground(one).data)).toEqual(Array.from(one.data));
    expect(Array.from(smartColorCorrect(one).data)).toEqual(Array.from(one.data));
    expect(Array.from(objectShadow(one).data)).toEqual(Array.from(one.data));
    expect(transparentShare(one)).toBe(0);
    expect(alphaBounds(one)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('полностью прозрачное изображение остаётся прозрачным', () => {
    const clear = img(10, 10, () => [0, 0, 0, 0]);
    const bgOut = smartRemoveBackground(clear);
    for (let p = 0; p < 100; p++) expect(bgOut.data[p * 4 + 3]).toBe(0);
    expect(Array.from(smartColorCorrect(clear).data)).toEqual(Array.from(clear.data));
    expect(Array.from(objectShadow(clear).data)).toEqual(Array.from(clear.data));
    expect(transparentShare(clear)).toBe(1);
    expect(alphaBounds(clear)).toBeNull();
  });

  it('однотонная непрозрачная картинка: фон снимается целиком, тень не строится', () => {
    const flat = img(20, 20, () => [120, 130, 140, 255]);
    const bgOut = smartRemoveBackground(flat);
    for (let p = 0; p < 400; p++) expect(bgOut.data[p * 4 + 3]).toBe(0);
    // коррекция не падает и держит каналы в диапазоне
    const colorOut = smartColorCorrect(flat);
    expect(colorOut.data.length).toBe(flat.data.length);
    expect(alphaAt(colorOut, 0, 0)).toBe(255);
    // непрозрачную картинку тень не трогает
    expect(Array.from(objectShadow(flat).data)).toEqual(Array.from(flat.data));
  });

  it('пороговые значения альфы для transparentShare и alphaBounds', () => {
    const src = img(2, 1, (x) => (x === 0 ? [1, 2, 3, 7] : [4, 5, 6, 128]));
    expect(transparentShare(src)).toBeCloseTo(0.5, 6);
    expect(alphaBounds(src)).toEqual({ x: 1, y: 0, w: 1, h: 1 });
  });
});

describe('опции: NaN, дроби и выход за диапазон', () => {
  it('NaN-опции удаления фона дают тот же результат, что значения по умолчанию', () => {
    const src = img(20, 20, (x, y) => {
      const inner = x >= 6 && x <= 13 && y >= 6 && y <= 13;
      return inner ? [30, 60, 200, 255] : [245, 245, 245, 255];
    });
    const byDefault = smartRemoveBackground(src);
    for (const opts of [
      { tolerance: NaN },
      { feather: NaN },
      { tolerance: NaN, feather: NaN, defringe: undefined }
    ]) {
      expect(Array.from(smartRemoveBackground(src, opts).data)).toEqual(Array.from(byDefault.data));
    }
  });

  it('tolerance насыщается на 0 и 100, дробный feather округляется', () => {
    const src = img(20, 20, (x, y) => {
      const inner = x >= 6 && x <= 13 && y >= 6 && y <= 13;
      return inner ? [30, 60, 200, 255] : [245, 245, 245, 255];
    });
    const data = (opts: Parameters<typeof smartRemoveBackground>[1]) =>
      Array.from(smartRemoveBackground(src, opts).data);
    expect(data({ tolerance: 1000 })).toEqual(data({ tolerance: 100 }));
    expect(data({ tolerance: Infinity })).toEqual(data({ tolerance: 100 }));
    expect(data({ tolerance: -100 })).toEqual(data({ tolerance: 0 }));
    expect(data({ feather: 2.4 })).toEqual(data({ feather: 2 }));
    expect(data({ feather: 2.6 })).toEqual(data({ feather: 3 }));
    expect(data({ feather: 100 })).toEqual(data({ feather: 6 }));
    expect(data({ feather: Infinity })).toEqual(data({ feather: 6 }));
    expect(data({ feather: -5 })).toEqual(data({ feather: 0 }));
  });

  it('defringe: false оставляет цвет пикселей исходным', () => {
    const src = img(20, 20, (x, y) => {
      const inner = x >= 6 && x <= 13 && y >= 6 && y <= 13;
      return inner ? [30, 60, 200, 255] : [245, 245, 245, 255];
    });
    const out = smartRemoveBackground(src, { defringe: false });
    for (let p = 0; p < 400; p++) {
      expect(out.data[p * 4]).toBe(src.data[p * 4]);
      expect(out.data[p * 4 + 1]).toBe(src.data[p * 4 + 1]);
      expect(out.data[p * 4 + 2]).toBe(src.data[p * 4 + 2]);
    }
  });

  it('NaN-сила коррекции цвета равна значению по умолчанию, Infinity упирается в 1', () => {
    const src = img(16, 16, (x, y) => [50 + x, 55 + y, 60 + x, 255]);
    const byDefault = smartColorCorrect(src);
    expect(Array.from(smartColorCorrect(src, { strength: NaN }).data)).toEqual(
      Array.from(byDefault.data)
    );
    expect(Array.from(smartColorCorrect(src, { strength: Infinity }).data)).toEqual(
      Array.from(smartColorCorrect(src, { strength: 1 }).data)
    );
    expect(Array.from(smartColorCorrect(src, { strength: -1 }).data)).toEqual(
      Array.from(src.data)
    );
  });

  it('vibrance: false не усиливает приглушённые цвета сильнее обычного режима', () => {
    const src = img(16, 16, (x, y) => [140, 145 + (x % 3), 160 + (y % 3), 255]);
    const spread = (im: PixelImage) => {
      let s = 0;
      for (let p = 0; p < im.width * im.height; p++) {
        const i = p * 4;
        s += Math.max(im.data[i], im.data[i + 1], im.data[i + 2]) -
          Math.min(im.data[i], im.data[i + 1], im.data[i + 2]);
      }
      return s;
    };
    expect(spread(smartColorCorrect(src, { vibrance: false }))).toBeLessThanOrEqual(
      spread(smartColorCorrect(src))
    );
  });

  it('NaN и бесконечные опции тени не ломают результат', () => {
    const src = cutout();
    const byDefault = objectShadow(src);
    const same = (opts: Parameters<typeof objectShadow>[1]) =>
      Array.from(objectShadow(src, opts).data);
    expect(same({ dx: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ dy: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ blur: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ opacity: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ blur: Infinity })).toEqual(Array.from(byDefault.data));
    expect(same({ dx: Infinity })).toEqual(Array.from(byDefault.data));
    expect(same({ opacity: Infinity })).toEqual(same({ opacity: 1 }));
    expect(same({ opacity: -5 })).toEqual(same({ opacity: 0 }));
  });

  it('нулевая прозрачность тени: тень не появляется, объект на месте', () => {
    const src = cutout();
    const out = objectShadow(src, { dx: 0, dy: 4, blur: 4, opacity: 0 });
    const margin = (out.width - src.width) / 2;
    const below = ((margin + 27 + 4 + 2) * out.width + margin + 20) * 4;
    expect(out.data[below + 3]).toBe(0);
    const center = ((margin + 20) * out.width + margin + 20) * 4;
    expect(out.data[center + 3]).toBe(255);
  });

  it('абсурдно большие blur/dx/dy не роняют тень и не раздувают холст', () => {
    const src = cutout();
    for (const opts of [
      { blur: 1e9 },
      { blur: 1e6, dx: 1e6, dy: -1e6 },
      { dx: 1e9, dy: 1e9 },
      { dx: -1e9, blur: 1e308 },
      { dx: 0, dy: 0, blur: 0 },
      { dx: -100, dy: -100, blur: 100 }
    ]) {
      const out = objectShadow(src, opts);
      expect(Number.isFinite(out.width)).toBe(true);
      expect(Number.isFinite(out.height)).toBe(true);
      expect(out.width).toBeGreaterThan(0);
      expect(out.height).toBeGreaterThan(0);
      expect(out.width).toBeLessThan(400);
      expect(out.height).toBeLessThan(400);
      expect(out.data.length).toBe(out.width * out.height * 4);
    }
  });

  it('нестроковый и битый цвет тени не роняет вызов', () => {
    const src = cutout();
    for (const color of [123 as unknown as string, '#zzzzzz', '', 'rgba(300,-5,10)']) {
      const out = objectShadow(src, { dx: 0, dy: 4, blur: 4, opacity: 0.5, color });
      const margin = (out.width - src.width) / 2;
      const below = ((margin + 27 + 4 + 2) * out.width + margin + 20) * 4;
      expect(out.data[below + 3]).toBeGreaterThan(10);
      expect(out.data[below]).toBeLessThanOrEqual(255);
    }
  });
});

describe('автоуровни: нулевой перцентиль по засвеченным чёрным', () => {
  it('если 0.5% яркости попадает в нулевой бин, lo остаётся нулём', () => {
    const src = img(12, 12, (x, y) =>
      x < 4 ? [0, 0, 0, 255] : [30 + x * 8, 60 + y * 5, 90 + y * 4, 255]
    );
    const out = smartColorCorrect(src);
    // чёрные остаются чёрными
    expect([out.data[0], out.data[1], out.data[2]]).toEqual([0, 0, 0]);
    // значения получены при lo = 0 (раньше lo сдвигалось на 1)
    const px = (x: number, y: number) => Array.from(out.data.slice((y * 12 + x) * 4, (y * 12 + x) * 4 + 3));
    expect(px(4, 7)).toEqual([106, 185, 187]);
    expect(px(9, 7)).toEqual([204, 192, 194]);
  });
});

describe('тень в процентах от размера объекта', () => {
  const objectOf = (base: number) => {
    const pad = 4;
    const size = base + pad * 2;
    return img(size, size, (x, y) => {
      const inner = x >= pad && x < pad + base && y >= pad && y < pad + base;
      return inner ? [220, 60, 40, 255] : [0, 0, 0, 0];
    });
  };

  const sameBytes = (a: PixelImage, b: PixelImage): boolean => {
    if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
    return true;
  };

  it('дефолты через проценты совпадают со старыми 0 / 5% / 3.5% в пикселях', () => {
    for (const base of [8, 9, 16, 24, 33, 64, 100, 128, 256, 512]) {
      const src = objectOf(base);
      const byDefault = objectShadow(src);
      const byPct = objectShadow(src, { dxPct: 0, dyPct: 5, blurPct: 3.5 });
      const byPx = objectShadow(src, {
        dx: 0,
        dy: Math.round(base * 0.05),
        blur: Math.max(0, Math.round(base * 0.035))
      });
      expect(byPct.width).toBe(byDefault.width);
      expect(byPct.height).toBe(byDefault.height);
      expect(byPx.width).toBe(byDefault.width);
      expect(byPx.height).toBe(byDefault.height);
      expect(sameBytes(byPct, byDefault)).toBe(true);
      expect(sameBytes(byPx, byDefault)).toBe(true);
    }
  });

  it('явные dx/dy/blur в пикселях имеют приоритет над процентами', () => {
    const src = cutout();
    const explicit = objectShadow(src, { dx: 7, dy: 3, blur: 2 });
    const withPct = objectShadow(src, { dx: 7, dy: 3, blur: 2, dxPct: 40, dyPct: 40, blurPct: 40 });
    expect(Array.from(withPct.data)).toEqual(Array.from(explicit.data));
    expect(withPct.width).toBe(explicit.width);
    expect(withPct.height).toBe(explicit.height);
    const other = objectShadow(src, { dxPct: 40, dyPct: 40, blurPct: 40 });
    expect(other.height).not.toBe(explicit.height);
  });

  it('проценты масштабируются с размером объекта', () => {
    const small = objectShadow(objectOf(20), { dxPct: 0, dyPct: 20, blurPct: 0 });
    const big = objectShadow(objectOf(80), { dxPct: 0, dyPct: 20, blurPct: 0 });
    expect((small.width - 28) / 2).toBe(6); // dy = 4 px + запас 2
    expect((big.width - 88) / 2).toBe(18); // dy = 16 px + запас 2
  });

  it('сдвиг по X меняет сторону тени', () => {
    const src = cutout();
    const left = objectShadow(src, { dxPct: -10, dyPct: 5, blurPct: 0 });
    const right = objectShadow(src, { dxPct: 10, dyPct: 5, blurPct: 0 });
    expect(left.width).toBe(right.width);
    expect(Array.from(left.data)).not.toEqual(Array.from(right.data));
  });

  it('NaN и крайние значения процентов: NaN → дефолт, blurPct 0..50, dxPct ±50', () => {
    const src = cutout();
    const byDefault = objectShadow(src);
    const same = (opts: Parameters<typeof objectShadow>[1]) =>
      Array.from(objectShadow(src, opts).data);
    expect(same({ dxPct: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ dyPct: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ blurPct: NaN })).toEqual(Array.from(byDefault.data));
    expect(same({ blurPct: -5 })).toEqual(same({ blurPct: 0 }));
    expect(same({ blurPct: 999 })).toEqual(same({ blurPct: 50 }));
    expect(same({ dxPct: 999 })).toEqual(same({ dxPct: 50 }));
    expect(same({ dxPct: -999 })).toEqual(same({ dxPct: -50 }));
    expect(same({ dyPct: 999 })).toEqual(same({ dyPct: 50 }));
  });

  it('при blurPct 50 отступ не превышает marginCap', () => {
    const src = cutout();
    const out = objectShadow(src, { blurPct: 50, dyPct: 50 });
    const cap = Math.max(64, Math.round(Math.max(src.width, src.height) * 0.25));
    expect(out.width).toBeLessThanOrEqual(src.width + cap * 2);
    expect(out.height).toBeLessThanOrEqual(src.height + cap * 2);
  });

  it('невалидный цвет тени заменяется на чёрный', () => {
    const src = cutout();
    const black = Array.from(objectShadow(src, { color: '#000000' }).data);
    for (const bad of ['', '#zzzzzz', 'синий', undefined, 123 as unknown as string]) {
      expect(Array.from(objectShadow(src, { color: bad }).data)).toEqual(black);
    }
    expect(Array.from(objectShadow(src, { color: '#ffffff' }).data)).not.toEqual(black);
  });
});

describe('детерминированность', () => {
  it('повторные вызовы дают побайтно одинаковый результат', () => {
    const make = () =>
      img(30, 30, (x, y) => {
        const obj = x >= 12 && x <= 17 && y >= 12 && y <= 17;
        if (obj) return [200, 30, 30, 255];
        return y < 15 ? [170, 205, 240, 255] : [235, 225, 205, 255];
      });
    expect(Array.from(smartRemoveBackground(make(), { tolerance: 10 }).data)).toEqual(
      Array.from(smartRemoveBackground(make(), { tolerance: 10 }).data)
    );
    expect(Array.from(smartColorCorrect(make()).data)).toEqual(
      Array.from(smartColorCorrect(make()).data)
    );
    expect(Array.from(objectShadow(cutout(), { blur: 3, dy: 2 }).data)).toEqual(
      Array.from(objectShadow(cutout(), { blur: 3, dy: 2 }).data)
    );
  });
});

describe('наложение готовой маски (нейросеть)', () => {
  const cut = () =>
    img(10, 10, (x, y) => {
      const inside = x >= 3 && x <= 6 && y >= 3 && y <= 6;
      return inside ? [200, 30, 30, 255] : [250, 250, 250, 255];
    });

  it('маска 1 — объект, 0 — фон; исходник не меняется', () => {
    const src = cut();
    const matte = new Float32Array(100);
    for (let y = 3; y <= 6; y++) for (let x = 3; x <= 6; x++) matte[y * 10 + x] = 1;
    const out = applyBackgroundMatte(src, matte);
    expect(out.data[(0 * 10 + 0) * 4 + 3]).toBe(0);
    expect(out.data[(9 * 10 + 9) * 4 + 3]).toBe(0);
    expect(out.data[(4 * 10 + 4) * 4 + 3]).toBe(255);
    expect(out.data[(4 * 10 + 4) * 4]).toBe(200);
    expect(src.data[3]).toBe(255);
  });

  it('полупрозрачная маска даёт промежуточную альфу', () => {
    const src = cut();
    const matte = new Float32Array(100).fill(0.4);
    const out = applyBackgroundMatte(src, matte, { defringe: false });
    expect(out.data[(5 * 10 + 5) * 4 + 3]).toBe(Math.round(0.4 * 255));
  });

  it('NaN, Infinity и мусор в маске не ломают результат', () => {
    const src = cut();
    const matte = new Float32Array(100);
    matte[10] = NaN;
    matte[11] = Infinity;
    matte[12] = -5;
    matte[4 * 10 + 4] = 1;
    const out = applyBackgroundMatte(src, matte);
    for (let p = 0; p < 100; p++) {
      const a = out.data[p * 4 + 3];
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(255);
    }
    expect(out.data[(1 * 10 + 0) * 4 + 3]).toBe(0);
    expect(out.data[(1 * 10 + 1) * 4 + 3]).toBe(0);
    expect(out.data[(4 * 10 + 4) * 4 + 3]).toBe(255);
  });

  it('короткая или отсутствующая маска — картинка не меняется', () => {
    const src = cut();
    expect(Array.from(applyBackgroundMatte(src, new Float32Array(10)).data)).toEqual(Array.from(src.data));
    expect(
      Array.from(applyBackgroundMatte(src, undefined as unknown as Float32Array).data)
    ).toEqual(Array.from(src.data));
  });

  it('defringe снимает цвет фона с полупрозрачного края', () => {
    // пиксель на краю: 50% красного объекта (200,20,20) и 50% белого фона (250,250,250)
    const src = img(8, 8, (x, y) => (x === 4 && y === 4 ? [225, 135, 135, 255] : [250, 250, 250, 255]));
    const matte = new Float32Array(64);
    matte[4 * 8 + 4] = 0.5;
    const out = applyBackgroundMatte(src, matte, { defringe: true });
    const i = (4 * 8 + 4) * 4;
    expect(out.data[i + 3]).toBe(Math.round(0.5 * 255));
    expect(Math.abs(out.data[i] - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(out.data[i + 1] - 20)).toBeLessThanOrEqual(2);
    expect(Math.abs(out.data[i + 2] - 20)).toBeLessThanOrEqual(2);
    const raw = applyBackgroundMatte(src, matte, { defringe: false });
    expect(raw.data[i]).toBe(225);
  });
});
