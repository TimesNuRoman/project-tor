import { describe, expect, it } from 'vitest';
import {
  History,
  addNode,
  duplicateNode,
  exportHtml,
  exportSvg,
  hitTest,
  moveNode,
  newId,
  removeNode,
  resizeRect,
  reorder,
  rotationFromPoint,
  updateNode,
  unionBounds,
  type Document,
  type SceneNode
} from '../src/index';

function baseDoc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

function rect(x = 0, y = 0, w = 100, h = 50): SceneNode {
  return {
    id: newId(),
    type: 'rect',
    name: 'Rect',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#ff0000',
    stroke: null,
    strokeWidth: 1,
    radius: 0
  };
}

describe('geometry', () => {
  it('resizes from a corner handle', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    const out = resizeRect(r, 'se', 20, 10);
    expect(out).toEqual({ x: 0, y: 0, w: 120, h: 60 });
  });

  it('resizes from the west handle keeping the right edge', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    const out = resizeRect(r, 'w', 30, 0);
    expect(out.x).toBe(30);
    expect(out.w).toBe(70);
  });

  it('keeps aspect ratio when requested', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    const out = resizeRect(r, 'se', 200, 0, { keepAspect: true });
    expect(out.w / out.h).toBeCloseTo(2, 5);
  });

  it('computes rotation angle from a point', () => {
    const n = rect(0, 0, 100, 100);
    const rot = rotationFromPoint(n, { x: 50, y: -50 });
    expect(Math.round(rot)).toBe(0);
  });

  it('hits the topmost node', () => {
    const a = rect(0, 0, 100, 100);
    const b = rect(20, 20, 100, 100);
    const doc = { ...baseDoc(), nodes: [a, b] };
    const hit = hitTest(doc, { x: 40, y: 40 });
    expect(hit?.id).toBe(b.id);
  });

  it('misses an ellipse corner', () => {
    const e = { ...rect(0, 0, 100, 100), type: 'ellipse' as const };
    const doc = { ...baseDoc(), nodes: [e] };
    expect(hitTest(doc, { x: 4, y: 4 })).toBeNull();
    expect(hitTest(doc, { x: 50, y: 50 })).not.toBeNull();
  });

  it('unions bounds of several nodes', () => {
    const a = rect(0, 0, 50, 50);
    const b = rect(100, 100, 50, 50);
    expect(unionBounds([a, b])).toEqual({ x: 0, y: 0, w: 150, h: 150 });
  });
});

describe('ops', () => {
  it('adds, updates and removes nodes immutably', () => {
    const doc = baseDoc();
    const n = rect();
    const withNode = addNode(doc, n);
    expect(withNode.nodes).toHaveLength(1);
    expect(doc.nodes).toHaveLength(0);

    const moved = updateNode(withNode, n.id, { x: 50 });
    expect(moved.nodes[0].x).toBe(50);
    expect(withNode.nodes[0].x).toBe(0);

    const removed = removeNode(withNode, n.id);
    expect(removed.nodes).toHaveLength(0);
  });

  it('moves children together with their container', () => {
    const child = rect(10, 10, 20, 20);
    const frame = {
      ...rect(0, 0, 200, 200),
      type: 'frame' as const,
      children: [child]
    };
    const doc = { ...baseDoc(), nodes: [frame] };
    const moved = moveNode(doc, frame.id, 5, 7);
    const f = moved.nodes[0] as typeof frame;
    expect(f.x).toBe(5);
    expect(f.children[0].x).toBe(15);
    expect(f.children[0].y).toBe(17);
  });

  it('reorders nodes', () => {
    const a = rect();
    const b = rect();
    const c = rect();
    const doc = { ...baseDoc(), nodes: [a, b, c] };
    const next = reorder(doc, null, [c.id, a.id, b.id]);
    expect(next.nodes.map((n) => n.id)).toEqual([c.id, a.id, b.id]);
  });

  it('duplicates a node with a new id', () => {
    const a = rect();
    const doc = { ...baseDoc(), nodes: [a] };
    const res = duplicateNode(doc, a.id, 10);
    expect(res).not.toBeNull();
    expect(res!.doc.nodes).toHaveLength(2);
    expect(res!.doc.nodes[1].id).not.toBe(a.id);
  });
});

describe('history', () => {
  it('undoes and redoes', () => {
    const h = new History();
    const doc = baseDoc();
    const withNode = addNode(doc, rect());
    h.push(doc, 'add');
    expect(h.canUndo).toBe(true);
    const undone = h.undo(withNode);
    expect(undone?.nodes).toHaveLength(0);
    const redone = h.redo(undone!);
    expect(redone?.nodes).toHaveLength(1);
  });

  it('clears the redo stack on a new action', () => {
    const h = new History();
    const a = baseDoc();
    const b = addNode(a, rect());
    h.push(a);
    h.undo(b);
    expect(h.canRedo).toBe(true);
    h.push(a, 'other');
    expect(h.canRedo).toBe(false);
  });
});

describe('export', () => {
  it('exports html with styles', () => {
    const n = rect(10, 20, 100, 50);
    const doc = { ...baseDoc(), nodes: [n] };
    const html = exportHtml(doc);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('left:10px');
    expect(html).toContain('background:#ff0000');
  });

  it('exports svg', () => {
    const n = rect(0, 0, 40, 40);
    const doc = { ...baseDoc(), nodes: [n] };
    const svg = exportSvg(doc);
    expect(svg).toContain('<svg');
    expect(svg).toContain('width="40"');
  });
});
