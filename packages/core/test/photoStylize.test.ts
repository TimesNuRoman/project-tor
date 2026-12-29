import { describe, expect, it } from 'vitest';
import {
  ART_EFFECTS,
  comicPhoto,
  edgePhoto,
  embossPhoto,
  glitchPhoto,
  halftonePhoto,
  kuwaharaPhoto,
  pixelatePhoto,
  posterizePhoto,
  sketchPhoto,
  solarizePhoto,
  stylizePhoto,
  thresholdPhoto,
  type ArtEffect
} from '../src/photoStylize';
import {
  grainPhoto,
  lensVignettePhoto,
  motionBlurPhoto,
  tiltShiftPhoto,
  zoomBlurPhoto
} from '../src/photoLens';
import type { PixelImage } from '../src/photo';

// ---------- фикстуры ----------

function makeImg(
  w: number,
  h: number,
  fn: (x: number, y: number) => [number, number, number, number]
): PixelImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = p[0];
      data[i + 1] = p[1];
      data[i + 2] = p[2];
      data[i + 3] = p[3];
    }
  }
  return { data, width: w, height: h };
}

function solid(w: number, h: number, r: number, g: number, b: number, a = 255): PixelImage {
  return makeImg(w, h, () => [r, g, b, a]);
}

/** Цветной градиент с деталями — чтобы любой эффект имел что менять. */
function fancy(w = 64, h = 64): PixelImage {
  return makeImg(w, h, (x, y) => {
    const v = Math.round((x / (w - 1)) * 255);
    const u = Math.round((y / (h - 1)) * 255);
    return [(v + ((x * y) % 37)) % 256, u, ((x * 7 + y * 13) % 200) + 20, 255];
  });
}

/** Шахматные блоки 8×8: сильные перепады для контуров. */
function blocks(w = 64, h = 64): PixelImage {
  return makeImg(w, h, (x, y) => {
    const bx = Math.floor(x / 8);
    const by = Math.floor(y / 8);
    const v = (bx * 37 + by * 73) % 2 === 0 ? 30 : 220;
    return [v, v, v, 255];
  });
}

function px(img: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function snapshot(img: PixelImage): Uint8ClampedArray {
  return new Uint8ClampedArray(img.data);
}

function samePixels(a: PixelImage, b: PixelImage): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

// ---------- диспетчер ----------

describe('stylizePhoto / ART_EFFECTS', () => {
  it('16 эффектов без дублей, каждый меняет кадр и сохраняет размер', () => {
    expect(ART_EFFECTS.length).toBe(16);
    expect(new Set(ART_EFFECTS).size).toBe(16);
    const img = fancy(64, 64);
    const before = snapshot(img);
    for (const effect of ART_EFFECTS) {
      const out = stylizePhoto(img, { effect });
      expect(out.width, effect).toBe(64);
      expect(out.height, effect).toBe(64);
      let diff = 0;
      for (let i = 0; i < img.data.length; i++) if (out.data[i] !== img.data[i]) diff++;
      expect(diff, effect).toBeGreaterThan(0);
      // Детерминизм.
      const again = stylizePhoto(img, { effect });
      expect(again.data, effect).toEqual(out.data);
    }
    expect(img.data).toEqual(before);
  });

  it('strength 0 → байт-в-байт для всех эффектов; неизвестный effect → копия', () => {
    const img = fancy(32, 32);
    for (const effect of ART_EFFECTS) {
      const out = stylizePhoto(img, { effect, strength: 0 });
      expect(out.width, effect).toBe(32);
      expect(out.height, effect).toBe(32);
      expect(out.data, effect).toEqual(img.data);
    }
    const unknown = stylizePhoto(img, { effect: 'watercolor' as unknown as ArtEffect });
    expect(unknown.data).toEqual(img.data);
  });

  it('alpha === 0 не трогается, альфа непрозрачных не меняется', () => {
    const img = makeImg(32, 32, (x, y) => [140, 90, 200, x === 5 && y === 5 ? 0 : 255]);
    const transparent: Array<ArtEffect> = [
      'oil',
      'sketch',
      'comic',
      'halftone',
      'posterize',
      'threshold',
      'solarize',
      'emboss',
      'edge',
      'vignette',
      'grain'
    ];
    for (const effect of transparent) {
      const out = stylizePhoto(img, { effect });
      expect(px(out, 5, 5), effect).toEqual(px(img, 5, 5));
      // Альфа непрозрачных пикселей не меняется.
      for (let i = 3; i < out.data.length; i += 4) {
        if (i !== (5 * 32 + 5) * 4 + 3) expect(out.data[i], effect).toBe(255);
      }
    }
  });

  it('маппинг параметров диспетчера совпадает с вызовами ядра', () => {
    const img = fancy(48, 48);
    expect(samePixels(stylizePhoto(img, { effect: 'comic', level: 0.5 }), comicPhoto(img, { threshold: 0.3, smooth: 1, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'edge', level: 0.4 }), edgePhoto(img, { threshold: 0.2, depth: 1, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'vignette', strength: 0.5 }), lensVignettePhoto(img, { amount: 0.5, radius: 0.85, softness: 0.5, mix: 1 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'zoom_blur', length: 10 }), zoomBlurPhoto(img, { amount: 0.1, samples: 12, cx: 0.5, cy: 0.5, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'tilt_shift', length: 8, focus: 0.25 }), tiltShiftPhoto(img, { radius: 8, focus: 0.25, position: 0.5, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'oil', detail: 5, strength: 0.7 }), kuwaharaPhoto(img, { radius: 5, mix: 0.7 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'sketch', detail: 6, strength: 0.8 }), sketchPhoto(img, { radius: 6, mix: 0.8 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'pixelate', cell: 10, strength: 0.5 }), pixelatePhoto(img, { block: 10, mix: 0.5 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'posterize', colors: 4, strength: 0.8 }), posterizePhoto(img, { levels: 4, mix: 0.8 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'halftone', cell: 6, angle: 30, shape: 'square' }), halftonePhoto(img, { cell: 6, angle: 30, shape: 'square', mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'halftone', shape: 'roundrect' }), halftonePhoto(img, { cell: 8, angle: 45, shape: 'circle', mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'grain', strength: 0.4, grainSize: 2 }), grainPhoto(img, { amount: 0.4, size: 2, color: false, seed: 1337, mix: 1 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'motion_blur', angle: 30, length: 12 }), motionBlurPhoto(img, { angle: 30, length: 12, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'emboss', angle: 30 }), embossPhoto(img, { angle: 30, depth: 1, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'threshold', level: 0.4 }), thresholdPhoto(img, { level: 0.4, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'solarize', level: 0.4 }), solarizePhoto(img, { level: 0.4, mix: 0.9 }))).toBe(true);
    expect(samePixels(stylizePhoto(img, { effect: 'glitch', shift: 8, rows: 5 }), glitchPhoto(img, { shift: 8, rows: 5, seed: 1337, mix: 0.9 }))).toBe(true);
  });
});

// ---------- масло ----------

describe('kuwaharaPhoto', () => {
  it('плоское поле → байт-в-байт', () => {
    const flat = solid(40, 30, 100, 150, 200);
    const out = kuwaharaPhoto(flat, { radius: 3, mix: 1 });
    expect(out.data).toEqual(flat.data);
    expect([out.width, out.height]).toEqual([40, 30]);
  });

  it('граница двух цветов: результат — чистый цвет, не смесь', () => {
    const halves = makeImg(64, 32, (x) => (x < 32 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const out = kuwaharaPhoto(halves, { radius: 3 });
    for (const x of [28, 30, 31]) expect([0, 255]).toContain(px(out, x, 16)[0]);
    for (const x of [32, 34, 36]) expect([0, 255]).toContain(px(out, x, 16)[0]);
    // В 2 px от границы окно целиком в однотонной области — чистый цвет.
    expect(px(out, 30, 16)[0]).toBe(0);
    expect(px(out, 33, 16)[0]).toBe(255);
  });

  it('radius 0 = 1, radius 99 = 8; mix 0 → копия; mix 0.5 — середина', () => {
    const img = fancy(48, 48);
    expect(kuwaharaPhoto(img, { radius: 0 }).data).toEqual(kuwaharaPhoto(img, { radius: 1 }).data);
    expect(kuwaharaPhoto(img, { radius: 99 }).data).toEqual(kuwaharaPhoto(img, { radius: 8 }).data);
    expect(kuwaharaPhoto(img, { radius: 3, mix: 0 }).data).toEqual(img.data);
    const full = kuwaharaPhoto(img, { radius: 3, mix: 1 });
    const half = kuwaharaPhoto(img, { radius: 3, mix: 0.5 });
    let checked = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      if (full.data[i] !== img.data[i]) {
        expect(half.data[i]).toBe(Math.round((img.data[i] + full.data[i]) / 2));
        checked++;
        if (checked >= 20) break;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('вход не мутируется', () => {
    const img = fancy(32, 32);
    const before = snapshot(img);
    kuwaharaPhoto(img, { radius: 3 });
    expect(img.data).toEqual(before);
  });
});

// ---------- карандаш ----------

describe('sketchPhoto', () => {
  it('равномерно серое → белая бумага; белое → белое', () => {
    const gray = solid(32, 32, 128, 128, 128);
    const out = sketchPhoto(gray, { radius: 4 });
    for (let i = 0; i < out.data.length; i += 4) expect(out.data[i]).toBeGreaterThanOrEqual(250);
    const white = solid(16, 16, 255, 255, 255);
    const wOut = sketchPhoto(white, { radius: 3 });
    for (let i = 0; i < wOut.data.length; i += 4) expect(wOut.data[i]).toBe(255);
  });

  it('линия темнее фона, радиус меняет картинку, mix 0 → копия', () => {
    const line = makeImg(33, 17, (x) => (x >= 15 && x <= 17 ? [60, 60, 60, 255] : [255, 255, 255, 255]));
    const out = sketchPhoto(line, { radius: 2 });
    const lineVal = out.data[(8 * 33 + 16) * 4];
    const bgVal = out.data[(8 * 33 + 0) * 4];
    expect(lineVal).toBeLessThan(bgVal);
    const r2 = sketchPhoto(line, { radius: 2 });
    const r8 = sketchPhoto(line, { radius: 8 });
    expect(r2.data).not.toEqual(r8.data);
    expect(sketchPhoto(line, { radius: 2, mix: 0 }).data).toEqual(line.data);
  });
});

// ---------- комикс ----------

describe('comicPhoto', () => {
  it('квантование: 2 уровня → {0,255}, 5 уровней → ровно 5 значений', () => {
    const img = fancy(64, 64);
    const two = comicPhoto(img, { colors: 2, threshold: 1, smooth: 0 });
    const vals2 = new Set<number>();
    for (let i = 0; i < two.data.length; i += 4) vals2.add(two.data[i]);
    expect([...vals2].sort((a, b) => a - b)).toEqual([0, 255]);
    const five = comicPhoto(img, { colors: 5, threshold: 1, smooth: 0 });
    const vals5 = new Set<number>();
    for (let i = 0; i < five.data.length; i += 4) vals5.add(five.data[i]);
    expect(vals5.size).toBe(5);
  });

  it('контур: INK (17,17,17), рост threshold уменьшает число контурных пикселей', () => {
    const img = blocks(64, 64);
    const inkCount = (out: PixelImage): number => {
      let c = 0;
      for (let i = 0; i < out.data.length; i += 4) {
        if (out.data[i] === 17 && out.data[i + 1] === 17 && out.data[i + 2] === 17) c++;
      }
      return c;
    };
    const t1 = comicPhoto(img, { threshold: 0.1 });
    const t5 = comicPhoto(img, { threshold: 0.5 });
    const n1 = inkCount(t1);
    const n5 = inkCount(t5);
    expect(n1).toBeGreaterThan(0);
    expect(n5).toBeLessThan(n1);
    // Контурный пиксель ровно цвета чернил.
    let found = false;
    for (let i = 0; i < t1.data.length; i += 4) {
      if (t1.data[i] === 17 && t1.data[i + 1] === 17 && t1.data[i + 2] === 17) found = true;
    }
    expect(found).toBe(true);
  });

  it('плоское поле → без контура; mix 0 → копия', () => {
    const flat = solid(24, 24, 100, 150, 200);
    const out = comicPhoto(flat, { threshold: 0.25 });
    let ink = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i] === 17 && out.data[i + 1] === 17 && out.data[i + 2] === 17) ink++;
    }
    expect(ink).toBe(0);
    expect(comicPhoto(flat, { mix: 0 }).data).toEqual(flat.data);
  });
});

// ---------- полутон ----------

describe('halftonePhoto', () => {
  it('белое → бумага, чёрное → чернила (квадратная точка), круг оставляет углы ячеек', () => {
    const white = solid(32, 32, 255, 255, 255);
    const black = solid(32, 32, 0, 0, 0);
    const w = halftonePhoto(white, { angle: 0, cell: 8 });
    for (let i = 0; i < w.data.length; i += 4) {
      expect(w.data[i]).toBe(255);
      expect(w.data[i + 1]).toBe(255);
      expect(w.data[i + 2]).toBe(255);
    }
    // Сглаживание края даёт около 1.5% точек у центров ячеек при сетке под 45°.
    const wDef = halftonePhoto(white, {});
    let notPaper = 0;
    for (let i = 0; i < wDef.data.length; i += 4) {
      if (wDef.data[i] !== 255 || wDef.data[i + 1] !== 255 || wDef.data[i + 2] !== 255) notPaper++;
    }
    expect(notPaper / (32 * 32)).toBeLessThan(0.05);
    // Квадратная точка при полном покрытии заливает ячейку целиком.
    const bSq = halftonePhoto(black, { angle: 0, cell: 8, shape: 'square' });
    for (let i = 0; i < bSq.data.length; i += 4) {
      expect(bSq.data[i]).toBe(17);
      expect(bSq.data[i + 1]).toBe(17);
      expect(bSq.data[i + 2]).toBe(17);
    }
    // Круглая точка: центр ячейки — чернила, угол ячейки — бумага.
    const bCirc = halftonePhoto(black, { angle: 0, cell: 8, shape: 'circle' });
    expect(px(bCirc, 4, 4)).toEqual([17, 17, 17, 255]);
    expect(px(bCirc, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('cell / angle / shape меняют растр; angle 0 и 90 эквивалентны', () => {
    const img = fancy(32, 32);
    const c4 = halftonePhoto(img, { cell: 4 });
    const c8 = halftonePhoto(img, { cell: 8 });
    expect(c4.data).not.toEqual(c8.data);
    const a0 = halftonePhoto(img, { cell: 6, angle: 0 });
    const a45 = halftonePhoto(img, { cell: 6, angle: 45 });
    const a90 = halftonePhoto(img, { cell: 6, angle: 90 });
    expect(a0.data).not.toEqual(a45.data);
    expect(a0.data).toEqual(a90.data);
    const circle = halftonePhoto(img, { cell: 6, angle: 0, shape: 'circle' });
    const line = halftonePhoto(img, { cell: 6, angle: 0, shape: 'line' });
    const square = halftonePhoto(img, { cell: 6, angle: 0, shape: 'square' });
    const diamond = halftonePhoto(img, { cell: 6, angle: 0, shape: 'diamond' });
    expect(line.data).not.toEqual(circle.data);
    expect(diamond.data).not.toEqual(square.data);
    expect(halftonePhoto(img, { mix: 0 }).data).toEqual(img.data);
  });

  it('строгий парсинг ink/paper: мусор → дефолты, свои цвета работают', () => {
    const white = solid(16, 16, 255, 255, 255);
    const bad = halftonePhoto(white, { angle: 0, paper: 'white' });
    expect(bad.data[0]).toBe(255);
    const custom = halftonePhoto(white, { angle: 0, ink: '#000', paper: '#fff' });
    expect(custom.data[0]).toBe(255);
    const black = solid(16, 16, 0, 0, 0);
    const inked = halftonePhoto(black, { angle: 0, cell: 8, shape: 'square', ink: '#ff0000' });
    expect(inked.data[0]).toBe(255);
    expect(inked.data[1]).toBe(0);
    expect(inked.data[2]).toBe(0);
  });
});

// ---------- пикселизация ----------

describe('pixelatePhoto', () => {
  it('блок — средний цвет квадранта; блок больше кадра — однотонность', () => {
    const colors: Array<[number, number, number]> = [
      [200, 40, 40],
      [40, 200, 40],
      [40, 40, 200],
      [200, 200, 40]
    ];
    const img = makeImg(32, 32, (x, y) => {
      const q = (y < 16 ? 0 : 2) + (x < 16 ? 0 : 1);
      const c = colors[q];
      return [c[0], c[1], c[2], 255];
    });
    const out = pixelatePhoto(img, { block: 8 });
    expect([out.width, out.height]).toEqual([32, 32]);
    expect(px(out, 0, 0)).toEqual([200, 40, 40, 255]);
    expect(px(out, 7, 7)).toEqual([200, 40, 40, 255]);
    // Блок 8..15 ещё внутри левого верхнего квадранта (x < 16).
    expect(px(out, 8, 0)).toEqual([200, 40, 40, 255]);
    expect(px(out, 16, 0)).toEqual([40, 200, 40, 255]);
    expect(px(out, 24, 24)).toEqual([200, 200, 40, 255]);
    const huge = pixelatePhoto(img, { block: 1000 });
    const first = px(huge, 0, 0);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) expect(px(huge, x, y)).toEqual(first);
    }
    expect(pixelatePhoto(img, { mix: 0 }).data).toEqual(img.data);
  });
});

// ---------- постеризация ----------

describe('posterizePhoto', () => {
  it('levels 2 → {0,255}; levels 5 → 5 значений; clamp 1/99', () => {
    const img = fancy(64, 64);
    const two = posterizePhoto(img, { levels: 2 });
    const vals = new Set<number>();
    for (let i = 0; i < two.data.length; i += 4) vals.add(two.data[i]);
    expect([...vals].sort((a, b) => a - b)).toEqual([0, 255]);
    const five = posterizePhoto(img, { levels: 5 });
    const v5 = new Set<number>();
    for (let i = 0; i < five.data.length; i += 4) v5.add(five.data[i]);
    expect(v5.size).toBe(5);
    expect(posterizePhoto(img, { levels: 1 }).data).toEqual(posterizePhoto(img, { levels: 2 }).data);
    expect(posterizePhoto(img, { levels: 99 }).data).toEqual(posterizePhoto(img, { levels: 16 }).data);
    expect(posterizePhoto(img, { mix: 0 }).data).toEqual(img.data);
  });
});

// ---------- порог и соляризация ----------

describe('thresholdPhoto / solarizePhoto', () => {
  it('порог: 127 → 0, 128 → 255, только {0,255}', () => {
    const img = makeImg(8, 8, (x, y) => {
      const v = y < 4 ? 127 : 128;
      return [v, v, v, 255];
    });
    const out = thresholdPhoto(img, { level: 0.5 });
    expect(px(out, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(px(out, 0, 4)).toEqual([255, 255, 255, 255]);
    const vals = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) vals.add(out.data[i]);
    expect([...vals].sort((a, b) => a - b)).toEqual([0, 255]);
    expect(thresholdPhoto(img, { mix: 0 }).data).toEqual(img.data);
    expect(thresholdPhoto(fancy(16, 16), { level: NaN as unknown as number }).data).toEqual(
      thresholdPhoto(fancy(16, 16), { level: 0.5 }).data
    );
  });

  it('соляризация: level 1 → копия; level 0 → 255−v; level 0.5 → 200→55, 100→100', () => {
    const img = makeImg(4, 1, (x) => {
      const v = [0, 100, 200, 255][x];
      return [v, v, v, 255];
    });
    expect(solarizePhoto(img, { level: 1 }).data).toEqual(img.data);
    const zero = solarizePhoto(img, { level: 0 });
    expect(px(zero, 0, 0)[0]).toBe(0);
    expect(px(zero, 1, 0)[0]).toBe(155);
    expect(px(zero, 2, 0)[0]).toBe(55);
    expect(px(zero, 3, 0)[0]).toBe(0);
    const half = solarizePhoto(img, { level: 0.5 });
    expect(px(half, 2, 0)[0]).toBe(55);
    expect(px(half, 1, 0)[0]).toBe(100);
    expect(solarizePhoto(img, { mix: 0 }).data).toEqual(img.data);
  });
});

// ---------- тиснение и контур ----------

describe('embossPhoto', () => {
  it('плоское поле → 128; граница ступеньки меняет знак при angle 180', () => {
    const flat = solid(16, 16, 90, 90, 90);
    const fOut = embossPhoto(flat, {});
    for (let i = 0; i < fOut.data.length; i += 4) expect(fOut.data[i]).toBe(128);
    const step = makeImg(32, 8, (x) => (x < 16 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const e0 = embossPhoto(step, { angle: 0 });
    const e180 = embossPhoto(step, { angle: 180 });
    // Перепад чувствуется на столбцах 15 и 16, вдали — ровный серый 128.
    expect(px(e0, 15, 4)[0]).toBe(255);
    expect(px(e0, 16, 4)[0]).toBe(255);
    expect(px(e0, 5, 4)[0]).toBe(128);
    expect(px(e180, 15, 4)[0]).toBe(0);
    expect(px(e180, 16, 4)[0]).toBe(0);
    expect(px(e180, 5, 4)[0]).toBe(128);
  });

  it('depth 2 вдвое сильнее depth 1 (до clamp); mix 0 → копия; кадр < 2 px → копия', () => {
    const step = makeImg(32, 8, (x) => (x < 16 ? [0, 0, 0, 255] : [50, 50, 50, 255]));
    const d1 = embossPhoto(step, { angle: 0, depth: 1 });
    const d2 = embossPhoto(step, { angle: 0, depth: 2 });
    const v1 = px(d1, 15, 4)[0];
    const v2 = px(d2, 15, 4)[0];
    expect(v1).toBeGreaterThan(128);
    expect(v2 - 128).toBe((v1 - 128) * 2);
    expect(embossPhoto(step, { depth: 1, mix: 0 }).data).toEqual(step.data);
    const tiny = makeImg(1, 5, () => [10, 20, 30, 255]);
    expect(embossPhoto(tiny, {}).data).toEqual(tiny.data);
  });
});

describe('edgePhoto', () => {
  it('плоское → 0; ступенька даёт линию; invert инвертирует; threshold гасит слабую ступеньку', () => {
    const flat = solid(16, 16, 90, 90, 90);
    const fOut = edgePhoto(flat, {});
    expect(px(fOut, 5, 5)[0]).toBe(0);
    const invFlat = edgePhoto(flat, { invert: true });
    expect(px(invFlat, 5, 5)[0]).toBe(255);
    const step = makeImg(32, 8, (x) => (x < 16 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const e = edgePhoto(step, {});
    expect(px(e, 15, 4)[0]).toBeGreaterThan(0);
    expect(px(e, 5, 4)[0]).toBe(0);
    const eInv = edgePhoto(step, { invert: true });
    expect(px(eInv, 5, 4)[0]).toBe(255);
    expect(px(eInv, 15, 4)[0]).toBeLessThan(255);
    const weak = makeImg(32, 8, (x) => (x < 16 ? [0, 0, 0, 255] : [100, 100, 100, 255]));
    expect(px(edgePhoto(weak, { threshold: 0.1 }), 15, 4)[0]).toBe(100);
    expect(px(edgePhoto(weak, { threshold: 0.5 }), 15, 4)[0]).toBe(0);
    expect(edgePhoto(step, { mix: 0 }).data).toEqual(step.data);
    const thin = makeImg(1, 8, () => [10, 20, 30, 255]);
    expect(edgePhoto(thin, {}).data).toEqual(thin.data);
  });
});

// ---------- глитч ----------

describe('glitchPhoto', () => {
  it('shift 0 + rows 0 → копия; раскол R/B по горизонтальному градиенту', () => {
    const W = 32;
    const img = makeImg(W, 8, (x) => [x * 7, 100 + x, x * 4, 255]);
    expect(glitchPhoto(img, { shift: 0, rows: 0 }).data).toEqual(img.data);
    const out = glitchPhoto(img, { shift: 10, rows: 0 });
    for (let x = 10; x < W; x++) {
      expect(px(out, x, 2)[0]).toBe(px(img, x - 10, 2)[0]);
      expect(px(out, x, 2)[1]).toBe(px(img, x, 2)[1]);
      expect(px(out, x, 2)[3]).toBe(255);
    }
    for (let x = 0; x < W - 10; x++) {
      expect(px(out, x, 2)[2]).toBe(px(img, x + 10, 2)[2]);
    }
    // Края упираются в границу кадра.
    expect(px(out, 0, 2)[0]).toBe(px(img, 0, 2)[0]);
    expect(px(out, W - 1, 2)[2]).toBe(px(img, W - 1, 2)[2]);
  });

  it('полосы: shift 0 + rows 6 меняет картинку; seed влияет, повтор детерминирован', () => {
    const img = makeImg(48, 32, (x, y) => [x * 5, y * 7, (x + y) * 3, 255]);
    const rowOnly = glitchPhoto(img, { shift: 0, rows: 6 });
    expect(rowOnly.data).not.toEqual(img.data);
    const s1 = glitchPhoto(img, { shift: 10, rows: 10, seed: 1 });
    const s2 = glitchPhoto(img, { shift: 10, rows: 10, seed: 2 });
    expect(s1.data).not.toEqual(s2.data);
    expect(glitchPhoto(img, { shift: 10, rows: 10, seed: 1 }).data).toEqual(s1.data);
    expect(glitchPhoto(img, { shift: 10, rows: 10, seed: 1, mix: 0 }).data).toEqual(img.data);
  });
});

// ---------- перфоманс ----------

describe('перфоманс стилизации 1000×1000', () => {
  it('kuwahara r=4 и sketch r=4 — меньше 1000 мс', () => {
    const img = fancy(1000, 1000);
    const t0 = performance.now();
    kuwaharaPhoto(img, { radius: 4 });
    const tK = Math.round(performance.now() - t0);
    const t1 = performance.now();
    sketchPhoto(img, { radius: 4 });
    const tS = Math.round(performance.now() - t1);
    console.log('photoStylize perf (ms): kuwahara r4', tK, 'sketch r4', tS);
    expect(tK).toBeLessThan(1000);
    expect(tS).toBeLessThan(1000);
  }, 60000);
});
