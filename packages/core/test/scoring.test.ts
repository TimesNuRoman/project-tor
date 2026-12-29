import { describe, expect, it } from 'vitest';
import { contrastRatio, designScore, scoreBrief, type Document, type SceneNode } from '../src/index';

function text(id: string, x: number, y: number, size: number, fill: string): SceneNode {
  return {
    id,
    type: 'text',
    name: 'Текст',
    x,
    y,
    w: 400,
    h: size * 1.4,
    fill,
    text: 'Привет',
    fontSize: size,
    fontWeight: 600,
    fontFamily: 'Helvetica',
    align: 'left',
    lineHeight: 1.25
  } as unknown as SceneNode;
}

function rect(id: string, x: number, y: number, w: number, h: number, fill: string): SceneNode {
  return {
    id,
    type: 'rect',
    name: 'Плашка',
    x,
    y,
    w,
    h,
    fill,
    stroke: null,
    strokeWidth: 1,
    radius: 8,
    opacity: 1,
    visible: true,
    locked: false
  } as unknown as SceneNode;
}

function frame(id: string, x: number, y: number, w: number, h: number, fill: string, children: SceneNode[]): SceneNode {
  return {
    id,
    type: 'frame',
    name: 'Фрейм',
    x,
    y,
    w,
    h,
    fill,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    opacity: 1,
    visible: true,
    locked: false,
    children
  } as unknown as SceneNode;
}

function doc(nodes: SceneNode[], background = '#FFFFFF'): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background, nodes };
}

describe('умная оценка дизайна', () => {
  it('пустой лист — ноль баллов и замечание', () => {
    const s = designScore(doc([]));
    expect(s.max).toBe(10);
    expect(s.score).toBe(0);
    expect(s.parts.length).toBe(6);
    expect(s.issues.length).toBeGreaterThan(0);
  });

  it('хороший макет набирает высокий балл', () => {
    const d = doc([
      frame('f1', 0, 0, 1440, 900, '#0B0B0B', [
        text('t1', 120, 120, 64, '#FFFFFF'),
        text('t2', 120, 220, 24, '#FFFFFF'),
        rect('r1', 120, 320, 240, 80, '#EDE82B')
      ])
    ]);
    const s = designScore(d);
    expect(s.score).toBeGreaterThanOrEqual(7);
    expect(s.score).toBeLessThanOrEqual(10);
    expect(s.issues.length).toBe(0);
    expect(scoreBrief(s)).toContain('10');
  });

  it('слабый макет: пустой фрейм, мелкий текст, контраст', () => {
    const d = doc([
      frame('f1', 13, 7, 300, 200, '#FFFFFF', [text('t1', 20, 20, 9, '#EEEEEE')]),
      frame('f2', 400, 400, 200, 200, '#FFFFFF', [])
    ]);
    const s = designScore(d);
    expect(s.score).toBeLessThan(5);
    expect(s.issues.join(' ')).toContain('мелкий текст');
    expect(s.issues.join(' ')).toContain('пустых фреймов');
  });

  it('выход за лист попадает в замечания', () => {
    const d = doc([rect('r1', 1380, 860, 400, 300, '#FFFFFF')]);
    const s = designScore(d);
    expect(s.issues.join(' ')).toContain('выходов за холст');
  });

  it('контраст считается по WCAG', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 2);
    expect(contrastRatio('#767676', '#FFFFFF')).toBeGreaterThan(4.5);
  });

  it('мусор не ломает оценку: пустые и кривые значения', () => {
    const s = designScore({ version: 1, size: { w: 0, h: 0 }, background: '', nodes: [] } as unknown as Document);
    expect(Number.isFinite(s.score)).toBe(true);
    expect(designScore(null).score).toBe(0);
  });
});
