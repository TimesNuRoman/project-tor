import { describe, expect, it } from 'vitest';
import { addSheet, listSheets, moveNodesToSheet, switchSheet, syncActiveSheet } from '../src/sheets';
import { evalExpr } from '../src/expr';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: [],
  sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 800, background: '#FFFFFF', nodes: [] }],
  activeSheetId: 'sheet_1'
};

describe('листы и формулы', () => {
  it('создаёт лист и переключается на него', () => {
    const next = addSheet(doc, 'Экран', { w: 1440, h: 900 });
    expect(listSheets(next).length).toBe(2);
    expect(next.activeSheetId).not.toBe('sheet_1');
    const back = switchSheet(next, 'sheet_1');
    expect(back.activeSheetId).toBe('sheet_1');
    expect(back.size.w).toBe(1200);
  });

  it('переносит элементы между листами', () => {
    const withNode = runTool(doc, { tool: 'add_rect', args: { x: 10, y: 10, w: 100, h: 50 } });
    const two = addSheet(withNode.doc, 'Второй');
    const id = withNode.doc.nodes[0].id;
    const moved = moveNodesToSheet(two, [id], 'sheet_1', 'move');
    expect(moved.nodes.length).toBe(0);
    const target = listSheets(moved).find((s) => s.id === 'sheet_1')!;
    expect(target.nodes.length).toBe(1);
  });

  it('считает формулы', () => {
    expect(evalExpr('w * 1.5', { w: 100 })).toBe(150);
    expect(evalExpr('min(w, 60)', { w: 100 })).toBe(60);
    expect(evalExpr('(h - 40) / 2', { h: 100 })).toBe(30);
    expect(evalExpr('x + 10', { x: 5 })).toBe(15);
  });

  it('применяет формулу к узлу', () => {
    const r = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 50 } });
    const id = r.doc.nodes[0].id;
    const res = runTool(r.doc, { tool: 'set_formula', args: { id, field: 'w', expr: 'w * 2' } });
    expect(res.doc.nodes[0].w).toBe(200);
  });

  it('создаёт многоугольник и звезду', () => {
    const poly = runTool(doc, { tool: 'add_polygon', args: { x: 0, y: 0, w: 100, h: 100, sides: 6 } });
    expect(poly.doc.nodes[0].type).toBe('polygon');
    const star = runTool(doc, { tool: 'add_star', args: { x: 0, y: 0, w: 100, h: 100, points: 5 } });
    expect(star.doc.nodes[0].type).toBe('star');
  });

  it('перечисляет листы для агента', () => {
    const res = runTool(doc, { tool: 'list_sheets', args: {} });
    expect(res.summary).toContain('Лист 1');
  });

  it('канвас без листов: syncActiveSheet ничего не создаёт', () => {
    const plain: Document = { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
    const out = syncActiveSheet(plain);
    expect(out).toBe(plain);
    expect(out.sheets).toBeUndefined();
    expect(listSheets(out)).toHaveLength(1);
  });

  it('служебный «Лист 1» без кода не хранится, настоящие листы остаются', () => {
    const dropped = syncActiveSheet(doc);
    expect(dropped.sheets).toBeUndefined();
    expect(dropped.activeSheetId).toBeUndefined();
    const named = syncActiveSheet({ ...doc, sheets: [{ ...doc.sheets![0], name: 'Главная' }] });
    expect(named.sheets).toHaveLength(1);
    const coded = syncActiveSheet({
      ...doc,
      sheets: [{ ...doc.sheets![0], code: { html: '<div>1</div>', css: '', js: '' } }]
    });
    expect(coded.sheets).toHaveLength(1);
  });

  it('add_sheet на канвасе без листов заводит два листа: текущий и новый', () => {
    const plain: Document = { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
    const two = addSheet(plain, 'О нас');
    expect(listSheets(two)).toHaveLength(2);
    expect(two.activeSheetId).toBe('sheet_2');
  });
});
