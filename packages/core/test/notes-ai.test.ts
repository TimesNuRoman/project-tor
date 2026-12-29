import { describe, expect, it } from 'vitest';
import {
  buildAgentContext,
  filterNotes,
  formatNotes,
  notesDigest,
  notesToSearchEntries,
  parseNoteTags,
  runTool,
  sortNotes,
  toolContract,
  toolSchemas,
  writeNote,
  type Document,
  type Note
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
}

describe('заметки для ИИ: ядро', () => {
  it('parseNoteTags: строка и массив, без #, нижний регистр, без дублей', () => {
    expect(parseNoteTags('Фото, #Данные, фото')).toEqual(['фото', 'данные']);
    expect(parseNoteTags(['  Срочно ', '', 'срочно', '#текст'])).toEqual(['срочно', 'текст']);
    expect(parseNoteTags(42)).toEqual([]);
    expect(parseNoteTags(undefined)).toEqual([]);
    expect(parseNoteTags(Array.from({ length: 20 }, (_, i) => 't' + i)).length).toBe(8);
  });

  it('writeNote: создание, дубли не плодятся, правка по id, закрытие, удаление', () => {
    const r1 = writeNote([], { text: 'Не хватает  данных для фото', agent: 'Критик', tags: 'фото', pinned: true }, 1000);
    expect(r1.created).toBe(true);
    expect(r1.notes.length).toBe(1);
    const n = r1.note!;
    expect(n.id).toBe('note_rs');
    expect(n.tags).toEqual(['фото']);
    expect(n.pinned).toBe(true);
    expect(n.at).toBe(1000);

    // тот же текст (без учёта регистра и знаков) — дубль не создаётся, теги сливаются
    const r2 = writeNote(r1.notes, { text: 'не хватает данных для фото!', agent: 'Редактор', tags: 'срочно, фото' }, 2000);
    expect(r2.created).toBe(false);
    expect(r2.duplicate).toBe(true);
    expect(r2.notes.length).toBe(1);
    expect(r2.note?.id).toBe(n.id);
    expect(r2.note?.tags).toEqual(['фото', 'срочно']);
    expect(r2.note?.updatedAt).toBe(2000);

    // второй текст — новая заметка со своим id
    const r3 = writeNote(r2.notes, { text: 'Второй пункт', agent: 'Критик' }, 1000);
    expect(r3.created).toBe(true);
    expect(r3.note?.id).not.toBe(n.id);
    expect(r3.notes.length).toBe(2);

    // правка по id
    const r4 = writeNote(r3.notes, { id: n.id, text: 'Текст уточнён', done: true }, 3000);
    expect(r4.created).toBe(false);
    expect(r4.note?.text).toBe('Текст уточнён');
    expect(r4.note?.done).toBe(true);
    expect(r4.note?.doneAt).toBe(3000);
    expect(r4.note?.pinned).toBe(true);

    // снова открыть — done снимается
    const r5 = writeNote(r4.notes, { id: n.id, done: false }, 4000);
    expect(r5.note?.done).toBeUndefined();
    expect(r5.note?.doneAt).toBeUndefined();

    // снять закрепление
    const r6 = writeNote(r5.notes, { id: n.id, pinned: false }, 4100);
    expect(r6.note?.pinned).toBeUndefined();

    // удаление и промах по id
    const r7 = writeNote(r6.notes, { id: n.id, remove: true }, 5000);
    expect(r7.removed).toBe(true);
    expect(r7.notes.some((x) => x.id === n.id)).toBe(false);
    const miss = writeNote(r7.notes, { id: 'note_nope', done: true }, 6000);
    expect(miss.missing).toBe(true);
    expect(miss.notes.length).toBe(r7.notes.length);

    // пустой текст — ничего не пишем
    const blank = writeNote([], { text: '   ', agent: 'Критик' }, 7000);
    expect(blank.created).toBe(false);
    expect(blank.note).toBeUndefined();
  });

  it('writeNote не мутирует исходный список', () => {
    const list: Note[] = [{ id: 'note_a', agent: 'Агент', text: 'Старое', at: 1 }];
    const copy = JSON.parse(JSON.stringify(list)) as Note[];
    const r = writeNote(list, { id: 'note_a', text: 'Новое', tags: 'x' }, 5);
    expect(list).toEqual(copy);
    expect(r.notes).not.toBe(list);
    expect(r.notes[0].text).toBe('Новое');
  });

  it('sortNotes: закреплённые, потом открытые, потом новые сверху', () => {
    const notes: Note[] = [
      { id: 'a', agent: 'A', text: 'открытая старая', at: 10 },
      { id: 'b', agent: 'B', text: 'закрытая', at: 30, done: true },
      { id: 'c', agent: 'C', text: 'открытая новая', at: 20 },
      { id: 'd', agent: 'D', text: 'закреплённая старая', at: 5, pinned: true }
    ];
    expect(sortNotes(notes).map((n) => n.id)).toEqual(['d', 'c', 'a', 'b']);
    expect(sortNotes(undefined)).toEqual([]);
  });

  it('filterNotes: открытые по умолчанию, all, query по основе, tag, id, limit', () => {
    const notes: Note[] = [
      { id: 'n1', agent: 'Критик', text: 'Не хватает данных для фото', at: 10, tags: ['фото', 'данные'], pinned: true },
      { id: 'n2', agent: 'Редактор', text: 'Поправить заголовок прайса', at: 20, tags: ['текст'] },
      { id: 'n3', agent: 'Критик', text: 'Закрытый вопрос про фон', at: 30, done: true, tags: ['фото'] }
    ];
    expect(filterNotes(notes).map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(filterNotes(notes, { all: true }).map((n) => n.id)).toEqual(['n1', 'n2', 'n3']);
    expect(filterNotes(notes, { all: true, query: 'данные' }).map((n) => n.id)).toEqual(['n1']);
    expect(filterNotes(notes, { all: true, query: 'прайс' }).map((n) => n.id)).toEqual(['n2']);
    expect(filterNotes(notes, { all: true, query: 'фон' }).map((n) => n.id)).toEqual(['n3']);
    expect(filterNotes(notes, { all: true, tag: '#фото' }).map((n) => n.id)).toEqual(['n1', 'n3']);
    expect(filterNotes(notes, { all: true, id: 'N2' }).map((n) => n.id)).toEqual(['n2']);
    expect(filterNotes(notes, { limit: 1 }).map((n) => n.id)).toEqual(['n1']);
    expect(filterNotes(notes, { query: 'абракадабра' })).toEqual([]);
    expect(filterNotes(undefined)).toEqual([]);
  });

  it('formatNotes и noteLine: счётчики, метки, теги, пустой список', () => {
    const all: Note[] = [
      { id: 'n1', agent: 'Критик', text: 'Не хватает данных', at: 10, tags: ['данные'], pinned: true },
      { id: 'n2', agent: 'Редактор', text: 'Готово', at: 20, done: true }
    ];
    const txt = formatNotes([all[0]], all);
    expect(txt).toContain('Заметки (1 из 2; открытых 1, закрытых 1, закреплённых 1):');
    expect(txt).toContain('• n1 — Критик [pin]: Не хватает данных (теги: данные)');
    const allTxt = formatNotes([all[0], all[1]], all);
    expect(allTxt).toContain('• n2 — Редактор [done]: Готово');
    expect(formatNotes([], [])).toContain('Заметок пока нет');
    expect(formatNotes([], [all[1]])).toContain('закрытых 1');
    expect(formatNotes([], [all[1]])).toContain('all=true');
  });

  it('notesDigest: только открытые, закреплённые первыми, лимит и «ещё»', () => {
    expect(notesDigest([])).toBe('');
    expect(notesDigest([{ id: 'x', agent: 'A', text: 'закрыто', at: 1, done: true }])).toBe('');
    const notes: Note[] = [
      { id: 'a', agent: 'A', text: 'обычная', at: 20 },
      { id: 'b', agent: 'B', text: 'важная', at: 10, pinned: true, tags: ['срочно'] },
      { id: 'c', agent: 'C', text: 'закрытая', at: 30, done: true }
    ];
    const d = notesDigest(notes);
    expect(d).toContain('Заметки (открытых 2, закреплённых 1):');
    expect(d).toContain('[pin] B: важная (срочно)');
    expect(d).toContain('A: обычная');
    expect(d).not.toContain('закрытая');
    expect(d.indexOf('[pin]')).toBeLessThan(d.indexOf('A: обычная'));
    const lim = notesDigest(notes, { limit: 1 });
    expect(lim).toContain('B: важная');
    expect(lim).not.toContain('A: обычная');
    expect(lim).toContain('ещё 1');
  });

  it('notesToSearchEntries: вид memory, теги с pin/done, use на list_notes', () => {
    const e = notesToSearchEntries([
      { id: 'n1', agent: 'Критик', text: 'Не хватает данных для фото', at: 1, tags: ['фото'], pinned: true }
    ]);
    expect(e.length).toBe(1);
    expect(e[0].kind).toBe('memory');
    expect(e[0].id).toBe('n1');
    expect(e[0].title).toContain('закреплена');
    expect(e[0].title).toContain('Критик');
    expect(e[0].tags).toContain('заметка');
    expect(e[0].tags).toContain('фото');
    expect(e[0].tags).toContain('pin');
    expect(e[0].use).toBe('list_notes id=n1');
    expect(notesToSearchEntries(undefined)).toEqual([]);
  });

  it('buildAgentContext добавляет открытые и закреплённые заметки, закрытые скрывает', () => {
    const d: Document = {
      ...empty(),
      notes: [
        { id: 'n1', agent: 'Критик', text: 'Не хватает данных для фото', at: 1, pinned: true },
        { id: 'n2', agent: 'Редактор', text: 'Закрытая заметка', at: 2, done: true }
      ]
    };
    const ctx = buildAgentContext(d);
    expect(ctx).toContain('Заметки (открытых 1, закреплённых 1):');
    expect(ctx).toContain('[pin] Критик: Не хватает данных для фото');
    expect(ctx).not.toContain('Закрытая заметка');
    expect(buildAgentContext(empty())).not.toContain('Заметки (');
  });
});

describe('заметки для ИИ: инструменты write_note и list_notes', () => {
  it('write_note: создаёт с тегами и закреплением, дубль не плодит, правит и удаляет', () => {
    const r1 = runTool(empty(), {
      tool: 'write_note',
      args: { text: 'Не хватает данных для фото', agent: 'Критик', tags: 'Фото, #данные', pin: true }
    });
    expect(r1.summary).toContain('Заметка записана');
    expect(r1.summary).toContain('[закреплена — видна в контексте доски]');
    expect(r1.doc.notes?.length).toBe(1);
    const n1 = r1.doc.notes![0];
    expect(n1.id).toBeTruthy();
    expect(n1.tags).toEqual(['фото', 'данные']);
    expect(n1.pinned).toBe(true);
    expect(r1.summary).toContain(n1.id);

    const r2 = runTool(r1.doc, { tool: 'write_note', args: { text: 'не хватает данных для фото!', agent: 'Редактор', tags: 'срочно' } });
    expect(r2.summary).toContain('Такая заметка уже есть');
    expect(r2.doc.notes?.length).toBe(1);
    expect(r2.doc.notes![0].tags).toEqual(['фото', 'данные', 'срочно']);

    const r3 = runTool(r2.doc, { tool: 'write_note', args: { text: 'Второй пункт', agent: 'Критик', tags: 'текст' } });
    expect(r3.doc.notes?.length).toBe(2);
    const second = r3.doc.notes!.find((n) => n.text === 'Второй пункт')!;

    const r4 = runTool(r3.doc, { tool: 'write_note', args: { id: n1.id, done: true } });
    expect(r4.summary).toContain('Заметка обновлена');
    expect(r4.summary).toContain('[done]');
    expect(r4.doc.notes!.find((n) => n.id === n1.id)!.done).toBe(true);

    const r5 = runTool(r4.doc, { tool: 'write_note', args: { id: n1.id, pin: false } });
    expect(r5.doc.notes!.find((n) => n.id === n1.id)!.pinned).toBeUndefined();

    const r6 = runTool(r4.doc, { tool: 'write_note', args: { id: second.id, remove: true } });
    expect(r6.summary).toContain('Заметка удалена');
    expect(r6.doc.notes?.some((n) => n.id === second.id)).toBe(false);

    const r7 = runTool(r6.doc, { tool: 'write_note', args: { id: 'note_nope', done: true } });
    expect(r7.summary).toContain('не найдена');

    const r8 = runTool(empty(), { tool: 'write_note', args: { text: '   ' } });
    expect(r8.summary).toContain('Пустая заметка');
  });

  it('list_notes: фильтры query/tag/all/id и пустые ответы', () => {
    let d = empty();
    d = runTool(d, { tool: 'write_note', args: { text: 'Не хватает данных для фото', agent: 'Критик', tags: 'фото', pin: true } }).doc;
    const n1 = d.notes![0].id;
    d = runTool(d, { tool: 'write_note', args: { text: 'Поправить заголовок прайса', agent: 'Редактор', tags: 'текст' } }).doc;
    const n2 = d.notes!.find((n) => n.text.startsWith('Поправить'))!.id;
    d = runTool(d, { tool: 'write_note', args: { id: n1, done: true } }).doc;

    const open = runTool(d, { tool: 'list_notes', args: {} });
    expect(open.summary).toContain('открытых 1, закрытых 1');
    expect(open.summary).toContain('Поправить заголовок прайса');
    expect(open.summary).not.toContain('Не хватает данных');

    const all = runTool(d, { tool: 'list_notes', args: { all: true } });
    expect(all.summary).toContain(n1);
    expect(all.summary).toContain(n2);
    expect(all.summary).toContain('[done]');

    const byQuery = runTool(d, { tool: 'list_notes', args: { all: true, query: 'прайса' } });
    expect(byQuery.summary).toContain('Поправить заголовок прайса');
    expect(byQuery.summary).not.toContain('Не хватает данных');

    const byTag = runTool(d, { tool: 'list_notes', args: { all: true, tag: 'фото' } });
    expect(byTag.summary).toContain('Не хватает данных');
    expect(byTag.summary).not.toContain('Поправить заголовок прайса');

    const byId = runTool(d, { tool: 'list_notes', args: { id: n2 } });
    expect(byId.summary).toContain('Поправить заголовок прайса');
    expect(byId.summary).not.toContain('Не хватает данных');

    const none = runTool(d, { tool: 'list_notes', args: { query: 'абракадабра' } });
    expect(none.summary).toContain('по фильтру не нашлось');

    const emptyList = runTool(empty(), { tool: 'list_notes', args: {} });
    expect(emptyList.summary).toContain('Заметок пока нет');
  });

  it('контракт: project и заметки описаны, лимит соблюдён', () => {
    const c = toolContract();
    expect(c.length).toBeLessThan(9600);
    expect(c).toContain('- project ');
    expect(c).toContain('project open');
    expect(c).toContain('kind=projects');
    expect(c).toContain('- write_note ');
    expect(c).toContain('- list_notes ');
    expect(c).toContain('write_note (tags, pin)');
    const sc = toolSchemas();
    const proj = sc.find((s) => s.name === 'project');
    expect(proj?.input_schema.required).toEqual(['action']);
    expect(proj?.input_schema.properties.action).toBeTruthy();
    expect(proj?.input_schema.properties.id).toBeTruthy();
    const wn = sc.find((s) => s.name === 'write_note');
    expect(wn?.input_schema.properties.pin?.type).toBe('boolean');
    expect(wn?.input_schema.properties.tags).toBeTruthy();
    expect(wn?.input_schema.properties.id).toBeTruthy();
    const ln = sc.find((s) => s.name === 'list_notes');
    expect(ln?.input_schema.properties.all?.type).toBe('boolean');
    expect(ln?.input_schema.properties.query).toBeTruthy();
  });
});
