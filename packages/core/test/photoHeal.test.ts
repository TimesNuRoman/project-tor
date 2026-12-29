import { describe, expect, it } from 'vitest';
import { healSpot, type PixelImage } from '../src/photo';
import {
  areaMask,
  contentAwareFill,
  healRegion,
  removeObjects
} from '../src/photoHeal';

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

function rectMask(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Float32Array {
  const m = new Float32Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1;
  return m;
}

function sumMask(m: Float32Array): number {
  let s = 0;
  for (let i = 0; i < m.length; i++) s += m[i];
  return s;
}

function px(im: PixelImage, x: number, y: number): [number, number, number, number] {
  const i = (y * im.width + x) * 4;
  return [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]];
}

describe('contentAwareFill: exemplar', () => {
  it('продолжает горизонтальный градиент через дыру', () => {
    const w = 20;
    const h = 20;
    const src = img(w, h, (x) => {
      const v = 20 + x * 10;
      return [v, v, v, 255];
    });
    const mask = rectMask(w, h, 8, 8, 12, 12);
    const h0 = hashImage(src);
    const res = contentAwareFill(src, mask, { patch: 5, search: 48 });
    expect(res.method).toBe('exemplar');
    expect(res.filled).toBe(16);
    expect(res.skipped).toBeUndefined();
    expect(hashImage(src)).toBe(h0);
    // Монотонность по x и близость к продолжению градиента.
    for (let y = 8; y < 12; y++) {
      let prev = -1;
      for (let x = 8; x < 12; x++) {
        const v = px(res.image, x, y)[0];
        expect(v).toBeGreaterThan(prev);
        prev = v;
        expect(Math.abs(v - (20 + x * 10))).toBeLessThanOrEqual(12);
      }
    }
  });

  it('переносит текстуру шахматки внутрь дыры', () => {
    const w = 16;
    const h = 16;
    const src = img(w, h, (x, y) => {
      const dark = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0;
      const v = dark ? 30 : 220;
      return [v, v, v, 255];
    });
    const mask = rectMask(w, h, 6, 6, 10, 10);
    const res = contentAwareFill(src, mask, { patch: 5, search: 32 });
    expect(res.method).toBe('exemplar');
    let maxErr = 0;
    for (let y = 6; y < 10; y++) {
      for (let x = 6; x < 10; x++) {
        const dark = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0;
        const expected = dark ? 30 : 220;
        maxErr = Math.max(maxErr, Math.abs(px(res.image, x, y)[0] - expected));
      }
    }
    expect(maxErr).toBeLessThanOrEqual(8);
    // Диффузия тот же узор не воспроизводит — она размазывает его в серый.
    const dif = contentAwareFill(src, mask, { patch: 5, search: 32, method: 'diffuse' });
    expect(dif.method).toBe('diffuse');
    expect(Math.abs(px(dif.image, 6, 6)[0] - (px(res.image, 6, 6)[0] as number))).toBeGreaterThan(20);
  });

  it('детерминизм: два запуска совпадают побайтно', () => {
    const w = 24;
    const h = 24;
    const src = img(w, h, (x, y) => [(x * 9) % 256, (y * 13) % 256, ((x + y) * 7) % 256, 255]);
    const mask = rectMask(w, h, 9, 9, 15, 15);
    const a = contentAwareFill(src, mask, { patch: 5, search: 32 });
    const b = contentAwareFill(src, mask, { patch: 5, search: 32 });
    expect(hashImage(a.image)).toBe(hashImage(b.image));
    expect(a.method).toBe(b.method);
  });
});

describe('contentAwareFill: diffuse и правила', () => {
  it('диффузия с noise детерминирована', () => {
    const w = 20;
    const h = 20;
    const src = img(w, h, (x, y) => (y < 10 ? [200, 40, 40, 255] : [40, 40, 200, 255]));
    const mask = rectMask(w, h, 8, 8, 12, 12);
    const a = contentAwareFill(src, mask, { method: 'diffuse', noise: 0.5 });
    const b = contentAwareFill(src, mask, { method: 'diffuse', noise: 0.5 });
    expect(hashImage(a.image)).toBe(hashImage(b.image));
    expect(a.filled).toBe(16);
    expect(a.method).toBe('diffuse');
    const noNoise = contentAwareFill(src, mask, { method: 'diffuse', noise: 0 });
    expect(hashImage(noNoise.image)).not.toBe(hashImage(a.image));
  });

  it('пустая маска — копия и method none', () => {
    const src = img(8, 8, () => [100, 110, 120, 255]);
    const res = contentAwareFill(src, new Float32Array(64));
    expect(res.filled).toBe(0);
    expect(res.method).toBe('none');
    expect(hashImage(res.image)).toBe(hashImage(src));
    expect(res.image).not.toBe(src);
  });

  it('прозрачная дыра — skip', () => {
    const src = img(16, 16, (x, y) => {
      const hole = x >= 6 && x < 10 && y >= 6 && y < 10;
      return hole ? [0, 0, 0, 0] : [100, 120, 140, 255];
    });
    const res = contentAwareFill(src, rectMask(16, 16, 6, 6, 10, 10), { patch: 5 });
    expect(res.skipped).toBeTruthy();
    expect(res.filled).toBe(0);
    expect(hashImage(res.image)).toBe(hashImage(src));
  });

  it('картинка меньше патча — skip', () => {
    const src = img(4, 4, () => [50, 60, 70, 255]);
    const res = contentAwareFill(src, rectMask(4, 4, 1, 1, 3, 3), { patch: 9 });
    expect(res.skipped).toBeTruthy();
    expect(res.method).toBe('none');
  });

  it('маска почти на весь кадр уходит в диффузию или skip', () => {
    const src = img(30, 30, (x, y) => [x * 8, y * 8, 120, 255]);
    const res = contentAwareFill(src, rectMask(30, 30, 1, 1, 29, 29), { patch: 5 });
    expect(res.method === 'diffuse' || Boolean(res.skipped)).toBe(true);
  });
});

describe('contentAwareFill: бюджет и капы', () => {
  it('большая область: auto → diffuse, exemplar → skip с сообщением', () => {
    const n = 800;
    const src = img(n, n, (x, y) => [(x * 3) % 256, (y * 5) % 256, ((x + y) * 7) % 256, 255]);
    const mask = rectMask(n, n, 200, 200, 600, 600);
    const t0 = Date.now();
    const auto = contentAwareFill(src, mask, { method: 'auto' });
    const dt = Date.now() - t0;
    expect(auto.method).toBe('diffuse');
    expect(auto.filled).toBe(400 * 400);
    expect(dt).toBeLessThan(3000);
    const ex = contentAwareFill(src, mask, { method: 'exemplar' });
    expect(ex.filled).toBe(0);
    expect(ex.skipped).toBeTruthy();
    expect(ex.method).toBe('none');
  });

  it('200×200: exemplar либо честный diffuse в лимите', () => {
    const n = 400;
    const src = img(n, n, (x, y) => [(x * 11) % 256, (y * 17) % 256, ((x + y) * 5) % 256, 255]);
    const mask = rectMask(n, n, 100, 100, 300, 300);
    const t0 = Date.now();
    const res = contentAwareFill(src, mask, { method: 'auto' });
    const dt = Date.now() - t0;
    expect(res.filled).toBe(40000);
    expect(res.skipped).toBeUndefined();
    expect(['exemplar', 'diffuse']).toContain(res.method);
    expect(dt).toBeLessThan(3000);
  });
});

describe('areaMask', () => {
  it('rect с margin расширяет область', () => {
    const src = img(20, 20, () => [0, 0, 0, 255]);
    const plain = areaMask(src, { shape: 'rect', x: 5, y: 5, w: 5, h: 5, margin: 0 });
    const marg = areaMask(src, { shape: 'rect', x: 5, y: 5, w: 5, h: 5, margin: 2 });
    expect(sumMask(marg)).toBeGreaterThan(sumMask(plain));
    expect(sumMask(plain)).toBeGreaterThan(0);
  });

  it('ellipse вписан, point — круг диаметра w', () => {
    const src = img(30, 30, () => [0, 0, 0, 255]);
    const e = areaMask(src, { shape: 'ellipse', x: 5, y: 5, w: 20, h: 20, margin: 0 });
    const c = areaMask(src, { shape: 'point', x: 15, y: 15, w: 10, h: 10, margin: 0 });
    expect(e[15 * 30 + 15]).toBe(1);
    expect(e[0]).toBe(0);
    expect(c[15 * 30 + 15]).toBe(1);
    expect(c[15 * 30 + 11]).toBe(1);
    expect(c[15 * 30 + 5]).toBe(0);
    expect(sumMask(e)).toBeGreaterThan(sumMask(c));
  });

  it('polygon, цветовой диапазон и coord pct', () => {
    const src = img(20, 20, (x, y) => (x > 14 && y > 14 ? [255, 0, 0, 255] : [10, 10, 10, 255]));
    const poly = areaMask(src, { shape: 'polygon', points: '2,2 10,2 10,10 2,10' });
    expect(poly[4 * 20 + 4]).toBe(1);
    expect(poly[15 * 20 + 15]).toBe(0);
    const col = areaMask(src, { shape: 'color', color: '#ff0000', tolerance: 10 });
    expect(sumMask(col)).toBe(25);
    const pct = areaMask(src, { shape: 'rect', coord: 'pct', x: 0, y: 0, w: 50, h: 50, margin: 0 });
    expect(pct[2 * 20 + 2]).toBe(1);
    expect(pct[18 * 20 + 18]).toBe(0);
  });
});

describe('removeObjects', () => {
  it('две области объединяются и обе заполняются', () => {
    const w = 40;
    const h = 40;
    const src = img(w, h, (x, y) => {
      const spot = (x >= 5 && x < 9 && y >= 5 && y < 9) || (x >= 25 && x < 29 && y >= 25 && y < 29);
      return spot ? [250, 10, 10, 255] : [120, 140, 160, 255];
    });
    const res = removeObjects(src, {
      patch: 5,
      areas: [
        { shape: 'rect', x: 5, y: 5, w: 4, h: 4, margin: 0 },
        { shape: 'rect', x: 25, y: 25, w: 4, h: 4, margin: 0 }
      ]
    });
    expect(res.filled).toBeGreaterThanOrEqual(32);
    expect(res.skipped).toBeUndefined();
    expect(px(res.image, 6, 6)[0]).toBeLessThan(200);
    expect(px(res.image, 26, 26)[0]).toBeLessThan(200);
    // Вне областей не тронуто.
    expect(px(res.image, 20, 20)).toEqual([120, 140, 160, 255]);
  });

  it('одиночная область из верхнего уровня полей и feather', () => {
    const src = img(30, 30, (x, y) => (x >= 12 && x < 18 && y >= 12 && y < 18 ? [255, 255, 255, 255] : [80, 90, 100, 255]));
    const res = removeObjects(src, { shape: 'rect', x: 12, y: 12, w: 6, h: 6, margin: 0, feather: 2, patch: 5 });
    expect(res.filled).toBeGreaterThan(0);
    expect(px(res.image, 15, 15)[0]).toBeLessThan(200);
  });
});

describe('healRegion', () => {
  it('круг radius 10 на текстуре: центр заменён, снаружи радиуса не тронуто', () => {
    const w = 40;
    const h = 40;
    const src = img(w, h, (x, y) => {
      // Яркая метка в центре круга — её и должно заменить лечение.
      if (x === 20 && y === 20) return [255, 255, 255, 255];
      const v = 80 + ((x * 13 + y * 7) % 60);
      return [v, v, v, 255];
    });
    const m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - 20;
        const dy = y + 0.5 - 20;
        if (dx * dx + dy * dy <= 100) m[y * w + x] = 1;
      }
    }
    const out = healRegion(src, m, { patch: 5, search: 32 });
    expect(out.filled).toBeGreaterThan(200);
    expect(px(out.image, 20, 20)[0]).toBeLessThan(200);
    // Пиксель далеко за пределами круга не изменился.
    expect(px(out.image, 39, 39)).toEqual(px(src, 39, 39));
    expect(px(out.image, 0, 0)).toEqual(px(src, 0, 0));
  });

  it('старый healSpot по-прежнему доступен и не изменился', () => {
    const src = img(20, 20, (x, y) => {
      const v = 100 + ((x + y) % 30);
      return [v, v, v, 255];
    });
    const a = healSpot(src, { x: 10, y: 10, radius: 4 });
    const b = healSpot(src, { x: 10, y: 10, radius: 4 });
    expect(hashImage(a)).toBe(hashImage(b));
    expect(a.width).toBe(20);
  });
});

describe('производительность content-aware 1000×1000', () => {
  function texture(n: number): PixelImage {
    return img(n, n, (x, y) => {
      const v = (Math.floor(x / 4) * 17 + Math.floor(y / 4) * 29) % 256;
      return [v, (v + 40) % 256, 255 - v, 255];
    });
  }

  it('дыра 80×80, patch 9, search 48', () => {
    const s = texture(1000);
    const mask = rectMask(1000, 1000, 460, 460, 540, 540);
    const t0 = Date.now();
    const res = contentAwareFill(s, mask, { patch: 9, search: 48 });
    const dt = Date.now() - t0;
    expect(res.filled).toBe(6400);
    expect(res.skipped).toBeUndefined();
    expect(dt).toBeLessThan(4000);
  });

  it('диффузия 200×200', () => {
    const s = texture(1000);
    const mask = rectMask(1000, 1000, 400, 400, 600, 600);
    const t0 = Date.now();
    const res = contentAwareFill(s, mask, { method: 'diffuse' });
    const dt = Date.now() - t0;
    expect(res.filled).toBe(40000);
    expect(dt).toBeLessThan(2000);
  });
});
