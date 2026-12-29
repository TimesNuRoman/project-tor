/**
 * Проекты для агента: сводка, содержимое и записи для сквозного поиска.
 *
 * Документы приносит приложение (локальные — из IndexedDB, облачные — с
 * сервера), а ядро строит из них текст и записи поиска. Все функции чистые.
 */
import type { Document, Note, SceneNode } from './types';
import type { SearchEntry } from './search';
import { normalizeWord, queryWords } from './search';
import { noteLine, shortLine, sortNotes } from './notes';
import { designScore, scoreBrief } from './scoring';
import { codeIsEmpty, codeLineCount, codeOutline, codeText } from './code';

export type ProjectKind = 'local' | 'cloud' | 'draft';

export interface ProjectRef {
  id: string;
  title: string;
  kind: ProjectKind;
  updatedAt?: number;
  pinned?: boolean;
  /** открыт в редакторе прямо сейчас */
  current?: boolean;
  /** документ проекта; null — известны только имя и дата */
  doc?: Document | null;
  /** категория от агента (лендинг, баннер, интерфейс…) */
  category?: string;
  /** теги от агента */
  tags?: string[];
  /** оценка дизайна 0–10 */
  score?: number;
  /** вклад проекта в развитие: уровень 0–5 */
  impact?: number;
}

export interface ProjectStats {
  /** оценка дизайна по нашей системе */
  score: number;
  nodes: number;
  frames: number;
  groups: number;
  texts: number;
  notes: number;
  openNotes: number;
  sheets: number;
  /** листов с кодом */
  codeSheets: number;
  /** строк кода на всех листах */
  codeLines: number;
}

/** Служебные имена, которые не несут смысла для поиска по проектам. */
const GENERIC_NAMES = new Set([
  'текст',
  'прямоугольник',
  'эллипс',
  'круг',
  'фрейм',
  'группа',
  'линия',
  'изображение',
  'узел',
  'многоугольник',
  'звезда',
  'мазок',
  'слайд',
  'прямоугольник 1'
]);

function walk(nodes: SceneNode[] | undefined, cb: (n: SceneNode) => void): void {
  if (!Array.isArray(nodes)) return;
  for (const n of nodes) {
    if (!n) continue;
    cb(n);
    const kids = (n as { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) walk(kids, cb);
  }
}

/** Все узлы документа: активный лист (doc.nodes) плюс остальные листы, без дублей. */
export function allProjectNodes(doc?: Document | null): SceneNode[] {
  if (!doc) return [];
  const seen = new Set<string>();
  const out: SceneNode[] = [];
  const add = (n: SceneNode) => {
    if (!n || seen.has(n.id)) return;
    seen.add(n.id);
    out.push(n);
  };
  walk(doc.nodes, add);
  for (const s of doc.sheets ?? []) walk(s?.nodes, add);
  return out;
}

export function projectStats(doc?: Document | null): ProjectStats {
  const stats: ProjectStats = {
    score: 0,
    nodes: 0,
    frames: 0,
    groups: 0,
    texts: 0,
    notes: 0,
    openNotes: 0,
    sheets: 0,
    codeSheets: 0,
    codeLines: 0
  };
  if (!doc) return stats;
  for (const s of doc.sheets ?? []) {
    if (!s?.code || codeIsEmpty(s.code)) continue;
    const l = codeLineCount(s.code);
    stats.codeSheets += 1;
    stats.codeLines += l.html + l.css + l.js;
  }
  for (const n of allProjectNodes(doc)) {
    stats.nodes += 1;
    if (n.type === 'frame') stats.frames += 1;
    else if (n.type === 'group') stats.groups += 1;
    else if (n.type === 'text') stats.texts += 1;
  }
  const notes: Note[] = Array.isArray(doc.notes) ? doc.notes : [];
  stats.notes = notes.length;
  stats.openNotes = notes.filter((n) => n && !n.done).length;
  stats.sheets = Array.isArray(doc.sheets) && doc.sheets.length ? doc.sheets.length : 1;
  stats.score = designScore(doc).score;
  return stats;
}

/**
 * Текст проекта для поиска: листы, осмысленные имена, тексты узлов, заметки
 * и их теги. Служебные имена вроде «Текст» и «Фрейм» пропускаются, чтобы все
 * проекты не находились на один и тот же запрос.
 */
export function projectDigest(doc?: Document | null, maxItems = 90): string {
  if (!doc) return '';
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown, max = 160) => {
    const t = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    const key = normalizeWord(t);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(t.slice(0, max));
  };
  for (const s of doc.sheets ?? []) {
    const name = String(s?.name ?? '').trim();
    if (!name || /^лист\s*\d+$/i.test(name) || /^слайд\s*\d+$/i.test(name)) continue;
    push(name, 60);
  }
  for (const n of allProjectNodes(doc)) {
    const name = String(n.name ?? '').trim();
    if (name && !GENERIC_NAMES.has(normalizeWord(name))) push(name, 60);
    const tx = (n as { text?: unknown }).text;
    if (typeof tx === 'string') push(tx, 200);
  }
  for (const s of doc.sheets ?? []) {
    if (!s?.code || codeIsEmpty(s.code)) continue;
    push(codeText(s.code), 240);
    push(codeOutline(s.code, 30), 160);
  }
  for (const note of doc.notes ?? []) {
    if (!note) continue;
    push(note.text, 220);
    for (const tag of note.tags ?? []) push(tag, 24);
  }
  return out.slice(0, Math.max(1, maxItems)).join(' · ');
}

/** Дата «25.12 14:05» (пусто, если даты нет). */
export function projectTime(ts?: number): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** Уровень вклада проекта в развитие редактора. */
export function impactLabel(level: number): string {
  const n = Math.max(0, Math.min(5, Math.round(Number(level) || 0)));
  return ['не участвовал', 'первый опыт', 'заметный вклад', 'активный участник', 'ветеран', 'легенда'][n];
}

export function projectKindLabel(kind: ProjectKind): string {
  if (kind === 'cloud') return 'облачный';
  if (kind === 'draft') return 'черновик';
  return 'локальный';
}

/** Строка проекта для списка. */
export function projectBrief(p: ProjectRef): string {
  const st = projectStats(p.doc);
  const bits: string[] = [projectKindLabel(p.kind) + (p.current ? ', текущий' : '') + (p.pinned ? ', закреплён' : '')];
  const body: string[] = [];
  if (p.doc) {
    if (st.codeSheets) body.push('код: ' + st.codeLines + ' строк' + (st.codeSheets > 1 ? ' на ' + st.codeSheets + ' листах' : ''));
    if (st.nodes || !st.codeSheets) {
      body.push('объектов ' + st.nodes + (st.frames ? ', фреймов ' + st.frames : '') + (st.sheets > 1 ? ', листов ' + st.sheets : ''));
    }
    if (st.notes) body.push('заметок ' + st.notes + (st.openNotes !== st.notes ? ' (открытых ' + st.openNotes + ')' : ''));
    const score = p.score ?? st.score;
    if (score) body.push('оценка ' + score + '/10');
    if (p.category) body.push('категория: ' + p.category);
    if (typeof p.impact === 'number') body.push('вклад: ' + p.impact + '/5');
  } else {
    body.push('содержимое не загружено');
  }
  const when = projectTime(p.updatedAt);
  if (when) body.push(when);
  return '• [' + bits[0] + '] ' + p.id + ' — «' + p.title + '» · ' + body.join(' · ');
}

/** Подробности проекта для агента: листы, фреймы, тексты, заметки. */
export function projectDetail(p: ProjectRef, notesLimit = 12): string {
  const lines: string[] = [];
  const st = projectStats(p.doc);
  const when = projectTime(p.updatedAt);
  lines.push(
    'Проект «' +
      p.title +
      '» (' +
      p.id +
      ') — ' +
      projectKindLabel(p.kind) +
      (p.current ? ', открыт сейчас' : '') +
      (p.pinned ? ', закреплён' : '') +
      (when ? ', изменён ' + when : '') +
      '.'
  );
  if (!p.doc) {
    lines.push('Содержимое не загружено (облачный проект или файл не прочитан). Открой его — project open id=' + p.id + '.');
    return lines.join('\n');
  }
  const sheets = p.doc.sheets ?? [];
  lines.push(
    'Листов: ' +
      st.sheets +
      (sheets.length
        ? ' (' +
          sheets
            .map((s) => (s.id === p.doc!.activeSheetId ? '★' : '') + '«' + shortLine(s.name, 30) + '»')
            .join(', ') +
          ')'
        : '') +
      ' · объектов: ' +
      st.nodes +
      ' (фреймов ' +
      st.frames +
      ', текстов ' +
      st.texts +
      ') · заметок: ' +
      st.notes +
      ' (открытых ' +
      st.openNotes +
      ').'
  );
  for (const s of p.doc.sheets ?? []) {
    if (!s?.code || codeIsEmpty(s.code)) continue;
    const l = codeLineCount(s.code);
    lines.push(
      'Код листа «' + shortLine(s.name, 30) + '»: HTML ' + l.html + ' строк, CSS ' + l.css + ', JS ' + l.js +
        (s.id === p.doc.activeSheetId ? ' (активный)' : '')
    );
    const text = codeText(s.code);
    if (text) lines.push('Текст кода: ' + shortLine(text, 300));
  }
  const design = designScore(p.doc);
  lines.push(
    'Оценка дизайна: ' + (p.score ?? design.score) + '/10 — ' + scoreBrief(design) +
      (design.issues.length ? '; замечания: ' + design.issues.join('; ') : '; замечаний нет')
  );
  if (p.category) lines.push('Категория: ' + p.category + (p.tags?.length ? ' (' + p.tags.join(', ') + ')' : ''));
  if (typeof p.impact === 'number') {
    lines.push('Вклад в развитие Project Tor: ' + p.impact + '/5 — ' + impactLabel(p.impact));
  }
  const nodes = allProjectNodes(p.doc);
  const frames = nodes
    .filter((n) => n.type === 'frame')
    .slice(0, 12)
    .map((n) => '«' + shortLine(n.name, 40) + '» ' + Math.round(n.w) + '×' + Math.round(n.h));
  if (frames.length) lines.push('Фреймы: ' + frames.join('; ') + (st.frames > frames.length ? ' …' : ''));
  const texts = nodes
    .filter((n) => n.type === 'text')
    .map((n) => shortLine((n as { text?: unknown }).text, 80))
    .filter(Boolean);
  if (texts.length) lines.push('Тексты: ' + texts.slice(0, 10).join(' | ') + (texts.length > 10 ? ' …' : ''));
  const notes = sortNotes(p.doc.notes ?? []);
  if (notes.length) {
    lines.push('Заметки (' + notes.length + '):');
    const lim = Math.max(1, Math.round(notesLimit));
    for (const n of notes.slice(0, lim)) lines.push('  ' + noteLine(n));
    if (notes.length > lim) lines.push('  … ещё ' + (notes.length - lim) + ' — project open и list_notes');
  } else {
    lines.push('Заметок нет.');
  }
  lines.push('Открыть — project open id=' + p.id + '; искать по содержимому всех проектов — search (query, kind=projects).');
  return lines.join('\n');
}

/** Запись поиска из проекта: находится по названию, текстам, именам и заметкам. */
export function projectEntry(p: ProjectRef): SearchEntry {
  const st = projectStats(p.doc);
  const hintBits: string[] = [projectKindLabel(p.kind) + (p.current ? ' · текущий' : '')];
  if (p.doc) {
    if (st.codeSheets) hintBits.push('код ' + st.codeLines + ' строк');
    hintBits.push('объектов ' + st.nodes);
    if (p.score ?? st.score) hintBits.push('оценка ' + (p.score ?? st.score) + '/10');
    if (p.category) hintBits.push(p.category);
    if (st.notes) hintBits.push('заметок ' + st.notes + (st.openNotes !== st.notes ? ' (открытых ' + st.openNotes + ')' : ''));
  } else {
    hintBits.push('содержимое не загружено');
  }
  const when = projectTime(p.updatedAt);
  if (when) hintBits.push(when);
  return {
    kind: 'project',
    id: p.id,
    title: p.title,
    hint: hintBits.join(' · '),
    tags: [
      'проект',
      'проекты',
      'project',
      projectKindLabel(p.kind),
      ...(st.notes ? ['заметка', 'заметки'] : []),
      ...(p.pinned ? ['закреплён'] : []),
      ...(p.current ? ['текущий'] : [])
    ],
    text: [projectDigest(p.doc), p.current ? 'текущий открытый проект' : ''].join(' '),
    use: 'project open id=' + p.id
  };
}

export function entriesFromProjects(refs: ProjectRef[] | undefined): SearchEntry[] {
  return (refs ?? []).filter((p) => !!p && !!p.id).map(projectEntry);
}

/** Находит проект по id (без префикса lp:/cl:), точному названию или части названия. */
export function findProjectRef(refs: ProjectRef[] | undefined, key: string): ProjectRef | null {
  const k = String(key ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(lp|cl):/, '');
  if (!k) return null;
  const list = refs ?? [];
  return (
    list.find((p) => p.id.toLowerCase() === k) ??
    list.find((p) => p.title.toLowerCase() === k) ??
    list.find((p) => p.title.toLowerCase().includes(k)) ??
    null
  );
}

/** Слова запроса встречаются в названии или содержимом проекта (для фильтра списка). */
export function projectMatchesQuery(p: ProjectRef, query: string): boolean {
  const words = queryWords(query);
  if (!words.length) return true;
  const hay = normalizeWord([p.title, p.id, projectDigest(p.doc)].join(' '));
  return words.every((w) => hay.includes(w.replace(/ё/g, 'е')));
}
