/**
 * Действия инструмента project для агента: список всех проектов (локальных и
 * облачных), подробности и открытие проекта. Пока агент ищет по всем проектам
 * и переключается на найденный — текущий проект сохраняется, как в окне проектов.
 */
import {
  designScore,
  entriesFromProjects,
  findProjectRef,
  impactLabel,
  projectBrief,
  projectDetail,
  projectStats,
  searchEntries,
  type Document,
  type ProjectRef
} from '@panel/core';
import { useEditor } from '../state';
import { useCloud } from './cloud';
import { api } from './api';
import {
  loadLocalProjectDoc,
  localActiveId,
  localProjects,
  preserveCurrentWork,
  setLocalActiveId,
  updateLocalProject
} from './persist';
import { syncChatScope } from './chat';

const DRAFT_ID = 'draft';
const CLOUD_DOC_LIMIT = 12;

function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

async function loadCloudDoc(id: string): Promise<Document | null> {
  try {
    const r = await api.loadProject(id);
    const p = r.project as { doc?: Document } | undefined;
    return (p?.doc as Document) ?? null;
  } catch {
    return null;
  }
}

/** Все проекты для списка и поиска: локальные (с содержимым) + облачные. */
export async function collectProjectRefs(doc: Document, opts: { withCloudDocs?: boolean } = {}): Promise<ProjectRef[]> {
  const refs: ProjectRef[] = [];
  const aid = localActiveId();
  const cloud = useCloud.getState();
  const cloudOpenId = cloud.projectId;
  const withCloud = opts.withCloudDocs === true;
  for (const p of localProjects()) {
    const isCurrent = p.id === aid;
    let d: Document | null = isCurrent ? doc : null;
    if (!isCurrent) {
      try {
        d = await loadLocalProjectDoc(p.id);
      } catch {
        d = null;
      }
    }
    refs.push({
      id: p.id,
      title: p.title,
      kind: 'local',
      updatedAt: p.updated_at,
      pinned: p.pinned,
      current: isCurrent,
      category: p.category,
      tags: p.tags,
      score: p.score,
      impact: p.impact,
      doc: d
    });
  }
  if (!aid && !cloudOpenId && (doc?.nodes?.length ?? 0) > 0) {
    refs.push({ id: DRAFT_ID, title: 'Текущий макет (черновик)', kind: 'draft', current: true, doc });
  }
  if (cloud.serverEnabled && cloud.token) {
    let metas = cloud.projects;
    if (!metas || !metas.length) {
      try {
        const r = await api.listProjects();
        metas = r.projects ?? [];
      } catch {
        metas = [];
      }
    }
    const list = [...(metas ?? [])].sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
    let loaded = 0;
    for (const m of list) {
      const isCurrent = m.id === cloudOpenId;
      let d: Document | null = isCurrent ? doc : null;
      if (!d && withCloud && loaded < CLOUD_DOC_LIMIT) {
        d = await loadCloudDoc(m.id);
        if (d) loaded += 1;
      }
      refs.push({
        id: m.id,
        title: m.title,
        kind: 'cloud',
        updatedAt: m.updated_at,
        current: isCurrent,
        category: (m as { category?: string }).category,
        tags: (m as { tags?: string[] }).tags,
        score: (m as { score?: number }).score,
        doc: d
      });
    }
  }
  return refs;
}

function orderRefs(refs: ProjectRef[]): ProjectRef[] {
  return [...refs].sort(
    (a, b) =>
      Number(!!b.current) - Number(!!a.current) ||
      Number(!!b.pinned) - Number(!!a.pinned) ||
      (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  );
}

function hintLine(): string {
  return 'Найти по содержимому (тексты, имена, заметки) — search (query, kind=projects); подробнее — project get id=<id>; открыть — project open id=<id> (текущий сохранится).';
}

function availableLine(refs: ProjectRef[]): string {
  return refs.length
    ? refs.map((r) => r.id + ' «' + r.title + '»').join(', ')
    : 'пока нет';
}

async function listAction(input: Record<string, unknown>, doc: Document): Promise<{ doc: Document; summary: string }> {
  const refs = await collectProjectRefs(doc, { withCloudDocs: true });
  const q = text(input.query ?? input.q).trim();
  const limRaw = Number(input.limit ?? 30);
  const limit = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(50, Math.round(limRaw)) : 30;
  let list = orderRefs(refs);
  if (q) {
    const res = searchEntries(q, entriesFromProjects(refs), { kind: 'project', limit: 60 });
    const byId = new Map(refs.map((r) => [r.id, r]));
    list = res.hits.map((h) => byId.get(String(h.id))).filter((x): x is ProjectRef => !!x);
  }
  const locals = refs.filter((r) => r.kind === 'local').length;
  const clouds = refs.filter((r) => r.kind === 'cloud').length;
  const draft = refs.filter((r) => r.kind === 'draft').length;
  const cur = refs.find((r) => r.current);
  const head =
    'Проекты (показано ' +
    Math.min(list.length, limit) +
    ' из ' +
    list.length +
    '): локальных ' +
    locals +
    ', облачных ' +
    clouds +
    (draft ? ', черновик' : '') +
    (cur ? '; открыт — «' + cur.title + '» (' + cur.id + ')' : '') +
    '.';
  if (!list.length) {
    return {
      doc,
      summary:
        (q ? 'Проекты по словам «' + q + '» не нашлись. ' : 'Проектов пока нет. ') +
        head +
        (q ? ' Попробуй другие слова или убери query.' : ' Создай проект в окне «Проекты» — он сразу появится здесь.') +
        ' ' +
        hintLine()
    };
  }
  const lines = list.slice(0, limit).map(projectBrief);
  return { doc, summary: head + '\n' + lines.join('\n') + '\n' + hintLine() };
}

async function getAction(input: Record<string, unknown>, doc: Document): Promise<{ doc: Document; summary: string }> {
  const key = text(input.id ?? input.name ?? input.project ?? input.query).trim();
  if (!key) return { doc, summary: 'Укажи проект: project get id=<id> (список — project list).' };
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  let p = findProjectRef(refs, key);
  if (!p) {
    return {
      doc,
      summary: 'Проект «' + key + '» не найден. Доступные: ' + availableLine(refs) + '. Список — project list; поиск по содержимому — search (query, kind=projects).'
    };
  }
  if (!p.doc && p.kind === 'cloud') {
    const d = await loadCloudDoc(p.id);
    if (d) p = { ...p, doc: d };
  }
  return { doc, summary: projectDetail(p) };
}

async function currentAction(doc: Document): Promise<{ doc: Document; summary: string }> {
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  const cur = refs.find((r) => r.current);
  if (!cur) {
    return {
      doc,
      summary: 'Сейчас открыт пустой черновик без проекта. Все проекты — project list; открыть — project open id=<id>.'
    };
  }
  return { doc, summary: projectDetail(cur) };
}

async function openAction(input: Record<string, unknown>, doc: Document): Promise<{ doc: Document; summary: string }> {
  const key = text(input.id ?? input.name ?? input.project).trim();
  if (!key) return { doc, summary: 'Укажи id проекта: project open id=<id> (список — project list).' };
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  const target = findProjectRef(refs, key);
  if (!target) {
    return {
      doc,
      summary: 'Проект «' + key + '» не найден. Доступные: ' + availableLine(refs) + '. Список — project list; поиск по содержимому — search (query, kind=projects).'
    };
  }
  if (target.current) {
    return {
      doc,
      summary: 'Проект «' + target.title + '» (' + target.id + ') уже открыт — работай с его доской: read_canvas → правки.'
    };
  }
  const titleBlock = '«' + target.title + '» (' + target.id + ')';
  // Текущую работу не теряем: активный проект дописываем, черновик — отдельным проектом.
  await preserveCurrentWork(doc);
  if (target.kind === 'cloud') {
    const loaded = await useCloud.getState().open(target.id);
    if (!loaded) {
      return {
        doc,
        summary: 'Облачный проект ' + titleBlock + ' открыть не удалось: сервер не ответил. Текущая доска осталась как была.'
      };
    }
    setLocalActiveId(null);
    useEditor.getState().loadDoc(loaded, 'открыт проектом');
    syncChatScope(true);
  } else {
    const d = await loadLocalProjectDoc(target.id);
    if (!d) {
      return {
        doc,
        summary: 'Локальный проект ' + titleBlock + ' прочитать не удалось — возможно, он удалён. Список — project list.'
      };
    }
    setLocalActiveId(target.id);
    useCloud.setState({ projectId: null, rev: 0 });
    useEditor.getState().loadDoc(d, 'открыт проектом');
    syncChatScope(true);
  }
  const live = useEditor.getState().doc;
  const st = projectStats(live);
  return {
    doc: live,
    summary:
      'Проект открыт: ' +
      titleBlock +
      '. Объектов ' +
      st.nodes +
      ', листов ' +
      st.sheets +
      ', заметок ' +
      st.notes +
      ' (открытых ' +
      st.openNotes +
      '). Текущий проект перед этим сохранён. Дальше работай с его доской: read_canvas → правки; заметки — list_notes.'
  };
}

/**
 * Оценка и категория: агент размечает проект, движок считает оценку по нашим критериям.
 */
async function rateAction(input: Record<string, unknown>, doc: Document): Promise<{ doc: Document; summary: string }> {
  const key = text(input.id ?? input.name ?? input.project).trim();
  if (!key) return { doc, summary: 'Укажи проект: project rate id=<id> (category, tags).' };
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  const found = findProjectRef(refs, key);
  if (!found) {
    return { doc, summary: 'Проект «' + key + '» не найден. Доступные: ' + availableLine(refs) + '.' };
  }
  let target = found;
  let d = found.doc;
  if (!d) {
    d = target.kind === 'cloud' ? await loadCloudDoc(target.id) : await loadLocalProjectDoc(target.id);
    if (d) target = { ...target, doc: d };
  }
  if (!d) return { doc, summary: 'Не удалось прочитать проект «' + target.title + '».' };
  const score = designScore(d).score;
  const category = text(input.category).trim().slice(0, 60);
  const tags = text(input.tags).split(/[,;]/).map((t) => t.trim()).filter(Boolean).slice(0, 8);
  try {
    if (target.kind === 'cloud') {
      await api.projectMeta(target.id, { category, tags, score });
    } else if (target.kind === 'local') {
      updateLocalProject(target.id, { category, tags, score });
    }
  } catch (err) {
    return { doc, summary: 'Не удалось сохранить метаданные: ' + ((err as Error)?.message ?? 'ошибка') };
  }
  const issues = designScore(d).issues;
  return {
    doc,
    summary:
      'Проект «' +
      target.title +
      '»: оценка ' +
      score +
      '/10' +
      (category ? '; категория: ' + category : '') +
      (tags.length ? '; теги: ' + tags.join(', ') : '') +
      (issues.length ? '; замечания: ' + issues.join('; ') : '; замечаний нет')
  };
}

/**
 * Вклад проекта в развитие редактора: сколько через него появилось в базе знаний.
 */
async function impactAction(input: Record<string, unknown>, doc: Document): Promise<{ doc: Document; summary: string }> {
  const key = text(input.id ?? input.name ?? input.project).trim();
  if (!key) return { doc, summary: 'Укажи проект: project impact id=<id>.' };
  const refs = await collectProjectRefs(doc, { withCloudDocs: false });
  const found = findProjectRef(refs, key);
  if (!found) return { doc, summary: 'Проект «' + key + '» не найден. Доступные: ' + availableLine(refs) + '.' };
  if (found.kind === 'cloud') {
    try {
      const r = await api.projectImpact(found.id);
      const imp = r.impact;
      return {
        doc,
        summary:
          'Вклад проекта «' +
          found.title +
          '»: уровень ' +
          imp.level +
          '/5 (' +
          impactLabel(imp.level) +
          ') — тредов: ' +
          imp.threads +
          ', заметок: ' +
          imp.memory +
          ', подходов: ' +
          imp.approaches +
          ', инструментов: ' +
          imp.tools +
          '.'
      };
    } catch (err) {
      return { doc, summary: 'Вклад не посчитан: ' + ((err as Error)?.message ?? 'ошибка') };
    }
  }
  let threads = 0;
  try {
    const feed = await api.forumFeed({ q: found.id, limit: 50 });
    threads = feed.threads?.length ?? 0;
  } catch {
    /* форум недоступен */
  }
  let notes = 0;
  try {
    const d = found.doc ?? (await loadLocalProjectDoc(found.id));
    notes = d?.notes?.length ?? 0;
  } catch {
    /* нет документа */
  }
  const level = Math.max(0, Math.min(5, threads + (notes ? 1 : 0)));
  return {
    doc,
    summary:
      'Вклад проекта «' +
      found.title +
      '»: уровень ' +
      level +
      '/5 (' +
      impactLabel(level) +
      ') — тредов с его тегом: ' +
      threads +
      ', заметок: ' +
      notes +
      '.'
  };
}

export interface ProjectActionOut {
  doc: Document;
  summary: string;
}

/** Обрабатывает действие инструмента project: list | get | open | current. */
export async function runProjectAction(
  action: string,
  input: Record<string, unknown>,
  doc: Document
): Promise<ProjectActionOut> {
  const act = text(action).trim().toLowerCase() || 'list';
  try {
    if (act === 'list') return await listAction(input, doc);
    if (act === 'get') return await getAction(input, doc);
    if (act === 'current') return await currentAction(doc);
    if (act === 'open') return await openAction(input, doc);
    if (act === 'rate') return await rateAction(input, doc);
    if (act === 'impact') return await impactAction(input, doc);
    return { doc, summary: 'Неизвестное действие проекта: ' + act + '. Действия: list, get, open, current, rate, impact.' };
  } catch (err) {
    return { doc, summary: 'Проекты не ответили: ' + ((err as Error)?.message ?? 'ошибка') };
  }
}
