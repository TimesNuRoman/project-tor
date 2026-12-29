import { describe, expect, it } from 'vitest';
import {
  grainPhoto,
  hash01,
  lensVignettePhoto,
  mixBlend,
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

function fancy(w = 64, h = 64): PixelImage {
  return makeImg(w, h, (x, y) => [
    Math.round((x / (w - 1)) * 255),
    Math.round((y / (h - 1)) * 255),
    (x * 7 + y * 13) % 256,
    255
  ]);
}

function px(img: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

function snapshot(img: PixelImage): Uint8ClampedArray {
  return new Uint8ClampedArray(img.data);
}

// ---------- mixBlend ----------

describe('mixBlend', () => {
  const a = makeImg(4, 2, (x, y) => [x * 40, y * 80, 10, 255]);
  const b = makeImg(4, 2, (x, y) => [255 - x * 30, 50, 200, 128]);

  it('0 → копия оригинала, 1 → копия эффекта, NaN → 1', () => {
    expect(mixBlend(a, b, 0).data).toEqual(a.data);
    expect(mixBlend(a, b, 0).width).toBe(4);
    expect(mixBlend(a, b, 1).data).toEqual(b.data);
    expect(mixBlend(a, b, 1).height).toBe(2);
    expect(mixBlend(a, b, NaN).data).toEqual(b.data);
    expect(mixBlend(a, b, -1).data).toEqual(a.data);
    expect(mixBlend(a, b, 5).data).toEqual(b.data);
  });

  it('0.5 → round((a+b)/2) по каждому каналу и альфе', () => {
    const out = mixBlend(a, b, 0.5);
    expect([out.width, out.height]).toEqual([4, 2]);
    for (let i = 0; i < a.data.length; i++) {
      expect(out.data[i]).toBe(Math.round((a.data[i] + b.data[i]) / 2));
    }
    expect(a.data).not.toEqual(out.data);
  });

  it('вход не мутируется', () => {
    const ba = snapshot(a);
    const bb = snapshot(b);
    mixBlend(a, b, 0.3);
    expect(a.data).toEqual(ba);
    expect(b.data).toEqual(bb);
  });
});

// ---------- motion blur ----------

describe('motionBlurPhoto', () => {
  it('length 0 и 1 → копия; mix 0 → копия', () => {
    const img = fancy(40, 24);
    expect(motionBlurPhoto(img, { length: 0 }).data).toEqual(img.data);
    expect(motionBlurPhoto(img, { length: 1 }).data).toEqual(img.data);
    expect(motionBlurPhoto(img, { length: 12, mix: 0 }).data).toEqual(img.data);
  });

  it('горизонтальное размытие импульса: симметрия и сохранение яркости', () => {
    const W = 41;
    const img = makeImg(W, 1, (x) => (x === 20 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const out = motionBlurPhoto(img, { angle: 0, length: 9, samples: 9 });
    expect([out.width, out.height]).toEqual([W, 1]);
    // Симметрия относительно центрального пикселя.
    for (let x = 0; x < W; x++) {
      expect(Math.abs(out.data[x * 4] - out.data[(W - 1 - x) * 4])).toBeLessThanOrEqual(1);
    }
    // Суммарная яркость сохраняется (±5%).
    const sum = (im: PixelImage): number => {
      let s = 0;
      for (let i = 0; i < im.data.length; i += 4) s += im.data[i];
      return s;
    };
    const before = sum(img);
    const after = sum(out);
    expect(Math.abs(after - before) / before).toBeLessThanOrEqual(0.05);
    // Размытие реально размазано по x.
    expect(out.data[20 * 4]).toBeLessThan(255);
    expect(out.data[17 * 4]).toBeGreaterThan(0);
  });

  it('angle 90 размазывает по вертикали; импульс в углу не даёт прозрачности', () => {
    const img = makeImg(21, 21, (x, y) => (x === 10 && y === 10 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const out = motionBlurPhoto(img, { angle: 90, length: 9, samples: 9 });
    expect(px(out, 10, 7)[0]).toBeGreaterThan(0);
    expect(px(out, 10, 13)[0]).toBeGreaterThan(0);
    expect(px(out, 7, 10)[0]).toBe(0);
    expect(px(out, 13, 10)[0]).toBe(0);

    const corner = makeImg(16, 16, (x, y) => (x === 0 && y === 0 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const diag = motionBlurPhoto(corner, { angle: 45, length: 12, samples: 8 });
    for (let i = 3; i < diag.data.length; i += 4) expect(diag.data[i]).toBe(255);
  });

  it('samples и length нормализуются, результат детерминирован', () => {
    const img = fancy(32, 32);
    const a = motionBlurPhoto(img, { angle: 30, length: 8, samples: 5 });
    const b = motionBlurPhoto(img, { angle: 30, length: 8, samples: 5 });
    expect(a.data).toEqual(b.data);
    // samples 0 → clamp 2: меньше отсчётов — резче; не падает.
    const low = motionBlurPhoto(img, { angle: 0, length: 8, samples: 0 });
    expect(low.data).not.toEqual(img.data);
    // Infinity length → clamp 64 (но не больше диагонали кадра).
    const inf = motionBlurPhoto(img, { angle: 0, length: Infinity });
    expect(inf.data).not.toEqual(img.data);
  });
});

// ---------- zoom blur ----------

describe('zoomBlurPhoto', () => {
  it('amount 0 → копия; mix 0 → копия', () => {
    const img = fancy(48, 48);
    expect(zoomBlurPhoto(img, { amount: 0 }).data).toEqual(img.data);
    expect(zoomBlurPhoto(img, { amount: 0.2, mix: 0 }).data).toEqual(img.data);
  });

  it('центр кадра не меняется, радиальная симметрия сохраняется', () => {
    const img = makeImg(65, 65, (x, y) => {
      const dx = x - 32;
      const dy = y - 32;
      const d = Math.hypot(dx, dy);
      const v = Math.min(255, Math.round(d * 7));
      return [v, (x * 3 + y * 5) % 256, Math.round((x + y) * 2), 255];
    });
    const out = zoomBlurPhoto(img, { amount: 0.3 });
    expect(px(out, 32, 32)).toEqual(px(img, 32, 32));
    // Радиально-симметричная картинка размывается симметрично.
    const ring = makeImg(65, 65, (x, y) => {
      const d = Math.hypot(x + 0.5 - 32.5, y + 0.5 - 32.5);
      const v = Math.max(0, Math.min(255, Math.round(255 - Math.abs(d - 20) * 12)));
      return [v, v, v, 255];
    });
    const rOut = zoomBlurPhoto(ring, { amount: 0.3 });
    for (let y = 0; y < 65; y++) {
      for (let x = 0; x < 65; x++) {
        expect(Math.abs(px(rOut, x, y)[0] - px(rOut, 64 - x, y)[0])).toBeLessThanOrEqual(1);
        expect(Math.abs(px(rOut, x, y)[0] - px(rOut, x, 64 - y)[0])).toBeLessThanOrEqual(1);
      }
    }
    expect(rOut.data).not.toEqual(ring.data);
  });

  it('amount Infinity → clamp 0.5, samples 1 → clamp 2', () => {
    const img = fancy(32, 32);
    const clamped = zoomBlurPhoto(img, { amount: Infinity });
    const half = zoomBlurPhoto(img, { amount: 0.5 });
    expect(clamped.data).toEqual(half.data);
    const one = zoomBlurPhoto(img, { amount: 0.3, samples: 1 });
    const two = zoomBlurPhoto(img, { amount: 0.3, samples: 2 });
    expect(one.data).toEqual(two.data);
  });
});

// ---------- tilt-shift ----------

describe('tiltShiftPhoto', () => {
  it('focus 0.5, position 0.5 → байт-в-байт; mix 0 → копия', () => {
    const img = fancy(48, 40);
    expect(tiltShiftPhoto(img, { focus: 0.5, position: 0.5 }).data).toEqual(img.data);
    expect(tiltShiftPhoto(img, { focus: 0.2, mix: 0 }).data).toEqual(img.data);
  });

  it('резкая полоса не меняется, края размыты; radius меняет силу', () => {
    const W = 48;
    const H = 40;
    const img = fancy(W, H);
    const out = tiltShiftPhoto(img, { focus: 0.2, position: 0.5, radius: 8 });
    expect([out.width, out.height]).toEqual([W, H]);
    for (let y = 0; y < H; y++) {
      const yn = (y + 0.5) / H;
      if (Math.abs(yn - 0.5) <= 0.2) {
        for (let x = 0; x < W; x++) {
          expect(px(out, x, y), 'row ' + y).toEqual(px(img, x, y));
        }
      }
    }
    // Верхняя строка (yn = 0.0125, dist = 0.4875 ≥ 2·focus = 0.4 → w = 1) размыта.
    let topDiff = 0;
    for (let x = 0; x < W; x++) if (out.data[x * 4] !== img.data[x * 4]) topDiff++;
    expect(topDiff).toBeGreaterThan(0);
    const r4 = tiltShiftPhoto(img, { focus: 0.2, position: 0.5, radius: 4 });
    const r16 = tiltShiftPhoto(img, { focus: 0.2, position: 0.5, radius: 16 });
    expect(r4.data).not.toEqual(r16.data);
    expect(r16.data).not.toEqual(out.data);
  });

  it('position смещает резкую полосу', () => {
    const img = fancy(48, 40);
    const top = tiltShiftPhoto(img, { focus: 0.15, position: 0.15, radius: 8 });
    // Полоса вокруг position: строки в районе y/H ≈ 0.15 совпадают с исходником.
    for (let y = 0; y < 40; y++) {
      const yn = (y + 0.5) / 40;
      if (Math.abs(yn - 0.15) <= 0.15) {
        for (let x = 0; x < 48; x++) expect(px(top, x, y)).toEqual(px(img, x, y));
      }
    }
    // Нижняя строка далеко от полосы — размыта.
    let bottomDiff = 0;
    const row = 39 * 48 * 4;
    for (let x = 0; x < 48; x++) if (top.data[row + x * 4] !== img.data[row + x * 4]) bottomDiff++;
    expect(bottomDiff).toBeGreaterThan(0);
  });
});

// ---------- виньетка ----------

describe('lensVignettePhoto', () => {
  it('amount 0 → копия; центр не меняется; corner ≈ round(200·0.55) = 110', () => {
    const gray = solid(100, 100, 200, 200, 200);
    expect(lensVignettePhoto(gray, { amount: 0 }).data).toEqual(gray.data);
    const out = lensVignettePhoto(gray, { amount: 0.5, radius: 0.85, shape: 'ellipse', softness: 0.5 });
    expect(px(out, 50, 50)[0]).toBe(200);
    expect(px(out, 0, 0)[0]).toBe(110);
    expect(px(out, 0, 0)[3]).toBe(255);
    expect(lensVignettePhoto(gray, { amount: 0.5, mix: 0 }).data).toEqual(gray.data);
  });

  it('отрицательный amount высветляет углы; shapes различаются', () => {
    const gray = solid(100, 100, 200, 200, 200);
    const light = lensVignettePhoto(gray, { amount: -0.5 });
    expect(px(light, 0, 0)[0]).toBeGreaterThan(200);
    expect(px(light, 50, 50)[0]).toBe(200);
    const ellipse = lensVignettePhoto(gray, { amount: 0.5, radius: 0.85, shape: 'ellipse', softness: 0.5 });
    const rect = lensVignettePhoto(gray, { amount: 0.5, radius: 0.85, shape: 'rect', softness: 0.5 });
    const round = lensVignettePhoto(gray, { amount: 0.5, radius: 0.85, shape: 'roundrect', softness: 0.5 });
    expect(rect.data).not.toEqual(ellipse.data);
    expect(round.data).not.toEqual(ellipse.data);
    // Точка (0.9W, 0.1H): формы дают разный множитель.
    const p: [number, number] = [90, 10];
    expect(px(ellipse, p[0], p[1])[0]).not.toBe(px(rect, p[0], p[1])[0]);
    // Мусорная форма → эллипс.
    const bad = lensVignettePhoto(gray, {
      amount: 0.5,
      shape: 'hexagon' as unknown as 'ellipse'
    });
    expect(bad.data).toEqual(ellipse.data);
  });

  it('softness меняет ширину перехода в средней зоне', () => {
    const gray = solid(100, 100, 200, 200, 200);
    const hard = lensVignettePhoto(gray, { amount: 0.6, radius: 0.85, softness: 0.1 });
    const soft = lensVignettePhoto(gray, { amount: 0.6, radius: 0.85, softness: 1 });
    // Точка в средней зоне (дальше половины радиуса, до края).
    let diff = 0;
    for (let i = 0; i < gray.data.length; i += 4) if (hard.data[i] !== soft.data[i]) diff++;
    expect(diff).toBeGreaterThan(0);
    const mid = px(hard, 90, 50)[0];
    expect(px(soft, 90, 50)[0]).not.toBe(mid);
  });
});

// ---------- зерно ----------

describe('grainPhoto', () => {
  it('amount 0 → копия; mix 0 → копия; alpha 0 не тронута', () => {
    const gray = solid(32, 32, 128, 128, 128);
    expect(grainPhoto(gray, { amount: 0 }).data).toEqual(gray.data);
    expect(grainPhoto(gray, { amount: 0.4, mix: 0 }).data).toEqual(gray.data);
    const withHole = makeImg(16, 16, (x, y) => [128, 128, 128, x === 3 && y === 3 ? 0 : 255]);
    const out = grainPhoto(withHole, { amount: 0.5 });
    expect(px(out, 3, 3)).toEqual(px(withHole, 3, 3));
    expect(px(out, 3, 3)[3]).toBe(0);
  });

  it('size 3: дельта постоянна внутри блока 3×3; size clamp', () => {
    const gray = solid(24, 24, 128, 128, 128);
    const out = grainPhoto(gray, { amount: 0.4, size: 3 });
    for (let by = 0; by < 24; by += 3) {
      for (let bx = 0; bx < 24; bx += 3) {
        const first = out.data[(by * 24 + bx) * 4];
        for (let y = by; y < by + 3; y++) {
          for (let x = bx; x < bx + 3; x++) {
            expect(out.data[(y * 24 + x) * 4], 'block ' + bx + ',' + by).toBe(first);
          }
        }
      }
    }
    expect(grainPhoto(gray, { amount: 0.4, size: 0 }).data).toEqual(
      grainPhoto(gray, { amount: 0.4, size: 1 }).data
    );
    expect(grainPhoto(gray, { amount: 0.4, size: 99 }).data).toEqual(
      grainPhoto(gray, { amount: 0.4, size: 4 }).data
    );
  });

  it('color: true разводит каналы; seed меняет растр; повтор детерминирован', () => {
    const gray = solid(32, 32, 128, 128, 128);
    const mono = grainPhoto(gray, { amount: 0.4 });
    for (let i = 0; i < mono.data.length; i += 4) {
      expect(mono.data[i]).toBe(mono.data[i + 1]);
      expect(mono.data[i + 1]).toBe(mono.data[i + 2]);
    }
    const color = grainPhoto(gray, { amount: 0.4, color: true });
    let dotted = 0;
    for (let i = 0; i < color.data.length; i += 4) {
      if (color.data[i] !== color.data[i + 1]) dotted++;
    }
    expect(dotted).toBeGreaterThan(0);
    const s1 = grainPhoto(gray, { amount: 0.3, seed: 1 });
    const s2 = grainPhoto(gray, { amount: 0.3, seed: 2 });
    expect(s1.data).not.toEqual(s2.data);
    expect(grainPhoto(gray, { amount: 0.3, seed: 1 }).data).toEqual(s1.data);
  });

  it('средняя дельта ≈ amount·24 (амплитуда ±amount·48)', () => {
    const gray = solid(64, 64, 128, 128, 128);
    const amount = 0.18;
    const out = grainPhoto(gray, { amount });
    let sum = 0;
    let n = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      sum += Math.abs(out.data[i] - 128);
      n++;
    }
    const mean = sum / n;
    const expected = amount * 24;
    expect(Math.abs(mean - expected)).toBeLessThanOrEqual(expected * 0.15);
  });

  it('hash01 детерминирован и лежит в [0,1)', () => {
    const a = hash01(3, 7, 1337);
    expect(a).toBe(hash01(3, 7, 1337));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(hash01(3, 7, 1)).not.toBe(hash01(3, 7, 2));
  });
});

// ---------- перфоманс ----------

describe('перфоманс оптики 1000×1000', () => {
  it('motionBlur / zoomBlur / tiltShift / lensVignette / grain — меньше 800 мс', () => {
    const img = fancy(1000, 1000);
    const times: Record<string, number> = {};
    const time = (name: string, fn: () => unknown) => {
      const t0 = performance.now();
      fn();
      times[name] = Math.round(performance.now() - t0);
    };
    time('motionBlur length 24', () => motionBlurPhoto(img, { length: 24 }));
    time('zoomBlur amount 0.2', () => zoomBlurPhoto(img, { amount: 0.2 }));
    time('tiltShift radius 16', () => tiltShiftPhoto(img, { radius: 16 }));
    time('lensVignette amount 0.6', () => lensVignettePhoto(img, { amount: 0.6 }));
    time('grain amount 0.4', () => grainPhoto(img, { amount: 0.4 }));
    console.log('photoLens perf (ms):', JSON.stringify(times));
    for (const [name, ms] of Object.entries(times)) {
      expect(ms, name).toBeLessThan(800);
    }
  }, 60000);
});
