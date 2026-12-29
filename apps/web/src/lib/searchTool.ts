/**
 * Действие инструмента search для агента: единый поиск по словам во всех
 * источниках приложения — скиллы, плагины с пресетами, подходы, хранилище
 * знаний, библиотека, фото-стили и фильтры, плюс заметки на текущей доске.
 */
import {
  entriesFromApproaches,
  entriesFromMemory,
  entriesFromPhotoFilters,
  entriesFromPhotoStyles,
  entriesFromPipelines,
  entriesFromPlugins,
  entriesFromProjects,
  entriesFromSkills,
  formatSearchResult,
  notesToSearchEntries,
  searchEntries,
  type Document,
  type Plugin,
  type ProjectRef,
  type SearchEntry
} from '@panel/core';
import { LIBRARY } from './library';
import { knowledgeNow, loadKnowledge } from './knowledge';
import { allPluginsLoaded } from './plugins';
import { customSkills } from './skillTool';
import { customPipelines } from './pipelineTool';
import { collectProjectRefs } from './projectTool';

/** Записи библиотеки: стили, эффекты, шрифты, цвета, ассеты, анимации. */
function libraryEntries(): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const group of LIBRARY) {
    if (group.category === 'plugins') continue; // плагины уже пришли из entriesFromPlugins
    for (const item of group.items) {
      out.push({
        kind: 'library',
        id: group.category + '/' + item.id,
        title: item.name,
        hint: [item.hint, item.detail].filter(Boolean).join(' — '),
        tags: [group.title, group.category, ...(item.swatches ?? [])],
        text: [
          item.prompt ?? '',
          item.apply?.preset ?? '',
          item.apply?.gradient ? item.apply.gradient.join(' ') : ''
        ].join(' '),
        use: 'Библиотека → ' + group.title + ' → «' + item.name + '»'
      });
    }
  }
  return out;
}

function text(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

/**
 * Ищет по словам везде сразу и возвращает текст для агента: что нашлось,
 * его id и готовую подсказку, каким инструментом применить.
 */
export async function runSearchAction(input: Record<string, unknown>, doc?: Document): Promise<string> {
  const query = text(input.query ?? input.q ?? input.text).trim();
  const rawKind = text(input.kind).trim().toLowerCase();
  const kind = rawKind && rawKind !== 'all' ? rawKind : undefined;
  const limRaw = Number(input.limit ?? 20);
  const limit = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(60, Math.round(limRaw)) : 20;
  let plugins: Plugin[] = [];
  try {
    await loadKnowledge();
  } catch {
    /* работаем с тем, что уже в кэше */
  }
  try {
    plugins = await allPluginsLoaded();
  } catch {
    /* без плагинов тоже ищем: остальные источники в памяти */
  }
  const st = knowledgeNow();
  // Все проекты: локальные (с текстами и заметками) и облачные — чтобы агент
  // мог найти нужное в другом макете и открыть его.
  let projects: ProjectRef[] = [];
  if (doc) {
    try {
      projects = await collectProjectRefs(doc, { withCloudDocs: true });
    } catch {
      projects = [];
    }
  }
  const entries: SearchEntry[] = [
    ...entriesFromSkills(customSkills()),
    ...entriesFromPipelines(customPipelines()),
    ...entriesFromPlugins(plugins),
    ...entriesFromApproaches(st.approaches ?? []),
    ...entriesFromMemory(st.memory ?? []),
    ...notesToSearchEntries(doc?.notes),
    ...entriesFromProjects(projects),
    ...entriesFromPhotoStyles(),
    ...entriesFromPhotoFilters(),
    ...libraryEntries()
  ];
  const res = searchEntries(query, entries, { kind, limit });
  return formatSearchResult(res, { kind });
}
