import { describe, expect, it } from 'vitest';
import {
  allProjectNodes,
  entriesFromProjects,
  findProjectRef,
  formatSearchResult,
  projectBrief,
  projectDetail,
  projectDigest,
  projectEntry,
  projectKindLabel,
  projectMatchesQuery,
  projectStats,
  projectTime,
  runTool,
  searchEntries,
  searchKindFilter,
  type Document,
  type Note,
  type ProjectRef
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

/** Проект: фрейм «Экран лендинга» с двумя текстами, прямоугольник и две заметки. */
function sampleDoc(): Document {
  const f = runTool(empty(), { tool: 'add_frame', args: { name: 'Экран лендинга', x: 0, y: 0, w: 1440, h: 900 } });
  const fid = f.doc.nodes[0].id;
  const t1 = runTool(f.doc, { tool: 'add_text', args: { text: 'Прайс студии', x: 100, y: 100, w: 400, parentId: fid, name: 'Заголовок прайса' } });
  const t2 = runTool(t1.doc, { tool: 'add_text', args: { text: 'Записаться', x: 100, y: 200, w: 300, parentId: fid } });
  const rc = runTool(t2.doc, { tool: 'add_rect', args: { x: 120, y: 320, w: 200, h: 60, parentId: fid } });
  const notes: Note[] = [
    { id: 'note_1', agent: 'Критик', text: 'Не хватает данных для фото', at: 10, tags: ['фото'], pinned: true },
    { id: 'note_2', agent: 'Редактор', text: 'Закрытый вопрос', at: 20, done: true }
  ];
  return { ...rc.doc, notes };
}

const TS = new Date(2026, 11, 25, 14, 5).getTime();

function sampleRef(doc: Document | null = sampleDoc()): ProjectRef {
  return { id: 'lp_1', title: 'Лендинг студии', kind: 'local', updatedAt: TS, pinned: true, current: true, doc };
}

describe('проекты для агента: сводка и текст', () => {
  it('projectStats считает узлы, фреймы, тексты, заметки и листы', () => {
    const st = projectStats(sampleDoc());
    expect(st).toMatchObject({ nodes: 4, frames: 1, groups: 0, texts: 2, notes: 2, openNotes: 1, sheets: 1, codeSheets: 0, codeLines: 0 });
    expect(st.score).toBeGreaterThanOrEqual(0);
    expect(st.score).toBeLessThanOrEqual(10);
    expect(projectStats(null)).toMatchObject({ nodes: 0, frames: 0, groups: 0, texts: 0, notes: 0, openNotes: 0, sheets: 0, codeSheets: 0, codeLines: 0 });
    expect(projectStats(undefined).nodes).toBe(0);
    expect(allProjectNodes(null)).toEqual([]);
    expect(allProjectNodes(sampleDoc()).length).toBe(4);
  });

  it('projectDigest собирает имена, тексты, заметки и теги, пропускает служебные имена', () => {
    const dg = projectDigest(sampleDoc());
    expect(dg).toContain('Экран лендинга');
    expect(dg).toContain('Заголовок прайса');
    expect(dg).toContain('Прайс студии');
    expect(dg).toContain('Записаться');
    expect(dg).toContain('Не хватает данных для фото');
    expect(dg).toContain('фото');
    expect(dg).not.toContain('Прямоугольник');
    expect(dg).not.toContain('Лист 1');
    expect(projectDigest(null)).toBe('');
    expect(projectDigest(empty())).toBe('');
    const lim = projectDigest(sampleDoc(), 2);
    expect(lim.split(' · ').length).toBeLessThanOrEqual(2);
    // дубли не попадают дважды
    const twice = runTool(empty(), { tool: 'add_text', args: { text: 'Один и тот же', x: 0, y: 0, w: 200 } });
    const t3 = runTool(twice.doc, { tool: 'add_text', args: { text: 'Один и тот же', x: 0, y: 60, w: 200 } });
    expect(projectDigest(t3.doc).split('Один и тот же').length).toBe(2);
  });

  it('projectTime: дата «25.12 14:05», пусто для мусора', () => {
    expect(projectTime(TS)).toBe('25.12 14:05');
    expect(projectTime(undefined)).toBe('');
    expect(projectTime(0)).toBe('');
    expect(projectTime(NaN)).toBe('');
    expect(projectTime(Infinity)).toBe('');
    expect(projectKindLabel('local')).toBe('локальный');
    expect(projectKindLabel('cloud')).toBe('облачный');
    expect(projectKindLabel('draft')).toBe('черновик');
  });

  it('projectBrief: вид, метки, id, название, счётчики и дата; без документа — «не загружено»', () => {
    const line = projectBrief(sampleRef());
    expect(line).toContain('[локальный, текущий, закреплён]');
    expect(line).toContain('lp_1 — «Лендинг студии»');
    expect(line).toContain('объектов 4');
    expect(line).toContain('фреймов 1');
    expect(line).toContain('заметок 2 (открытых 1)');
    expect(line).toContain('25.12 14:05');
    const noDoc = projectBrief({ id: 'cl_1', title: 'Облачный', kind: 'cloud', updatedAt: TS, doc: null });
    expect(noDoc).toContain('[облачный]');
    expect(noDoc).toContain('содержимое не загружено');
    expect(noDoc).not.toContain('текущий');
  });

  it('projectDetail: листы, фреймы, тексты, заметки и подсказки', () => {
    const txt = projectDetail(sampleRef());
    expect(txt).toContain('Проект «Лендинг студии» (lp_1) — локальный, открыт сейчас, закреплён, изменён 25.12 14:05.');
    expect(txt).toContain('объектов: 4 (фреймов 1, текстов 2)');
    expect(txt).toContain('заметок: 2 (открытых 1)');
    expect(txt).toContain('Фреймы: «Экран лендинга» 1440×900');
    expect(txt).toContain('Тексты: Прайс студии | Записаться');
    expect(txt).toContain('Заметки (2):');
    expect(txt).toContain('• note_1 — Критик [pin]: Не хватает данных для фото (теги: фото)');
    expect(txt).toContain('• note_2 — Редактор [done]: Закрытый вопрос');
    expect(txt).toContain('project open id=lp_1');
    expect(txt).toContain('kind=projects');
    const noDoc = projectDetail({ id: 'cl_1', title: 'Облачный', kind: 'cloud', doc: null });
    expect(noDoc).toContain('Содержимое не загружено');
    expect(noDoc).toContain('project open id=cl_1');
    const lim = projectDetail(sampleRef(), 1);
    expect(lim).toContain('note_1');
    expect(lim).toContain('… ещё 1');
  });

  it('projectEntry и entriesFromProjects: вид project, подсказка, теги, use на project open', () => {
    const e = projectEntry(sampleRef());
    expect(e.kind).toBe('project');
    expect(e.id).toBe('lp_1');
    expect(e.title).toBe('Лендинг студии');
    expect(e.hint).toContain('локальный · текущий');
    expect(e.hint).toContain('объектов 4');
    expect(e.hint).toContain('заметок 2 (открытых 1)');
    expect(e.tags).toContain('проект');
    expect(e.tags).toContain('заметки');
    expect(e.tags).toContain('закреплён');
    expect(e.use).toBe('project open id=lp_1');
    expect(e.text).toContain('Прайс студии');
    const list = entriesFromProjects([sampleRef(), { id: '', title: 'x', kind: 'local' } as ProjectRef]);
    expect(list.length).toBe(1);
    expect(entriesFromProjects(undefined)).toEqual([]);
  });

  it('findProjectRef: по id, с префиксом lp:, по точному названию и части; пусто — null', () => {
    const refs = [sampleRef(), { id: 'cl_9', title: 'Пост для соцсетей', kind: 'cloud', doc: null } as ProjectRef];
    expect(findProjectRef(refs, 'lp_1')?.id).toBe('lp_1');
    expect(findProjectRef(refs, 'lp:lp_1')?.id).toBe('lp_1');
    expect(findProjectRef(refs, 'cl:cl_9')?.id).toBe('cl_9');
    expect(findProjectRef(refs, 'Лендинг студии')?.id).toBe('lp_1');
    expect(findProjectRef(refs, 'студи')?.id).toBe('lp_1');
    expect(findProjectRef(refs, 'соцсет')?.id).toBe('cl_9');
    expect(findProjectRef(refs, '')).toBeNull();
    expect(findProjectRef(refs, 'нет такого')).toBeNull();
    expect(findProjectRef(undefined, 'lp_1')).toBeNull();
  });

  it('projectMatchesQuery: по названию и содержимому, пустой запрос — да', () => {
    const ref = sampleRef();
    expect(projectMatchesQuery(ref, '')).toBe(true);
    expect(projectMatchesQuery(ref, 'лендинг')).toBe(true);
    expect(projectMatchesQuery(ref, 'прайс')).toBe(true);
    expect(projectMatchesQuery(ref, 'записаться')).toBe(true);
    expect(projectMatchesQuery(ref, 'данных')).toBe(true);
    expect(projectMatchesQuery(ref, 'прайс студии')).toBe(true);
    expect(projectMatchesQuery(ref, 'абракадабра')).toBe(false);
    expect(projectMatchesQuery(ref, 'прайс абракадабра')).toBe(false);
  });
});

describe('проекты в поиске и инструменте project', () => {
  it('searchEntries находит проект по тексту и заметке, фильтр kind=projects', () => {
    const refs = [sampleRef()];
    const entries = entriesFromProjects(refs);
    const res = searchEntries('прайс студии', entries);
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits[0].kind).toBe('project');
    expect(res.hits[0].id).toBe('lp_1');
    const byNote = searchEntries('не хватает данных', entries);
    expect(byNote.hits.some((h) => h.kind === 'project' && h.id === 'lp_1')).toBe(true);
    expect(searchKindFilter('projects')).toEqual(['project']);
    expect(searchKindFilter('проекты')).toEqual(['project']);
    const other = { kind: 'skill' as const, id: 'sk1', title: 'Прайс', hint: 'прайс', text: 'прайс' };
    const only = searchEntries('прайс', [...entries, other], { kind: 'projects' });
    expect(only.hits.length).toBeGreaterThan(0);
    expect(only.hits.every((h) => h.kind === 'project')).toBe(true);
    const fmt = formatSearchResult(searchEntries('записаться', entries));
    expect(fmt).toContain('→ project open id=lp_1');
    expect(fmt).toContain('проект — project open (id)');
    expect(fmt).toContain('Найдено по «записаться»');
  });

  it('runTool project возвращает projectAction, неизвестное действие подсказывает', () => {
    const r = runTool(empty(), { tool: 'project', args: { action: 'open', id: 'lp_1' } });
    expect(r.projectAction).toBe('open');
    expect(r.summary).toContain('Проекты');
    const list = runTool(empty(), { tool: 'project', args: {} });
    expect(list.projectAction).toBe('list');
    const bad = runTool(empty(), { tool: 'project', args: { action: 'nope' } });
    expect(bad.projectAction).toBe('nope');
    expect(bad.summary).toContain('Действие проекта: list, get, open, current');
    expect(bad.summary).toContain('nope');
  });
});
