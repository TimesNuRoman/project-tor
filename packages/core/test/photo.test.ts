import { describe, expect, it } from 'vitest';
import {
  adjustPhoto,
  backgroundShare,
  clamp,
  cloneStamp,
  healSpot,
  parseHex,
  removeBackground,
  toneHistogram,
  upscaleSize,
  type PixelImage
} from '../src/photo';

/** Картинка 8×8: белый фон, синий квадрат в центре. */
function sample(): PixelImage {
  const w = 8;
  const h = 8;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inner = x >= 2 && x <= 5 && y >= 2 && y <= 5;
      data[i] = inner ? 30 : 250;
      data[i + 1] = inner ? 60 : 250;
      data[i + 2] = inner ? 200 : 250;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

describe('удаление фона', () => {
  it('снимает фон от краёв, объект остаётся', () => {
    const img = sample();
    const out = removeBackground(img, { mode: 'auto', tolerance: 40 });
    // угол прозрачный
    expect(out.data[3]).toBe(0);
    // центр (объект) непрозрачный
    const c = (3 * img.width + 3) * 4;
    expect(out.data[c + 3]).toBe(255);
    expect(out.data[c + 2]).toBe(200);
  });

  it('режим по цвету убирает все похожие пиксели', () => {
    const img = sample();
    const out = removeBackground(img, { mode: 'color', color: '#FAFAFA', tolerance: 20 });
    expect(out.data[3]).toBe(0);
    const c = (3 * img.width + 3) * 4;
    expect(out.data[c + 3]).toBe(255);
  });

  it('исходник не меняется', () => {
    const img = sample();
    removeBackground(img, { mode: 'auto' });
    expect(img.data[3]).toBe(255);
  });

  it('доля фона растёт после удаления', () => {
    const img = sample();
    expect(backgroundShare(img)).toBe(0);
    const out = removeBackground(img, { mode: 'auto', tolerance: 40 });
    expect(backgroundShare(out)).toBeGreaterThan(0.5);
  });
});

describe('ретушь', () => {
  it('лечит пятно: цвет пятна становится цветом кожи вокруг', () => {
    const w = 6;
    const h = 6;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 200;
      data[i * 4 + 1] = 180;
      data[i * 4 + 2] = 160;
      data[i * 4 + 3] = 255;
    }
    // тёмное пятно в центре
    const c = (2 * w + 2) * 4;
    data[c] = 20;
    data[c + 1] = 10;
    data[c + 2] = 10;
    const out = healSpot({ data, width: w, height: h }, { x: 2, y: 2, radius: 1 });
    expect(out.data[c]).toBeGreaterThan(100);
    expect(out.data[c + 2]).toBeGreaterThan(100);
  });

  it('штамп копирует кусок из источника в цель', () => {
    const w = 8;
    const h = 8;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 10;
      data[i * 4 + 1] = 10;
      data[i * 4 + 2] = 10;
      data[i * 4 + 3] = 255;
    }
    // яркое пятно в источнике
    const s = (1 * w + 1) * 4;
    data[s] = 250;
    data[s + 1] = 250;
    data[s + 2] = 250;
    const out = cloneStamp({ data, width: w, height: h }, {
      sourceX: 1,
      sourceY: 1,
      destX: 5,
      destY: 5,
      radius: 1
    });
    const d = (5 * w + 5) * 4;
    expect(out.data[d]).toBeGreaterThan(200);
  });
});

describe('коррекция фото', () => {
  it('экспозиция осветляет картинку', () => {
    const img = sample();
    const out = adjustPhoto(img, { exposure: 0.5 });
    expect(out.data[0]).toBeGreaterThan(img.data[0]);
  });

  it('контраст увеличивает разброс', () => {
    const img = sample();
    const out = adjustPhoto(img, { contrast: 0.6 });
    const before = img.data[0] - img.data[1];
    const after = out.data[0] - out.data[1];
    expect(Math.abs(after)).toBeGreaterThanOrEqual(Math.abs(before));
  });

  it('насыщенность усиливает цвет, серый остаётся серым', () => {
    const w = 2;
    const h = 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < 4; i++) {
      data[i * 4] = 160;
      data[i * 4 + 1] = 140;
      data[i * 4 + 2] = 120;
      data[i * 4 + 3] = 255;
    }
    const out = adjustPhoto({ data, width: w, height: h }, { saturation: 0.9 });
    // Разброс по каналу растёт.
    expect(out.data[0] - out.data[2]).toBeGreaterThan(data[0] - data[2]);
    // Серый насыщенность не меняет.
    const gray = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < 4; i++) {
      gray[i * 4] = 128;
      gray[i * 4 + 1] = 128;
      gray[i * 4 + 2] = 128;
      gray[i * 4 + 3] = 255;
    }
    const g = adjustPhoto({ data: gray, width: w, height: h }, { saturation: 0.9 });
    expect(g.data[0]).toBe(g.data[2]);
  });

  it('температура двигает тепло в одну сторону', () => {
    const img = sample();
    const warm = adjustPhoto(img, { temperature: 0.8 });
    expect(warm.data[0]).toBeGreaterThan(img.data[0]);
    const cold = adjustPhoto(img, { temperature: -0.8 });
    expect(cold.data[2]).toBeGreaterThan(img.data[2]);
  });

  it('резкость усиливает край, размытие сглаживает его', () => {
    const w = 6;
    const h = 6;
    const data = new Uint8ClampedArray(w * h * 4);
    // Ступенчатый край в середине тона: резкость и размытие видно на нём.
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      data[i * 4] = x < 3 ? 100 : 170;
      data[i * 4 + 1] = 120;
      data[i * 4 + 2] = 120;
      data[i * 4 + 3] = 255;
    }
    const img = { data, width: w, height: h };
    const sharp = adjustPhoto(img, { sharpen: 1.5 });
    let diff = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (sharp.data[i] !== data[i]) diff++;
    }
    expect(diff).toBeGreaterThan(4);
    const blurred = adjustPhoto(img, { blur: 3 });
    let blurDiff = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (blurred.data[i] !== data[i]) blurDiff++;
    }
    expect(blurDiff).toBeGreaterThan(4);
  });

  it('виньетка затемняет углы', () => {
    const img = sample();
    const out = adjustPhoto(img, { vignette: 1 });
    expect(out.data[0]).toBeLessThan(img.data[0]);
  });

  it('цвет разбирается из hex и rgba', () => {
    expect(parseHex('#14161A')).toEqual([20, 22, 26]);
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
    expect(parseHex('rgba(1,2,3,0.5)')).toEqual([1, 2, 3]);
  });
});

describe('анализ света', () => {
  it('гистограмма считает пиксели по корзинам', () => {
    const img = sample();
    const hist = toneHistogram(img, 16);
    expect(hist.reduce((s, n) => s + n, 0)).toBe(64);
  });

  it('размер увеличения считается от фактора', () => {
    expect(upscaleSize(100, 50, 2)).toEqual({ w: 200, h: 100 });
    expect(upscaleSize(100, 50, 99).w).toBeLessThanOrEqual(800);
  });
});

describe('граничные случаи и устойчивость', () => {
  it('clamp: NaN даёт нижнюю границу, бесконечности обрезаются', () => {
    expect(clamp(NaN, 0, 255)).toBe(0);
    expect(clamp(Infinity, 0, 255)).toBe(255);
    expect(clamp(-Infinity, 0, 255)).toBe(0);
    expect(clamp(5, 0, 3)).toBe(3);
  });

  it('parseHex: мусор не превращается в NaN', () => {
    expect(parseHex('#zzzzzz')).toEqual([255, 255, 255]);
    expect(parseHex('#12')).toEqual([255, 255, 255]);
    expect(parseHex('#f0a8')).toEqual([255, 0, 170]);
    expect(parseHex('rgb(300, -5, abc)')).toEqual([255, 0, 0]);
  });

  it('пустое и 1×1 изображение не роняют операции', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    const rm = removeBackground(empty, { mode: 'auto' });
    // Всегда новая картинка, а не тот же объект.
    expect(rm).not.toBe(empty);
    expect(rm.width).toBe(0);
    expect(backgroundShare(empty)).toBe(0);

    const one: PixelImage = { data: new Uint8ClampedArray([10, 20, 30, 255]), width: 1, height: 1 };
    const out = adjustPhoto(one, { vignette: 1, sharpen: 2, blur: 10, grain: 1 });
    expect(Number.isFinite(out.data[0])).toBe(true);
    expect(out.data[0]).toBeLessThanOrEqual(10);
    expect(() => healSpot(one, { x: 0, y: 0, radius: 5 })).not.toThrow();
    expect(() => cloneStamp(one, { sourceX: 0, sourceY: 0, destX: 0, destY: 0, radius: 5 })).not.toThrow();
    expect(toneHistogram(one, 2).reduce((s, n) => s + n, 0)).toBe(1);
  });

  it('NaN в опциях удаления фона = значения по умолчанию', () => {
    const img = sample();
    const naive = removeBackground(img, { mode: 'auto', tolerance: 42, feather: 1 });
    const nan = removeBackground(img, { mode: 'auto', tolerance: NaN, feather: NaN });
    expect(Array.from(nan.data)).toEqual(Array.from(naive.data));
  });

  it('tolerance Infinity снимает всё, альфа остаётся в 0..255', () => {
    const img = sample();
    const out = removeBackground(img, { mode: 'color', color: '#ffffff', tolerance: Infinity });
    expect(backgroundShare(out)).toBe(1);
  });

  it('NaN в коррекции не превращает кадр в чёрный', () => {
    const img = sample();
    const out = adjustPhoto(img, {
      exposure: NaN,
      contrast: NaN,
      saturation: NaN,
      temperature: NaN,
      sharpen: NaN,
      blur: NaN,
      vignette: NaN,
      grain: NaN
    });
    expect(Array.from(out.data)).toEqual(Array.from(img.data));
    const bright = adjustPhoto(img, { exposure: Infinity });
    expect(bright.data[0]).toBeGreaterThan(img.data[0]);
  });

  it('кисть: координаты за кадром и NaN ничего не меняют и не зависают', () => {
    const img = sample();
    const orig = Array.from(img.data);
    const far = healSpot(img, { x: 1000, y: -1000, radius: 1e9 });
    expect(Array.from(far.data)).toEqual(orig);
    const nan = healSpot(img, { x: NaN, y: 3, radius: 5 });
    expect(Array.from(nan.data)).toEqual(orig);
    const stampFar = cloneStamp(img, { sourceX: 3, sourceY: 3, destX: 3, destY: 3, radius: 1e9 });
    expect(Array.from(stampFar.data)).toEqual(orig);
    const stampNan = cloneStamp(img, { sourceX: NaN, sourceY: 0, destX: 0, destY: 0, radius: 4 });
    expect(Array.from(stampNan.data)).toEqual(orig);
  });

  it('радиус: NaN и отрицательный прижимаются к границам', () => {
    const img = sample();
    const a = cloneStamp(img, { sourceX: 1, sourceY: 1, destX: 4, destY: 4, radius: NaN });
    const b = cloneStamp(img, { sourceX: 1, sourceY: 1, destX: 4, destY: 4, radius: 20 });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const c = healSpot(img, { x: 3, y: 3, radius: -10 });
    const d = healSpot(img, { x: 3, y: 3, radius: 2 });
    expect(Array.from(c.data)).toEqual(Array.from(d.data));
  });

  it('лечение пятна не берёт цвет у прозрачных пикселей', () => {
    const w = 11;
    const h = 11;
    const cx = 5;
    const cy = 5;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const d = Math.hypot(x - cx, y - cy);
        // Непрозрачная «кожа» только в правой части кольца, остальное прозрачно.
        if (d >= 2 && d <= 4 && x >= cx) {
          data[i] = 200;
          data[i + 1] = 180;
          data[i + 2] = 160;
          data[i + 3] = 255;
        }
      }
    }
    const c = (cy * w + cx) * 4;
    data[c] = 10;
    data[c + 1] = 10;
    data[c + 2] = 10;
    data[c + 3] = 255;
    const out = healSpot({ data, width: w, height: h }, { x: cx, y: cy, radius: 2, softness: 1 });
    expect(out.data[c]).toBeGreaterThan(150);
    // Прозрачность не трогаем.
    expect(out.data[3]).toBe(0);
  });

  it('зерно детерминировано: два вызова дают одинаковый результат', () => {
    const img = sample();
    const a = adjustPhoto(img, { grain: 0.8 });
    const b = adjustPhoto(img, { grain: 0.8 });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(Array.from(a.data)).not.toEqual(Array.from(img.data));
  });

  it('операции детерминированы и не меняют исходник', () => {
    const img = sample();
    const before = Array.from(img.data);
    const a = removeBackground(img, { mode: 'auto', tolerance: 40 });
    const b = removeBackground(img, { mode: 'auto', tolerance: 40 });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    const s1 = adjustPhoto(img, { exposure: 0.2, contrast: 0.3, vignette: 0.4, sharpen: 1, blur: 2 });
    const s2 = adjustPhoto(img, { exposure: 0.2, contrast: 0.3, vignette: 0.4, sharpen: 1, blur: 2 });
    expect(Array.from(s1.data)).toEqual(Array.from(s2.data));
    expect(Array.from(img.data)).toEqual(before);
  });

  it('upscaleSize: NaN и отрицательные размеры не дают NaN', () => {
    expect(upscaleSize(100, 50, NaN)).toEqual({ w: 100, h: 50 });
    expect(upscaleSize(100, 50, 0)).toEqual({ w: 100, h: 50 });
    expect(upscaleSize(100, 50, -3)).toEqual({ w: 100, h: 50 });
    expect(upscaleSize(NaN, -10, 2)).toEqual({ w: 0, h: 0 });
    expect(upscaleSize(101, 51, 1.5)).toEqual({ w: 152, h: 77 });
  });

  it('toneHistogram: некорректные bins не роняют и не дают мусорных ключей', () => {
    const img = sample();
    for (const bins of [0, -5, NaN, 2.7, Infinity, 1e9]) {
      const hist = toneHistogram(img, bins);
      expect(hist.length).toBeGreaterThanOrEqual(1);
      expect(hist.length).toBeLessThanOrEqual(256);
      expect(Object.keys(hist).every((k) => /^\d+$/.test(k))).toBe(true);
      expect(hist.reduce((s, n) => s + n, 0)).toBe(64);
    }
  });

  it('неполный буфер: анализ не выдумывает пиксели', () => {
    // Заявлено 4×4, данных хватает только на две строки, и они прозрачные.
    const img: PixelImage = { data: new Uint8ClampedArray(8 * 4), width: 4, height: 4 };
    expect(backgroundShare(img)).toBe(1);
    const hist = toneHistogram(img, 4);
    expect(Object.keys(hist).every((k) => /^\d+$/.test(k))).toBe(true);
    expect(hist.reduce((s, n) => s + n, 0)).toBe(0);
    expect(backgroundShare({ data: new Uint8ClampedArray(0), width: -4, height: 4 })).toBe(0);
  });
});
