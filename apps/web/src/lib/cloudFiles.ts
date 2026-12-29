/**
 * Облачные файлы: синхронизация «Хранилища» (экспорт, загрузки, вложения) с аккаунтом.
 *
 * Локальные файлы лежат в IndexedDB (стор «files») и никуда не уходят, пока не
 * подключён сервер. При входе в аккаунт файлы уходят в облако (PUT /api/files/:id),
 * файлы, которых нет на устройстве, скачиваются обратно. Удаление файла из
 * хранилища запоминается и удаляет его из облака; удаление в облаке не трогает
 * локальный файл.
 */
import { create } from 'zustand';
import { getServerUrl, getToken } from './api';
import {
  deleteFile,
  listFiles,
  onFileDeleted,
  onFilesChange,
  restoreStoredFile,
  type FileSource,
  type StoredFile
} from './storage';
import type { StorageKind } from '@panel/core';

export interface CloudFileMeta {
  id: string;
  name: string;
  mime: string;
  kind: string;
  size: number;
  source: string;
  projectId?: string;
  projectTitle?: string;
  sha?: string;
  updatedAt: number;
  createdAt: number;
}

export interface LocalFileInfo {
  id: string;
  name: string;
  mime: string;
  kind: string;
  size: number;
  source: string;
  projectId?: string;
  projectTitle?: string;
  updatedAt: number;
  createdAt: number;
}

export interface FileSyncSummary {
  at: number;
  localCount: number;
  cloudCount: number;
  synced: number;
  used: number;
  limit: number;
}

interface SyncEntry {
  /** Подпись локальной версии: updatedAt|size|name. */
  sig: string;
  at: number;
}

type SyncMap = Record<string, SyncEntry>;

const META_KEY = 'panel.filesSync.meta';
const DEL_KEY = 'panel.filesSync.deletes';
const AUTO_KEY = 'panel.filesSync.auto';
const SUMMARY_KEY = 'panel.filesSync.summary';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw) as T;
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* нет места */
  }
}

function readMeta(): SyncMap {
  const m = readJson<SyncMap>(META_KEY, {});
  return m && typeof m === 'object' ? m : {};
}

function saveMeta(m: SyncMap): void {
  writeJson(META_KEY, m);
}

function readPending(): string[] {
  const a = readJson<unknown>(DEL_KEY, []);
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
}

function savePending(ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(DEL_KEY, JSON.stringify(ids));
    else localStorage.removeItem(DEL_KEY);
  } catch {
    /* нет места */
  }
}

function sigOf(f: { updatedAt: number; size: number; name: string }): string {
  return f.updatedAt + '|' + f.size + '|' + f.name;
}

function autoPref(): boolean {
  return localStorage.getItem(AUTO_KEY) !== '0';
}

function toLocalInfo(f: StoredFile): LocalFileInfo {
  return {
    id: f.id,
    name: f.name,
    mime: f.mime,
    kind: f.kind,
    size: f.size,
    source: f.source,
    projectId: f.projectId,
    projectTitle: f.projectTitle,
    updatedAt: f.updatedAt,
    createdAt: f.createdAt
  };
}

function readSummary(): FileSyncSummary | null {
  const s = readJson<FileSyncSummary | null>(SUMMARY_KEY, null);
  return s && typeof s.cloudCount === 'number' ? s : null;
}

function saveSummary(s: FileSyncSummary): void {
  writeJson(SUMMARY_KEY, s);
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result ?? '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    fr.onerror = () => reject(fr.error ?? new Error('Не удалось прочитать файл'));
    fr.readAsDataURL(blob);
  });
}

async function sha256Hex(blob: Blob): Promise<string> {
  try {
    if (!crypto?.subtle) return '';
    const buf = await blob.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'application/octet-stream' });
}

async function apiReq<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  if (!token) throw new Error('Войди в облако, чтобы синхронизировать файлы');
  const hasBody = init.body !== undefined && init.body !== null && init.body !== '';
  const res = await fetch(getServerUrl() + path, {
    ...init,
    headers: {
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
      authorization: 'Bearer ' + token,
      ...(init.headers ?? {})
    }
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error('Сервер вернул непонятный ответ');
  }
  if (!res.ok) {
    const msg = String(data.message || data.error || 'Ошибка ' + res.status);
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

async function uploadFile(f: StoredFile): Promise<{ file: CloudFileMeta; used?: number }> {
  const data = await blobToBase64(f.blob);
  const sha = await sha256Hex(f.blob);
  return apiReq<{ file: CloudFileMeta; used?: number }>('/api/files/' + encodeURIComponent(f.id), {
    method: 'PUT',
    body: JSON.stringify({
      name: f.name,
      mime: f.mime,
      kind: f.kind,
      source: f.source,
      projectId: f.projectId,
      projectTitle: f.projectTitle,
      sha,
      clientUpdatedAt: f.updatedAt,
      data
    })
  });
}

export interface FilesSyncState {
  busy: boolean;
  done: number;
  total: number;
  current: string;
  lastError: string | null;
  auto: boolean;
  local: LocalFileInfo[];
  cloud: CloudFileMeta[];
  used: number;
  limit: number;
  summary: FileSyncSummary | null;
  setAuto(on: boolean): void;
  refresh(): Promise<void>;
  sync(): Promise<void>;
  uploadOne(id: string): Promise<void>;
  removeCloud(id: string): Promise<void>;
  removeEverywhere(id: string): Promise<void>;
}

let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let autoStarted = false;

export const useFilesSync = create<FilesSyncState>((set, get) => ({
  busy: false,
  done: 0,
  total: 0,
  current: '',
  lastError: null,
  auto: autoPref(),
  local: [],
  cloud: [],
  used: 0,
  limit: 0,
  summary: readSummary(),

  setAuto(on) {
    try {
      localStorage.setItem(AUTO_KEY, on ? '1' : '0');
    } catch {
      /* нет места */
    }
    set({ auto: on });
  },

  async refresh() {
    const local = (await listFiles()).map(toLocalInfo);
    set({ local });
    if (!getToken()) {
      set({ cloud: [], used: 0, limit: 0 });
      return;
    }
    try {
      const res = await apiReq<{ files: CloudFileMeta[]; used: number; limit: number }>('/api/files');
      set({ cloud: res.files ?? [], used: res.used ?? 0, limit: res.limit ?? 0 });
    } catch {
      /* сервер недоступен — показываем локальные файлы */
    }
  },

  async sync() {
    if (running) return;
    running = true;
    set({ busy: true, done: 0, total: 0, current: '', lastError: null });
    const errors: string[] = [];
    try {
      const files = await listFiles();
      const localInfos = files.map(toLocalInfo);
      const listRes = await apiReq<{ files: CloudFileMeta[]; used: number; limit: number }>('/api/files');
      const cloudMap = new Map((listRes.files ?? []).map((c) => [c.id, c]));
      const meta = readMeta();
      let pending = readPending();

      // 1. Удаления, сделанные на этом устройстве.
      const stillPending: string[] = [];
      for (const id of pending) {
        try {
          await apiReq('/api/files/' + encodeURIComponent(id), { method: 'DELETE' });
          delete meta[id];
          cloudMap.delete(id);
        } catch {
          stillPending.push(id);
        }
      }
      pending = stillPending;
      savePending(pending);

      // 2. Что загрузить: новые и изменённые локальные файлы.
      const todo: StoredFile[] = [];
      for (const f of files) {
        const srv = cloudMap.get(f.id);
        const m = meta[f.id];
        if (!srv || !m || m.sig !== sigOf(f)) todo.push(f);
      }
      // 3. Что скачать: файлы из облака, которых нет на устройстве.
      const localIds = new Set(files.map((f) => f.id));
      const toPull = [...cloudMap.values()].filter((c) => !localIds.has(c.id) && !pending.includes(c.id));
      set({ total: todo.length + toPull.length, local: localInfos });

      let used = listRes.used ?? 0;
      const limit = listRes.limit ?? 0;

      for (const f of todo) {
        set({ current: f.name });
        try {
          const res = await uploadFile(f);
          used = res.used ?? used;
          meta[f.id] = { sig: sigOf(f), at: Date.now() };
          if (res.file) cloudMap.set(f.id, { ...res.file, kind: res.file.kind || f.kind, source: res.file.source || f.source });
        } catch (e) {
          errors.push(f.name + ': ' + ((e as Error)?.message ?? 'не удалось отправить'));
        }
        set({ done: get().done + 1 });
      }

      for (const c of toPull) {
        set({ current: c.name });
        try {
          const got = await apiReq<{ file: CloudFileMeta & { data?: string } }>('/api/files/' + encodeURIComponent(c.id));
          const data = got.file?.data ?? '';
          if (!data) throw new Error('пустой ответ');
          const blob = base64ToBlob(data, c.mime);
          const rec: StoredFile = {
            id: c.id,
            name: c.name,
            mime: c.mime || 'application/octet-stream',
            kind: (c.kind || 'file') as StorageKind,
            size: blob.size,
            createdAt: c.createdAt || Date.now(),
            updatedAt: c.updatedAt || Date.now(),
            source: (c.source === 'export' ? 'export' : 'upload') as FileSource,
            projectId: c.projectId,
            projectTitle: c.projectTitle,
            blob
          };
          await restoreStoredFile(rec);
          meta[c.id] = { sig: sigOf(rec), at: Date.now() };
        } catch (e) {
          errors.push(c.name + ': ' + ((e as Error)?.message ?? 'не удалось скачать'));
        }
        set({ done: get().done + 1 });
      }

      saveMeta(meta);
      const localNow = (await listFiles()).map(toLocalInfo);
      const cloudNow = [...cloudMap.values()];
      const summary: FileSyncSummary = {
        at: Date.now(),
        localCount: localNow.length,
        cloudCount: cloudNow.length,
        synced: localNow.filter((f) => cloudMap.has(f.id)).length,
        used,
        limit
      };
      saveSummary(summary);
      const lastError = errors.length ? errors.slice(0, 3).join(' · ') : null;
      set({
        local: localNow,
        cloud: cloudNow,
        used,
        limit,
        summary,
        lastError,
        current: '',
        done: get().total
      });
    } catch (e) {
      set({ lastError: (e as Error)?.message ?? 'Синхронизация не удалась' });
    } finally {
      running = false;
      set({ busy: false });
    }
  },

  async uploadOne(id) {
    const f = (await listFiles()).find((x) => x.id === id);
    if (!f) return;
    set({ busy: true, lastError: null, current: f.name });
    try {
      const res = await uploadFile(f);
      const meta = readMeta();
      meta[f.id] = { sig: sigOf(f), at: Date.now() };
      saveMeta(meta);
      const cloud = get().cloud.filter((c) => c.id !== f.id);
      cloud.push(res.file);
      set({ cloud, current: '', used: res.used ?? get().used });
      await get().refresh();
      const st = get();
      const cloudIds = new Set(st.cloud.map((c) => c.id));
      const summary: FileSyncSummary = {
        at: Date.now(),
        localCount: st.local.length,
        cloudCount: st.cloud.length,
        synced: st.local.filter((x) => cloudIds.has(x.id)).length,
        used: res.used ?? st.used,
        limit: st.limit
      };
      saveSummary(summary);
      set({ summary });
    } catch (e) {
      set({ lastError: f.name + ': ' + ((e as Error)?.message ?? 'не удалось отправить') });
    } finally {
      set({ busy: false });
    }
  },

  async removeCloud(id) {
    set({ busy: true, lastError: null });
    try {
      const res = await apiReq<{ used?: number; limit?: number }>('/api/files/' + encodeURIComponent(id), {
        method: 'DELETE'
      });
      const meta = readMeta();
      delete meta[id];
      saveMeta(meta);
      const pending = readPending().filter((x) => x !== id);
      savePending(pending);
      set({ cloud: get().cloud.filter((c) => c.id !== id), current: '' });
      await get().refresh();
      const st = get();
      const cloudIds = new Set(st.cloud.map((c) => c.id));
      const summary: FileSyncSummary = {
        at: Date.now(),
        localCount: st.local.length,
        cloudCount: st.cloud.length,
        synced: st.local.filter((f) => cloudIds.has(f.id)).length,
        used: res.used ?? st.used,
        limit: res.limit ?? st.limit
      };
      saveSummary(summary);
      set({ summary, used: summary.used, limit: summary.limit });
    } catch (e) {
      set({ lastError: (e as Error)?.message ?? 'Не удалось удалить файл из облака' });
    } finally {
      set({ busy: false });
    }
  },

  async removeEverywhere(id) {
    await deleteFile(id);
    await get().removeCloud(id);
  }
}));

/** Запланировать фоновую синхронизацию (схлопывает частые вызовы в один). */
export function scheduleFilesSync(delay = 1500): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const st = useFilesSync.getState();
    if (running || st.busy) return;
    if (!getToken() || !st.auto) return;
    void st.sync();
  }, delay);
}

/**
 * Включает фоновую синхронизацию файлов: после экспорта/загрузки, при возврате
 * в окно и при появлении сети. Без входа в облако ничего не делает.
 */
export function startCloudFilesAutoSync(): void {
  if (autoStarted) return;
  autoStarted = true;
  onFilesChange(() => {
    if (running || useFilesSync.getState().busy) return;
    if (getToken() && autoPref()) scheduleFilesSync(1400);
  });
  onFileDeleted((id) => {
    if (!getToken()) return;
    const list = readPending();
    if (!list.includes(id)) {
      list.push(id);
      savePending(list);
    }
    scheduleFilesSync(600);
  });
  window.addEventListener('online', () => {
    if (getToken() && autoPref()) scheduleFilesSync(800);
  });
  if (getToken() && autoPref()) scheduleFilesSync(2500);
}
