import { describe, expect, it } from 'vitest';
import { inspectLayout } from '../src/geometry';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 600, h: 400 },
  background: '#FFFFFF',
  nodes: []
};

describe('проверка макета', () => {
  it('находит выход за лист и наложения', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 700, y: 10, w: 100, h: 50 } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { x: 700, y: 10, w: 100, h: 50 } });
    const issues = inspectLayout(b.doc);
    expect(issues.some((i) => i.kind === 'outside')).toBe(true);
    expect(issues.some((i) => i.kind === 'overlap')).toBe(true);
  });

  it('находит слабый контраст и мелкий текст', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 100, y: 100, w: 200, h: 100, fill: '#EEEEEE' } });
    const b = runTool(a.doc, {
      tool: 'add_text',
      args: { text: 'тихо', x: 120, y: 120, w: 100, fontSize: 9, color: '#DDDDDD' }
    });
    const issues = inspectLayout(b.doc);
    expect(issues.some((i) => i.kind === 'small_text')).toBe(true);
    expect(issues.some((i) => i.kind === 'contrast')).toBe(true);
  });

  it('инструменты агента отдают разбор', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 900, y: 10, w: 100, h: 50 } });
    const res = runTool(a.doc, { tool: 'inspect_layout', args: {} });
    expect(res.summary).toContain('Проблем найдено');
    const prev = runTool(a.doc, { tool: 'render_preview', args: { mode: 'sizes' } });
    expect(prev.summary).toContain('Размеры элементов');
  });

  it('пакетные правки: текст и мазок одним вызовом', () => {
    const res = runTool(doc, {
      tool: 'apply_ops',
      args: {
        ops: JSON.stringify([
          { op: 'stroke', brush: 'pen', points: '10,10 100,60 200,10', size: 6 },
          { op: 'text', text: 'Заголовок', x: 20, y: 20, w: 300, size: 40 }
        ])
      }
    });
    expect(res.doc.nodes.length).toBe(2);
  });
});
