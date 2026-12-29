import type { SceneNode } from './types';
import { isContainer, nodeBounds, type Rect } from './geometry';

export interface SnapResult {
  dx: number;
  dy: number;
  guidesX: number[];
  guidesY: number[];
}

const EPS = 0.001;

/**
 * Snaps a moving bounding box to nearby edges/centers of other nodes.
 * Returns the corrected delta and the guide lines to draw.
 */
export function snapMove(
  moving: Rect,
  others: Rect[],
  threshold = 6
): SnapResult {
  const result: SnapResult = { dx: 0, dy: 0, guidesX: [], guidesY: [] };

  const movingX = [moving.x, moving.x + moving.w / 2, moving.x + moving.w];
  const movingY = [moving.y, moving.y + moving.h / 2, moving.y + moving.h];

  let bestX: { delta: number; guide: number } | null = null;
  let bestY: { delta: number; guide: number } | null = null;

  for (const other of others) {
    const targetX = [other.x, other.x + other.w / 2, other.x + other.w];
    const targetY = [other.y, other.y + other.h / 2, other.y + other.h];
    for (const mx of movingX) {
      for (const tx of targetX) {
        const delta = tx - mx;
        if (Math.abs(delta) > threshold) continue;
        if (!bestX || Math.abs(delta) < Math.abs(bestX.delta) - EPS) {
          bestX = { delta, guide: tx };
        }
      }
    }
    for (const my of movingY) {
      for (const ty of targetY) {
        const delta = ty - my;
        if (Math.abs(delta) > threshold) continue;
        if (!bestY || Math.abs(delta) < Math.abs(bestY.delta) - EPS) {
          bestY = { delta, guide: ty };
        }
      }
    }
  }

  if (bestX) {
    result.dx = bestX.delta;
    result.guidesX.push(bestX.guide);
  }
  if (bestY) {
    result.dy = bestY.delta;
    result.guidesY.push(bestY.guide);
  }
  return result;
}

/** Bounding boxes of every node except the given ids (used as snap targets). */
export function snapTargets(nodes: SceneNode[], excludeIds: string[]): Rect[] {
  const out: Rect[] = [];
  for (const node of nodes) {
    if (excludeIds.includes(node.id)) continue;
    if (isContainer(node)) {
      for (const child of node.children) out.push(nodeBounds(child));
      continue;
    }
    out.push(nodeBounds(node));
  }
  return out;
}
