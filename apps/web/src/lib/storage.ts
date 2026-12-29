/**
 * Хранилище файлов: экспортные данные редактора (HTML, SVG, PNG, PDF, архивы
 * сайта, .design, токены) и всё, что пользователь загрузил сам.
 *
 * Записи лежат в IndexedDB (стор `files`), сам файл — Blob внутри записи.
 * Экспорт «скачивается» как раньше и заодно кладёт копию сюда: при повторном
 * экспорте файла с тем же именем из того же проекта запись обновляется,
 * а не плодится дублями.
 */
import { storageFileName, storageKindOf, type StorageKind } from '@panel/core';
import { dbDel, dbGetAll, dbPut, STORE_FILES } from './db';

export type FileSource = 'export' | 'upload';

export interface StoredFile {
  id: string;
  /** Имя файла с расширением — его же предлагаем при скачивании. */
  name: string;
  mime: string;
  kind: StorageKind;
  size: number;
  createdAt: number;
  updatedAt: number;
  source: FileSource;
  /** 'local:lp_x' | 'cloud:<id>' — если файл экспортирован из проекта. */
  projectId?: string;
  projectTitle?: string;
  blob: Blob;
}

export interface FileContext {
  projectId?: string;
  projectTitle?: string;
}

let ctxProvider: (() => FileContext) | null = null;

/** Кто сообщает, из какого проекта сейчас экспортируют (настраивает App). */
export function setFileContextProvider(fn: (() => FileContext) | null): void {
  ctxProvider = fn;
}

function currentContext(): FileContext {
  try {
    return ctxProvider?.() ?? {};
  } catch {
    return {};
  }
}

const listeners = new Set<() => void>();
const deleteHooks = new Set<(id: string) => void>();

/** Подписка на удаление файла из хранилища (нужна синхронизации с облаком). */
export function onFileDeleted(fn: (id: string) => void): () => void {
  deleteHooks.add(fn);
  return () => {
    deleteHooks.delete(fn);
  };
}

/** Подписка на изменения хранилища файлов (сохранение, удаление, загрузка). */
export function onFilesChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* подписчик упал — остальным всё равно надо сообщить */
    }
  }
}

function newId(): string {
  return 'f_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Все файлы хранилища, свежие сверху. */
export async function listFiles(): Promise<StoredFile[]> {
  try {
    const all = await dbGetAll<StoredFile>(STORE_FILES);
    return all
      .filter((f): f is StoredFile => !!f && !!f.blob && typeof f.name === 'string')
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

export interface SaveFileInput {
  name: string;
  mime?: string;
  blob: Blob;
  source?: FileSource;
  /** undefined — взять из активного проекта; null — не привязывать к проекту. */
  projectId?: string | null;
  projectTitle?: string;
  /** true — всегда новая запись, даже если файл с таким именем уже есть. */
  keepBoth?: boolean;
}

/** Кладёт файл в хранилище. Возвращает запись или null, если места не хватило. */
export async function saveFile(input: SaveFileInput): Promise<StoredFile | null> {
  const config = currentContext();
  const name = storageFileName(input.name || 'file');
  const source: FileSource = input.source ?? 'export';
  const projectId = input.projectId === undefined ? config.projectId : input.projectId ?? undefined;
  const projectTitle =
    input.projectTitle ?? (projectId && projectId === config.projectId ? config.projectTitle : undefined);
  const mime = input.mime || input.blob.type || 'application/octet-stream';
  const kind = storageKindOf(name, mime);
  const now = Date.now();
  let id = newId();
  let createdAt = now;
  try {
    if (!input.keepBoth) {
      const all = await listFiles();
      const old = all.find(
        (f) => f.name === name && (f.projectId ?? '') === (projectId ?? '') && f.source === source
      );
      if (old) {
        id = old.id;
        createdAt = old.createdAt || now;
      }
    }
    const rec: StoredFile = {
      id,
      name,
      mime,
      kind,
      size: input.blob.size,
      createdAt,
      updatedAt: now,
      source,
      projectId,
      projectTitle,
      blob: input.blob
    };
    await dbPut(STORE_FILES, id, rec);
    emit();
    return rec;
  } catch (e) {
    console.warn('Хранилище файлов недоступно или переполнено', e);
    return null;
  }
}

/** Сохранить экспортированный текст (HTML, SVG, JSON, CSS…). */
export function saveExportText(name: string, mime: string, text: string): Promise<StoredFile | null> {
  try {
    return saveFile({ name, mime, blob: new Blob([text], { type: mime }) });
  } catch {
    return Promise.resolve(null);
  }
}

/** Сохранить экспортированный бинарник (PNG-снимок, ZIP сайта, PDF…). */
export function saveExportBlob(name: string, mime: string, blob: Blob): Promise<StoredFile | null> {
  return saveFile({ name, mime, blob });
}

/** Загрузить файлы пользователя в хранилище (без привязки к проекту). */
export async function uploadFiles(files: File[]): Promise<StoredFile[]> {
  const out: StoredFile[] = [];
  for (const f of files) {
    const rec = await saveFile({
      name: f.name || 'file',
      mime: f.type,
      blob: f,
      source: 'upload',
      projectId: null
    });
    if (rec) out.push(rec);
  }
  return out;
}

export async function deleteFile(id: string): Promise<void> {
  try {
    await dbDel(STORE_FILES, id);
  } catch {
    /* уже удалён */
  }
  for (const fn of [...deleteHooks]) {
    try {
      fn(id);
    } catch {
      /* подписчик упал — остальным всё равно надо сообщить */
    }
  }
  emit();
}

/** Кладёт файл в хранилище как есть (с тем же id) — для файлов, скачанных из облака. */
export async function restoreStoredFile(rec: StoredFile): Promise<void> {
  try {
    await dbPut(STORE_FILES, rec.id, rec);
    emit();
  } catch (e) {
    console.warn('Не удалось восстановить файл из облака', e);
  }
}

/** Скачать файл из хранилища (blob-ссылка, как у обычного экспорта). */
export function downloadFile(file: StoredFile): void {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
