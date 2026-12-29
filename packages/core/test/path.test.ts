import { describe, expect, it } from 'vitest';
import { pathBBox, shiftPath } from '../src/geometry';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('пути и мазки', () => {
  it('считает габариты пути', () => {
    const b = pathBBox('M10,20 C40,0 60,40 80,20');
    expect(b.x).toBe(10);
    expect(b.y).toBe(0);
    expect(b.w).toBe(70);
    expect(b.h).toBe(40);
  });

  it('сдвигает координаты пути', () => {
    const d = shiftPath('M10,20 L30,40', 5, -5);
    expect(d).toContain('15');
    expect(d).toContain('15');
  });

  it('мазок остаётся на листе и хранится в локальных координатах', () => {
    const res = runTool(doc, {
      tool: 'draw_stroke',
      args: { points: '1340,100 1700,300 1800,500', brush: 'pen' }
    });
    const node = res.doc.nodes[0] as unknown as { x: number; y: number; d: string; pathLocal: boolean };
    expect(node.pathLocal).toBe(true);
    expect(node.x).toBeLessThanOrEqual(1200);
    expect(node.d).not.toContain('1340');
  });

  it('фигура из пути получает нормальные габариты', () => {
    const res = runTool(doc, { tool: 'add_path', args: { d: 'M10,20 L110,60 L60,90 Z' } });
    const node = res.doc.nodes[0] as unknown as { x: number; y: number; w: number; h: number; pathLocal: boolean };
    expect(node.x).toBe(10);
    expect(node.y).toBe(20);
    expect(node.w).toBe(100);
    expect(node.h).toBe(70);
    expect(node.pathLocal).toBe(true);
  });
});
