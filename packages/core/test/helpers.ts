import type { Document } from '../src/index';

export function emptyDocForTest(): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
}
