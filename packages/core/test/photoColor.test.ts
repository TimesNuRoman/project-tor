import { describe, expect, it } from 'vitest';
import {
  hueDelta,
  hueOf,
  hueRotate,
  hsvToRgb,
  mixChannels,
  rgbToHsv,
  recolorHue,
  recolorMany,
  type Channel
} from '../src/photoColor';
import {
  FILTER_PRESETS,
  applyFilter,
  findFilter,
  type FilterPreset
} from '../src/photoFilters';
import { runTool } from '../src/tools';
import type { PixelImage } from '../src/photo';

/** Картинка из одного цвета. */
function solid(r: number, g: number, b: number, w = 4): PixelImage {
  const data = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return { data, width: w, height: w };
}

function at(img: PixelImage, x = 0, y = 0): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

/** Оттенок пикселя в градусах. */
function pixelHue(img: PixelImage, x = 0, y = 0): number {
  const [r, g, b] = at(img, x, y);
  return rgbToHsv(r, g, b).h;
}

describe('перевод цвета', () => {
  it('RGB → HSV → RGB сохраняет цвет', () => {
    for (const c of [
      [204, 32, 32],
      [32, 204, 32],
      [32, 32, 204],
      [240, 240, 240],
      [12, 90, 140]
    ]) {
      const h = rgbToHsv(c[0], c[1], c[2]);
      const back = hsvToRgb(h.h, h.s, h.v);
      expect(Math.round(back[0])).toBe(c[0]);
      expect(Math.round(back[1])).toBe(c[1]);
      expect(Math.round(back[2])).toBe(c[2]);
    }
  });

  it('оттенок зелёного около 120°, синего около 240°', () => {
    expect(hueOf('#00FF00')).toBeCloseTo(120, 0);
    expect(hueOf('#0000FF')).toBeCloseTo(240, 0);
  });

  it('разница оттенков идёт по короткой дуге', () => {
    expect(hueDelta(120, 240)).toBeCloseTo(120, 0);
    expect(hueDelta(240, 120)).toBeCloseTo(-120, 0);
  });
});

describe('поворот оттенка', () => {
  it('зелёный становится синим при сдвиге +120°', () => {
    const out = hueRotate(solid(0, 255, 0), 120);
    const [r, g, b] = at(out);
    // Синий доминирует, зелёный и красный — почти нет.
    expect(b).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
    expect(r).toBeLessThan(60);
  });

  it('сдвиг сохраняет светлоту и насыщенность', () => {
    const src = solid(0, 200, 0);
    const out = hueRotate(src, 90);
    const before = rgbToHsv(0, 200, 0);
    const after = rgbToHsv(at(out)[0], at(out)[1], at(out)[2]);
    expect(after.v).toBeCloseTo(before.v, 1);
    expect(after.s).toBeCloseTo(before.s, 1);
  });

  it('нулевой сдвиг ничего не меняет', () => {
    const src = solid(10, 20, 30);
    expect(at(hueRotate(src, 0))).toEqual(at(src));
  });
});

describe('выборочная перекраска', () => {
  it('зелёный перекрашивается в синий, остальное не трогается', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 0;
      data[i + 1] = 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    // Один пиксель — красный, он не должен меняться.
    data[0] = 255;
    data[1] = 0;
    const img: PixelImage = { data, width: 4, height: 4 };

    const out = recolorHue(img, { from: '#00FF00', to: '#0000FF', tolerance: 0.2, amount: 1 });

    expect(pixelHue(out, 1, 0)).toBeCloseTo(240, 0);
    // Красный остался красным.
    expect(at(out, 0, 0)[0]).toBeGreaterThan(200);
    expect(at(out, 0, 0)[1]).toBeLessThan(60);
  });

  it('серые пиксели не перекрашиваются', () => {
    const gray = solid(128, 128, 128);
    const out = recolorHue(gray, { from: '#00FF00', to: '#0000FF', tolerance: 0.5, amount: 1 });
    expect(at(out)).toEqual(at(gray));
  });

  it('сила 0 не меняет ничего', () => {
    const src = solid(0, 255, 0);
    expect(at(recolorHue(src, { from: '#00FF00', to: '#0000FF', amount: 0 }))).toEqual(at(src));
  });
});

describe('перестановка каналов', () => {
  it('красный и синий меняются местами', () => {
    const out = mixChannels(solid(200, 100, 50), { r: 'b', g: 'g', b: 'r' });
    const [r, g, b] = at(out);
    expect(r).toBe(50);
    expect(g).toBe(100);
    expect(b).toBe(200);
  });
});

describe('инструмент photo', () => {
  const doc = {
    version: 1 as const,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };

  it('цветовые действия уходят в приложение', () => {
    for (const action of ['filter', 'hue', 'recolor', 'channels']) {
      const res = runTool(doc, { tool: 'photo', args: { action } });
      expect(res.photoAction).toBe(action);
    }
  });

  it('неизвестное действие отклоняется', () => {
    const res = runTool(doc, { tool: 'photo', args: { action: 'ерунда' } });
    expect(res.photoAction).toBe('ерунда');
    expect(res.summary).toContain('filter');
  });
});

describe('фильтры фото', () => {
  it('все фильтры пригодны к применению', () => {
    expect(FILTER_PRESETS.length).toBeGreaterThanOrEqual(10);
    for (const f of FILTER_PRESETS) {
      expect(f.id.length).toBeGreaterThan(3);
      expect(f.label.length).toBeGreaterThan(2);
      expect(f.hint.length).toBeGreaterThan(8);
      expect(Object.keys(f.params).length).toBeGreaterThan(0);
    }
  });

  it('фильтр «Океан» перекрашивает зелёный в синий', () => {
    const f = findFilter('filter_ocean');
    expect(f).toBeTruthy();
    const out = applyFilter(solid(0, 255, 0), f!);
    const [r, g, b] = at(out);
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  it('фильтр находится по названию', () => {
    expect(findFilter('Океан')?.id).toBe('filter_ocean');
    expect(findFilter('filter_autumn')?.id).toBe('filter_autumn');
    expect(findFilter('нет такого')).toBeUndefined();
  });
});

describe('граничные случаи перевода цвета', () => {
  it('hsvToRgb заворачивает оттенок и обрезает s/v', () => {
    expect(hsvToRgb(360, 1, 1)).toEqual(hsvToRgb(0, 1, 1));
    expect(hsvToRgb(720, 1, 1)).toEqual(hsvToRgb(0, 1, 1));
    expect(hsvToRgb(-60, 1, 1)).toEqual(hsvToRgb(300, 1, 1));
    expect(hsvToRgb(120, 2, 1)).toEqual(hsvToRgb(120, 1, 1));
    expect(hsvToRgb(120, -1, 0.5)).toEqual(hsvToRgb(120, 0, 0.5));
    expect(hsvToRgb(120, 1, 2)).toEqual(hsvToRgb(120, 1, 1));
  });

  it('hsvToRgb не отдаёт NaN и не выходит за 0..255', () => {
    const inputs: [number, number, number][] = [
      [NaN, 1, 1],
      [Infinity, 1, 1],
      [-Infinity, 1, 0.5],
      [120, NaN, 1],
      [120, 1, NaN],
      [NaN, NaN, NaN],
      [120, 2, -3],
      [-45, 0.7, 1.4]
    ];
    for (const [h, s, v] of inputs) {
      for (const ch of hsvToRgb(h, s, v)) {
        expect(Number.isFinite(ch)).toBe(true);
        expect(ch).toBeGreaterThanOrEqual(0);
        expect(ch).toBeLessThanOrEqual(255);
      }
    }
    expect(hsvToRgb(NaN, 1, 1)).toEqual([255, 0, 0]);
    expect(hsvToRgb(Infinity, 1, 1)).toEqual([255, 0, 0]);
    expect(hsvToRgb(120, 1, NaN)).toEqual([0, 0, 0]);
  });

  it('rgbToHsv обрезает каналы и не даёт NaN', () => {
    expect(rgbToHsv(300, -10, 0)).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(NaN, NaN, NaN)).toEqual({ h: 0, s: 0, v: 0 });
    expect(rgbToHsv(0, 0, 0)).toEqual({ h: 0, s: 0, v: 0 });
    expect(rgbToHsv(255, 255, 255).s).toBe(0);
    expect(Number.isFinite(rgbToHsv(-Infinity, 128, 999).h)).toBe(true);
  });

  it('hueDelta держит диапазон -180..180 и кратно 360° даёт 0', () => {
    expect(hueDelta(0, 360)).toBe(0);
    expect(hueDelta(0, 720)).toBe(0);
    expect(hueDelta(-720, 0)).toBe(0);
    expect(hueDelta(350, 10)).toBeCloseTo(20, 6);
    expect(hueDelta(10, 350)).toBeCloseTo(-20, 6);
    expect(hueDelta(0, NaN)).toBe(0);
    expect(hueDelta(Infinity, 0)).toBe(0);
    for (let a = -800; a <= 800; a += 37) {
      for (let b = -800; b <= 800; b += 53) {
        const d = hueDelta(a, b);
        expect(d).toBeGreaterThanOrEqual(-180);
        expect(d).toBeLessThanOrEqual(180);
      }
    }
  });

  it('hueOf понимает hex и rgb(), мусор даёт 0°', () => {
    expect(hueOf('#f00')).toBeCloseTo(0, 6);
    expect(hueOf('  #00ff00  ')).toBeCloseTo(120, 6);
    expect(hueOf('rgb(0, 0, 255)')).toBeCloseTo(240, 6);
    expect(hueOf('rgba(0, 255, 0, 0.5)')).toBeCloseTo(120, 6);
    expect(hueOf('#808080')).toBe(0);
    expect(hueOf('нет такого')).toBe(0);
    expect(hueOf('#zzzzzz')).toBe(0);
    expect(hueOf('rgb()')).toBe(0);
  });
});

describe('граничные случаи поворота оттенка', () => {
  it('сдвиги 360, ±720 и нечисловые градусы ничего не меняют', () => {
    const src = solid(20, 140, 90);
    for (const deg of [0, 360, 720, -720, NaN, Infinity, -Infinity]) {
      expect(at(hueRotate(src, deg))).toEqual(at(src));
    }
  });

  it('серые и прозрачные пиксели остаются как есть', () => {
    expect(at(hueRotate(solid(128, 128, 128), 120))).toEqual([128, 128, 128, 255]);
    const clear: PixelImage = { data: new Uint8ClampedArray([0, 255, 0, 0]), width: 1, height: 1 };
    expect(Array.from(hueRotate(clear, 120).data)).toEqual([0, 255, 0, 0]);
  });

  it('пустое и 1×1 изображение не ломают операции', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    expect(hueRotate(empty, 120).data.length).toBe(0);
    expect(recolorHue(empty, { from: '#00ff00', to: '#0000ff' }).data.length).toBe(0);
    expect(recolorMany(empty, [{ from: '#00ff00', to: '#0000ff' }]).data.length).toBe(0);
    expect(mixChannels(empty, { r: 'b' }).data.length).toBe(0);
    const one = solid(0, 255, 0, 1);
    expect(at(hueRotate(one, 120))[2]).toBeGreaterThan(200);
  });
});

describe('селективность перекраски', () => {
  it('NaN в tolerance и amount берёт значения по умолчанию, а не портит цвет', () => {
    const green = solid(0, 255, 0, 1);
    const def = recolorHue(green, { from: '#00FF00', to: '#0000FF' });
    const tolNaN = recolorHue(green, { from: '#00FF00', to: '#0000FF', tolerance: NaN });
    const amountNaN = recolorHue(green, { from: '#00FF00', to: '#0000FF', amount: NaN });
    expect(Array.from(def.data)).toEqual([0, 0, 255, 255]);
    expect(Array.from(tolNaN.data)).toEqual([0, 0, 255, 255]);
    expect(Array.from(amountNaN.data)).toEqual([0, 0, 255, 255]);
  });

  it('tolerance 0 перекрашивает только точный оттенок', () => {
    const green = solid(0, 255, 0, 1);
    expect(Array.from(recolorHue(green, { from: '#00FF00', to: '#0000FF', tolerance: 0 }).data)).toEqual([
      0, 0, 255, 255
    ]);
    const yellow = solid(255, 255, 0, 1);
    expect(Array.from(recolorHue(yellow, { from: '#00FF00', to: '#0000FF', tolerance: 0 }).data)).toEqual([
      255, 255, 0, 255
    ]);
  });

  it('край диапазона перекрашивается плавно, за диапазоном — без изменений', () => {
    // Оттенок 150.1°, цель 120°, допуск 0.2 → полуширина 36°, мягкий край 9°.
    // d ≈ 30.1° попадает в мягкий край: вес ≈ 0.65 → сдвиг ≈ 78° → ≈ 228.5°.
    const teal = solid(0, 255, 128);
    const out = recolorHue(teal, { from: '#00FF00', to: '#0000FF', tolerance: 0.2, amount: 1 });
    expect(pixelHue(out)).toBeCloseTo(228.5, 0);
    const blueish = solid(0, 128, 255);
    const same = recolorHue(blueish, { from: '#00FF00', to: '#0000FF', tolerance: 0.2, amount: 1 });
    expect(at(same)).toEqual(at(blueish));
  });

  it('серая цель красит бесцветные пиксели и не трогает цветные', () => {
    const gray = solid(128, 128, 128);
    const out = recolorHue(gray, { from: '#808080', to: '#7C93B8', tolerance: 0.5, amount: 0.5 });
    const [r, g, b] = at(out);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
    expect(r).toBeLessThan(128);
    const red = solid(255, 0, 0);
    expect(at(recolorHue(red, { from: '#808080', to: '#7C93B8', tolerance: 0.5, amount: 0.5 }))).toEqual(at(red));
    const white = solid(255, 255, 255);
    expect(at(recolorHue(white, { from: '#808080', to: '#7C93B8', amount: 0.5 }))[2]).toBeGreaterThan(255 - 40);
  });

  it('серая цель при цветном from обесцвечивает пиксели диапазона', () => {
    const out = recolorHue(solid(0, 200, 0), { from: '#00FF00', to: '#808080', amount: 1 });
    const [r, g, b] = at(out);
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(r).toBeGreaterThan(150);
  });

  it('некорректный цвет или пустая строка — шаг пропускается', () => {
    const green = solid(0, 255, 0);
    expect(at(recolorHue(green, { from: 'ерунда', to: '#0000FF' }))).toEqual(at(green));
    expect(at(recolorHue(green, { from: '#00FF00', to: '' }))).toEqual(at(green));
    expect(at(recolorHue(green, { from: '#00FF00', to: '#ZZZZZZ' }))).toEqual(at(green));
    expect(at(recolorHue(green, { from: '#00FF00', to: 'rgb()' }))).toEqual(at(green));
  });

  it('исходная картинка не меняется', () => {
    const src = solid(0, 255, 0);
    const before = at(src);
    recolorHue(src, { from: '#00FF00', to: '#0000FF' });
    recolorMany(src, [{ from: '#00FF00', to: '#0000FF' }]);
    hueRotate(src, 120);
    mixChannels(src, { r: 'b', b: 'r' });
    expect(at(src)).toEqual(before);
  });
});

describe('перекраска сразу по нескольким целям', () => {
  function twoColors(): PixelImage {
    const data = new Uint8ClampedArray(2 * 4);
    data.set([0, 255, 0, 255, 0, 0, 255, 255]);
    return { data, width: 2, height: 1 };
  }

  it('пустой список и мусорные правила возвращают копию', () => {
    const src = solid(0, 255, 0);
    const out = recolorMany(src, []);
    expect(at(out)).toEqual(at(src));
    expect(out.data).not.toBe(src.data);
    expect(at(recolorMany(src, [{ from: 'ерунда', to: '#0000FF' }]))).toEqual(at(src));
  });

  it('правила не каскадятся: второе правило смотрит на исходный пиксель', () => {
    const out = recolorMany(twoColors(), [
      { from: '#00FF00', to: '#0000FF', tolerance: 0.2 },
      { from: '#0000FF', to: '#FF0000', tolerance: 0.2 }
    ]);
    // Зелёный ушёл в синий и не зацепился вторым правилом (не стал красным).
    expect(pixelHue(out, 0)).toBeCloseTo(240, 0);
    // Исходный синий ушёл в красный.
    expect(pixelHue(out, 1)).toBeCloseTo(0, 0);
  });

  it('при пересечении диапазонов побеждает первое правило', () => {
    const out = recolorMany(solid(0, 255, 0), [
      { from: '#00FF00', to: '#0000FF', tolerance: 0.2 },
      { from: '#00FF00', to: '#FF0000', tolerance: 0.2 }
    ]);
    expect(pixelHue(out)).toBeCloseTo(240, 0);
  });

  it('amount 0, NaN и прозрачные пиксели не портят результат', () => {
    const clear: PixelImage = { data: new Uint8ClampedArray([0, 255, 0, 0]), width: 1, height: 1 };
    expect(Array.from(recolorMany(clear, [{ from: '#00FF00', to: '#0000FF' }]).data)).toEqual([0, 255, 0, 0]);
    const green = solid(0, 255, 0);
    const out = recolorMany(green, [
      { from: '#00FF00', to: '#00FFFF', amount: 0 },
      { from: '#00FF00', to: '#0000FF', tolerance: NaN },
      { from: '#00FF00', to: '#FF0000', tolerance: 0.3, amount: 0 }
    ]);
    const expected = Array.from(recolorHue(green, { from: '#00FF00', to: '#0000FF' }).data);
    expect(Array.from(out.data)).toEqual(expected);
  });
});

describe('граничные случаи перестановки каналов', () => {
  it('неизвестный канал остаётся на своём месте', () => {
    const out = mixChannels(solid(200, 100, 50), {
      r: 'x' as unknown as Channel,
      g: 'g',
      b: 'r'
    });
    expect(at(out)).toEqual([200, 100, 200, 255]);
  });

  it('канал можно скопировать в другие', () => {
    const out = mixChannels(solid(200, 100, 50), { r: 'g', g: 'g', b: 'g' });
    expect(at(out)).toEqual([100, 100, 100, 255]);
  });

  it('прозрачный пиксель не трогается', () => {
    const clear: PixelImage = { data: new Uint8ClampedArray([10, 20, 30, 0]), width: 1, height: 1 };
    expect(Array.from(mixChannels(clear, { r: 'b', g: 'r', b: 'g' }).data)).toEqual([10, 20, 30, 0]);
  });
});

describe('фильтры фото: границы', () => {
  it('фильтр «Серебро» даёт серому лёгкий синий отлив', () => {
    const f = findFilter('filter_silver');
    expect(f).toBeTruthy();
    const [r, g, b] = at(applyFilter(solid(128, 128, 128), f!));
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
    expect(r).toBeLessThan(128);
  });

  it('пустые параметры фильтра возвращают копию, а не исходный буфер', () => {
    const src = solid(10, 20, 30);
    const preset: FilterPreset = { ...FILTER_PRESETS[0], id: 'empty', params: {} };
    const out = applyFilter(src, preset);
    expect(at(out)).toEqual(at(src));
    expect(out.data).not.toBe(src.data);
  });

  it('фильтр находится без учёта регистра и пробелов', () => {
    expect(findFilter('  ОКЕАН  ')?.id).toBe('filter_ocean');
    expect(findFilter('FILTER_CYBER')?.id).toBe('filter_cyber');
  });
});

