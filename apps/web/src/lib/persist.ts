import type { Document } from '@panel/core';
import { dbDel, dbGet, dbKeys, dbPut, STORE_PROJECTS } from './db';
import { makeThumb } from './thumbs';
import { saveExportBlob } from './storage';

const STORE = STORE_PROJECTS;
const KEY = 'current';

export async function saveLocal(doc: Document): Promise<void> {
  try {
    await dbPut(STORE, KEY, doc);
  } catch (e) {
    console.warn('Не удалось сохранить локально', e);
  }
}

export async function loadLocal(): Promise<Document | null> {
  try {
    const doc = await dbGet<Document>(STORE, KEY);
    return doc ?? null;
  } catch {
    return null;
  }
}

/** Отдаёт файл браузеру как скачивание. */
function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Скачивает текст файлом (имя, тип, содержимое) и кладёт копию в хранилище.
 * Тот же порядок аргументов, что у локальных хелперов в шторках.
 */
export function downloadAs(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: mime });
  triggerDownload(filename, blob);
  void saveExportBlob(filename, mime, blob);
}

/** Скачивает готовый Blob файлом и кладёт копию в хранилище (например, шрифт .ttf). */
export function downloadBlob(filename: string, mime: string, blob: Blob): void {
  triggerDownload(filename, blob);
  void saveExportBlob(filename, mime, blob);
}

/** Скачивает текст файлом и кладёт копию в хранилище (экспортные данные). */
export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  downloadAs(filename, mime, text);
}

/** Скачивает картинку по data URL (PNG из снимка доски) и кладёт копию в хранилище. */
export function downloadImage(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
  const m = /^data:([^;,]+)?(;base64)?,/.exec(dataUrl);
  if (!m) return;
  try {
    const mime = m[1] || 'image/png';
    const raw = dataUrl.slice(m[0].length);
    let blob: Blob;
    if (m[2]) {
      const bin = atob(raw);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      blob = new Blob([arr], { type: mime });
    } else {
      blob = new Blob([decodeURIComponent(raw)], { type: mime });
    }
    void saveExportBlob(filename, mime, blob);
  } catch {
    /* не разобрали data URL — файл всё равно скачался */
  }
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}


/**
 * Уходя с черновика на другой проект, не терять текущую работу:
 *  - если открыт локальный проект — записываем в него свежие правки;
 *  - если проекта нет, а на доске что-то нарисовано — сохраняем черновик
 *    отдельным проектом «Макет от …», чтобы он не пропал из списка.
 */
export async function preserveCurrentWork(doc: Document): Promise<LocalProject | null> {
  if (!doc) return null;
  const aid = localActiveId();
  if (aid) {
    await saveLocalProjectDoc(aid, doc);
    return null;
  }
  if (!doc.nodes || !doc.nodes.length) return null;
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const title = 'Макет от ' + p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  const copy = JSON.parse(JSON.stringify(doc)) as Document;
  const p = await createLocalProject(title, copy);
  try {
    const th = await makeThumb(copy);
    if (th) updateLocalProject(p.id, { thumb: th });
  } catch {
    /* превью не обязательно */
  }
  return p;
}

/** Локальный проект (несколько макетов в одном браузере). */
export interface LocalProject {
  id: string;
  title: string;
  updated_at: number;
  pinned?: boolean;
  thumb?: string;
  /** категория от агента */
  category?: string;
  /** теги от агента */
  tags?: string[];
  /** оценка дизайна 0–10 */
  score?: number;
  /** вклад проекта в развитие: уровень 0–5 */
  impact?: number;
  /** проект восстановлен из базы — списка раньше не было */
  recovered?: boolean;
}

const LOCAL_KEY = 'panel.local.projects';
const ACTIVE_KEY = 'panel.local.active';
/** Список проектов в базе: не теряется при переполнении localStorage. */
const LIST_KEY = '__list__';

let cache: LocalProject[] | null = null;
let storageFull = false;

/** Быстрый синхронный список (из кэша или localStorage). */
export function localProjects(): LocalProject[] {
  if (cache) return cache;
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
    cache = Array.isArray(list) ? (list as LocalProject[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** Переполнен ли localStorage — тогда часть записей молча не пишется. */
export function storageStatus(): { full: boolean } {
  return { full: storageFull };
}

/** Записывает список в базу (главное место) и в localStorage (быстрый кэш). */
export async function writeLocalMeta(list: LocalProject[]): Promise<void> {
  cache = list;
  try {
    await dbPut(STORE, LIST_KEY, list);
  } catch {
    /* база недоступна — останется кэш */
  }
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
    storageFull = false;
  } catch {
    storageFull = true;
  }
}

/**
 * Полный список проектов из базы + восстановление тех, чей документ сохранился,
 * а запись в списке пропала (переполнение localStorage, ручная правка хранилища).
 */
export async function loadLocalProjects(): Promise<LocalProject[]> {
  let list: LocalProject[] | null = null;
  try {
    const stored = await dbGet<LocalProject[]>(STORE, LIST_KEY);
    if (Array.isArray(stored)) list = stored;
  } catch {
    /* база недоступна */
  }
  if (!list || !list.length) {
    const cached = localProjects();
    if (cached.length) list = cached;
  }
  const known = new Set((list ?? []).map((p) => p.id));
  const recovered: LocalProject[] = [];
  try {
    const keys = await dbKeys(STORE);
    for (const key of keys) {
      if (!key.startsWith('local:')) continue;
      const id = key.slice(6);
      if (known.has(id)) continue;
      const doc = await dbGet<Document>(STORE, key);
      recovered.push({
        id,
        title: titleOfDoc(doc) || 'Проект без названия',
        updated_at: Date.now(),
        recovered: true
      });
    }
  } catch {
    /* база недоступна */
  }
  if (recovered.length) {
    list = [...recovered, ...(list ?? [])];
    await writeLocalMeta(list);
  }
  cache = list ?? [];
  return cache;
}

/** Название проекта из документа — для восстановленных записей. */
function titleOfDoc(doc: Document | undefined | null): string {
  const d = doc as unknown as { title?: string; name?: string } | undefined;
  const t = String(d?.title ?? d?.name ?? '').trim();
  if (t) return t.slice(0, 80);
  const nodes = (doc as unknown as { nodes?: { name?: string }[] } | undefined)?.nodes ?? [];
  const named = nodes.find((n) => n?.name && !/^(текст|фрейм|прямоугольник|узел|изображение)$/i.test(n.name));
  return named?.name ? String(named.name).slice(0, 80) : '';
}

export function localActiveId(): string | null {
  return localStorage.getItem(ACTIVE_KEY);
}

export function setLocalActiveId(id: string | null): void {
  if (id) localStorage.setItem(ACTIVE_KEY, id);
  else localStorage.removeItem(ACTIVE_KEY);
}

export async function createLocalProject(title: string, doc: Document): Promise<LocalProject> {
  const p: LocalProject = {
    id: 'lp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    title: title.trim() || 'Новый проект',
    updated_at: Date.now()
  };
  await dbPut(STORE, 'local:' + p.id, doc);
  await writeLocalMeta([p, ...localProjects()]);
  notifyLocals('save', p.id);
  return p;
}

/** Сообщаем синхронизации с телефоном, что локальные проекты изменились. */
function notifyLocals(kind: 'save' | 'delete', id: string): void {
  try {
    window.dispatchEvent(new CustomEvent('panel:locals-changed', { detail: { kind, id } }));
  } catch {
    /* вне браузера */
  }
}

export async function loadLocalProjectDoc(id: string): Promise<Document | null> {
  try {
    return (await dbGet<Document>(STORE, 'local:' + id)) ?? null;
  } catch {
    return null;
  }
}

export async function saveLocalProjectDoc(id: string, doc: Document): Promise<void> {
  try {
    await dbPut(STORE, 'local:' + id, doc);
  } catch (e) {
    console.warn('Не удалось сохранить локальный проект', e);
  }
  const list = localProjects().map((p) => (p.id === id ? { ...p, updated_at: Date.now() } : p));
  await writeLocalMeta(list);
  notifyLocals('save', id);
}

export function updateLocalProject(id: string, patch: Partial<LocalProject>): void {
  // Переименование — тоже изменение проекта: обновляем время, чтобы уехало на телефон.
  const renamed = patch.title !== undefined && patch.updated_at === undefined ? Date.now() : undefined;
  const list = localProjects().map((p) =>
    p.id === id ? { ...p, ...patch, ...(renamed ? { updated_at: renamed } : {}) } : p
  );
  cache = list;
  void writeLocalMeta(list);
  if (renamed) notifyLocals('save', id);
}

export async function duplicateLocalProject(id: string): Promise<LocalProject | null> {
  const src = localProjects().find((p) => p.id === id);
  const doc = await loadLocalProjectDoc(id);
  if (!src || !doc) return null;
  const copy = JSON.parse(JSON.stringify(doc)) as Document;
  const p = await createLocalProject(src.title + ' (копия)', copy);
  updateLocalProject(p.id, { thumb: src.thumb });
  return { ...p, thumb: src.thumb };
}

export async function deleteLocalProject(id: string): Promise<void> {
  await writeLocalMeta(localProjects().filter((p) => p.id !== id));
  try {
    await dbDel(STORE, 'local:' + id);
  } catch {
    /* уже удалён */
  }
  if (localActiveId() === id) setLocalActiveId(null);
  notifyLocals('delete', id);
}

/**
 * Применить проект, пришедший с телефона (синхронизация): документ, название и время.
 * Не рассылает «изменено» — иначе синхронизация зациклилась бы сама на себя.
 */
export async function hostApplyProject(id: string, title: string, doc: Document, updatedAt: number): Promise<void> {
  try {
    await dbPut(STORE, 'local:' + id, doc);
  } catch (e) {
    console.warn('Не удалось сохранить проект из синхронизации', e);
  }
  const list = localProjects();
  const i = list.findIndex((p) => p.id === id);
  let next: LocalProject[];
  if (i >= 0) {
    next = list.slice();
    next[i] = {
      ...next[i],
      title: title || next[i].title,
      updated_at: Math.max(updatedAt || 0, next[i].updated_at)
    };
  } else {
    next = [{ id, title: title || 'Проект с телефона', updated_at: updatedAt || Date.now() }, ...list];
  }
  await writeLocalMeta(next);
  window.dispatchEvent(new Event('panel:projects-updated'));
}

/** Удалить локальный проект по команде синхронизации (например, его удалили с телефона). */
export async function hostRemoveProject(id: string): Promise<void> {
  await writeLocalMeta(localProjects().filter((p) => p.id !== id));
  try {
    await dbDel(STORE, 'local:' + id);
  } catch {
    /* уже удалён */
  }
  if (localActiveId() === id) setLocalActiveId(null);
  window.dispatchEvent(new Event('panel:projects-updated'));
}

/** Кэш миниатюр облачных проектов (data URL). */
export function cloudThumbs(): Record<string, string> {
  try {
    const m = JSON.parse(localStorage.getItem('panel.cloud.thumbs') || '{}');
    return m && typeof m === 'object' ? (m as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function setCloudThumb(id: string, dataUrl: string): void {
  try {
    const m = cloudThumbs();
    m[id] = dataUrl;
    const keys = Object.keys(m);
    while (keys.length > 24) {
      const old = keys.shift();
      if (old) delete m[old];
    }
    localStorage.setItem('panel.cloud.thumbs', JSON.stringify(m));
  } catch {
    /* нет места — миниатюра не сохранится */
  }
}
