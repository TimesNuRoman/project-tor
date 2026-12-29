import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyBatch, findNode, runTool, toolSchemas } from '../src/index';
import { parseToolCalls, stripToolBlocks } from '../src/tools';
import { listSheets } from '../src/sheets';
import type { ContainerNode, Document, SceneNode } from '../src/types';

function empty(w = 1440, h = 900): Document {
  return { version: 1, size: { w, h }, background: '#FFFFFF', nodes: [] };
}

function kids(d: Document, id: string): SceneNode[] {
  return (((findNode(d, id) as unknown as ContainerNode) ?? { children: [] }).children ?? []) as SceneNode[];
}

/** Фрейм «Экран» с двумя прямоугольниками внутри. */
function nested() {
  const f = runTool(empty(), { tool: 'add_frame', args: { name: 'Экран', x: 0, y: 0, w: 800, h: 600 } });
  const fid = f.doc.nodes[0].id;
  let d = runTool(f.doc, { tool: 'add_rect', args: { x: 10, y: 10, w: 100, h: 50, fill: '#FF0000', parentId: fid } }).doc;
  d = runTool(d, { tool: 'add_rect', args: { x: 200, y: 10, w: 100, h: 50, fill: '#00FF00', parentId: fid } }).doc;
  const list = kids(d, fid);
  return { d, fid, r1: list[0].id, r2: list[1].id };
}

describe('инструменты агента: мягкое приведение аргументов', () => {
  it('add_rect / add_text / add_polygon понимают числа строками', () => {
    const r = runTool(empty(), { tool: 'add_rect', args: { x: '100', y: '50', w: '200', h: '80', radius: '12' } });
    const rect = r.doc.nodes[0] as unknown as { x: number; y: number; w: number; h: number; radius: number };
    expect(rect.x).toBe(100);
    expect(rect.y).toBe(50);
    expect(rect.w).toBe(200);
    expect(rect.h).toBe(80);
    expect(rect.radius).toBe(12);

    const t = runTool(r.doc, {
      tool: 'add_text',
      args: { text: 'Привет', x: '10', y: '20', w: '300', fontSize: '48', fontWeight: '800' }
    });
    const node = findNode(t.doc, t.nodeId!) as unknown as { x: number; y: number; w: number; fontSize: number; fontWeight: number };
    expect(node.x).toBe(10);
    expect(node.y).toBe(20);
    expect(node.w).toBe(300);
    expect(node.fontSize).toBe(48);
    expect(node.fontWeight).toBe(800);

    const p = runTool(r.doc, {
      tool: 'add_polygon',
      args: { x: '30', y: '40', w: '120', h: '120', sides: '8', rotation: '30' }
    });
    const poly = p.doc.nodes[1] as unknown as { x: number; rotation: number; sides: number };
    expect(poly.x).toBe(30);
    expect(poly.rotation).toBe(30);
    expect(poly.sides).toBe(8);
  });

  it('ids принимаются строкой через запятую', () => {
    let d = runTool(empty(), { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } }).doc;
    d = runTool(d, { tool: 'add_rect', args: { x: 200, y: 0, w: 100, h: 100 } }).doc;
    const a = d.nodes[0].id;
    const b = d.nodes[1].id;
    const res = runTool(d, { tool: 'select_nodes', args: { ids: a + ', ' + b } });
    expect(res.selected).toEqual([a, b]);
  });
});

describe('update_node / update_nodes', () => {
  const base = runTool(empty(), {
    tool: 'add_text',
    args: { text: 'Заголовок', x: 10, y: 10, w: 300, fontSize: 24, fontWeight: 500 }
  });
  const d = base.doc;
  const id = base.nodeId!;

  it('числа строками меняют свойства, а не обнуляют их', () => {
    const u = runTool(d, { tool: 'update_node', args: { id, fontSize: '30', opacity: '0.5', w: '250' } });
    const n = findNode(u.doc, id) as unknown as { fontSize: number; opacity: number; w: number };
    expect(n.fontSize).toBe(30);
    expect(n.opacity).toBe(0.5);
    expect(n.w).toBe(250);
  });

  it('мусор в числовом поле не ломает узел, opacity ограничен 0..1', () => {
    const u = runTool(d, { tool: 'update_node', args: { id, fontSize: 'большой', opacity: 5 } });
    const n = findNode(u.doc, id) as unknown as { fontSize: number; opacity: number };
    expect(n.fontSize).toBe(24);
    expect(n.opacity).toBe(1);
  });

  it('visible и flipX понимаются строкой', () => {
    const u = runTool(d, { tool: 'update_node', args: { id, visible: 'false', flipX: 'да' } });
    const n = findNode(u.doc, id) as unknown as { visible: boolean; flipX: boolean };
    expect(n.visible).toBe(false);
    expect(n.flipX).toBe(true);
  });

  it('update_nodes: битый JSON не меняет узлы', () => {
    const u = runTool(d, { tool: 'update_nodes', args: { ids: [id], set: '{fill: "#123456"}' } });
    expect(u.doc).toBe(d);
    expect(u.summary).toContain('Не понял JSON');
  });

  it('update_nodes: set не перезаписывает id и тип, понимает строкой и объектом', () => {
    const u = runTool(d, {
      tool: 'update_nodes',
      args: { ids: [id], set: '{"id":"hack","type":"rect","fill":"#123456","fontSize":"40"}' }
    });
    const n = u.doc.nodes[0] as unknown as { id: string; type: string; fill: string | null; fontSize: number };
    expect(n.id).toBe(id);
    expect(n.type).toBe('text');
    expect(n.fill).toBe('#123456');
    expect(n.fontSize).toBe(40);
    const o = runTool(d, { tool: 'update_nodes', args: { ids: [id], set: { fill: '#ABCDEF' } } });
    expect((o.doc.nodes[0] as unknown as { fill: string }).fill).toBe('#ABCDEF');
  });

  it('update_nodes: пустые ids — честная ошибка', () => {
    const u = runTool(d, { tool: 'update_nodes', args: { ids: [], set: '{"fill":"#000"}' } });
    expect(u.summary).toContain('Не указаны узлы');
  });
});

describe('вложенные узлы: blend, слои, порядок, авто-лейаут', () => {
  it('set_blend меняет вложенный узел и не мутирует исходный документ', () => {
    const { d, r1 } = nested();
    const before = JSON.stringify(d);
    const u = runTool(d, { tool: 'set_blend', args: { id: r1, blend: 'multiply' } });
    expect((findNode(u.doc, r1) as unknown as { blend: string }).blend).toBe('multiply');
    expect(JSON.stringify(d)).toBe(before);
  });

  it('assign_layer переносит вложенный узел в слой и не принимает чужой слой', () => {
    const { d, r1 } = nested();
    const cl = runTool(d, { tool: 'create_layer', args: { name: 'Фон' } });
    const layerId = cl.nodeId!;
    const a = runTool(cl.doc, { tool: 'assign_layer', args: { ids: [r1], layer: layerId } });
    expect((findNode(a.doc, r1) as unknown as { layerId?: string }).layerId).toBe(layerId);
    const bad = runTool(d, { tool: 'assign_layer', args: { ids: [r1], layer: 'layer_нет' } });
    expect(bad.summary).toContain('не найден');
    expect(bad.doc).toBe(d);
    const none = runTool(d, { tool: 'assign_layer', args: { ids: ['nope'] } });
    expect(none.summary).toContain('не найдены');
  });

  it('reorder работает для вложенных узлов и двигает вверх/вниз', () => {
    const { d, fid, r1, r2 } = nested();
    const front = runTool(d, { tool: 'reorder', args: { id: r1, to: 'front' } });
    expect(kids(front.doc, fid).map((n) => n.id)).toEqual([r2, r1]);
    const down = runTool(front.doc, { tool: 'reorder', args: { id: r2, to: 'up' } });
    expect(kids(down.doc, fid).map((n) => n.id)).toEqual([r1, r2]);
    const bad = runTool(d, { tool: 'reorder', args: { id: 'nope', to: 'front' } });
    expect(bad.summary).toContain('не найден');
    const wrong = runTool(d, { tool: 'reorder', args: { id: r1, to: 'куда-то' } });
    expect(wrong.summary).toContain('front');
  });

  it('set_layout не мутирует вход и сразу раскладывает детей', () => {
    const { d, fid } = nested();
    const before = JSON.stringify(d);
    const u = runTool(d, { tool: 'set_layout', args: { id: fid, direction: 'column', gap: 20 } });
    expect(JSON.stringify(d)).toBe(before);
    const list = kids(u.doc, fid);
    expect(list[1].y).toBeGreaterThanOrEqual(list[0].y + list[0].h);
    const saved = findNode(u.doc, fid) as unknown as { layout?: { direction: string; gap: number } };
    expect(saved.layout?.direction).toBe('column');
    expect(saved.layout?.gap).toBe(20);
  });
});

describe('честные ошибки вместо ложных успехов', () => {
  const d = runTool(empty(), { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 80 } }).doc;
  const rectId = d.nodes[0].id;

  it('несуществующий узел: rename/gradient/shadow/blur/ungroup/reorder', () => {
    const calls: [string, Record<string, unknown>][] = [
      ['rename_node', { id: 'nope', name: 'X' }],
      ['set_gradient', { id: 'nope' }],
      ['set_shadow', { id: 'nope' }],
      ['set_blur', { id: 'nope' }],
      ['ungroup', { id: 'nope' }],
      ['reorder', { id: 'nope', to: 'front' }]
    ];
    for (const [tool, args] of calls) {
      const r = runTool(d, { tool, args });
      expect(r.summary).toContain('не найден');
      expect(r.doc).toBe(d);
    }
  });

  it('rename_node без имени не переименовывает', () => {
    const r = runTool(d, { tool: 'rename_node', args: { id: rectId, name: '  ' } });
    expect(r.summary).toContain('имя');
    expect(r.doc).toBe(d);
  });

  it('ungroup прямоугольника сообщает, что это не группа', () => {
    const r = runTool(d, { tool: 'ungroup', args: { id: rectId } });
    expect(r.summary).toContain('не группа');
    expect(r.doc).toBe(d);
  });

  it('align / distribute / set_spacing / group без узлов', () => {
    expect(runTool(d, { tool: 'align', args: {} }).summary).toContain('Не указаны узлы');
    expect(runTool(d, { tool: 'align', args: { ids: ['nope'] } }).summary).toContain('не найдены');
    expect(runTool(d, { tool: 'distribute', args: {} }).summary).toContain('Не указаны узлы');
    const sp = runTool(d, { tool: 'set_spacing', args: { ids: ['nope'] } });
    expect(sp.summary).not.toContain('установлен');
    expect(runTool(d, { tool: 'group', args: { ids: ['nope', 'nope2'] } }).summary).toContain('не найдены');
  });

  it('select_nodes отбрасывает несуществующие id', () => {
    const r = runTool(d, { tool: 'select_nodes', args: { ids: ['nope'] } });
    expect(r.selected).toEqual([]);
    expect(r.summary).toContain('не найдены');
    const mix = runTool(d, { tool: 'select_nodes', args: { ids: [rectId, 'nope'] } });
    expect(mix.selected).toEqual([rectId]);
    expect(mix.summary).toContain('не найдено: nope');
  });

  it('set_formula: мусорная формула не меняет узел, нормальная считается', () => {
    const bad = runTool(d, { tool: 'set_formula', args: { id: rectId, field: 'w', expr: 'abc' } });
    expect(bad.summary).toContain('не посчиталась');
    expect(findNode(bad.doc, rectId)!.w).toBe(100);
    const zero = runTool(d, { tool: 'set_formula', args: { id: rectId, field: 'w', expr: '1/0' } });
    expect(zero.summary).toContain('не посчиталась');
    const ok = runTool(d, { tool: 'set_formula', args: { id: rectId, field: 'w', expr: 'w*2' } });
    expect(findNode(ok.doc, rectId)!.w).toBe(200);
  });

  it('set_background: число не превращается в цвет', () => {
    const r = runTool(d, { tool: 'set_background', args: { color: 123 } });
    expect(r.doc.background).toBe('#FFFFFF');
    const ok = runTool(d, { tool: 'set_background', args: { color: '#101010' } });
    expect(ok.doc.background).toBe('#101010');
  });
});

describe('листы, слои, скиллы', () => {
  it('add_sheet / add_slide называют лист как в документе', () => {
    const s = runTool(empty(), { tool: 'add_sheet', args: {} });
    expect(s.summary).toContain('Лист 2');
    const sl = runTool(empty(), { tool: 'add_slide', args: {} });
    expect(sl.summary).toContain('Лист 2');
    const named = runTool(empty(), { tool: 'add_sheet', args: { name: 'Мобильный', w: '390', h: '844' } });
    expect(named.summary).toContain('Мобильный');
    const made = listSheets(named.doc).find((x) => x.name === 'Мобильный');
    expect(made?.w).toBe(390);
    expect(made?.h).toBe(844);
  });

  it('move_to_sheet: несуществующие элементы — не «текущий лист»', () => {
    const sheet2 = runTool(empty(), { tool: 'add_sheet', args: {} });
    const r = runTool(sheet2.doc, { tool: 'move_to_sheet', args: { ids: ['nope'], sheetId: 'sheet_1' } });
    expect(r.summary).toContain('не найдены');
    const emptyIds = runTool(sheet2.doc, { tool: 'move_to_sheet', args: { ids: [], sheetId: 'sheet_1' } });
    expect(emptyIds.summary).toContain('Не указаны элементы');
  });

  it('move_to_sheet копирует узел на другой лист', () => {
    const withRect = runTool(empty(), { tool: 'add_rect', args: { x: 0, y: 0, w: 50, h: 50 } });
    const rectId = withRect.doc.nodes[0].id;
    const sh = runTool(withRect.doc, { tool: 'add_sheet', args: { name: 'Мобильный', w: 390, h: 844 } });
    const cp = runTool(sh.doc, { tool: 'move_to_sheet', args: { ids: [rectId], sheetId: 'Мобильный', mode: 'copy' } });
    expect(cp.summary).toContain('Мобильный');
    expect(cp.summary).toContain('копия');
    const sheets = listSheets(cp.doc);
    expect(sheets.find((s) => s.name === 'Мобильный')?.nodes.some((n) => n.id === rectId)).toBe(true);
    expect(sheets[0].nodes.some((n) => n.id === rectId)).toBe(true);
  });

  it('list_layers показывает слои и есть в схеме инструментов', () => {
    const cl = runTool(empty(), { tool: 'create_layer', args: { name: 'Фон', opacity: 0.5 } });
    const layerId = cl.nodeId!;
    const ll = runTool(cl.doc, { tool: 'list_layers', args: {} });
    expect(ll.summary).toContain(layerId);
    expect(ll.summary).toContain('Фон');
    expect(toolSchemas().some((s) => s.name === 'list_layers')).toBe(true);
  });

  it('set_layer: visible строкой «false» скрывает слой', () => {
    const cl = runTool(empty(), { tool: 'create_layer', args: { name: 'Фон' } });
    const layerId = cl.nodeId!;
    const r = runTool(cl.doc, { tool: 'set_layer', args: { id: layerId, visible: 'false', opacity: '0.4' } });
    const layer = (r.doc.layers ?? []).find((l) => l.id === layerId)!;
    expect(layer.visible).toBe(false);
    expect(layer.opacity).toBe(0.4);
  });

  it('list_skills / use_skill не содержат мусора «+ \\n +»', () => {
    const l = runTool(empty(), { tool: 'list_skills', args: {} });
    expect(l.summary).not.toContain(' + \\n + ');
    expect(l.summary).toContain('landing');
    const u = runTool(empty(), { tool: 'use_skill', args: { skill: 'landing' } });
    expect(u.summary).not.toContain(' + \\n + ');
    expect(u.summary).toContain('ОПЕРАЦИИ');
  });
});

describe('парсер вызовов и пакетные операции', () => {
  it('stripToolBlocks вырезает объект целиком, не оставляя хвост «}»', () => {
    const out = stripToolBlocks(
      'Делаю.\n{"tool":"add_frame","args":{"name":"A","x":0,"y":0,"w":100,"h":100}}\nГотово'
    );
    expect(out).toContain('Делаю.');
    expect(out).toContain('Готово');
    expect(out).not.toContain('}');
    const inline = stripToolBlocks('Вот макет {"tool":"add_text","args":{"text":"Цена","x":1}} готово');
    expect(inline).toContain('готово');
    expect(inline).not.toContain('}');
    expect(inline).not.toContain('"tool"');
  });

  it('parseToolCalls понимает arguments строкой', () => {
    const calls = parseToolCalls('{"tool":"add_text","arguments":"{\\"text\\":\\"Привет\\",\\"x\\":10}"}');
    expect(calls).toEqual([{ tool: 'add_text', args: { text: 'Привет', x: 10 } }]);
  });

  it('applyBatch понимает строковые числа и ids строкой', () => {
    const b = applyBatch(empty(), [{ op: 'add', type: 'rect', x: '40', y: '60', w: '120', h: '80' }]);
    const n = b.doc.nodes[0];
    expect(n.x).toBe(40);
    expect(n.y).toBe(60);
    expect(n.w).toBe(120);
    expect(n.h).toBe(80);
    const u = applyBatch(b.doc, [{ op: 'update', ids: n.id, set: { radius: '10', x: '15' } }]);
    const n2 = findNode(u.doc, n.id)! as unknown as { radius: number; x: number };
    expect(n2.radius).toBe(10);
    expect(n2.x).toBe(15);
  });

  it('batch: spacing работает, order up/down двигает на шаг, мусорная формула не меняет', () => {
    let d = runTool(empty(), { tool: 'apply_ops', args: { ops: JSON.stringify([
      { op: 'add', type: 'rect', x: '10', y: '0', w: '100', h: '50' },
      { op: 'add', type: 'circle', x: '300', y: '0', w: '100', h: '50' },
      { op: 'add', type: 'box', x: '900', y: '0', w: '100', h: '50' }
    ]) } }).doc;
    expect(d.nodes[1].type).toBe('ellipse');
    const ids = d.nodes.map((n) => n.id);
    const sp = runTool(d, { tool: 'apply_ops', args: { ops: JSON.stringify([{ op: 'spacing', ids: ids.join(','), gap: '20', axis: 'x' }]) } });
    expect(sp.doc.nodes.map((n) => n.x)).toEqual([10, 130, 250]);
    const up = runTool(d, { tool: 'apply_ops', args: { ops: JSON.stringify([{ op: 'order', id: ids[1], to: 'up' }]) } });
    expect(up.doc.nodes.map((n) => n.id)).toEqual([ids[0], ids[2], ids[1]]);
    const down = runTool(up.doc, { tool: 'apply_ops', args: { ops: JSON.stringify([{ op: 'order', id: ids[2], to: 'down' }]) } });
    expect(down.doc.nodes.map((n) => n.id)).toEqual([ids[2], ids[0], ids[1]]);
    const bad = runTool(d, { tool: 'apply_ops', args: { ops: JSON.stringify([{ op: 'formula', id: ids[0], field: 'w', expr: 'abc' }]) } });
    expect(bad.doc.nodes[0].w).toBe(100);
    expect(bad.summary).toContain('не посчиталась');
  });

  it('apply_shadow и explode: честные сообщения для несуществующих узлов', () => {
    const d = runTool(empty(), { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 80 } }).doc;
    const rid = d.nodes[0].id;
    const sh = runTool(d, { tool: 'apply_shadow', args: { ids: [rid, 'nope'] } });
    expect(sh.summary).toContain('1');
    expect(sh.summary).toContain('не найдено: nope');
    expect(runTool(d, { tool: 'explode', args: { id: rid } }).summary).toContain('не контейнер');
    expect(runTool(d, { tool: 'explode', args: { id: 'nope' } }).summary).toContain('не найден');
  });

  it('notify: звонок по умолчанию и тихое уведомление через kind=note', () => {
    const d = empty();
    const call = runTool(d, { tool: 'notify', args: { text: 'Собрал лендинг — проверь, пожалуйста.' } });
    expect(call.notifyAction).toEqual({
      kind: 'call',
      text: 'Собрал лендинг — проверь, пожалуйста.',
      title: undefined
    });
    expect(call.summary).toContain('Зову пользователя: звонок');
    const note = runTool(d, { tool: 'notify', args: { kind: 'note', text: 'Готово', title: 'Задача' } });
    expect(note.notifyAction).toEqual({ kind: 'note', text: 'Готово', title: 'Задача' });
    const emptyText = runTool(d, { tool: 'notify', args: { text: '   ' } });
    expect(emptyText.notifyAction).toBeUndefined();
    expect(emptyText.summary).toContain('text');
  });

  it('notify и show работают на кодовом листе, блочные инструменты — нет', () => {
    const w = runTool(empty(), { tool: 'code', args: { action: 'write', html: '<h1>Готово</h1>', css: '', js: '' } });
    const call = runTool(w.doc, { tool: 'notify', args: { text: 'Готово' } });
    expect(call.notifyAction).toEqual({ kind: 'call', text: 'Готово', title: undefined });
    expect(call.summary).toContain('Зову пользователя');
    expect(call.summary).not.toContain('блоки на нём скрыты');
    const show = runTool(w.doc, { tool: 'show', args: { action: 'screenshot' } });
    expect(show.summary).not.toContain('блоки на нём скрыты');
    const block = runTool(w.doc, { tool: 'add_rect', args: { x: 0, y: 0, w: 10, h: 10 } });
    expect(block.summary).toContain('блоки на нём скрыты');
  });

  it('каждый case в runTool есть в схеме инструментов и наоборот', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const src = fs.readFileSync(path.join(dir, '..', 'src', 'tools.ts'), 'utf8');
    const i = src.indexOf('export function runTool');
    const j = src.indexOf('function flatten(', i);
    const body = src.slice(i, j);
    const cases = [...new Set([...body.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]))].sort();
    const names = toolSchemas().map((t) => t.name).sort();
    expect(cases).toEqual(names);
  });
});
