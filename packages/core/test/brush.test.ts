import { describe, expect, it } from 'vitest';
import { BRUSHES, buildStrokes } from '../src/brush';

describe('кисти', () => {
  it('двенадцать стилей кистей', () => {
    expect(BRUSHES.length).toBe(12);
    expect(BRUSHES.map((b) => b.id)).toContain('watercolor');
    expect(BRUSHES.map((b) => b.id)).toContain('hatch');
    expect(BRUSHES.map((b) => b.id)).toContain('bristle');
  });

  it('каждая кисть даёт штрихи', () => {
    const pts = [
      { x: 10, y: 10 },
      { x: 120, y: 60 },
      { x: 220, y: 20 }
    ];
    for (const b of BRUSHES) {
      const strokes = buildStrokes(pts, b.id, 10, { color: '#000000' });
      expect(strokes.length, b.id).toBeGreaterThan(0);
      expect(strokes[0].d.length, b.id).toBeGreaterThan(3);
    }
  });

  it('акварель даёт несколько полупрозрачных слоёв', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 40 },
      { x: 200, y: 0 }
    ];
    const strokes = buildStrokes(pts, 'watercolor', 20);
    expect(strokes.length).toBeGreaterThanOrEqual(3);
    expect(strokes.every((s) => s.opacity < 0.5)).toBe(true);
  });

  it('штриховка даёт много параллельных штрихов', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 60 }
    ];
    const strokes = buildStrokes(pts, 'hatch', 6, { spacing: 10 });
    expect(strokes.length).toBeGreaterThan(5);
  });

  it('неон добавляет свечение', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 }
    ];
    const strokes = buildStrokes(pts, 'neon', 8, { color: '#3B6EF5' });
    expect(strokes.length).toBe(2);
    expect(strokes[1].filter).toContain('drop-shadow');
  });
});
