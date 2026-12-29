import { describe, expect, it } from 'vitest';
import { snapMove, snapTargets } from '../src/index';
import { emptyDocForTest } from './helpers';

describe('snap', () => {
  it('snaps the left edge to a nearby edge', () => {
    const res = snapMove({ x: 103, y: 0, w: 50, h: 50 }, [{ x: 100, y: 100, w: 50, h: 50 }], 6);
    expect(res.dx).toBe(-3);
    expect(res.guidesX).toContain(100);
  });

  it('does not snap beyond the threshold', () => {
    const res = snapMove({ x: 300, y: 0, w: 50, h: 50 }, [{ x: 100, y: 100, w: 50, h: 50 }], 6);
    expect(res.dx).toBe(0);
    expect(res.guidesY).toHaveLength(0);
  });

  it('snaps vertically too', () => {
    const res = snapMove({ x: 0, y: 202, w: 50, h: 50 }, [{ x: 100, y: 200, w: 50, h: 50 }], 6);
    expect(res.dy).toBe(-2);
  });

  it('collects targets excluding moved nodes', () => {
    const doc = emptyDocForTest();
    expect(snapTargets(doc.nodes, [])).toHaveLength(0);
  });
});
