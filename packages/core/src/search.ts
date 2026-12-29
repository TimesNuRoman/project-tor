/**
 * Единый поиск по словам для агента.
 *
 * Ищет по скиллам, плагинам и их пресетам, подходам, хранилищу знаний,
 * библиотеке и фото-стилям/фильтрам. Ядро не знает, откуда пришли записи:
 * общие — собирают хелперы ниже, библиотеку и заметки добавляет приложение.
 * Сравнение русских словоформ — по общему началу слов (удалить ↔ удаление).
 */
import type { Approach } from './knowledge';
import type { MemoryEntry } from './memory';
import type { Plugin } from './plugins';
import { SKILLS, isEditableSkill, type Skill } from './skills';
import { PIPELINES, isEditablePipeline, type Pipeline } from './pipelines';
import { STYLE_PRESETS } from './photoFx';
import { FILTER_PRESETS } from './photoFilters';

export type SearchKind = 'skill' | 'plugin' | 'preset' | 'approach' | 'memory' | 'library' | 'photo' | 'pipeline' | 'project';

export interface SearchEntry {
  kind: SearchKind;
  id: string;
  title: string;
  /** Короткая суть: что это и когда применять. */
  hint?: string;
  /** Ключевые слова: теги, категории, значения. */
  tags?: string[];
  /** Доп. текст для поиска (описание, шаги). */
  text?: string;
  /** Готовая подсказка, как это применить инструментом. */
  use?: string;
}

export interface SearchHit extends SearchEntry {
  score: number;
  matched: string[];
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
  /** Сколько записей совпало (до limit). */
  total: number;
  /** true — все слова не нашлись сразу, показано частичное совпадение. */
  partial: boolean;
  /** Сколько записей каждого вида участвовало в поиске. */
  counts: Record<string, number>;
}

export interface SearchOptions {
  /** Раздел: skills | plugins | presets | approaches | memory | library | photo или all. */
  kind?: string;
  limit?: number;
}

const KIND_ALIASES: Record<string, SearchKind[]> = {
  skill: ['skill'],
  skills: ['skill'],
  plugin: ['plugin', 'preset'],
  plugins: ['plugin', 'preset'],
  preset: ['preset'],
  presets: ['preset'],
  approach: ['approach'],
  approaches: ['approach'],
  knowledge: ['approach', 'memory'],
  memory: ['memory'],
  memories: ['memory'],
  library: ['library'],
  lib: ['library'],
  photo: ['photo'],
  photos: ['photo'],
  styles: ['photo'],
  pipeline: ['pipeline'],
  pipelines: ['pipeline'],
  project: ['project'],
  projects: ['project'],
  проект: ['project'],
  проекты: ['project']
};

export const KIND_LABEL: Record<SearchKind, string> = {
  skill: 'скилл',
  plugin: 'плагин',
  preset: 'пресет',
  approach: 'подход',
  memory: 'знание',
  library: 'библиотека',
  photo: 'фото-стиль',
  pipeline: 'пайплайн',
  project: 'проект'
};

/** Какие виды записей остаются при фильтре kind; null — фильтра нет. */
export function searchKindFilter(kind?: string): SearchKind[] | null {
  const k = (kind ?? '').trim().toLowerCase();
  if (!k || k === 'all' || k === 'все' || k === 'всё') return null;
  return KIND_ALIASES[k] ?? null;
}

/** Слово в нижнем регистре, ё → е. */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/ё/g, 'е');
}

/** Разбивает текст/запрос на слова (латиница, кириллица, цифры, подчёркивание). */
export function queryWords(text: string): string[] {
  const out: string[] = [];
  for (const part of normalizeWord(text).split(/[^a-zа-я0-9_]+/)) {
    if (part) out.push(part);
  }
  return out;
}

/** Фраза без знаков — для бонуса за точное вхождение. */
function phraseOf(text: string): string {
  return queryWords(text).join(' ');
}

/**
 * Сравнивает слово запроса со словом текста: 2 — то же слово, 1 — та же основа
 * (общее начало), 0 — не похоже. Порог: для коротких слов — всё слово целиком,
 * для длинных — не меньше 45% общего начала (удалить ↔ удаление: «удал»).
 */
export function wordMatch(queryWord: string, textWord: string): 0 | 1 | 2 {
  const a = normalizeWord(queryWord);
  const b = normalizeWord(textWord);
  if (!a || !b) return 0;
  if (a === b) return 2;
  const min = Math.min(a.length, b.length);
  if (min < 3) return 0;
  let i = 0;
  while (i < min && a[i] === b[i]) i++;
  const need = Math.max(3, Math.ceil(min * 0.45));
  if (i >= min && min >= 3) return 1;
  return i >= need ? 1 : 0;
}

const FIELD_WEIGHT: { field: 'title' | 'id' | 'tags' | 'hint' | 'text' | 'use'; weight: number }[] = [
  { field: 'title', weight: 6 },
  { field: 'id', weight: 5 },
  { field: 'tags', weight: 4 },
  { field: 'hint', weight: 3 },
  { field: 'text', weight: 2 },
  { field: 'use', weight: 1 }
];

interface Prepared {
  entry: SearchEntry;
  fields: { weight: number; words: string[] }[];
  hay: string;
}

function prepare(entry: SearchEntry): Prepared {
  const fields: { weight: number; words: string[] }[] = [];
  for (const f of FIELD_WEIGHT) {
    const value =
      f.field === 'tags'
        ? (entry.tags ?? []).join(' ')
        : f.field === 'id'
          ? entry.id.replace(/[\/_]+/g, ' ')
          : (entry[f.field] ?? '');
    if (value) fields.push({ weight: f.weight, words: queryWords(value) });
  }
  return {
    entry,
    fields,
    hay: phraseOf([entry.title, entry.id.replace(/[\/_]+/g, ' '), ...(entry.tags ?? []), entry.hint ?? ''].join(' '))
  };
}

function scoreEntry(words: string[], phrase: string, prep: Prepared): { score: number; matched: string[] } {
  let total = 0;
  const matched: string[] = [];
  for (const qw of words) {
    let best = 0;
    for (const field of prep.fields) {
      for (const tw of field.words) {
        const m = wordMatch(qw, tw);
        if (!m) continue;
        const s = field.weight * (m === 2 ? 1.5 : 1) * (qw.length >= 5 ? 1.15 : 1);
        if (s > best) best = s;
      }
    }
    if (best > 0) {
      total += best;
      matched.push(qw);
    }
  }
  if (matched.length === words.length && phrase.length >= 3 && prep.hay.includes(phrase)) {
    total += 8;
  }
  return { score: total, matched };
}

/** Ищет записи по словам запроса: сначала все слова, потом частичное совпадение. */
export function searchEntries(query: string, entries: SearchEntry[], opts: SearchOptions = {}): SearchResult {
  const counts: Record<string, number> = {};
  for (const e of entries) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  const words = queryWords(query ?? '');
  const lim = Number(opts.limit);
  const limit = Math.max(1, Math.min(60, Number.isFinite(lim) && lim > 0 ? Math.round(lim) : 20));
  if (!words.length) return { query: query ?? '', hits: [], total: 0, partial: false, counts };
  const allowed = searchKindFilter(opts.kind);
  const pool = allowed ? entries.filter((e) => allowed.includes(e.kind)) : entries;
  const phrase = phraseOf(query ?? '');
  const scored = pool.map((entry) => {
    const prep = prepare(entry);
    const { score, matched } = scoreEntry(words, phrase, prep);
    return { entry, score, matched };
  });
  let picked = scored.filter((s) => s.matched.length === words.length && s.score > 0);
  let partial = false;
  if (!picked.length && words.length > 1) {
    partial = true;
    const need = Math.max(1, Math.ceil(words.length / 2));
    picked = scored.filter((s) => s.matched.length >= need && s.score > 0);
  }
  picked.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.title.localeCompare(b.entry.title, 'ru') ||
      a.entry.id.localeCompare(b.entry.id)
  );
  const total = picked.length;
  const hits: SearchHit[] = picked.slice(0, limit).map((p) => ({
    ...p.entry,
    score: Math.round(p.score * 100) / 100,
    matched: p.matched.slice()
  }));
  return { query: query ?? '', hits, total, partial, counts };
}

/**
 * Текст для агента: что нашлось, чем применить и куда смотреть дальше.
 * Если запрос пустой или ничего не нашлось — подсказка и состав базы.
 */
export function formatSearchResult(res: SearchResult, opts: { kind?: string } = {}): string {
  const breakdown = Object.entries(res.counts)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => (KIND_LABEL[k as SearchKind] ?? k) + ' ' + n)
    .join(', ');
  const all = Object.values(res.counts).reduce((s, n) => s + n, 0);
  const base = 'В поиске: ' + (breakdown || 'пусто') + ' (всего ' + all + ').';
  const q = queryWords(res.query);
  if (!q.length) {
    return 'Напиши слова для поиска по библиотекам, знаниям, скиллам, плагинам и проектам (query). Например: «удалить фон», «неоновая подпись», «сетка 12 колонок». ' + base;
  }
  const filter = (opts.kind ?? '').trim();
  const unknownKind = filter && filter.toLowerCase() !== 'all' && !searchKindFilter(filter);
  const note = unknownKind
    ? '\nФильтр kind=' + filter + ' не распознан — искал по всем разделам (есть: skills, plugins, presets, approaches, memory, library, photo, pipelines, projects).'
    : '';
  if (!res.hits.length) {
    return (
      'По «' + res.query + '» ничего не нашлось' +
      (filter && !unknownKind ? ' в разделе ' + filter : '') +
      '. Попробуй другие или более общие слова. ' +
      base +
      note
    );
  }
  const lines: string[] = [];
  lines.push(
    'Найдено по «' + res.query + '»' +
      (res.partial ? ' (не все слова совпали — частичное совпадение)' : '') +
      ': ' + res.hits.length + ' из ' + res.total + '.'
  );
  for (const h of res.hits) {
    let line = '• [' + KIND_LABEL[h.kind] + '] ' + h.id + ' «' + h.title + '»';
    if (h.hint) {
      const hint = h.hint.replace(/\s+/g, ' ').trim();
      if (hint) line += ' — ' + hint.slice(0, 170);
    }
    if (h.use) line += ' → ' + h.use;
    lines.push(line);
  }
  if (res.total > res.hits.length) lines.push('… ещё ' + (res.total - res.hits.length) + ' — уточни слова или увеличь limit.');
  lines.push('Как применить: плагин — plugin use (id, preset); скилл — use_skill (skill); пайплайн — pipeline run (id, params); проект — project open (id); подход — knowledge get (id); стиль фото — photo action=style styleId=…; фильтр — photo action=filter preset=….');
  if (unknownKind) lines.push(note.trim());
  return lines.join('\n');
}

/** Записи поиска из готовых рецептов макета: встроенные и свои скиллы. */
export function entriesFromSkills(extra: Skill[] = []): SearchEntry[] {
  const builtin = new Set(SKILLS.map((s) => s.id));
  const all = [...SKILLS, ...(extra ?? []).filter((s) => s && s.id && !builtin.has(s.id))];
  return all.map((sk) => ({
    kind: 'skill' as const,
    id: sk.id,
    title: sk.title,
    hint: sk.when + ' · ' + sk.canvas.w + '×' + sk.canvas.h,
    tags: ['скилл', 'рецепт', 'шаблон', 'макет', 'skill', ...(isEditableSkill(sk) ? ['свой'] : []), ...(sk.tags ?? [])],
    text: [sk.finish, ...(sk.tags ?? [])].join(' '),
    use: 'use_skill skill=' + sk.id
  }));
}

/** Записи поиска из плагинов: сам плагин и каждый его пресет. */
export function entriesFromPlugins(plugins: Plugin[]): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const p of plugins) {
    const fields = (p.params ?? []).map((x) => x.label).join(' ');
    out.push({
      kind: 'plugin',
      id: p.id,
      title: p.name,
      hint: p.description,
      tags: [p.author === 'builtin' ? 'встроенный' : 'свой', ...(p.tags ?? [])],
      text: [p.when, fields, p.finish].join(' '),
      use: 'plugin use id=' + p.id + (p.presets?.length ? ' preset=<id>' : '')
    });
    for (const pr of p.presets ?? []) {
      const values = Object.entries(pr.values ?? {})
        .map(([k, v]) => k + ' ' + String(v))
        .join(' ');
      out.push({
        kind: 'preset',
        id: p.id + '/' + pr.id,
        title: pr.label || pr.id,
        hint: [pr.hint, p.name].filter(Boolean).join(' · '),
        tags: [p.id, p.name, ...(p.tags ?? []), pr.id],
        text: values,
        use: 'plugin use id=' + p.id + ' preset=' + pr.id
      });
    }
  }
  return out;
}

/** Записи поиска из иерархии подходов. */
export function entriesFromApproaches(approaches: Approach[]): SearchEntry[] {
  return approaches.map((a) => ({
    kind: 'approach' as const,
    id: a.id,
    title: a.title,
    hint: a.hint,
    tags: [a.category, a.group, ...(a.tags ?? [])],
    text: [
      a.summary,
      ...(a.steps ?? []).map((s) => s.text + (s.tool ? ' ' + s.tool : '')),
      (a.tools ?? []).join(' '),
      (a.formats ?? []).join(' '),
      ...(a.variants ?? []).map((v) => v.title + ' ' + v.note)
    ].join(' '),
    use: 'knowledge get id=' + a.id
  }));
}

/** Записи поиска из пайплайнов: встроенные и свои. */
export function entriesFromPipelines(extra: Pipeline[] = []): SearchEntry[] {
  const builtin = new Set(PIPELINES.map((p) => p.id));
  const all = [...PIPELINES, ...(extra ?? []).filter((p) => p && p.id && !builtin.has(p.id))];
  return all.map((p) => ({
    kind: 'pipeline' as const,
    id: p.id,
    title: p.title,
    hint: p.when + ' · шагов ' + p.steps.length + (p.params?.length ? ' · параметры: ' + p.params.map((x) => x.name).join(', ') : ''),
    tags: ['пайплайн', 'pipeline', 'быстро', ...(isEditablePipeline(p) ? ['свой'] : []), ...(p.tags ?? [])],
    text: [p.description ?? '', ...p.steps.map((s) => s.tool)].join(' '),
    use: 'pipeline run id=' + p.id + (p.params?.length ? ' params={…}' : '')
  }));
}

/** Записи поиска из хранилища агента и заметок на доске. */
export function entriesFromMemory(memory: MemoryEntry[]): SearchEntry[] {
  return memory.map((m) => ({
    kind: 'memory' as const,
    id: m.id,
    title: m.title,
    hint: m.body,
    tags: [m.kind, ...(m.tags ?? [])],
    text: [m.source ?? '', (m.approachIds ?? []).join(' ')].join(' '),
    use: 'knowledge action=recall query="' + m.title + '"'
  }));
}

/** Записи поиска из пресетов стиля фото. */
export function entriesFromPhotoStyles(): SearchEntry[] {
  return STYLE_PRESETS.map((s) => ({
    kind: 'photo' as const,
    id: s.id,
    title: s.label,
    hint: s.hint,
    tags: [
      'стиль фото',
      'фото',
      'стиль',
      'пресет',
      ...(s.params.bw ? ['ч/б', 'черно-белое'] : []),
      ...(s.params.duotone ? ['дюотон', 'два цвета'] : []),
      ...(s.params.grain ? ['зерно'] : []),
      ...(s.params.vignette ? ['виньетка'] : [])
    ],
    text: Object.keys(s.params).join(' '),
    use: 'photo action=style styleId=' + s.id
  }));
}

/** Записи поиска из фото-фильтров (preset для photo action=filter). */
export function entriesFromPhotoFilters(): SearchEntry[] {
  return FILTER_PRESETS.map((f) => ({
    kind: 'photo' as const,
    id: f.id,
    title: f.label,
    hint: f.hint,
    tags: ['фильтр', 'фото', 'пресет', 'filter'],
    use: 'photo action=filter preset=' + f.id
  }));
}
