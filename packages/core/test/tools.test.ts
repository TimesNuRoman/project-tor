import { describe, expect, it } from 'vitest';
import { parseToolCalls, runTool, stripToolBlocks, toolContract } from '../src/tools';
import type { ContainerNode, Document } from '../src/types';

const doc: Document = {
  version: 1,
  size: { w: 1440, h: 900 },
  background: '#FFFFFF',
  nodes: []
};

function frameOf(d: Document): ContainerNode {
  return d.nodes[0] as unknown as ContainerNode;
}

describe('инструменты доски', () => {
  it('разбирает вызов инструмента из блока', () => {
    const calls = parseToolCalls('```tool\n{"tool":"add_rect","args":{"x":10,"y":20}}\n```');
    expect(calls.length).toBe(1);
    expect(calls[0].tool).toBe('add_rect');
    expect(calls[0].args.x).toBe(10);
  });

  it('разбирает несколько вызовов и чистый JSON', () => {
    const text =
      '```tool\n{"tool":"add_frame","args":{}}\n```\n' +
      '```tool\n{"tool":"read_canvas","args":{}}\n```';
    expect(parseToolCalls(text).map((c) => c.tool)).toEqual(['add_frame', 'read_canvas']);
    expect(parseToolCalls('{"tool":"read_canvas","args":{}}')[0].tool).toBe('read_canvas');
  });

  it('убирает блоки вызовов из текста', () => {
    const text = 'Сделаю так\n```tool\n{"tool":"read_canvas","args":{}}\n```';
    expect(stripToolBlocks(text)).toBe('Сделаю так');
  });

  it('создаёт узлы и применяет правки', () => {
    const frame = runTool(doc, { tool: 'add_frame', args: { name: 'Экран', x: 0, y: 0, w: 1440, h: 900 } });
    expect(frame.doc.nodes.length).toBe(1);
    const frameId = frame.doc.nodes[0].id;

    const text = runTool(frame.doc, {
      tool: 'add_text',
      args: { text: 'Привет', x: 80, y: 60, w: 400, parentId: frameId }
    });
    expect(frameOf(text.doc).children.length).toBe(1);
    const textId = frameOf(text.doc).children[0].id;

    const upd = runTool(text.doc, { tool: 'update_node', args: { id: textId, text: 'Пока' } });
    const node = frameOf(upd.doc).children[0] as unknown as { text: string };
    expect(node.text).toBe('Пока');

    const moved = runTool(upd.doc, { tool: 'move_node', args: { id: textId, dx: 10, dy: 5 } });
    expect(frameOf(moved.doc).children[0].x).toBe(90);

    const del = runTool(moved.doc, { tool: 'delete_node', args: { id: textId } });
    expect(frameOf(del.doc).children.length).toBe(0);
  });

  it('читает доску и список узлов', () => {
    const read = runTool(doc, { tool: 'read_canvas', args: {} });
    expect(read.summary).toContain('1440');
    const list = runTool(read.doc, { tool: 'list_nodes', args: {} });
    expect(list.summary).toContain('Узлы');
  });

  it('в каталоге есть описание всех инструментов', () => {
    const contract = toolContract();
    expect(contract).toContain('read_canvas');
    expect(contract).toContain('add_text');
  });
});
