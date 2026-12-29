/**
 * Хранилище знаний на стороне приложения.
 *
 * Работает и без сервера: всё лежит в IndexedDB рядом с доской.
 * Если сервер включён, знания синхронизируются с аккаунтом — агент
 * получает одни и те же подходы и заметки на любом устройстве.
 */
import {
  BUILTIN_APPROACHES,
  createApproach,
  extendApproach,
  filterMemory,
  filterApproaches,
  libraryFacets,
  libraryIndex,
  memoryDigest,
  memoryId,
  mergePluginState,
  normalizeEntry,
  removeMemory,
  upsertMemory,
  type Approach,
  type LibraryFilters,
  type MemoryEntry,
  type MemoryFilters,
  type CustomToolDef,
  type Pipeline,
  type Plugin,
  type Skill
} from '@panel/core';
import { dbGet, dbPut, STORE_KNOWLEDGE } from './db';

const STORE = STORE_KNOWLEDGE;
const KEY = 'knowledge';

interface Stored {
  approaches: Approach[];
  memory: MemoryEntry[];
  /** Плагины живут в том же хранилище: одна запись — одна правда. */
  plugins?: Plugin[];
  /** Свои скиллы-рецепты агента и пользователя. */
  skills?: Skill[];
  /** Свои пайплайны — быстрые цепочки вызовов под типовые задачи. */
  pipelines?: Pipeline[];
  /** Свои инструменты (tool_def) — работают и без сервера. */
  tools?: CustomToolDef[];
}

async function read(): Promise<Stored> {
  try {
    const data = await dbGet<Stored>(STORE, KEY);
    return data ?? { approaches: [...BUILTIN_APPROACHES], memory: [] };
  } catch {
    return { approaches: [...BUILTIN_APPROACHES], memory: [] };
  }
}

async function write(data: Stored): Promise<void> {
  try {
    await dbPut(STORE, KEY, data);
  } catch {
    /* без IndexedDB работаем в памяти */
  }
}

/** Подходы и записи хранилища. */
export interface KnowledgeState {
  approaches: Approach[];
  memory: MemoryEntry[];
  /** Плагины — в том же хранилище, иначе одно затирает другое. */
  plugins?: Plugin[];
  /** Свои скиллы — тоже рядом: один снимок хранилища. */
  skills?: Skill[];
  /** Свои пайплайны — рядом со скиллами. */
  pipelines?: Pipeline[];
  /** Свои инструменты (tool_def) — работают и без сервера. */
  tools?: CustomToolDef[];
}

let cache: KnowledgeState | null = null;
const listeners = new Set<(s: KnowledgeState) => void>();

export async function loadKnowledge(): Promise<KnowledgeState> {
  if (!cache) cache = await read();
  return cache;
}

export function knowledgeNow(): KnowledgeState {
  return cache ?? { approaches: [...BUILTIN_APPROACHES], memory: [] };
}

export function onKnowledge(fn: (s: KnowledgeState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function saveKnowledge(next: KnowledgeState): Promise<void> {
  // Плагины хранятся рядом со знаниями: запись, которая их не передаёт,
  // не должна затирать библиотеку. Если кэш ещё не прочитан — читаем
  // хранилище, иначе плагины потерялись бы при первой же записи.
  const prev = cache ?? (await read());
  const withPlugins = mergePluginState(prev, next);
  // Скиллы и пайплайны, как и плагины, не должны пропадать от записи, которая их не передаёт.
  const merged: KnowledgeState = {
    ...withPlugins,
    skills: next.skills ?? prev.skills ?? [],
    pipelines: next.pipelines ?? prev.pipelines ?? [],
    tools: next.tools ?? prev.tools ?? []
  };
  cache = merged;
  await write(merged);
  for (const fn of listeners) fn(merged);
  // Если сервер подключён — отправляем знания в аккаунт.
  if (sync.enabled && sync.token) void pushToServer();
}

// ---- Иерархия ----

export function getTree(f: LibraryFilters = {}): {
  categories: ReturnType<typeof libraryIndex>;
  facets: ReturnType<typeof libraryFacets>;
  approaches: Approach[];
  total: number;
} {
  const { approaches } = knowledgeNow();
  const filtered = filterApproaches(approaches, f);
  return {
    categories: libraryIndex(approaches),
    facets: libraryFacets(approaches),
    approaches: filtered,
    total: approaches.length
  };
}

export function getApproach(id: string): Approach | undefined {
  return knowledgeNow().approaches.find((a) => a.id === id);
}

/** Дополнить подход своим вариантом — и он сохраняется навсегда. */
export async function extendApproachById(
  id: string,
  variant: { title: string; note: string; addedBy?: 'user' | 'agent' }
): Promise<{ ok: boolean; message: string }> {
  const { approaches, memory } = knowledgeNow();
  const res = extendApproach(approaches, id, variant);
  if (!res.ok) return res;
  await saveKnowledge({ approaches: res.approaches, memory });
  return res;
}

/** Создать свой подход в иерархии. */
export async function createApproachById(input: {
  category: string;
  group?: string;
  title: string;
  hint?: string;
  summary?: string;
  steps?: { text: string; tool?: string }[];
  tools?: string[];
  tags?: string[];
  formats?: string[];
  author?: 'user' | 'agent';
}): Promise<{ ok: boolean; message: string; id: string }> {
  const { approaches, memory } = knowledgeNow();
  const res = createApproach(approaches, input as never);
  await saveKnowledge({ approaches: res.approaches, memory });
  return res;
}

// ---- Хранилище агента ----

export function getMemory(f: MemoryFilters = {}): MemoryEntry[] {
  return filterMemory(knowledgeNow().memory, f);
}

export function digestMemory(limit = 8): string {
  return memoryDigest(knowledgeNow().memory, limit);
}

export async function rememberEntry(
  input: Partial<MemoryEntry>
): Promise<{ entry: MemoryEntry; created: boolean }> {
  const { approaches, memory } = knowledgeNow();
  const res = upsertMemory(memory, input);
  await saveKnowledge({ approaches, memory: res.entries });
  return { entry: res.entry, created: res.created };
}

export async function forgetEntry(id: string): Promise<boolean> {
  const { approaches, memory } = knowledgeNow();
  const next = removeMemory(memory, id);
  await saveKnowledge({ approaches, memory: next });
  return next.length !== memory.length;
}

export { memoryId };

// ---- Синхронизация с сервером ----

interface SyncConfig {
  enabled: boolean;
  url: string;
  token: string;
}

let sync: SyncConfig = { enabled: false, url: '', token: '' };

export function configureSync(cfg: SyncConfig): void {
  sync = cfg;
}

/** Текущая конфигурация синхронизации — плагинам она тоже нужна. */
export function getSyncConfig(): SyncConfig {
  return { ...sync };
}

/** Забирает знания с сервера и сливает их с локальными. */
export async function pullFromServer(): Promise<boolean> {
  if (!sync.enabled || !sync.token) return false;
  try {
    const headers = { authorization: 'Bearer ' + sync.token };
    const [treeRes, memRes] = await Promise.all([
      fetch(sync.url + '/api/knowledge/tree', { headers }),
      fetch(sync.url + '/api/memory?limit=100', { headers })
    ]);
    if (!treeRes.ok || !memRes.ok) return false;
    const tree = (await treeRes.json()) as { approaches: Approach[] };
    const mem = (await memRes.json()) as { entries: MemoryEntry[] };
    // Сначала читаем локальное хранилище: без этого слияние не знает
    // о плагинах, которые есть только на этом устройстве.
    const local = await loadKnowledge();
    // Слияние по id: сервер дополняет локальное, локальное не затирается.
    const approaches = mergeById(local.approaches, tree.approaches ?? []);
    const memory = mergeById(local.memory, mem.entries ?? []);
    await saveKnowledge({ approaches, memory });
    return true;
  } catch {
    return false;
  }
}

/**
 * Слияние списков по id: сервер побеждает по дате обновления,
 * локальные записи без пары на сервере сохраняются.
 */
function mergeById<T extends { id: string; updatedAt?: number }>(local: T[], remote: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(item.id, item);
  for (const item of remote) {
    const cur = map.get(item.id);
    if (!cur || (item.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) map.set(item.id, item);
  }
  return [...map.values()];
}

/** Отправляет локальные знания на сервер. */
export async function pushToServer(): Promise<boolean> {
  if (!sync.enabled || !sync.token) return false;
  try {
    const headers = {
      authorization: 'Bearer ' + sync.token,
      'content-type': 'application/json'
    };
    const { approaches, memory } = knowledgeNow();
    for (const a of approaches) {
      await fetch(sync.url + '/api/knowledge/approach', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...a, builtin: a.author === 'builtin' })
      });
    }
    // Пустой список вариантов на клиенте не должен затирать серверные.
    void 0;
    for (const m of memory) {
      await fetch(sync.url + '/api/memory', {
        method: 'POST',
        headers,
        body: JSON.stringify(m)
      });
    }
    return true;
  } catch {
    return false;
  }
}
