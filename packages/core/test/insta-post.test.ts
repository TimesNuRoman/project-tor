import { describe, expect, it } from 'vitest';
import {
  analyzeInsta,
  buildInstaOps,
  buildInstaSkill,
  instaCanvasFor,
  instaLuminance,
  instaColorDistance,
  type InstaGrid
} from '../src/instaPost';

/** Синтетический пост: светлый фон, тёмный заголовок сверху, оранжевый акцент снизу. */
function grid(inks: { x0: number; x1: number; y0: number; y1: number; color: string; value: number }[]): InstaGrid {
  const cols = 24;
  const rows = 32;
  const bg = '#FFFFFF';
  const cells = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ color: bg, value: 1, edge: 0 }))
  );
  for (const k of inks) {
    for (let y = k.y0; y <= k.y1; y++) {
      for (let x = k.x0; x <= k.x1; x++) {
        cells[y][x] = { color: k.color, value: k.value, edge: 0.5 };
      }
    }
  }
  return {
    width: 1080,
    height: 1080,
    cols,
    rows,
    grid: cells,
    palette: [
      { color: '#FFFFFF', count: 600, value: 1 },
      { color: '#12161C', count: 90, value: 0.1 },
      { color: '#FF4D2E', count: 24, value: 0.55 }
    ]
  };
}

describe('формат листа поста', () => {
  it('квадрат, 4:5, 9:16 и широкий', () => {
    expect(instaCanvasFor(1080, 1080)).toEqual({ w: 1080, h: 1080 });
    expect(instaCanvasFor(1080, 1350)).toEqual({ w: 1080, h: 1350 });
    expect(instaCanvasFor(1080, 1920)).toEqual({ w: 1080, h: 1920 });
    expect(instaCanvasFor(1200, 628)).toEqual({ w: 1080, h: 566 });
  });
});

describe('разбор поста', () => {
  it('находит фон, акцент и заголовок сверху', () => {
    const a = analyzeInsta(grid([{ x0: 3, x1: 20, y0: 4, y1: 7, color: '#12161C', value: 0.1 }]));
    expect(a.background).toBe('#FFFFFF');
    expect(a.accent).toBe('#FF4D2E');
    expect(a.layout).toBe('сверху');
    expect(a.blocks.length).toBe(1);
    expect(a.blocks[0].y).toBeLessThan(0.3);
    expect(a.textColor).toBe('#12161C');
    expect(a.contrast).toBeGreaterThan(0.5);
    expect(a.canvas).toEqual({ w: 1080, h: 1080 });
  });

  it('пост без текста не ломается', () => {
    const empty: InstaGrid = {
      width: 1080,
      height: 1350,
      cols: 3,
      rows: 3,
      grid: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ color: '#101010', value: 0.06, edge: 0 }))),
      palette: [{ color: '#101010', count: 9, value: 0.06 }]
    };
    const a = analyzeInsta(empty);
    expect(a.blocks.length).toBe(0);
    expect(a.background).toBe('#101010');
    expect(a.canvas).toEqual({ w: 1080, h: 1350 });
    expect(a.layout).toBe('центр');
  });

  it('яркость и расстояние между цветами', () => {
    expect(instaLuminance('#FFFFFF')).toBeCloseTo(1, 2);
    expect(instaLuminance('#000000')).toBeCloseTo(0, 2);
    expect(instaColorDistance('#FFFFFF', '#FFFFFF')).toBeCloseTo(0);
    expect(instaColorDistance('#FFFFFF', '#000000')).toBeGreaterThan(0.9);
  });
});

describe('скилл из поста', () => {
  it('фон, заглушки текста и акцентная линейка', () => {
    const a = analyzeInsta(grid([{ x0: 3, x1: 20, y0: 4, y1: 7, color: '#12161C', value: 0.1 }]));
    const ops = buildInstaOps(a);
    expect(ops[0].op).toBe('add');
    expect((ops[0] as unknown as { type: string }).type).toBe('frame');
    expect((ops[0] as unknown as { fill: string }).fill).toBe('#FFFFFF');
    const texts = ops.filter((o) => o.op === 'text');
    expect(texts.length).toBeGreaterThan(0);
    expect((texts[0] as unknown as { text: string }).text).toBe('Заголовок');
    expect((texts[0] as unknown as { weight: number }).weight).toBe(800);
    const accent = ops.find((o) => (o as { name?: string }).name === 'Акцент') as unknown as { fill: string } | undefined;
    expect(accent?.fill).toBe('#FF4D2E');
  });

  it('скилл описан целиком', () => {
    const a = analyzeInsta(grid([{ x0: 3, x1: 20, y0: 4, y1: 7, color: '#12161C', value: 0.1 }]));
    const s = buildInstaSkill(a);
    expect(s.id).toBe('insta_top_ffffff');
    expect(s.canvas).toEqual({ w: 1080, h: 1080 });
    expect(s.ops.length).toBeGreaterThanOrEqual(2);
    expect(s.finish).toContain('#FFFFFF');
    expect(s.finish).toContain('#FF4D2E');
    expect(s.tags).toContain('instagram');
    expect(s.author).toBe('agent');
    expect(s.title).toContain('Пост Instagram');
    const named = buildInstaSkill(a, { title: 'Пост про кофе' });
    expect(named.title).toBe('Пост про кофе');
    expect(named.id).toBe(s.id);
  });
});
