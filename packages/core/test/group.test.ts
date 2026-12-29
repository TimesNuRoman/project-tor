import { describe, expect, it } from 'vitest';
import { explodeNode, flattenGroups, groupNodes, ungroupNode } from '../src/ops';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('группировка и разбивка', () => {
  it('группирует выбранные узлы', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 150, y: 0, w: 100, h: 100 } });
    const ids = b.doc.nodes.map((n) => n.id);
    const g = groupNodes(b.doc, ids, 'Пара');
    expect(g.nodes.length).toBe(1);
    expect(g.nodes[0].type).toBe('group');
    expect((g.nodes[0] as unknown as { children: unknown[] }).children.length).toBe(2);
  });

  it('разбирает группу обратно', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 150, y: 0, w: 100, h: 100 } });
    const g = groupNodes(b.doc, b.doc.nodes.map((n) => n.id));
    const u = ungroupNode(g, g.nodes[0].id);
    expect(u.nodes.length).toBe(2);
  });

  it('взрывает контейнер до простых элементов', () => {
    let d = doc;
    d = runTool(d, { tool: 'add_frame', args: { name: 'Экран', x: 0, y: 0, w: 800, h: 600 } }).doc;
    const frameId = d.nodes[0].id;
    d = runTool(d, { tool: 'add_rect', args: { x: 20, y: 20, w: 100, h: 100, parentId: frameId } }).doc;
    d = runTool(d, { tool: 'add_rect', args: { x: 140, y: 20, w: 100, h: 100, parentId: frameId } }).doc;
    const ex = explodeNode(d, frameId);
    expect(ex.nodes.length).toBe(2);
    expect(ex.nodes.every((n) => n.type === 'rect')).toBe(true);
  });

  it('инструменты агента группируют и разбирают', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 150, y: 0, w: 100, h: 100 } });
    const ids = b.doc.nodes.map((n) => n.id);
    const g = runTool(b.doc, { tool: 'group', args: { ids } });
    expect(g.doc.nodes.length).toBe(1);
    const gid = g.doc.nodes[0].id;
    const u = runTool(g.doc, { tool: 'ungroup', args: { id: gid } });
    expect(u.doc.nodes.length).toBe(2);
    const fl = runTool(u.doc, { tool: 'flatten', args: {} });
    expect(fl.doc.nodes.length).toBe(2);
  });

  it('снимает все группы сразу', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 150, y: 0, w: 100, h: 100 } });
    const g = groupNodes(b.doc, b.doc.nodes.map((n) => n.id));
    const flat = flattenGroups(g);
    expect(flat.nodes.length).toBe(2);
  });
});
