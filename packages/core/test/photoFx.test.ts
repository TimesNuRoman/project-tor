import { describe, expect, it } from 'vitest';
import {
  STYLE_PRESETS,
  applyMasked,
  applyStyle,
  aberrationPhoto,
  blackWhitePhoto,
  bloomPhoto,
  buildMask,
  duotonePhoto,
  gradePhoto,
  maskToLayer
} from '../src/photoFx';
import type { PixelImage } from '../src/photo';

/** Картинка 10×10: слева тёмное, справа светлое. */
function ramp(): PixelImage {
  const w = 10;
  const h = 10;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((x / (w - 1)) * 255);
      data[i] = v;
      data[i + 1] = 128;
      data[i + 2] = 255 - v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

describe('стили фото', () => {
  it('пресеты описаны и применимы', () => {
    expect(STYLE_PRESETS.length).toBeGreaterThan(6);
    for (const p of STYLE_PRESETS) {
      expect(p.id.length).toBeGreaterThan(1);
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.icon.length).toBeGreaterThan(0);
    }
    const img = ramp();
    for (const p of STYLE_PRESETS) {
      const out = applyStyle(img, p);
      let diff = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        if (out.data[i] !== img.data[i]) diff++;
      }
      expect(diff).toBeGreaterThan(0);
    }
  });

  it('нуар убирает цвет', () => {
    const img = ramp();
    const out = blackWhitePhoto(img, { red: 0.3, green: 0.59, blue: 0.11 });
    expect(out.data[0]).toBe(out.data[1]);
    expect(out.data[1]).toBe(out.data[2]);
  });

  it('дуотон красит тени и света в два цвета', () => {
    const img = ramp();
    const out = duotonePhoto(img, { shadow: '#101010', highlight: '#F0E0C0', strength: 1 });
    // Тень (слева) темнее и холоднее.
    expect(out.data[0]).toBeLessThan(120);
    // Свет (справа) теплее: красный канал выше синего.
    const right = (5 * img.width + 9) * 4;
    expect(out.data[right]).toBeGreaterThan(out.data[right + 2]);
  });

  it('тоновая правка поднимает тени', () => {
    const img = ramp();
    const out = gradePhoto(img, { shadows: 0.5 });
    const dark = 4;
    expect(out.data[dark]).toBeGreaterThan(img.data[dark]);
  });

  it('bloom усиливает яркие места', () => {
    const img = ramp();
    const out = bloomPhoto(img, { strength: 0.6, radius: 2, threshold: 0.5 });
    // Зелёный канал не на пределе — свечение его видно.
    const i = out.data.length - 4;
    expect(out.data[i + 1]).toBeGreaterThan(img.data[i + 1]);
  });

  it('аберрация расводит каналы', () => {
    const img = ramp();
    const out = aberrationPhoto(img, { amount: 2 });
    expect(out.data[0]).not.toBe(img.data[0]);
  });
});

describe('маски', () => {
  it('маска по форме оставляет область и убирает остальное', () => {
    const img = ramp();
    const mask = buildMask(img, {
      kind: 'shape',
      shape: 'ellipse',
      rect: { x: 0, y: 0, w: 10, h: 10 },
      keep: true
    });
    // Центр внутри, угол снаружи.
    expect(mask[5 * img.width + 5]).toBeGreaterThan(0.9);
    expect(mask[0]).toBeLessThan(0.1);
  });

  it('маска с keep=false инвертирована', () => {
    const img = ramp();
    const mask = buildMask(img, {
      kind: 'shape',
      shape: 'ellipse',
      rect: { x: 0, y: 0, w: 10, h: 10 },
      keep: false
    });
    expect(mask[5 * img.width + 5]).toBeLessThan(0.1);
    expect(mask[0]).toBeGreaterThan(0.9);
  });

  it('маска по градиенту идёт слева направо', () => {
    const img = ramp();
    const mask = buildMask(img, { kind: 'gradient', angle: 0, from: 0, to: 1 });
    expect(mask[5 * img.width + 9]).toBeGreaterThan(mask[5 * img.width + 0]);
  });

  it('маска по свету оставляет светлое', () => {
    // Картинка из серого: слева темно, справа светло.
    const w = 10;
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
    const img: PixelImage = { data, width: w, height: w };
    const mask = buildMask(img, { kind: 'luminance', threshold: 0.6, feather: 0.1 });
    expect(mask[5 * w + 9]).toBeGreaterThan(mask[5 * w + 0]);
    expect(mask[5 * w + 9]).toBeGreaterThan(0.5);
  });

  it('маска по цвету находит близкие пиксели', () => {
    const w = 10;
    const data = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const white = x >= 5;
        data[i] = white ? 255 : 20;
        data[i + 1] = white ? 255 : 30;
        data[i + 2] = white ? 255 : 40;
        data[i + 3] = 255;
      }
    }
    const img: PixelImage = { data, width: w, height: w };
    const mask = buildMask(img, { kind: 'color', color: '#FFFFFF', tolerance: 30 });
    expect(mask[5 * w + 9]).toBe(1);
    expect(mask[5 * w + 0]).toBe(0);
  });

  it('правка по маске трогает только область маски', () => {
    const img = ramp();
    const mask = buildMask(img, {
      kind: 'shape',
      shape: 'rect',
      rect: { x: 0, y: 0, w: 5, h: 10 },
      keep: true
    });
    const out = applyMasked(img, mask, (src) => blackWhitePhoto(src, {}));
    // Слева (в маске) стало серым, справа — нет.
    expect(out.data[0]).toBe(out.data[1]);
    const right = (5 * img.width + 9) * 4;
    expect(out.data[right]).not.toBe(out.data[right + 1]);
  });

  it('маску можно сохранить отдельным слоем', () => {
    const img = ramp();
    const mask = buildMask(img, { kind: 'shape', shape: 'ellipse', rect: { x: 0, y: 0, w: 10, h: 10 } });
    const layer = maskToLayer(img, mask);
    // Центр внутри овала — непрозрачный, угол снаружи — прозрачный.
    expect(layer.data[(5 * 10 + 5) * 4 + 3]).toBeGreaterThan(200);
    expect(layer.data[3]).toBeLessThan(60);
    expect(layer.data[0]).toBe(255);
  });
});

/** Однотонная картинка заданного размера. */
function solid(w: number, h: number, rgba: [number, number, number, number]): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    data[p * 4] = rgba[0];
    data[p * 4 + 1] = rgba[1];
    data[p * 4 + 2] = rgba[2];
    data[p * 4 + 3] = rgba[3];
  }
  return { data, width: w, height: h };
}

/** Эталонный bloom — тот же двойной цикл по (x+dx, y+dy), что был до оптимизации. */
function bloomReference(img: PixelImage, strength: number, radius: number, threshold: number): PixelImage {
  const { width, height } = img;
  const bright = new Float32Array(width * height);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const lum = (0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2]) / 255;
    bright[p] = lum > threshold ? (lum - threshold) / (1 - threshold || 1) : 0;
  }
  const blur = new Float32Array(bright.length);
  const r = radius;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -r; dy <= r; dy += 2) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -r; dx <= r; dx += 2) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          sum += bright[yy * width + xx];
          n++;
        }
      }
      blur[y * width + x] = n ? sum / n : 0;
    }
  }
  const out = new Uint8ClampedArray(img.data);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const g = blur[p] * strength * 255;
    out[i] = Math.min(255, Math.max(0, out[i] + g));
    out[i + 1] = Math.min(255, Math.max(0, out[i + 1] + g));
    out[i + 2] = Math.min(255, Math.max(0, out[i + 2] + g));
  }
  return { data: out, width, height };
}

/** Картинка с яркими квадратами — проверка bloom на неоднородном свете. */
function spots(w = 13, h = 11): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const bright = (x === 2 || x === 9) && y >= 2 && y <= 8;
      const v = bright ? 250 : 30 + ((x * 7 + y * 13) % 60);
      data[i] = v;
      data[i + 1] = Math.min(255, v + 5);
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

describe('эффекты: граничные случаи и устойчивость', () => {
  it('NaN в опциях не портит картинку и равен поведению по умолчанию', () => {
    const img = ramp();
    const nan = NaN;
    const bad = gradePhoto(img, {
      exposure: nan,
      shadows: nan,
      midtones: nan,
      highlights: nan,
      contrast: nan,
      saturation: nan,
      temperature: nan,
      shadowTint: nan,
      highlightTint: nan,
      tintStrength: nan
    });
    expect(Array.from(bad.data)).toEqual(Array.from(img.data));

    const bw = blackWhitePhoto(img, { red: nan, green: nan, blue: nan, tone: nan });
    expect(Array.from(bw.data)).toEqual(Array.from(blackWhitePhoto(img, {}).data));

    const duo = duotonePhoto(img, { shadow: '#102030', highlight: '#F0E0C0', strength: nan });
    const duoDefault = duotonePhoto(img, { shadow: '#102030', highlight: '#F0E0C0' });
    expect(Array.from(duo.data)).toEqual(Array.from(duoDefault.data));

    const bloom = bloomPhoto(img, { strength: nan, radius: nan, threshold: nan });
    expect(Array.from(bloom.data)).toEqual(Array.from(bloomPhoto(img, {}).data));

    const ab = aberrationPhoto(img, { amount: nan });
    expect(Array.from(ab.data)).toEqual(Array.from(aberrationPhoto(img, { amount: 1 }).data));
  });

  it('дуотон со strength=0 возвращает исходник, а 0.5 — честную смесь', () => {
    const img = ramp();
    const opts = { shadow: '#101010', highlight: '#F0E0C0' };
    expect(Array.from(duotonePhoto(img, { ...opts, strength: 0 }).data)).toEqual(Array.from(img.data));

    const half = duotonePhoto(img, { ...opts, strength: 0.5 });
    const full = duotonePhoto(img, { ...opts, strength: 1 });
    for (const p of [0, (5 * img.width + 5) * 4, img.data.length - 4]) {
      for (let c = 0; c < 3; c++) {
        const expected = img.data[p + c] * 0.5 + full.data[p + c] * 0.5;
        expect(Math.abs(half.data[p + c] - expected)).toBeLessThanOrEqual(1);
      }
    }
    // Полный дуотон ушёл от исходника, полусильный — тоже, но меньше.
    expect(half.data[4]).not.toBe(img.data[4]);
  });

  it('некорректный цвет не превращается в NaN или чёрный', () => {
    const img = ramp();
    const out = duotonePhoto(img, { shadow: '#zzzzzz', highlight: '#zzzzzz', strength: 1 });
    for (let i = 0; i < out.data.length; i += 4) {
      expect(out.data[i]).toBe(128);
      expect(out.data[i + 1]).toBe(128);
      expect(out.data[i + 2]).toBe(128);
    }
    const broken = duotonePhoto(img, { shadow: 'rgb(300, -20, oops)', highlight: '#fff', strength: 1 });
    for (const v of broken.data) expect(Number.isFinite(v)).toBe(true);
  });

  it('bloom совпадает с эталонным расчётом при разных радиусах, включая нечётные', () => {
    const cases = [
      { img: ramp(), strength: 0.6, radius: 2, threshold: 0.5 },
      { img: ramp(), strength: 0.35, radius: 3, threshold: 0.75 },
      { img: spots(), strength: 0.5, radius: 3, threshold: 0.6 },
      { img: spots(), strength: 0.45, radius: 8, threshold: 0.4 }
    ];
    for (const c of cases) {
      const actual = bloomPhoto(c.img, c);
      const expected = bloomReference(c.img, c.strength, c.radius, c.threshold);
      expect(Array.from(actual.data)).toEqual(Array.from(expected.data));
    }
  });

  it('bloom: огромный радиус не зависает и совпадает с радиусом в размер картинки', () => {
    const img = ramp();
    const huge = bloomPhoto(img, { strength: 0.5, radius: 1e9, threshold: 0.5 });
    const capped = bloomPhoto(img, { strength: 0.5, radius: Math.max(img.width, img.height), threshold: 0.5 });
    expect(Array.from(huge.data)).toEqual(Array.from(capped.data));
    for (const v of huge.data) expect(Number.isFinite(v)).toBe(true);
  });

  it('пустая картинка и 1×1 не роняют эффекты', () => {
    const empty: PixelImage = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
    expect(gradePhoto(empty, { contrast: 0.5 }).data.length).toBe(0);
    expect(blackWhitePhoto(empty).data.length).toBe(0);
    expect(duotonePhoto(empty, { shadow: '#000', highlight: '#fff' }).data.length).toBe(0);
    expect(bloomPhoto(empty, { strength: 1, radius: 5 }).data.length).toBe(0);
    expect(aberrationPhoto(empty, { amount: 5 }).data.length).toBe(0);
    expect(applyMasked(empty, new Float32Array(0), (s) => s).data.length).toBe(0);
    expect(maskToLayer(empty, new Float32Array(0)).data.length).toBe(0);

    const one: PixelImage = { data: new Uint8ClampedArray([10, 20, 30, 255]), width: 1, height: 1 };
    const outs = [
      gradePhoto(one, { shadows: 0.4, contrast: 0.2 }),
      blackWhitePhoto(one),
      duotonePhoto(one, { shadow: '#000000', highlight: '#ffffff', strength: 0.5 }),
      bloomPhoto(one, { strength: 0.5, radius: 3, threshold: 0.2 }),
      aberrationPhoto(one, { amount: 3 })
    ];
    for (const out of outs) {
      expect(out.data.length).toBe(4);
      expect(out.data[3]).toBe(255);
    }
  });

  it('однотонная картинка остаётся предсказуемой', () => {
    const flat = solid(4, 4, [120, 120, 120, 255]);
    const bw = blackWhitePhoto(flat);
    for (let i = 0; i < bw.data.length; i += 4) {
      expect(bw.data[i]).toBeCloseTo(120, 5);
      expect(bw.data[0]).toBe(bw.data[i]);
    }
    // Аберрация на однотонном кадре ничего не меняет, но не падает.
    expect(Array.from(aberrationPhoto(flat, { amount: 2 }).data)).toEqual(Array.from(flat.data));
    // Тёмное однотонное не светится, потому что порог не пройден.
    expect(Array.from(bloomPhoto(flat, { strength: 0.8, radius: 3, threshold: 0.75 }).data)).toEqual(
      Array.from(flat.data)
    );
  });

  it('прозрачные пиксели сохраняют альфу во всех эффектах и в пресетах', () => {
    const img = ramp();
    for (let p = 0; p < img.width * img.height; p += 2) img.data[p * 4 + 3] = 0;
    const alpha = (d: ArrayLike<number>): number[] => {
      const a: number[] = [];
      for (let i = 3; i < d.length; i += 4) a.push(d[i]);
      return a;
    };
    const expected = alpha(img.data);
    const outs = [
      gradePhoto(img, { shadows: 0.4, contrast: 0.3 }),
      blackWhitePhoto(img, { tone: 0.3 }),
      duotonePhoto(img, { shadow: '#203040', highlight: '#F0E0C0', strength: 0.7 }),
      bloomPhoto(img, { strength: 0.6, radius: 3, threshold: 0.4 }),
      aberrationPhoto(img, { amount: 2 }),
      ...STYLE_PRESETS.map((p) => applyStyle(img, p))
    ];
    for (const out of outs) expect(alpha(out.data)).toEqual(expected);
  });

  it('опции вне диапазона обрезаются как раньше', () => {
    const img = ramp();
    const clamped = gradePhoto(img, { exposure: 1, contrast: -1, saturation: 1 });
    const wild = gradePhoto(img, { exposure: 9, contrast: -9, saturation: 9 });
    expect(Array.from(wild.data)).toEqual(Array.from(clamped.data));
    for (const v of wild.data) expect(Number.isFinite(v)).toBe(true);
  });

  it('эффекты не мутируют исходный буфер', () => {
    const img = ramp();
    const snapshot = Array.from(img.data);
    gradePhoto(img, { exposure: 0.5, contrast: 0.4, saturation: 0.5 });
    duotonePhoto(img, { shadow: '#000', highlight: '#fff', strength: 0.5 });
    blackWhitePhoto(img, {});
    bloomPhoto(img, { strength: 0.5, radius: 2 });
    aberrationPhoto(img, { amount: 2 });
    applyStyle(img, STYLE_PRESETS[0]);
    expect(Array.from(img.data)).toEqual(snapshot);
  });
});

describe('applyStyle: детерминированность и параметры', () => {
  it('зерно и виньетка дают одинаковый результат от запуска к запуску', () => {
    const img = ramp();
    const retro = STYLE_PRESETS.find((p) => p.id === 'retro')!;
    expect(Array.from(applyStyle(img, retro).data)).toEqual(Array.from(applyStyle(img, retro).data));
    const noir = STYLE_PRESETS.find((p) => p.id === 'noir')!;
    expect(Array.from(applyStyle(img, noir).data)).toEqual(Array.from(applyStyle(img, noir).data));
    // Но зерно должно реально менять картинку, а не быть нулём.
    const noGrain = { ...retro, params: { ...retro.params, grain: undefined } };
    expect(Array.from(applyStyle(img, retro).data)).not.toEqual(Array.from(applyStyle(img, noGrain).data));
  });

  it('NaN в grain/vignette не портит картинку', () => {
    const img = ramp();
    const preset = {
      id: 'nan',
      label: 'NaN',
      hint: '',
      icon: 'x',
      params: { grain: NaN, vignette: NaN }
    };
    expect(Array.from(applyStyle(img, preset).data)).toEqual(Array.from(img.data));
  });

  it('пустой пресет возвращает копию, а не исходный объект', () => {
    const img = ramp();
    const preset = { id: 'nop', label: 'Пусто', hint: '', icon: 'x', params: {} };
    const out = applyStyle(img, preset);
    expect(out).not.toBe(img);
    expect(out.data).not.toBe(img.data);
    expect(Array.from(out.data)).toEqual(Array.from(img.data));
  });

  it('пресет учитывает exposure из params', () => {
    const img = ramp();
    const preset = { id: 'exp', label: 'Свет', hint: '', icon: 'x', params: { exposure: 0.5 } };
    const out = applyStyle(img, preset);
    expect(out.data[0]).toBeGreaterThan(img.data[0]);
    expect(Array.from(out.data)).toEqual(Array.from(gradePhoto(img, { exposure: 0.5 }).data));
  });
});
