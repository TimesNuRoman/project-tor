import { describe, expect, it } from 'vitest';
import { applyBatch } from '../src/batch';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('массовое редактирование', () => {
  it('apply_ops выполняет список операций', () => {
    const res = applyBatch(doc, [
      { op: 'add', type: 'rect', x: 0, y: 0, w: 100, h: 50, fill: '#FFF' },
      { op: 'add', type: 'text', text: 'Привет', x: 10, y: 10, w: 200, fontSize: 32 },
      { op: 'add', type: 'rect', x: 20, y: 20, w: 80, h: 40 }
    ]);
    expect(res.doc.nodes.length).toBe(3);
    expect(res.log.length).toBe(3);
  });

  it('обновляет и двигает пачкой', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 50 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 50 } });
    const ids = b.doc.nodes.map((n) => n.id);
    const res = applyBatch(b.doc, [
      { op: 'update', ids, set: { fill: '#EDE82B' } },
      { op: 'move', ids, dx: 30, dy: 10 }
    ]);
    expect(res.doc.nodes.every((n) => n.fill === '#EDE82B')).toBe(true);
    expect(res.doc.nodes.every((n) => n.x === 30 && n.y === 10)).toBe(true);
  });

  it('рисует мазки и ставит текст пачкой', () => {
    const res = applyBatch(doc, [
      { op: 'stroke', brush: 'pen', points: '10,10 100,60 200,10', size: 6, color: '#000' },
      { op: 'text', text: 'Заголовок', x: 20, y: 20, w: 300, fontSize: 40 }
    ]);
    expect(res.doc.nodes.length).toBe(2);
    expect(res.doc.nodes.some((n) => n.type === 'path')).toBe(true);
    expect(res.doc.nodes.some((n) => n.type === 'text')).toBe(true);
  });

  it('инструмент apply_ops доступен агенту', () => {
    const res = runTool(doc, {
      tool: 'apply_ops',
      args: { ops: '[{"op":"add","type":"rect","x":0,"y":0,"w":10,"h":10}]' }
    });
    expect(res.doc.nodes.length).toBe(1);
    expect(res.summary).toContain('Выполнено операций');
  });

  it('массовые инструменты работают', () => {
    const a = runTool(doc, { tool: 'add_nodes', args: { nodes: '[{"type":"rect","x":0,"y":0,"w":10,"h":10},{"type":"ellipse","x":20,"y":0,"w":10,"h":10}]' } });
    expect(a.doc.nodes.length).toBe(2);
    const ids = a.doc.nodes.map((n) => n.id);
    const u = runTool(a.doc, { tool: 'update_nodes', args: { ids: JSON.stringify(ids), set: '{"fill":"#FF0000"}' } });
    expect(u.doc.nodes.every((n) => n.fill === '#FF0000')).toBe(true);
    const m = runTool(u.doc, { tool: 'move_nodes', args: { ids: JSON.stringify(ids), dx: 5, dy: 5 } });
    expect(m.doc.nodes.map((n) => n.x)).toEqual([5, 25]);
    const d = runTool(m.doc, { tool: 'delete_nodes', args: { ids: JSON.stringify(ids) } });
    expect(d.doc.nodes.length).toBe(0);
  });
});
