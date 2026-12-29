import { describe, expect, it } from 'vitest';
import { addSheet, findSheet, listSheets, switchSheet } from '../src/sheets';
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

describe('листы для агента', () => {
  it('даёт предсказуемые id листов', () => {
    const two = addSheet(doc, 'Мона Лиза');
    const three = addSheet(two, 'Ещё');
    expect(listSheets(three).map((s) => s.id)).toContain('sheet_2');
    expect(listSheets(three).map((s) => s.id)).toContain('sheet_3');
  });

  it('находит лист по названию', () => {
    const two = addSheet(doc, 'Мона Лиза — мазки');
    expect(findSheet(two, 'Мона Лиза — мазки')?.id).toBe('sheet_2');
    expect(findSheet(two, 'sheet_2')?.name).toBe('Мона Лиза — мазки');
    expect(findSheet(two, 'Мона Лиза')?.id).toBe('sheet_2');
  });

  it('переключается на лист инструментом', () => {
    const two = addSheet(doc, 'Лист 2');
    const res = runTool(two, { tool: 'switch_sheet', args: { sheet: 'Лист 2' } });
    expect(res.doc.activeSheetId).toBe('sheet_2');
    expect(res.summary).toContain('Лист 2');
  });

  it('сообщает доступные листы, если лист не найден', () => {
    const res = runTool(doc, { tool: 'switch_sheet', args: { sheet: 'нет такого' } });
    expect(res.summary).toContain('Доступные');
  });

  it('переносит элементы на лист по названию', () => {
    const a = runTool(doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const id = a.doc.nodes[0].id;
    const two = addSheet(a.doc, 'Лист 2');
    const res = runTool(two, { tool: 'move_to_sheet', args: { ids: [id], sheetId: 'Лист 2' } });
    expect(res.doc.nodes.length).toBe(1);
    const target = listSheets(res.doc).find((s) => s.name === 'Лист 2');
    expect(target?.nodes.length).toBe(1);
  });
});
