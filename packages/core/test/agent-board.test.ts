import { describe, expect, it } from 'vitest';
import {
  applyBatch,
  applyOps,
  buildAgentContext,
  duplicateNode,
  findNode,
  inspectLayout,
  moveNode,
  runTool,
  toolContract,
  toolSchemas,
  updateNode
} from '../src/index';
import type { ContainerNode, Document } from '../src/types';

function emptyDoc(w = 1440, h = 900): Document {
  return { version: 1, size: { w, h }, background: '#FFFFFF', nodes: [] };
}

/** Доска: фрейм «Экран» 1440×900, внутри карточка-плашка и заголовок. */
function nestedBoard() {
  const f = runTool(emptyDoc(), { tool: 'add_frame', args: { name: 'Экран', x: 0, y: 0, w: 1440, h: 900 } });
  const fid = f.doc.nodes[0].id;
  const r = runTool(f.doc, {
    tool: 'add_rect',
    args: { x: 80, y: 80, w: 400, h: 220, fill: '#F6F1E9', radius: 16, parentId: fid }
  });
  const rid = (r.doc.nodes[0] as unknown as ContainerNode).children[0].id;
  const t = runTool(r.doc, {
    tool: 'add_text',
    args: { text: 'Заголовок', x: 100, y: 110, w: 320, parentId: fid }
  });
  const tid = (t.doc.nodes[0] as unknown as ContainerNode).children[1].id;
  return { doc: t.doc, fid, rid, tid };
}

describe('инструменты агента: дерево доски вместо слепоты', () => {
  it('buildAgentContext показывает вложенные узлы с id, отступами и текстом', () => {
    const { doc, fid, rid, tid } = nestedBoard();
    const ctx = buildAgentContext(doc);
    expect(ctx).toContain('Доска 1440×900');
    expect(ctx).toContain('узлов: 3');
    expect(ctx).toContain(fid);
    expect(ctx).toContain(rid);
    expect(ctx).toContain(tid);
    expect(ctx).toContain('\n  ' + rid);
    expect(ctx).toContain('«Заголовок»');
    expect(ctx).toContain('«Экран»');
  });

  it('buildAgentContext ограничивает вывод и подсказывает offset', () => {
    let doc = emptyDoc();
    for (let i = 0; i < 10; i++) {
      doc = runTool(doc, { tool: 'add_rect', args: { x: 20 * i, y: 20, w: 40, h: 40 } }).doc;
    }
    const ctx = buildAgentContext(doc, 3);
    expect(ctx).toContain('узлов: 10');
    expect(ctx).toContain('скрыто 7 узлов');
    expect(ctx).toContain('list_nodes(offset=3)');
  });

  it('buildAgentContext перечисляет листы, когда их несколько', () => {
    const a = runTool(emptyDoc(), { tool: 'add_sheet', args: { name: 'О нас', w: 1440, h: 900 } });
    const ctx = buildAgentContext(a.doc);
    expect(ctx).toContain('листы:');
    expect(ctx).toContain('О нас');
  });

  it('read_canvas отдаёт дерево с id, а add_* возвращает id нового узла', () => {
    const f = runTool(emptyDoc(), { tool: 'add_frame', args: { name: 'Экран', x: 0, y: 0, w: 1440, h: 900 } });
    expect(f.summary).toContain(f.doc.nodes[0].id);
    const r = runTool(f.doc, {
      tool: 'add_rect',
      args: { x: 80, y: 80, w: 400, h: 220, parentId: f.doc.nodes[0].id }
    });
    const rid = (r.doc.nodes[0] as unknown as ContainerNode).children[0].id;
    expect(r.summary).toContain(rid);
    const read = runTool(r.doc, { tool: 'read_canvas', args: {} });
    expect(read.summary).toContain(f.doc.nodes[0].id);
    expect(read.summary).toContain(rid);
    expect(read.summary).toContain('Канвас без границ');
  });

  it('list_nodes: вложенность, поиск по тексту, фильтр и постраничность', () => {
    const { doc, fid, rid, tid } = nestedBoard();
    const all = runTool(doc, { tool: 'list_nodes', args: {} });
    expect(all.summary).toContain('показано 3 из 3');
    expect(all.summary).toContain('\n  ' + rid);
    expect(all.summary).toContain(tid);

    const found = runTool(doc, { tool: 'list_nodes', args: { q: 'заголовок' } });
    expect(found.summary).toContain('показано 1 из 1');
    expect(found.summary).toContain(tid);

    const texts = runTool(doc, { tool: 'list_nodes', args: { type: 'text' } });
    expect(texts.summary).toContain('(тип text)');
    expect(texts.summary).toContain(tid);
    expect(texts.summary).not.toContain(rid);

    const page = runTool(doc, { tool: 'list_nodes', args: { offset: 1, limit: 1 } });
    expect(page.summary).toContain('показано 1 из 3');
    expect(page.summary).toContain('list_nodes(offset=2)');
    expect(page.summary).toContain(rid + ' · rect');
    expect(page.summary).not.toContain(fid + ' · frame');
  });

  it('get_node отдаёт полные свойства без обрезки, родителя и детей', () => {
    const { doc, fid, rid, tid } = nestedBoard();
    const res = runTool(doc, { tool: 'get_node', args: { id: fid } });
    expect(res.summary).toContain('родитель: верхний уровень доски');
    expect(res.summary).toContain('"id":"' + fid + '"');
    expect(res.summary).toContain('"strokeWidth":1');
    expect(res.summary).not.toContain('"children"');
    expect(res.summary).toContain('дети (2):');
    expect(res.summary).toContain(rid);
    expect(res.summary).toContain(tid);

    const child = runTool(doc, { tool: 'get_node', args: { id: rid } });
    expect(child.summary).toContain('родитель: ' + fid);
    expect(child.summary).toContain('"radius":16');

    const none = runTool(doc, { tool: 'get_node', args: { id: 'нет-такого' } });
    expect(none.summary).toContain('не найден');
  });

  it('view_canvas показывает дерево с вложенностью и карту', () => {
    const { doc, fid, tid } = nestedBoard();
    const res = runTool(doc, { tool: 'view_canvas', args: {} });
    expect(res.summary).toContain('Элементов на листе: 3');
    expect(res.summary).toContain(fid);
    expect(res.summary).toContain(tid);
    expect(res.summary).toContain('Карта композиции');
  });

  it('add_text без имени получает понятное имя из текста', () => {
    const a = runTool(emptyDoc(), { tool: 'add_text', args: { text: 'Привет мир', x: 20, y: 20, w: 300 } });
    expect(a.doc.nodes[0].name).toBe('Привет мир');
    const long = 'Очень длинный заголовок, который не влезает в имя';
    const b = runTool(emptyDoc(), { tool: 'add_text', args: { text: long, x: 20, y: 20, w: 300 } });
    expect(b.doc.nodes[0].name.length).toBeLessThanOrEqual(28);
    expect(b.doc.nodes[0].name.startsWith('Очень длинный')).toBe(true);
  });
});

describe('копирование и группировка с вложенностью', () => {
  it('duplicateNode копирует поддерево с новыми id и сдвигает детей', () => {
    const { doc, fid } = nestedBoard();
    const res = duplicateNode(doc, fid, 10);
    expect(res).not.toBeNull();
    expect(res!.doc.nodes).toHaveLength(2);
    const orig = res!.doc.nodes[0] as unknown as ContainerNode;
    const copy = res!.doc.nodes[1] as unknown as ContainerNode;
    expect(copy.id).not.toBe(orig.id);
    expect(copy.x).toBe(orig.x + 10);
    expect(copy.children).toHaveLength(2);
    const origIds = orig.children.map((c) => c.id);
    for (const c of copy.children) {
      expect(origIds).not.toContain(c.id);
    }
    expect(copy.children[0].x).toBe(orig.children[0].x + 10);
    // оригинал не тронут
    expect(orig.children[0].x).toBe(80);
  });

  it('applyOps duplicate копирует фрейм целиком и не плодит дубли id', () => {
    const { doc, fid } = nestedBoard();
    const next = applyOps(doc, [{ op: 'duplicate', id: fid } as never]);
    expect(next.nodes).toHaveLength(2);
    const ids: string[] = [];
    const walk = (list: any[]) => {
      for (const n of list) {
        ids.push(n.id);
        if (Array.isArray(n.children)) walk(n.children);
      }
    };
    walk(next.nodes);
    expect(new Set(ids).size).toBe(ids.length);
    const copy = next.nodes[1] as unknown as ContainerNode;
    expect(copy.children).toHaveLength(2);
  });

  it('applyBatch duplicate пишет в лог src → copy и новые id детей', () => {
    const { doc, fid } = nestedBoard();
    const res = applyBatch(doc, [{ op: 'duplicate', ids: [fid], dx: 20, dy: 20 } as never]);
    expect(res.doc.nodes).toHaveLength(2);
    const copy = res.doc.nodes[1] as unknown as ContainerNode;
    expect(res.log.join(' ')).toContain(fid + ' → ' + copy.id);
    const orig = res.doc.nodes[0] as unknown as ContainerNode;
    for (const c of copy.children) {
      expect(orig.children.map((o) => o.id)).not.toContain(c.id);
    }
  });

  it('groupNodesAt группирует внутри фрейма и не выдёргивает на верхний уровень', () => {
    const { doc, fid, rid, tid } = nestedBoard();
    const res = applyBatch(doc, [{ op: 'group', ids: [rid, tid], name: 'Карточка' } as never]);
    expect(res.doc.nodes).toHaveLength(1);
    const frame = res.doc.nodes[0] as unknown as ContainerNode;
    expect(frame.children).toHaveLength(1);
    expect(frame.children[0].type).toBe('group');
    expect(frame.children[0].name).toBe('Карточка');
    expect(res.log.join(' ')).toContain(frame.children[0].id);
  });

  it('ungroup возвращает детей на место и перечисляет их id', () => {
    const { doc, rid, tid } = nestedBoard();
    const grouped = applyBatch(doc, [{ op: 'group', ids: [rid, tid], name: 'Карточка' } as never]);
    const gid = (grouped.doc.nodes[0] as unknown as ContainerNode).children[0].id;
    const res = applyBatch(grouped.doc, [{ op: 'ungroup', ids: [gid] } as never]);
    const frame = res.doc.nodes[0] as unknown as ContainerNode;
    expect(frame.children).toHaveLength(2);
    expect(res.log.join(' ')).toContain(rid);
    expect(res.log.join(' ')).toContain(tid);
  });

  it('applyBatch сообщает о ненайденных id вместо тишины', () => {
    const { doc } = nestedBoard();
    const res = applyBatch(doc, [
      { op: 'update', ids: ['nope1'], set: { fill: '#000' } } as never,
      { op: 'delete', ids: ['nope2'] } as never,
      { op: 'move', ids: ['nope3'], dx: 10, dy: 10 } as never,
      { op: 'duplicate', ids: ['nope4'] } as never
    ]);
    const log = res.log.join('\n');
    expect(log).toContain('не найдено: nope1');
    expect(log).toContain('не найдено: nope2');
    expect(log).toContain('не найдено: nope3');
    expect(log).toContain('не найдено: nope4');
  });

  it('moveNode двигает и внуков, updateNode сдвигает детей контейнера', () => {
    const { doc, fid, rid, tid } = nestedBoard();
    const grouped = applyBatch(doc, [{ op: 'group', ids: [rid, tid], name: 'Карточка' } as never]).doc;
    const moved = moveNode(grouped, fid, 50, 30);
    const grand = findNode(moved, tid)!;
    expect(grand.x).toBe(150);
    expect(grand.y).toBe(140);
    const shifted = updateNode(doc, fid, { x: 100, y: 100 } as never);
    const rect = findNode(shifted, rid)!;
    expect(rect.x).toBe(180);
    expect(rect.y).toBe(180);
    // оригинал не мутирован
    expect(findNode(doc, rid)!.x).toBe(80);
  });
});

describe('проверка макета без ложных тревог', () => {
  it('текст поверх плашки и кнопка внутри карточки — не наложение', () => {
    const { doc } = nestedBoard();
    const withButton = runTool(doc, {
      tool: 'add_rect',
      args: { x: 100, y: 200, w: 160, h: 48, fill: '#EDE82B', parentId: doc.nodes[0].id }
    });
    const issues = inspectLayout(withButton.doc, { checks: ['overlap'] });
    expect(issues.filter((i) => i.kind === 'overlap')).toHaveLength(0);
  });

  it('два частично пересекающихся блока — наложение с именем и id второго', () => {
    let doc = emptyDoc();
    const a = runTool(doc, { tool: 'add_rect', args: { name: 'Карточка', x: 100, y: 100, w: 300, h: 200, fill: '#F6F1E9' } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { name: 'Плашка', x: 200, y: 150, w: 300, h: 200, fill: '#EEEEEE' } });
    const issues = inspectLayout(b.doc, { checks: ['overlap'] });
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('«Плашка»');
    expect(issues[0].message).toContain(b.doc.nodes[1].id);
    expect(issues[0].message).toContain('50%');
  });

  it('inspect_layout показывает имена узлов и фильтрует по ids', () => {
    let doc = emptyDoc();
    const a = runTool(doc, { tool: 'add_rect', args: { name: 'Первый', x: 100, y: 100, w: 300, h: 200, fill: '#F6F1E9' } });
    const b = runTool(a.doc, { tool: 'add_rect', args: { name: 'Второй', x: 200, y: 150, w: 300, h: 200, fill: '#EEEEEE' } });
    const all = runTool(b.doc, { tool: 'inspect_layout', args: { checks: 'overlap' } });
    expect(all.summary).toContain('Проблем найдено');
    expect(all.summary).toContain('«Второй»');
    const only = runTool(b.doc, {
      tool: 'inspect_layout',
      args: { checks: 'overlap', ids: JSON.stringify([b.doc.nodes[0].id]) }
    });
    expect(only.summary).toContain('Проблем найдено: 1');
  });

  it('arrange двигает контейнеры вместе с детьми', () => {
    const first = runTool(emptyDoc(), { tool: 'add_frame', args: { name: 'A', x: 0, y: 0, w: 200, h: 100 } });
    const f1 = first.doc.nodes[0].id;
    const withChild1 = runTool(first.doc, { tool: 'add_rect', args: { x: 20, y: 20, w: 40, h: 40, parentId: f1 } });
    const second = runTool(withChild1.doc, { tool: 'add_frame', args: { name: 'B', x: 600, y: 300, w: 200, h: 100 } });
    const f2 = second.doc.nodes[1].id;
    const withChild2 = runTool(second.doc, { tool: 'add_rect', args: { x: 620, y: 320, w: 40, h: 40, parentId: f2 } });
    const res = runTool(withChild2.doc, { tool: 'arrange', args: { ids: [f1, f2], mode: 'row', gap: 0 } });
    const movedF1 = res.doc.nodes[0] as unknown as ContainerNode;
    const movedF2 = res.doc.nodes[1] as unknown as ContainerNode;
    expect(movedF2.x).toBe(movedF1.x + 200);
    expect(movedF2.children[0].x).toBe(movedF2.x + 20);
    expect(movedF2.children[0].y).toBe(movedF2.y + 20);
    expect(res.summary).toContain(f2 + ' →');
  });
});

describe('каталог инструментов', () => {
  it('list_nodes умеет q, offset и limit', () => {
    const schema = toolSchemas().find((s) => s.name === 'list_nodes');
    expect(schema?.input_schema.properties.q).toBeTruthy();
    expect(schema?.input_schema.properties.offset).toBeTruthy();
    expect(schema?.input_schema.properties.limit).toBeTruthy();
  });

  it('контракт по-прежнему укладывается в лимит и описывает новые возможности', () => {
    const contract = toolContract();
    expect(contract.length).toBeLessThan(9600);
    expect(contract).toContain('take_screenshot');
    expect(contract).toContain('switch_sheet');
    expect(contract).toContain('move_sheet');
  });
});
