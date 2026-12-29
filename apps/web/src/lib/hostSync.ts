/**
 * Синхронизация проектов между компьютером и телефоном.
 *
 * Проекты на компьютере лежат локально (IndexedDB). Личный сервер sidecar хранит
 * их копию под аккаунтом владельца — её видят телефон и другие устройства.
 * Здесь — фоновая синхронизация в обе стороны: новые и изменённые проекты
 * отправляются на сервер, правки с телефона забираются на компьютер, удаления
 * запоминаются надгробиями и не дают проектам «воскресать».
 */
import type { Document } from '@panel/core';
import { getServerUrl } from './api';
import { clearHostToken, hostToken } from './hostAuth';
import { hostApplyProject, hostRemoveProject, loadLocalProjectDoc, localProjects } from './persist';

interface SyncEntry {
  /** Последняя известная ревизия проекта на сервере. */
  rev: number;
  /** Время локального проекта (updated_at), которое соответствовало этой ревизии. */
  at: number;
}

type SyncMap = Record<string, SyncEntry>;
interface ServerProject {
  id: string;
  title: string;
  rev: number;
  updated_at: number;
  doc?: Document;
}

const META_KEY = 'panel.hostSync.meta';
const DEL_KEY = 'panel.hostSync.deletes';
let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let again = false;

function readMeta(): SyncMap {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || '{}') as unknown;
    return m && typeof m === 'object' ? (m as SyncMap) : {};
  } catch {
    return {};
  }
}

function saveMeta(m: SyncMap): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
  } catch {
    /* нет места */
  }
}

function readPending(): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(DEL_KEY) || '[]') as unknown;
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function savePending(ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(DEL_KEY, JSON.stringify(ids));
    else localStorage.removeItem(DEL_KEY);
  } catch {
    /* нет места */
  }
}

async function hostApi<T>(path: string, init: RequestInit = {}, retry = true): Promise<T | null> {
  const token = await hostToken();
  if (!token) return null;
  let res: Response;
  try {
    res = await fetch(getServerUrl() + path, {
      ...init,
      headers: {
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        authorization: 'Bearer ' + token,
        ...(init.headers ?? {})
      }
    });
  } catch {
    return null;
  }
  if (res.status === 401 && retry) {
    clearHostToken();
    await hostToken(true);
    return hostApi<T>(path, init, false);
  }
  if (!res.ok) return null;
  const text = await res.text();
  try {
    return (text ? JSON.parse(text) : {}) as T;
  } catch {
    return null;
  }
}

async function pushProject(lp: { id: string; title: string }, doc: Document): Promise<number | null> {
  const r = await hostApi<{ project?: { rev?: number } }>(
    '/api/host/projects/' + encodeURIComponent(lp.id),
    { method: 'POST', body: JSON.stringify({ title: lp.title, doc }) }
  );
  return r?.project?.rev ?? null;
}

async function pullProject(id: string): Promise<ServerProject | null> {
  const r = await hostApi<{ project?: ServerProject }>('/api/projects/' + encodeURIComponent(id));
  return r?.project?.doc ? r.project : null;
}

async function syncOnce(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const listRes = await hostApi<{ projects?: ServerProject[] }>('/api/projects');
    if (!listRes?.projects) return;
    const delsRes = await hostApi<{ deletes?: { id: string; deleted_at: number }[] }>('/api/host/deletes');
    if (!delsRes) return;
    const deletes = delsRes.deletes ?? [];
    const meta = readMeta();
    let pending = readPending();
    let changedLocals = false;

    // 1. Удаления, сделанные на этом компьютере, — отправляем на сервер.
    const stillPending: string[] = [];
    for (const id of pending) {
      const r = await hostApi<{ ok?: boolean }>('/api/host/projects/' + encodeURIComponent(id), { method: 'DELETE' });
      if (r?.ok) delete meta[id];
      else stillPending.push(id);
    }
    pending = stillPending;
    savePending(pending);

    const serverMap = new Map(listRes.projects.map((p) => [p.id, p]));
    const tombMap = new Map(deletes.map((d) => [d.id, d.deleted_at]));
    let locals = localProjects().slice();

    // 2. Удаления с других устройств (надгробия).
    for (const del of deletes) {
      if (pending.includes(del.id)) continue;
      const lp = locals.find((p) => p.id === del.id);
      if (!lp) {
        if (meta[del.id]) delete meta[del.id];
        continue;
      }
      const s = meta[del.id];
      // Локальную правку, сделанную заметно позже удаления, не теряем — вернём проект на сервер.
      if (s && lp.updated_at > del.deleted_at + 1500 && !serverMap.has(del.id)) {
        const doc = await loadLocalProjectDoc(lp.id);
        if (doc) {
          const rev = await pushProject(lp, doc);
          if (rev !== null) {
            meta[lp.id] = { rev, at: lp.updated_at };
            tombMap.delete(lp.id);
            serverMap.set(lp.id, { id: lp.id, title: lp.title, rev, updated_at: Date.now() });
            continue;
          }
        }
      }
      await hostRemoveProject(lp.id);
      delete meta[del.id];
      changedLocals = true;
      locals = locals.filter((p) => p.id !== del.id);
    }

    // 3. Локальные проекты: отправить новое/изменённое или забрать правку с телефона.
    for (const lp of locals) {
      const srv = serverMap.get(lp.id);
      const s = meta[lp.id];
      if (!srv) {
        if (tombMap.has(lp.id)) continue;
        const doc = await loadLocalProjectDoc(lp.id);
        if (!doc) continue;
        const rev = await pushProject(lp, doc);
        if (rev !== null) meta[lp.id] = { rev, at: lp.updated_at };
        continue;
      }
      const localChanged = !s || lp.updated_at !== s.at || lp.title !== srv.title;
      const serverChanged = !s || srv.rev !== s.rev;
      if (serverChanged && (!localChanged || srv.updated_at >= lp.updated_at)) {
        const got = await pullProject(lp.id);
        if (got?.doc) {
          await hostApplyProject(lp.id, got.title, got.doc, got.updated_at);
          meta[lp.id] = { rev: got.rev, at: got.updated_at };
          changedLocals = true;
        }
        continue;
      }
      if (localChanged) {
        const doc = await loadLocalProjectDoc(lp.id);
        if (!doc) continue;
        const rev = await pushProject(lp, doc);
        if (rev !== null) meta[lp.id] = { rev, at: lp.updated_at };
      }
    }

    // 4. Проекты, появившиеся на телефоне, — забираем на компьютер.
    for (const srv of listRes.projects) {
      if (locals.some((p) => p.id === srv.id)) continue;
      if (tombMap.has(srv.id)) continue;
      const got = await pullProject(srv.id);
      if (got?.doc) {
        await hostApplyProject(srv.id, got.title, got.doc, got.updated_at);
        meta[srv.id] = { rev: got.rev, at: got.updated_at };
        changedLocals = true;
      }
    }

    saveMeta(meta);
    if (changedLocals) window.dispatchEvent(new Event('panel:projects-updated'));
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleHostSync(400);
    }
  }
}

/** Запланировать синхронизацию (схлопывает частые вызовы в один). */
export function scheduleHostSync(delay = 900): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncOnce();
  }, delay);
}

/** Включает фоновую синхронизацию (в десктоп-приложении, после старта сервера). */
export function startHostSync(): void {
  if (started) return;
  started = true;
  window.addEventListener('panel:locals-changed', (ev) => {
    if (running) return;
    const d = (ev as CustomEvent<{ kind?: string; id?: string }>).detail;
    if (d?.kind === 'delete' && d.id) {
      const list = readPending();
      if (!list.includes(d.id)) {
        list.push(d.id);
        savePending(list);
      }
    }
    scheduleHostSync(1200);
  });
  window.addEventListener('focus', () => scheduleHostSync(600));
  window.addEventListener('online', () => scheduleHostSync(600));
  window.setInterval(() => scheduleHostSync(0), 15000);
  scheduleHostSync(700);
}

/** Синхронизировать прямо сейчас (например, по кнопке в настройках). */
export async function hostSyncNow(): Promise<void> {
  await syncOnce();
}
