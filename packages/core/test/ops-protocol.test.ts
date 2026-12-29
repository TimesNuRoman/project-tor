import { describe, expect, it } from 'vitest';
import { applyOps, type PanelOp } from '../src/index';
import { emptyDocForTest } from './helpers';

describe('ops protocol', () => {
  it('adds, updates and deletes nodes', () => {
    let doc = emptyDocForTest();
    const ops: PanelOp[] = [
      {
        op: 'add_node',
        node: {
          id: 'n1',
          type: 'rect',
          name: 'R',
          x: 0,
          y: 0,
          w: 100,
          h: 50,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          fill: '#f00',
          stroke: null,
          strokeWidth: 1,
          radius: 0
        }
      }
    ];
    doc = applyOps(doc, ops);
    expect(doc.nodes).toHaveLength(1);
    doc = applyOps(doc, [{ op: 'set_style', id: 'n1', style: { fill: '#00f' } }]);
    expect(doc.nodes[0].fill).toBe('#00f');
    doc = applyOps(doc, [{ op: 'move_node', id: 'n1', dx: 10, dy: 5 }]);
    expect(doc.nodes[0].x).toBe(10);
    doc = applyOps(doc, [{ op: 'delete_node', id: 'n1' }]);
    expect(doc.nodes).toHaveLength(0);
  });

  it('sets text', () => {
    let doc = emptyDocForTest();
    doc = applyOps(doc, [
      {
        op: 'add_node',
        node: {
          id: 't1',
          type: 'text',
          name: 'T',
          x: 0,
          y: 0,
          w: 100,
          h: 40,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          fill: '#000',
          stroke: null,
          strokeWidth: 1,
          radius: 0,
          text: 'было',
          fontSize: 24,
          fontWeight: 600,
          fontFamily: 'Manrope',
          align: 'left',
          lineHeight: 1.25
        }
      }
    ]);
    doc = applyOps(doc, [{ op: 'set_text', id: 't1', text: 'стало' }]);
    expect((doc.nodes[0] as unknown as { text: string }).text).toBe('стало');
  });
});
