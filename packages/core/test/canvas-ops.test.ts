import { describe, expect, it } from 'vitest';
import { applyOps, type PanelOp } from '../src/index';
import type { Document, SceneNode } from '../src/index';

function docWith(nodes: Partial<SceneNode>[]): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: nodes.map((n, i) => ({
      id: 'n' + i,
      type: 'rect',
      name: 'N' + i,
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      fill: '#fff',
      stroke: null,
      strokeWidth: 1,
      radius: 0,
      ...n
    })) as SceneNode[]
  };
}

describe('расширенные операции', () => {
  it('выравнивает узлы по левому краю', () => {
    const doc = docWith([{ x: 10 }, { x: 200 }, { x: 90 }]);
    const next = applyOps(doc, [
      { op: 'align', ids: ['n0', 'n1', 'n2'], mode: 'left', to: 'selection' }
    ]);
    expect(next.nodes.map((n) => n.x)).toEqual([10, 10, 10]);
  });

  it('выравнивает по центру фрейма', () => {
    const doc = docWith([{ x: 0, w: 100 }]);
    const next = applyOps(doc, [{ op: 'align', ids: ['n0'], mode: 'center', to: 'frame' }]);
    expect(next.nodes[0].x).toBe((1200 - 100) / 2);
  });

  it('распределяет узлы равномерно', () => {
    const doc = docWith([{ x: 0, w: 100 }, { x: 200, w: 100 }, { x: 600, w: 100 }]);
    const next = applyOps(doc, [{ op: 'distribute', ids: ['n0', 'n1', 'n2'], axis: 'x' }]);
    const xs = next.nodes.map((n) => n.x);
    expect(xs[0]).toBe(0);
    expect(xs[2] + 100).toBe(700);
    // равные промежутки: 300-100 = 200 и 600-400 = 200
    expect(xs[1] - (xs[0] + 100)).toBe(xs[2] - (xs[1] + 100));
  });

  it('ставит одинаковый зазор', () => {
    const doc = docWith([{ x: 0, w: 100 }, { x: 140, w: 100 }]);
    const next = applyOps(doc, [{ op: 'set_spacing', ids: ['n0', 'n1'], gap: 32, axis: 'x' }]);
    expect(next.nodes[1].x).toBe(132);
  });

  it('группирует узлы', () => {
    const doc = docWith([{ x: 0 }, { x: 200 }]);
    const next = applyOps(doc, [{ op: 'group', ids: ['n0', 'n1'], name: 'Блок' }]);
    expect(next.nodes).toHaveLength(1);
    expect(next.nodes[0].type).toBe('group');
    expect((next.nodes[0] as unknown as { children: unknown[] }).children).toHaveLength(2);
  });

  it('разгруппировывает', () => {
    const doc = docWith([{ x: 0 }, { x: 200 }]);
    const grouped = applyOps(doc, [{ op: 'group', ids: ['n0', 'n1'] }]);
    const gid = grouped.nodes[0].id;
    const next = applyOps(grouped, [{ op: 'ungroup', id: gid }]);
    expect(next.nodes).toHaveLength(2);
  });

  it('меняет прозрачность, поворот и дублирует', () => {
    const doc = docWith([{}]);
    let next = applyOps(doc, [{ op: 'set_opacity', id: 'n0', opacity: 0.4 }]);
    expect(next.nodes[0].opacity).toBe(0.4);
    next = applyOps(next, [{ op: 'rotate', id: 'n0', degrees: -6 }]);
    expect(next.nodes[0].rotation).toBe(-6);
    next = applyOps(next, [{ op: 'duplicate', id: 'n0' }]);
    expect(next.nodes).toHaveLength(2);
    expect(next.nodes[1].id).not.toBe('n0');
  });
});
