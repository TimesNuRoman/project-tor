/**
 * Рабочее хранилище агента.
 *
 * Агент в ходе работы накапливает знания: какое решение принял и почему,
 * какая палитра сработала, какая формула пригодится. Эти записи должны
 * переживать сессию и быть пригодны для повторного использования, поэтому
 * они пишутся в отдельное хранилище, а не в заметки на доске.
 */

export type MemoryKind =
  | 'decision'
  | 'palette'
  | 'formula'
  | 'layout'
  | 'reference'
  | 'lesson';

export interface MemoryEntry {
  id: string;
  /** Тип знания — определяет, как его переиспользуют. */
  kind: MemoryKind;
  /** Короткое имя: что это. */
  title: string;
  /** Само знание: что, зачем и как применять. */
  body: string;
  /** Теги для поиска. */
  tags: string[];
  /** Связанные подходы из иерархии. */
  approachIds: string[];
  /** id проекта, если знание привязано к доске. */
  projectId?: string;
  /** Кто записал: агент или пользователь. */
  author: 'agent' | 'user';
  /** Откуда взялось: задача агента или ручная заметка. */
  source?: string;
  createdAt: number;
  updatedAt: number;
  /** Важность 0..1 — что поднимать в первую очередь. */
  weight: number;
}

export interface MemoryFilters {
  kind?: string;
  tag?: string;
  approachId?: string;
  projectId?: string;
  query?: string;
  limit?: number;
}

export const MEMORY_KINDS: { id: MemoryKind; title: string; hint: string }[] = [
  { id: 'decision', title: 'Решение', hint: 'Что выбрали и почему — чтобы не выбирать заново' },
  { id: 'palette', title: 'Палитра', hint: 'Рабочие цвета и сочетания' },
  { id: 'formula', title: 'Формула', hint: 'Расчёты размеров, которые можно переиспользовать' },
  { id: 'layout', title: 'Раскладка', hint: 'Сетки и расположение блоков' },
  { id: 'reference', title: 'Референс', hint: 'Ссылки на удачные решения и источники' },
  { id: 'lesson', title: 'Урок', hint: 'Что не сработало и как правильно' }
];

let seq = 0;

export function memoryId(): string {
  seq += 1;
  return 'mem_' + Date.now().toString(36).slice(-4) + seq.toString(36);
}

/** Нормализация записи: обрезка, теги в нижний регистр. */
export function normalizeEntry(input: Partial<MemoryEntry>): MemoryEntry {
  const now = Date.now();
  return {
    id: input.id ?? memoryId(),
    kind: (input.kind ?? 'decision') as MemoryKind,
    title: (input.title ?? 'Без названия').trim().slice(0, 140),
    body: (input.body ?? '').trim().slice(0, 4000),
    tags: [...new Set((input.tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 12),
    approachIds: [...new Set(input.approachIds ?? [])].slice(0, 8),
    projectId: input.projectId,
    author: input.author ?? 'agent',
    source: input.source ? String(input.source).slice(0, 200) : undefined,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    weight: Math.max(0, Math.min(1, input.weight ?? 0.5))
  };
}

/** Фильтр записей хранилища. */
export function filterMemory(entries: MemoryEntry[], f: MemoryFilters = {}): MemoryEntry[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const out = entries.filter((e) => {
    if (f.kind && e.kind !== f.kind) return false;
    if (f.tag && !e.tags.includes(f.tag.toLowerCase())) return false;
    if (f.approachId && !e.approachIds.includes(f.approachId)) return false;
    if (f.projectId && e.projectId !== f.projectId) return false;
    if (q) {
      const hay = (e.title + ' ' + e.body + ' ' + e.tags.join(' ') + ' ' + (e.source ?? '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  // Сначала важные и свежие, потом остальные.
  out.sort((a, b) => b.weight - a.weight || b.updatedAt - a.updatedAt);
  return out.slice(0, Math.max(1, Math.min(50, f.limit ?? 12)));
}

/** Заменить или добавить запись. */
export function upsertMemory(
  entries: MemoryEntry[],
  input: Partial<MemoryEntry>
): { entries: MemoryEntry[]; entry: MemoryEntry; created: boolean } {
  const entry = normalizeEntry(input);
  const idx = entries.findIndex((e) => e.id === entry.id);
  if (idx < 0) {
    return { entries: [...entries, entry], entry, created: true };
  }
  const prev = entries[idx];
  const merged = normalizeEntry({
    ...prev,
    ...entry,
    id: prev.id,
    createdAt: prev.createdAt,
    updatedAt: Date.now()
  });
  const list = [...entries];
  list[idx] = merged;
  return { entries: list, entry: merged, created: false };
}

/** Удалить запись. */
export function removeMemory(entries: MemoryEntry[], id: string): MemoryEntry[] {
  return entries.filter((e) => e.id !== id);
}

/** Короткая строка по записи. */
export function memoryBrief(e: MemoryEntry): string {
  return (
    e.id +
    ' | ' +
    e.kind +
    ' | ' +
    e.title +
    ' | теги: ' +
    (e.tags.join(', ') || '—') +
    ' | ' +
    e.body.slice(0, 160).replace(/\s+/g, ' ')
  );
}

/**
 * Сводка хранилища: что помнить перед новой задачей.
 * Берем самое важное и свежее, без длинных текстов.
 */
export function memoryDigest(entries: MemoryEntry[], limit = 8): string {
  const top = filterMemory(entries, { limit });
  if (!top.length) return 'В хранилище пока пусто.';
  const lines = top.map((e) => '- ' + memoryBrief(e));
  return 'Из хранилища применимо сейчас (' + top.length + '):\n' + lines.join('\n');
}

/** Записи, привязанные к подходу — дополнения к базовой иерархии. */
export function memoryForApproach(entries: MemoryEntry[], approachId: string): MemoryEntry[] {
  return entries.filter((e) => e.approachIds.includes(approachId));
}
