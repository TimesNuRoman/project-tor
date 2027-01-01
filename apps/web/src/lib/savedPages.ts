/**
 * Сохранённые страницы и файлы, которые агент показал через show или сохранил
 * как живой проект (live save). Пишутся в проект (папка pages/ или указанный путь):
 * на диске сервера — напрямую, без сервера — в проект редактора. Путь и id
 * возвращаются агенту, чтобы он мог переоткрыть и поправить свою работу,
 * а не искать файл по диску.
 */
import { storageFileName } from '@panel/core';
import { useDevStudio, awaitDevPush } from './devStudio';
import { ensureDevServer } from './devTool';
import { wsServerFs } from './wsApi';
import { scheduleMapSync } from './projectMap';

export interface SavedPage {
  ok: boolean;
  /** Путь внутри проекта (например pages/pult.html). */
  relPath?: string;
  /** Абсолютный путь на диске (если папка проекта известна). */
  absPath?: string;
  where?: 'disk' | 'project';
  bytes?: number;
  error?: string;
}

export interface SavedPageRec {
  relPath: string;
  absPath?: string;
  kind: 'page' | 'file' | 'live';
  title?: string;
  liveId?: string;
  at: number;
}

const LS_PAGES = 'panel.savedPages.v1';

function stripBad(s: string): string {
  return String(s ?? '')
    .replace(/[\u0000-\u001f<>:"|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Безопасный путь внутри проекта: без .., без абсолютных путей и дисков. */
export function safeProjectPath(raw: string): string {
  const parts = String(raw ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => stripBad(p))
    .map((p) => p.replace(/^\.+/, '').replace(/[. ]+$/g, ''))
    .filter((p) => p && p !== '.' && p !== '..');
  return parts.join('/');
}

function onDiskPath(dir: string, rel: string): string {
  const clean = String(dir || '').replace(/[\\/]+$/, '');
  return clean ? clean + '/' + rel.replace(/^\/+/, '') : rel;
}

/** Абсолютный путь файла проекта (если папка проекта известна). */
export function absProjectPath(rel: string): string {
  try {
    const st = useDevStudio.getState();
    return st.dir ? onDiskPath(st.dir, rel) : rel;
  } catch {
    return rel;
  }
}

/**
 * Сохранить страницу/текстовый файл в проект. Возвращает относительный и абсолютный путь.
 * Имя без папки кладётся в dir (по умолчанию pages/); путь с папкой или pathHint используется как есть.
 */
export async function savePageFile(input: {
  name?: string;
  path?: string;
  dir?: string;
  content: string;
  title?: string;
  ext?: string;
}): Promise<SavedPage> {
  const content = String(input.content ?? '');
  if (!content) return { ok: false, error: 'пустое содержимое файла' };
  const dir = safeProjectPath(input.dir || 'pages') || 'pages';
  let rel = '';
  const hintRaw = String(input.path ?? '').trim();
  const nameRaw = String(input.name ?? '').trim();
  if (hintRaw) {
    rel = safeProjectPath(hintRaw);
  } else if (nameRaw.includes('/') || nameRaw.includes('\\')) {
    rel = safeProjectPath(nameRaw);
  } else {
    const base = storageFileName(nameRaw || 'page' + (input.ext || '.html'), 'page' + (input.ext || '.html'));
    rel = safeProjectPath(dir + '/' + base);
  }
  if (!rel) return { ok: false, error: 'некорректный путь файла' };
  if (input.ext && !/\.[a-z0-9]{1,8}$/i.test(rel)) rel += input.ext;
  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(content).length;
  } catch {
    bytes = content.length;
  }
  try {
    await ensureDevServer();
  } catch {
    /* работаем без сервера — сохраним в проект редактора */
  }
  const st = useDevStudio.getState();
  if (st.server === 'on' && st.remote && st.dir) {
    try {
      await wsServerFs(st.pid, { op: 'write', path: rel, content });
      scheduleMapSync(600);
      return { ok: true, relPath: rel, absPath: onDiskPath(st.dir, rel), where: 'disk', bytes };
    } catch (e) {
      /* попробуем сохранить в проект редактора ниже */
      const msg = String((e as Error)?.message || e).slice(0, 160);
      const fallback = await saveIntoProject(rel, content, input.title);
      if (fallback.ok) return { ...fallback, error: 'на диск не записалось (' + msg + '), сохранено в проект редактора' };
      return { ok: false, error: 'на диск не записалось: ' + msg };
    }
  }
  return await saveIntoProject(rel, content, input.title);
}

async function saveIntoProject(rel: string, content: string, title?: string): Promise<SavedPage> {
  try {
    const cur = useDevStudio.getState();
    const existing = cur.project?.entries?.[rel];
    if (existing && existing.kind === 'dir') return { ok: false, error: 'путь занят папкой: ' + rel };
    if (!existing || existing.kind !== 'file' || existing.content !== content) {
      const err = cur.writeFile(rel, content, title || 'Файл: ' + rel);
      if (err) return { ok: false, error: err };
    }
    scheduleMapSync(600);
    let where: 'disk' | 'project' = 'project';
    const after = useDevStudio.getState();
    if (after.server === 'on') {
      try {
        await awaitDevPush();
        if (after.dir) where = 'disk';
      } catch {
        /* пусть останется в проекте редактора */
      }
    }
    let bytes = 0;
    try {
      bytes = new TextEncoder().encode(content).length;
    } catch {
      bytes = content.length;
    }
    return {
      ok: true,
      relPath: rel,
      absPath: after.dir ? onDiskPath(after.dir, rel) : rel,
      where,
      bytes
    };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e).slice(0, 160) };
  }
}

/* ---------------- список последних сохранённых страниц ---------------- */

export function recordSavedPage(rec: Omit<SavedPageRec, 'at'>): void {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PAGES) || '[]') as unknown;
    const list = Array.isArray(raw) ? (raw as SavedPageRec[]) : [];
    const next = [
      { ...rec, at: Date.now() },
      ...list.filter((x) => x && (x.liveId !== rec.liveId || x.relPath !== rec.relPath))
    ].slice(0, 60);
    localStorage.setItem(LS_PAGES, JSON.stringify(next));
  } catch {
    /* хранилище недоступно — не критично */
  }
}

export function listSavedPages(limit = 20): SavedPageRec[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PAGES) || '[]') as unknown;
    const list = Array.isArray(raw) ? (raw as SavedPageRec[]) : [];
    return list
      .filter((x) => !!x && typeof x.relPath === 'string')
      .slice(0, Math.max(1, Math.min(60, limit)))
      .map((x) => ({ ...x, absPath: x.absPath || absProjectPath(x.relPath) }));
  } catch {
    return [];
  }
}

/** Текст списка последних сохранённых страниц для агента. */
export function savedPagesText(limit = 20): string {
  const list = listSavedPages(limit);
  if (!list.length) return 'Сохранённых страниц и файлов пока нет.';
  return list
    .map(
      (x) =>
        '- ' +
        (x.title ? '«' + x.title + '» · ' : '') +
        (x.liveId ? 'id ' + x.liveId + ' · ' : '') +
        'файл: ' +
        (x.absPath || x.relPath) +
        (x.absPath && x.absPath !== x.relPath ? ' (в проекте: ' + x.relPath + ')' : '') +
        ' · ' +
        (x.kind === 'live' ? 'живой проект' : x.kind === 'page' ? 'страница' : 'файл') +
        ' · ' +
        new Date(x.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    )
    .join('\n');
}
