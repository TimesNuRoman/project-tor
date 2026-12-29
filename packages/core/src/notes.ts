/**
 * Заметки для ИИ: структура, чистка, отбор и подсказки.
 *
 * Заметка живёт в документе (doc.notes), видна в панели агента и в контексте
 * доски (открытые и закреплённые). Здесь только чистые функции — без хранилища
 * и без времени внутри: время приходит параметром now.
 */
import type { Note } from './types';
import type { SearchEntry } from './search';
import { normalizeWord, queryWords, wordMatch } from './search';

export const NOTE_TEXT_LIMIT = 600;
export const NOTE_TAGS_LIMIT = 8;

/** Одна строка без переносов, обрезанная по max с многоточием. */
export function shortLine(raw: unknown, max = 120): string {
  const flat = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const lim = Math.max(4, Math.round(max));
  return flat.length > lim ? flat.slice(0, lim - 1) + '…' : flat;
}

/** Теги из строки «a, b» или массива: нижний регистр, без #, без дублей. */
export function parseNoteTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;]/g) : [];
  const out: string[] = [];
  for (const item of list) {
    const t = normalizeWord(String(item ?? '').trim())
      .replace(/^#+/, '')
      .replace(/[#]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= NOTE_TAGS_LIMIT) break;
  }
  return out;
}

/** Текст для сравнения дублей: нижний регистр, ё→е, без знаков. */
export function normalizeNoteText(text: unknown): string {
  return normalizeWord(String(text ?? ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function noteIsOpen(n: Note): boolean {
  return !!n && !n.done;
}

/** Порядок показа: закреплённые, потом открытые, потом новые сверху. */
export function sortNotes(notes: Note[] | undefined): Note[] {
  return [...(notes ?? [])].filter((n) => !!n && !!n.id).sort((a, b) => {
    const pin = Number(!!b.pinned) - Number(!!a.pinned);
    if (pin) return pin;
    const done = Number(!!a.done) - Number(!!b.done);
    if (done) return done;
    return (b.at ?? 0) - (a.at ?? 0);
  });
}

export interface NoteInput {
  /** id существующей заметки — тогда правим её */
  id?: string;
  text?: string;
  agent?: string;
  tags?: unknown;
  pinned?: boolean;
  done?: boolean;
  /** удалить заметку по id */
  remove?: boolean;
}

export interface NoteWriteResult {
  notes: Note[];
  note?: Note;
  /** создана новая */
  created: boolean;
  /** такой текст уже был — вернули существующую */
  duplicate: boolean;
  removed: boolean;
  /** правка/удаление по id не нашли заметку */
  missing: boolean;
}

function nextNoteId(notes: Note[], now: number): string {
  const base = 'note_' + Math.max(0, Math.round(now)).toString(36);
  let id = base;
  let n = 2;
  while (notes.some((x) => x.id === id)) {
    id = base + '_' + n;
    n += 1;
  }
  return id;
}

function cleanNoteText(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_TEXT_LIMIT);
}

/** Создаёт, правит, закрывает, закрепляет или удаляет заметку. */
export function writeNote(notes: Note[] | undefined, input: NoteInput, now: number = Date.now()): NoteWriteResult {
  const list = [...(notes ?? [])].filter((n) => !!n && !!n.id);
  const source = input ?? {};
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  if (id) {
    const idx = list.findIndex((n) => n.id === id || n.id.toLowerCase() === id.toLowerCase());
    if (idx < 0) return { notes: list, created: false, duplicate: false, removed: false, missing: true };
    if (source.remove === true) {
      const [gone] = list.splice(idx, 1);
      return { notes: list, note: gone, created: false, duplicate: false, removed: true, missing: false };
    }
    const cur = list[idx];
    const next: Note = { ...cur };
    const text = cleanNoteText(source.text);
    if (text) next.text = text;
    if (source.tags !== undefined) {
      const tags = parseNoteTags(source.tags);
      if (tags.length) next.tags = tags;
      else delete next.tags;
    }
    if (source.pinned !== undefined) {
      if (source.pinned) next.pinned = true;
      else delete next.pinned;
    }
    if (source.done !== undefined) {
      if (source.done) {
        if (!cur.done) {
          next.done = true;
          next.doneAt = now;
        }
      } else {
        delete next.done;
        delete next.doneAt;
      }
    }
    if (typeof source.agent === 'string' && source.agent.trim()) next.agent = source.agent.trim().slice(0, 40);
    next.updatedAt = now;
    list[idx] = next;
    return { notes: list, note: next, created: false, duplicate: false, removed: false, missing: false };
  }
  const text = cleanNoteText(source.text);
  if (!text) return { notes: list, created: false, duplicate: false, removed: false, missing: false };
  const agent = (typeof source.agent === 'string' && source.agent.trim() ? source.agent.trim() : 'Агент').slice(0, 40);
  const key = normalizeNoteText(text);
  const dupIdx = list.findIndex((n) => normalizeNoteText(n.text) === key);
  if (dupIdx >= 0) {
    const cur = list[dupIdx];
    const next: Note = { ...cur };
    let touched = false;
    const tags = parseNoteTags(source.tags);
    if (tags.length) {
      const merged = parseNoteTags([...(cur.tags ?? []), ...tags]);
      if (JSON.stringify(merged) !== JSON.stringify(cur.tags ?? [])) {
        next.tags = merged;
        touched = true;
      }
    }
    if (source.pinned === true && !cur.pinned) {
      next.pinned = true;
      touched = true;
    }
    if (source.done === true && !cur.done) {
      next.done = true;
      next.doneAt = now;
      touched = true;
    }
    if (touched) {
      next.updatedAt = now;
      list[dupIdx] = next;
    }
    return { notes: list, note: next, created: false, duplicate: true, removed: false, missing: false };
  }
  const tags = parseNoteTags(source.tags);
  const note: Note = {
    id: nextNoteId(list, now),
    agent,
    text,
    at: now,
    ...(tags.length ? { tags } : {}),
    ...(source.pinned === true ? { pinned: true } : {})
  };
  list.push(note);
  return { notes: list, note, created: true, duplicate: false, removed: false, missing: false };
}

export interface NoteFilter {
  query?: string;
  tag?: string;
  all?: boolean;
  id?: string;
  pinned?: boolean;
  limit?: number;
}

/** Отбор заметок: по умолчанию только открытые, по словам, тегу и id. */
export function filterNotes(notes: Note[] | undefined, filter: NoteFilter = {}): Note[] {
  const qWords = queryWords(String(filter.query ?? ''));
  const tag = normalizeWord(String(filter.tag ?? '')).replace(/^#+/, '').trim();
  const id = String(filter.id ?? '').trim().toLowerCase();
  const limit = typeof filter.limit === 'number' && Number.isFinite(filter.limit) && filter.limit > 0 ? Math.round(filter.limit) : 0;
  const out: Note[] = [];
  for (const n of sortNotes(notes)) {
    if (filter.all !== true && n.done) continue;
    if (filter.pinned === true && !n.pinned) continue;
    if (id && n.id.toLowerCase() !== id) continue;
    if (tag && !(n.tags ?? []).some((t) => normalizeWord(t).replace(/^#+/, '') === tag)) continue;
    if (qWords.length) {
      const words = [...queryWords(n.text), ...queryWords(n.agent), ...(n.tags ?? []).flatMap((t) => queryWords(t))];
      const ok = qWords.every((q) => words.some((w) => wordMatch(q, w) > 0 || normalizeWord(w).includes(normalizeWord(q))));
      if (!ok) continue;
    }
    out.push(n);
    if (limit && out.length >= limit) break;
  }
  return out;
}

/** Строка заметки для списка: id, агент, метки, текст, теги. */
export function noteLine(n: Note): string {
  const marks = (n.pinned ? ' [pin]' : '') + (n.done ? ' [done]' : '');
  const tags = n.tags?.length ? ' (теги: ' + n.tags.join(', ') + ')' : '';
  return '• ' + n.id + ' — ' + n.agent + marks + ': ' + shortLine(n.text, 220) + tags;
}

/** Список заметок для агента: заголовок со счётчиками и строки. */
export function formatNotes(notes: Note[], all?: Note[]): string {
  const total = all ?? notes;
  if (!notes.length) {
    const closed = total.filter((n) => n.done).length;
    return total.length
      ? 'Заметок нет (закрытых ' + closed + '; all=true — показать все).'
      : 'Заметок пока нет. Записать — write_note (text, tags, pin).';
  }
  const open = total.filter((n) => !n.done).length;
  const closed = total.length - open;
  const pinned = total.filter((n) => n.pinned && !n.done).length;
  const head =
    'Заметки (' +
    notes.length +
    ' из ' +
    total.length +
    '; открытых ' +
    open +
    ', закрытых ' +
    closed +
    (pinned ? ', закреплённых ' + pinned : '') +
    '):';
  return head + '\n' + notes.map(noteLine).join('\n');
}

export interface NotesDigestOpts {
  limit?: number;
  maxLen?: number;
}

/** Блок для контекста доски: только открытые заметки, закреплённые первыми. */
export function notesDigest(notes: Note[] | undefined, opts: NotesDigestOpts = {}): string {
  const open = sortNotes(notes).filter((n) => !n.done);
  if (!open.length) return '';
  const limit = Math.max(1, opts.limit ?? 6);
  const maxLen = Math.max(40, opts.maxLen ?? 140);
  const pinned = open.filter((n) => n.pinned).length;
  const shown = open.slice(0, limit);
  const lines = shown.map(
    (n) =>
      '  • ' +
      (n.pinned ? '[pin] ' : '') +
      n.agent +
      ': ' +
      shortLine(n.text, maxLen) +
      (n.tags?.length ? ' (' + n.tags.join(', ') + ')' : '')
  );
  const head = 'Заметки (открытых ' + open.length + (pinned ? ', закреплённых ' + pinned : '') + '):';
  const tail = open.length > shown.length ? '\n  … ещё ' + (open.length - shown.length) + ' — list_notes(all=true)' : '';
  return head + '\n' + lines.join('\n') + tail;
}

/** Записи поиска из заметок доски. */
export function notesToSearchEntries(notes: Note[] | undefined): SearchEntry[] {
  return (notes ?? []).filter((n) => !!n && !!n.id).map((n) => ({
    kind: 'memory' as const,
    id: n.id,
    title: 'Заметка' + (n.done ? ' (закрыта)' : n.pinned ? ' (закреплена)' : '') + ': ' + n.agent,
    hint: shortLine(n.text, 160) + (n.tags?.length ? ' · теги: ' + n.tags.join(', ') : ''),
    tags: [
      'заметка',
      'заметки',
      'доска',
      normalizeWord(n.agent),
      ...(n.tags ?? []),
      ...(n.pinned ? ['pin', 'закреплена'] : []),
      ...(n.done ? ['done', 'закрыта'] : [])
    ],
    text: [n.text, n.agent, ...(n.tags ?? [])].join(' '),
    use: 'list_notes id=' + n.id
  }));
}
