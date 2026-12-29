import { describe, expect, it } from 'vitest';
import { parseToolCalls, runTool, toolContract } from '../src/tools';
import type { Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#FFFFFF',
  nodes: []
};

describe('заметки агента', () => {
  it('пишет и читает заметки', () => {
    const res = runTool(doc, { tool: 'write_note', args: { agent: 'Критик', text: 'Не хватает данных' } });
    expect(res.doc.notes?.length).toBe(1);
    expect(res.doc.notes?.[0].text).toBe('Не хватает данных');
    const list = runTool(res.doc, { tool: 'list_notes', args: {} });
    expect(list.summary).toContain('Критик');
  });

  it('промпт с инструментами компактный', () => {
    const contract = toolContract();
    expect(contract.length).toBeLessThan(9600);
    expect(contract).toContain('write_note');
  });
});
