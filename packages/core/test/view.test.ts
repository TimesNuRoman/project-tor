import { describe, expect, it } from 'vitest';
import { canvasMap, describeNode } from '../src/geometry';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('просмотр результата', () => {
  it('рисует карту композиции', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 100, y: 100, w: 200, h: 200 } });
    const b = runTool(a.doc, { tool: 'add_text', args: { text: 'Заголовок', x: 500, y: 400, w: 300 } });
    const map = canvasMap(b.doc, 40, 20);
    expect(map).toContain('R');
    expect(map).toContain('T');
    expect(map.split('\n').length).toBeGreaterThan(20);
  });

  it('описывает узел', () => {
    const a = runTool(doc, { tool: 'add_text', args: { text: 'Привет', x: 10, y: 20, w: 200 } });
    const d = describeNode(a.doc.nodes[0]);
    expect(d).toContain('текст=«Привет»');
    expect(d).toContain('x=10');
  });

  it('инструмент view_canvas отдаёт список и карту', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const res = runTool(a.doc, { tool: 'view_canvas', args: {} });
    expect(res.summary).toContain('Элементов на листе: 1');
    expect(res.summary).toContain('Карта композиции');
  });

  it('инструмент view_node отдаёт детали', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const res = runTool(a.doc, { tool: 'view_node', args: { id: a.doc.nodes[0].id } });
    expect(res.summary).toContain('rect');
  });
});
