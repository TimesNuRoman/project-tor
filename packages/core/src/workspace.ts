/**
 * Рабочая среда разработчика: проект как настоящее дерево файлов и папок,
 * правки-диффы с историей и откатом, карта проекта, поиск и сборка превью
 * из модулей (ES-импорты) прямо в браузере.
 *
 * Всё здесь чистое: проект — обычный объект { name, entries }, история — массив
 * шагов с «до/после» для каждого файла. Поэтому шаг можно применить, откатить
 * в любую точку и повторить.
 */

import { faviconLinks, hasFaviconLink, siteFavicon } from './favicon';

export const WS_LIMITS = {
  /** Максимальный размер одного файла, символов. */
  fileBytes: 200000,
  /** Максимум файлов и папок в проекте. */
  files: 600,
  /** Максимальная длина пути. */
  pathLen: 220
};

export interface WsEntry {
  kind: 'file' | 'dir';
  /** Содержимое файла; у папки всегда пустая строка. */
  content: string;
}

export interface WsProject {
  name: string;
  /** Пути относительно корня проекта: 'src/main.js' → запись. */
  entries: Record<string, WsEntry>;
}

export interface WsChange {
  path: string;
  before: WsEntry | null;
  after: WsEntry | null;
}

export interface WsStep {
  id: string;
  at: number;
  title: string;
  changes: WsChange[];
}

export interface WsHistory {
  steps: WsStep[];
  /** Сколько шагов сейчас действует (остальные можно повторить). */
  cursor: number;
}

export interface WsPlan {
  ok: boolean;
  project: WsProject;
  changes: WsChange[];
  error?: string;
}

export interface WsIssue {
  path: string;
  line?: number;
  message: string;
  level?: 'error' | 'warn';
}

/* ============================ пути ============================ */

/**
 * Приводит путь к виду 'src/app.js'. Возвращает null, если путь недопустим:
 * пустой, абсолютный, с '..', с запрещёнными символами.
 */
export function wsNormPath(raw: unknown): string | null {
  let s = String(raw ?? '').trim().replace(/\\/g, '/');
  if (!s) return null;
  if (/^[a-zA-Z]:/.test(s)) return null;
  s = s.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  const out: string[] = [];
  for (const part of s.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null;
    if (/[<>:"|?*\u0000-\u001f]/.test(part)) return null;
    if (part.length > 120) return null;
    out.push(part);
  }
  if (!out.length) return null;
  const path = out.join('/');
  return path.length > WS_LIMITS.pathLen ? null : path;
}

/** Родительские папки пути: 'a/b/c.js' → ['a', 'a/b']. */
export function wsParents(path: string): string[] {
  const parts = path.split('/');
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'));
  return out;
}

export function wsBase(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? path : path.slice(i + 1);
}

export function wsDir(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** Соединяет папку и имя, проверяя путь. */
export function wsJoin(dir: string, name: string): string | null {
  const raw = dir ? dir + '/' + name : name;
  return wsNormPath(raw);
}

/* ============================ проект ============================ */

export function wsEmptyProject(name = 'Проект'): WsProject {
  return { name: name || 'Проект', entries: {} };
}

/** Только файлы: путь → содержимое. */
export function wsFiles(project: WsProject): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, e] of Object.entries(project.entries)) {
    if (e && e.kind === 'file') out[path] = e.content;
  }
  return out;
}

export function wsFileCount(project: WsProject): number {
  let n = 0;
  for (const e of Object.values(project.entries)) if (e && e.kind === 'file') n++;
  return n;
}

function fail(project: WsProject, error: string): WsPlan {
  return { ok: false, project, changes: [], error };
}

function cloneEntries(p: WsProject): Record<string, WsEntry> {
  return { ...p.entries };
}

/** Добавляет недостающие родительские папки, копит изменения. */
function ensureParents(
  entries: Record<string, WsEntry>,
  path: string,
  changes: WsChange[]
): string | null {
  for (const dir of wsParents(path)) {
    const e = entries[dir];
    if (e && e.kind === 'file') return dir;
    if (!e) {
      entries[dir] = { kind: 'dir', content: '' };
      changes.push({ path: dir, before: null, after: entries[dir] });
    }
  }
  return null;
}

/** Создаёт или обновляет файл (родительские папки появятся сами). */
export function wsWriteFile(project: WsProject, rawPath: string, content: string): WsPlan {
  const path = wsNormPath(rawPath);
  if (!path) return fail(project, 'Некорректный путь файла');
  if (project.entries[path]?.kind === 'dir') return fail(project, 'Это папка: ' + path);
  const text = String(content ?? '').replace(/\r\n?/g, '\n');
  if (text.length > WS_LIMITS.fileBytes) {
    return fail(project, 'Файл больше ' + Math.round(WS_LIMITS.fileBytes / 1000) + ' тыс. символов');
  }
  const entries = cloneEntries(project);
  const changes: WsChange[] = [];
  const badParent = ensureParents(entries, path, changes);
  if (badParent) return fail(project, 'Путь занят файлом: ' + badParent);
  const before = entries[path] ?? null;
  if (before && before.kind === 'file' && before.content === text) {
    return { ok: true, project, changes: [] };
  }
  if (!before && Object.keys(entries).length >= WS_LIMITS.files) {
    return fail(project, 'В проекте уже ' + WS_LIMITS.files + ' файлов и папок — это предел');
  }
  entries[path] = { kind: 'file', content: text };
  changes.push({ path, before, after: entries[path] });
  return { ok: true, project: { ...project, entries }, changes };
}

/** Создаёт папку (вложенные папки появятся сами). */
export function wsMkdir(project: WsProject, rawPath: string): WsPlan {
  const path = wsNormPath(rawPath);
  if (!path) return fail(project, 'Некорректный путь папки');
  const cur = project.entries[path];
  if (cur && cur.kind === 'file') return fail(project, 'Уже есть файл с таким путём: ' + path);
  if (cur) return { ok: true, project, changes: [] };
  const entries = cloneEntries(project);
  const changes: WsChange[] = [];
  const badParent = ensureParents(entries, path, changes);
  if (badParent) return fail(project, 'Путь занят файлом: ' + badParent);
  entries[path] = { kind: 'dir', content: '' };
  changes.push({ path, before: null, after: entries[path] });
  return { ok: true, project: { ...project, entries }, changes };
}

/** Удаляет файл или папку со всем содержимым. */
export function wsDelete(project: WsProject, rawPath: string): WsPlan {
  const path = wsNormPath(rawPath);
  if (!path) return fail(project, 'Некорректный путь');
  if (!project.entries[path]) return fail(project, 'Не найдено: ' + path);
  const entries = cloneEntries(project);
  const changes: WsChange[] = [];
  for (const p of Object.keys(entries).filter((k) => k === path || k.startsWith(path + '/')).sort()) {
    changes.push({ path: p, before: entries[p], after: null });
    delete entries[p];
  }
  return { ok: true, project: { ...project, entries }, changes };
}

/** Переносит или переименовывает файл либо папку (с содержимым). */
export function wsMove(project: WsProject, rawFrom: string, rawTo: string): WsPlan {
  const from = wsNormPath(rawFrom);
  const to = wsNormPath(rawTo);
  if (!from || !to) return fail(project, 'Некорректный путь');
  if (from === to) return { ok: true, project, changes: [] };
  const src = project.entries[from];
  if (!src) return fail(project, 'Не найдено: ' + from);
  if (to.startsWith(from + '/')) return fail(project, 'Нельзя перенести папку внутрь себя');
  const moving = Object.keys(project.entries)
    .filter((k) => k === from || k.startsWith(from + '/'))
    .sort((a, b) => b.length - a.length);
  const dest = new Map<string, string>();
  for (const p of moving) dest.set(p, to + p.slice(from.length));
  const entries = cloneEntries(project);
  for (const newPath of dest.values()) {
    if (entries[newPath]) return fail(project, 'Уже есть: ' + newPath);
  }
  for (const dir of wsParents(to)) {
    const e = entries[dir];
    if (e && e.kind === 'file' && !dest.has(dir)) return fail(project, 'Путь занят файлом: ' + dir);
  }
  const changes: WsChange[] = [];
  for (const p of moving) {
    changes.push({ path: p, before: entries[p], after: null });
    delete entries[p];
  }
  for (const dir of wsParents(to)) {
    if (!entries[dir]) {
      entries[dir] = { kind: 'dir', content: '' };
      changes.push({ path: dir, before: null, after: entries[dir] });
    }
  }
  for (const [oldPath, newPath] of dest) {
    const e = project.entries[oldPath];
    entries[newPath] = e;
    changes.push({ path: newPath, before: null, after: e });
  }
  return { ok: true, project: { ...project, entries }, changes };
}

/** Переименовывает файл или папку внутри той же родительской папки. */
export function wsRename(project: WsProject, rawPath: string, newName: string): WsPlan {
  const path = wsNormPath(rawPath);
  if (!path) return fail(project, 'Некорректный путь');
  const name = String(newName ?? '').trim();
  if (!name || /[\\/]/.test(name)) return fail(project, 'Имя не должно содержать слэшей');
  const parent = wsDir(path);
  const to = wsJoin(parent, name);
  if (!to) return fail(project, 'Некорректное имя');
  return wsMove(project, path, to);
}

/** Копирует файл или папку. */
export function wsCopy(project: WsProject, rawFrom: string, rawTo: string): WsPlan {
  const from = wsNormPath(rawFrom);
  const to = wsNormPath(rawTo);
  if (!from || !to) return fail(project, 'Некорректный путь');
  const src = project.entries[from];
  if (!src) return fail(project, 'Не найдено: ' + from);
  if (to.startsWith(from + '/')) return fail(project, 'Нельзя скопировать папку внутрь себя');
  const moving = Object.keys(project.entries)
    .filter((k) => k === from || k.startsWith(from + '/'))
    .sort();
  const entries = cloneEntries(project);
  const changes: WsChange[] = [];
  for (const dir of wsParents(to)) {
    const e = entries[dir];
    if (e && e.kind === 'file') return fail(project, 'Путь занят файлом: ' + dir);
    if (!e) {
      entries[dir] = { kind: 'dir', content: '' };
      changes.push({ path: dir, before: null, after: entries[dir] });
    }
  }
  for (const p of moving) {
    const newPath = to + p.slice(from.length);
    if (entries[newPath]) return fail(project, 'Уже есть: ' + newPath);
  }
  for (const p of moving) {
    const newPath = to + p.slice(from.length);
    const e = project.entries[p];
    entries[newPath] = e;
    changes.push({ path: newPath, before: null, after: e });
  }
  return { ok: true, project: { ...project, entries }, changes };
}

/* ============================ дерево ============================ */

export interface WsTreeRow {
  path: string;
  name: string;
  dir: boolean;
  depth: number;
  size: number;
  parent: string;
}

/** Плоское дерево для показа: папки раньше файлов, по алфавиту, с отступами. */
export function wsTree(project: WsProject): WsTreeRow[] {
  const children = new Map<string, string[]>();
  for (const path of Object.keys(project.entries)) {
    const parent = wsDir(path);
    const list = children.get(parent) ?? [];
    list.push(path);
    children.set(parent, list);
  }
  for (const list of children.values()) {
    list.sort((a, b) => {
      const ea = project.entries[a];
      const eb = project.entries[b];
      const da = ea?.kind === 'dir' ? 0 : 1;
      const db = eb?.kind === 'dir' ? 0 : 1;
      if (da !== db) return da - db;
      return wsBase(a).localeCompare(wsBase(b), 'ru');
    });
  }
  const out: WsTreeRow[] = [];
  const walk = (parent: string, depth: number) => {
    for (const path of children.get(parent) ?? []) {
      const e = project.entries[path];
      out.push({
        path,
        name: wsBase(path),
        dir: e.kind === 'dir',
        depth,
        size: e.kind === 'file' ? e.content.length : 0,
        parent
      });
      if (e.kind === 'dir') walk(path, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

/* ============================ дифф ============================ */

export interface WsDiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}

/** Построчный дифф через НОП (LCS). Для огромных текстов — грубая замена. */
export function wsDiff(oldText: string, newText: string): WsDiffLine[] {
  const a = String(oldText ?? '').replace(/\r\n?/g, '\n').split('\n');
  const b = String(newText ?? '').replace(/\r\n?/g, '\n').split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: WsDiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ kind: 'same', text: a[i] });
  const n = endA - start;
  const m = endB - start;
  if (n && m && n * m > 1500000) {
    for (let i = start; i < endA; i++) out.push({ kind: 'del', text: a[i] });
    for (let j = start; j < endB; j++) out.push({ kind: 'add', text: b[j] });
  } else if (n || m) {
    const w = m + 1;
    const dp = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] =
          a[start + i] === b[start + j]
            ? dp[(i + 1) * w + j + 1] + 1
            : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[start + i] === b[start + j]) {
        out.push({ kind: 'same', text: a[start + i] });
        i++;
        j++;
      } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
        out.push({ kind: 'del', text: a[start + i] });
        i++;
      } else {
        out.push({ kind: 'add', text: b[start + j] });
        j++;
      }
    }
    while (i < n) out.push({ kind: 'del', text: a[start + i++] });
    while (j < m) out.push({ kind: 'add', text: b[start + j++] });
  }
  for (let i = endA; i < a.length; i++) out.push({ kind: 'same', text: a[i] });
  return out;
}

export function wsDiffStat(lines: WsDiffLine[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const l of lines) {
    if (l.kind === 'add') add++;
    else if (l.kind === 'del') del++;
  }
  return { add, del };
}

/* ============================ история ============================ */

export function wsEmptyHistory(): WsHistory {
  return { steps: [], cursor: 0 };
}

function applySide(p: WsProject, changes: WsChange[], side: 'before' | 'after'): WsProject {
  const entries = cloneEntries(p);
  const ordered = side === 'before' ? [...changes].reverse() : changes;
  for (const ch of ordered) {
    const e = side === 'before' ? ch.before : ch.after;
    if (e) entries[ch.path] = e;
    else delete entries[ch.path];
  }
  return { ...p, entries };
}

/** Записывает шаг в историю (обрезая «будущее» после отката). */
export function wsRecordStep(
  history: WsHistory,
  title: string,
  changes: WsChange[],
  now = Date.now(),
  id?: string
): WsHistory {
  if (!changes.length) return history;
  const steps = history.steps.slice(0, history.cursor);
  const stepId = id ?? 's' + (history.cursor + 1);
  steps.push({ id: stepId, at: now, title: title || 'Правка', changes });
  return { steps, cursor: steps.length };
}

/** Применяет план как новый шаг истории. */
export function wsCommit(
  project: WsProject,
  history: WsHistory,
  plan: WsPlan,
  title: string,
  now = Date.now()
): { project: WsProject; history: WsHistory } {
  if (!plan.ok) return { project, history };
  return { project: plan.project, history: wsRecordStep(history, title, plan.changes, now) };
}

/** Откатывает проект к состоянию после шага stepIndex (-1 — до первого шага). */
export function wsRollback(
  project: WsProject,
  history: WsHistory,
  stepIndex: number
): { project: WsProject; history: WsHistory } {
  const target = Math.max(-1, Math.min(history.cursor - 1, Math.trunc(stepIndex)));
  let p = project;
  for (let i = history.cursor - 1; i > target; i--) {
    p = applySide(p, history.steps[i].changes, 'before');
  }
  return { project: p, history: { ...history, cursor: target + 1 } };
}

/** Шаг назад (как Ctrl+Z). */
export function wsUndo(
  project: WsProject,
  history: WsHistory
): { ok: boolean; project: WsProject; history: WsHistory } {
  if (history.cursor <= 0) return { ok: false, project, history };
  const r = wsRollback(project, history, history.cursor - 2);
  return { ok: true, ...r };
}

/** Шаг вперёд после отката (как Ctrl+Shift+Z). */
export function wsRedo(
  project: WsProject,
  history: WsHistory
): { ok: boolean; project: WsProject; history: WsHistory } {
  if (history.cursor >= history.steps.length) return { ok: false, project, history };
  const step = history.steps[history.cursor];
  const p = applySide(project, step.changes, 'after');
  return { ok: true, project: p, history: { ...history, cursor: history.cursor + 1 } };
}

/* ============================ поиск и карта ============================ */

export interface WsMatch {
  path: string;
  line: number;
  text: string;
}

function lineAt(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

export interface WsGrepOptions {
  /** Искать по регулярному выражению (иначе — буквально). */
  regex?: boolean;
  /** Учитывать регистр (по умолчанию нет). */
  caseSensitive?: boolean;
  /** Максимум строк в ответе. */
  limit?: number;
  /** Только файлы с таким расширением (например 'js'). */
  ext?: string;
}

/** Поиск по всем файлам проекта: строки с совпадениями. */
export function wsGrep(project: WsProject, query: string, opts: WsGrepOptions = {}): WsMatch[] {
  const q = String(query ?? '');
  if (!q) return [];
  let re: RegExp;
  try {
    re = opts.regex
      ? new RegExp(q, opts.caseSensitive ? 'g' : 'gi')
      : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.caseSensitive ? 'g' : 'gi');
  } catch {
    return [];
  }
  const limit = Math.max(1, Math.min(500, opts.limit ?? 120));
  const out: WsMatch[] = [];
  for (const [path, content] of Object.entries(wsFiles(project)).sort(([a], [b]) => a.localeCompare(b))) {
    if (opts.ext && !path.endsWith('.' + opts.ext.replace(/^\./, ''))) continue;
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0;
      if (re.test(lines[i])) {
        out.push({ path, line: i + 1, text: lines[i].trim().slice(0, 220) });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

const JS_EXT = /\.(m?js|jsx|ts|tsx)$/i;

export interface WsDef {
  path: string;
  line: number;
  text: string;
}

/** Где определена функция/класс/переменная. */
export function wsFindDefinition(project: WsProject, name: string): WsDef | null {
  const nm = String(name ?? '').trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(nm)) return null;
  const re = new RegExp(
    '(?:^|[^\\w$.])(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function\\s*\\*?\\s*|class\\s+|(?:const|let|var)\\s+)' + nm + '(?![\\w$])'
  );
  for (const [path, content] of Object.entries(wsFiles(project))) {
    if (!JS_EXT.test(path)) continue;
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) return { path, line: i + 1, text: lines[i].trim().slice(0, 200) };
    }
  }
  return null;
}

/** Где используется имя (без самой строки определения). */
export function wsFindReferences(project: WsProject, name: string, limit = 80): WsMatch[] {
  const nm = String(name ?? '').trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(nm)) return [];
  const re = new RegExp('(?<![\\w$])' + nm + '(?![\\w$])');
  const def = wsFindDefinition(project, nm);
  const out: WsMatch[] = [];
  for (const [path, content] of Object.entries(wsFiles(project)).sort(([a], [b]) => a.localeCompare(b))) {
    if (!JS_EXT.test(path) && !path.endsWith('.html')) continue;
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      if (def && def.path === path && def.line === i + 1) continue;
      out.push({ path, line: i + 1, text: lines[i].trim().slice(0, 200) });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export interface WsImport {
  from: string;
  spec: string;
  /** Путь внутри проекта или null — внешний пакет. */
  to: string | null;
}

export interface WsExport {
  name: string;
  path: string;
  line: number;
}

export interface WsMap {
  files: number;
  entries: string[];
  imports: WsImport[];
  exports: WsExport[];
  scripts: Record<string, string>;
  /** Импорты, которые никуда не ведут. */
  missing: WsImport[];
}

/** Разрешает импорт относительно файла. Внешние пакеты → null. */
export function wsResolveImport(fromPath: string, spec: string, files: Record<string, string>): string | null {
  const raw = String(spec ?? '').trim();
  if (!raw) return null;
  if (!raw.startsWith('./') && !raw.startsWith('../') && !raw.startsWith('/')) return null;
  const base = raw.startsWith('/') ? [] : fromPath.split('/').slice(0, -1);
  const out: string[] = [];
  for (const seg of base.concat(raw.split('/'))) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!out.length) return null;
      out.pop();
      continue;
    }
    out.push(seg);
  }
  const p = out.join('/');
  if (!p) return null;
  if (files[p] !== undefined) return p;
  if (files[p + '.js'] !== undefined) return p + '.js';
  if (files[p + '.css'] !== undefined) return p + '.css';
  if (files[p + '/index.js'] !== undefined) return p + '/index.js';
  return p;
}

function isRelativeSpec(spec: string): boolean {
  return spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/');
}

const IMPORT_RE = /^[ \t]*(?:import|export)\s+(?:[^;'"]*?\s+from\s+)?['"]([^'"]+)['"]|^[ \t]*import\s*['"]([^'"]+)['"]/gm;

/** Карта проекта: файлы, импорты, экспорты, скрипты package.json, битые импорты. */
export function wsProjectMap(project: WsProject): WsMap {
  const files = wsFiles(project);
  const paths = Object.keys(files).sort();
  const imports: WsImport[] = [];
  const exports: WsExport[] = [];
  const missing: WsImport[] = [];
  let scripts: Record<string, string> = {};
  const seen = new Set<string>();
  const addImport = (from: string, spec: string) => {
    const key = from + '\u0000' + spec;
    if (seen.has(key)) return;
    seen.add(key);
    const to = isRelativeSpec(spec) ? wsResolveImport(from, spec, files) : null;
    const imp: WsImport = { from, spec, to };
    imports.push(imp);
    if (isRelativeSpec(spec) && (!to || files[to] === undefined)) missing.push(imp);
  };
  for (const path of paths) {
    const content = files[path];
    if (JS_EXT.test(path)) {
      IMPORT_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = IMPORT_RE.exec(content))) {
        const spec = m[1] ?? m[2];
        if (spec) addImport(path, spec);
      }
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const re = /^[ \t]*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|let|var)\s+([\w$]+)/g;
        let em: RegExpExecArray | null;
        while ((em = re.exec(ln))) exports.push({ name: em[2], path, line: i + 1 });
        const re2 = /^[ \t]*export\s+(?:default\b|\{([^}]+)\})/;
        const em2 = re2.exec(ln);
        if (em2) {
          if (/default/.test(em2[0])) exports.push({ name: 'default', path, line: i + 1 });
          else {
            for (const part of em2[1].split(',')) {
              const mm = /^\s*([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part);
              if (mm) exports.push({ name: mm[2] || mm[1], path, line: i + 1 });
            }
          }
        }
      }
    } else if (/\.html?$/i.test(path)) {
      const re = /(?:src|href)\s*=\s*["']([^"'#?]+)["']/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(content))) {
        if (isRelativeSpec(m[1])) addImport(path, m[1]);
      }
    } else if (/\.css$/i.test(path)) {
      const re = /@import\s+(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*;?/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(content))) {
        if (isRelativeSpec(m[1])) addImport(path, m[1]);
      }
    }
    if (path === 'package.json') {
      try {
        const pkg = JSON.parse(content);
        if (pkg && typeof pkg.scripts === 'object' && pkg.scripts) {
          scripts = {};
          for (const [k, v] of Object.entries(pkg.scripts)) scripts[k] = String(v);
        }
      } catch {
        /* битый package.json покажет линтер */
      }
    }
  }
  // Точки входа: HTML-страницы и модули, которые никто не импортирует.
  const imported = new Set<string>();
  for (const im of imports) {
    if (im.to && files[im.to] !== undefined && JS_EXT.test(im.from)) imported.add(im.to);
  }
  const entries = paths.filter((p) => /\.html?$/i.test(p) || (JS_EXT.test(p) && !imported.has(p)));
  return { files: paths.length, entries, imports, exports, scripts, missing };
}

/* ============================ сборка превью ============================ */

export interface WsBuildOut {
  ok: boolean;
  html: string;
  /** Модули, попавшие в сборку. */
  modules: string[];
  styles: string[];
  errors: WsIssue[];
  warnings: string[];
}

function htmlAttr(attrs: string, name: string): string | null {
  const re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
  const m = re.exec(attrs);
  return m ? m[1] ?? m[2] ?? m[3] ?? '' : null;
}

function splitTop(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      cur += ch;
      if (ch === '\\') {
        cur += s[++i] ?? '';
        continue;
      }
      if (ch === q) q = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Имена, объявленные в export const|let|var ... (упрощённо, до конца оператора). */
function declNames(src: string, start: number): string[] {
  let depth = 0;
  let q = '';
  const segs: string[] = [];
  let cur = '';
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      cur += ch;
      if (ch === '\\') {
        cur += src[++i] ?? '';
        continue;
      }
      if (ch === q) q = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ';' && depth <= 0) break;
    if (ch === '\n' && depth <= 0) break;
    if (ch === ',' && depth === 0) {
      segs.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  segs.push(cur);
  const names: string[] = [];
  for (const seg of segs) {
    const m = /^\s*([A-Za-z_$][\w$]*)/.exec(seg);
    if (m) names.push(m[1]);
  }
  return names;
}

function namedPairs(inner: string): [string, string][] {
  const out: [string, string][] = [];
  for (const part of splitTop(inner)) {
    const m = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(part);
    if (m) out.push([m[1], m[2] || m[1]]);
  }
  return out;
}

interface ModOut {
  code: string;
  deps: string[];
  ok: boolean;
}

/** Переписывает ES-модуль в CommonJS-подобный вид для нашей мини-сборки. */
function transformModule(
  source: string,
  path: string,
  files: Record<string, string>,
  errors: WsIssue[]
): ModOut {
  const orig = source.replace(/\r\n?/g, '\n');
  let code = orig;
  const deps: string[] = [];
  const external = new Set<string>();
  let n = 0;

  const resolve = (spec: string): string | null => {
    if (!isRelativeSpec(spec)) {
      external.add(spec);
      return null;
    }
    const r = wsResolveImport(path, spec, files);
    if (!r || files[r] === undefined) {
      errors.push({ path, line: lineAt(orig, orig.indexOf(spec)), message: 'не найден модуль «' + spec + '»' });
      return null;
    }
    deps.push(r);
    return r;
  };

  const importLine = (clause: string | undefined, spec: string): string => {
    const target = resolve(spec);
    const req = target ? '__wsRequire(' + JSON.stringify(target) + ')' : '{}';
    const tmp = '__wsI' + ++n;
    const c = (clause ?? '').trim();
    if (!c) return target ? req + ';' : '';
    const parts: string[] = ['const ' + tmp + ' = ' + req + ';'];
    for (const part of splitTop(c)) {
      const ns = /^\*\s+as\s+([\w$]+)$/.exec(part);
      if (ns) {
        parts.push('const ' + ns[1] + ' = ' + tmp + ';');
        continue;
      }
      if (part.startsWith('{') && part.endsWith('}')) {
        const inner = part.slice(1, -1).trim();
        const pairs = namedPairs(inner);
        if (pairs.length) parts.push('const { ' + pairs.map(([a, b]) => (a === b ? a : a + ': ' + b)).join(', ') + ' } = ' + tmp + ';');
        continue;
      }
      if (/^[\w$]+$/.test(part)) {
        parts.push('const ' + part + ' = ' + tmp + '["default"];');
        continue;
      }
      parts.push('/* ws: не разобрал импорт: ' + part + ' */');
    }
    return parts.join(' ');
  };

  // 1. import ... from '...' и import '...'
  code = code.replace(
    /^[ \t]*import\s+(?:([^;'"]*?)\s+from\s+)?(['"])([^'"]+)\2\s*;?[ \t]*$/gm,
    (_m, clause: string | undefined, _q: string, spec: string) => importLine(clause, spec)
  );

  // 2. export ... from '...' (реэкспорт)
  const reexport = (what: string, spec: string): string => {
    const target = resolve(spec);
    const req = target ? '__wsRequire(' + JSON.stringify(target) + ')' : '{}';
    const star = /^\*\s+as\s+([\w$]+)$/.exec(what);
    if (star) return 'exports[' + JSON.stringify(star[1]) + '] = ' + req + ';';
    if (what === '*') {
      return '(function(){ var __wsS = ' + req + '; Object.keys(__wsS).forEach(function(k){ if (k !== "default" && !(k in exports)) exports[k] = __wsS[k]; }); })();';
    }
    const pairs = namedPairs(what.slice(1, -1));
    if (!pairs.length) return '';
    return (
      '(function(){ var __wsS = ' + req + '; ' +
      pairs.map(([a, b]) => 'exports[' + JSON.stringify(b) + '] = __wsS[' + JSON.stringify(a) + '];').join(' ') +
      ' })();'
    );
  };
  code = code.replace(
    /^[ \t]*export\s+(\*(?:\s+as\s+[\w$]+)?|\{[\s\S]*?\})\s+from\s+(['"])([^'"]+)\2\s*;?[ \t]*$/gm,
    (_m, what: string, _q: string, spec: string) => reexport(what.trim(), spec)
  );

  // 3. export { a, b as c } (локальный список)
  code = code.replace(
    /^[ \t]*export\s*\{([\s\S]*?)\}\s*;?[ \t]*$/gm,
    (_m, inner: string) =>
      namedPairs(inner)
        .map(([a, b]) => 'exports[' + JSON.stringify(b) + '] = ' + a + ';')
        .join(' ')
  );

  // 4. export default
  code = code.replace(/^[ \t]*export\s+default\s+/gm, 'exports["default"] = ');

  // 5. export function / class / const
  const exported: string[] = [];
  code = code.replace(/^[ \t]*export\s+(async\s+)?function\s+([\w$]+)/gm, (_m, a: string | undefined, name: string) => {
    exported.push(name);
    return (a ?? '') + 'function ' + name;
  });
  code = code.replace(/^[ \t]*export\s+class\s+([\w$]+)/gm, (_m, name: string) => {
    exported.push(name);
    return 'class ' + name;
  });
  {
    const reVar = /^[ \t]*export\s+(const|let|var)\s+/gm;
    let out = '';
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = reVar.exec(code))) {
      const declStart = m.index + m[0].length;
      for (const nm of declNames(code, declStart)) exported.push(nm);
      out += code.slice(last, m.index) + m[1] + ' ';
      last = declStart;
    }
    out += code.slice(last);
    code = out;
  }

  if (exported.length) {
    code +=
      '\n' +
      Array.from(new Set(exported))
        .map((nm) => 'exports[' + JSON.stringify(nm) + '] = ' + nm + ';')
        .join('\n') +
      '\n';
  }
  if (external.size) {
    for (const pkg of external) {
      errors.push({
        path,
        message: 'пакет «' + pkg + '» не подключён: в браузере он не установится — нужен npm install и локальный сервер (или убери импорт)'
      });
    }
  }
  let ok = true;
  try {
    new Function('module', 'exports', '__wsRequire', code);
  } catch (e) {
    ok = false;
    errors.push({ path, message: 'синтаксис: ' + ((e as Error)?.message || String(e)) });
  }
  return { code, deps, ok };
}

/** Собирает граф модулей от точки входа в один исполняемый скрипт. */
function bundleFrom(files: Record<string, string>, entry: string, errors: WsIssue[], warnings: string[]): { code: string; modules: string[] } {
  const order: string[] = [];
  const seen = new Set<string>();
  const defs: string[] = [];
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const src = files[path];
    if (src === undefined) return;
    const mod = transformModule(src, path, files, errors);
    if (mod.ok) order.push(path);
    for (const d of mod.deps) visit(d);
    if (mod.ok) {
      defs.push('__wsDef(' + JSON.stringify(path) + ', function(module, exports, __wsRequire){\n' + mod.code + '\n});');
    } else {
      warnings.push('Модуль не включён в сборку из-за ошибки: ' + path);
    }
  };
  visit(entry);
  const code = [
    '(function(){',
    '  var __wsM = Object.create(null), __wsC = Object.create(null);',
    '  function __wsDef(id, fn){ __wsM[id] = fn; }',
    '  function __wsRequire(id){',
    '    if (__wsC[id]) return __wsC[id].exports;',
    '    var m = __wsC[id] = { exports: {} };',
    '    var f = __wsM[id];',
    '    if (!f) { console.error("Модуль не найден: " + id); return m.exports; }',
    '    f(m, m.exports, __wsRequire);',
    '    return m.exports;',
    '  }',
    ...defs,
    '  __wsRequire(' + JSON.stringify(entry) + ');',
    '})();'
  ].join('\n');
  return { code, modules: order };
}

function inlineCss(files: Record<string, string>, cssPath: string, errors: WsIssue[], seen: Set<string>): string {
  if (seen.has(cssPath)) return '';
  seen.add(cssPath);
  const css = files[cssPath] ?? '';
  return css.replace(
    /@import\s+(?:url\(\s*)?(['"]?)([^"')\s]+)\1\s*\)?\s*;?/g,
    (_m, _q: string, spec: string) => {
      const r = wsResolveImport(cssPath, spec, files);
      if (!r || files[r] === undefined) {
        errors.push({ path: cssPath, message: 'не найден стиль «' + spec + '»' });
        return '';
      }
      return inlineCss(files, r, errors, seen);
    }
  );
}

/** Собирает index.html проекта: стили внутри, модули собраны, готово для srcdoc. */
export function wsBuildPreview(project: WsProject, entryPath = 'index.html'): WsBuildOut {
  const files = wsFiles(project);
  const errors: WsIssue[] = [];
  const warnings: string[] = [];
  const modules: string[] = [];
  const styles: string[] = [];
  const entry = wsNormPath(entryPath) ?? 'index.html';
  if (files[entry] === undefined) {
    errors.push({ path: entry, message: 'нет файла ' + entry });
    return { ok: false, html: '', modules, styles, errors, warnings };
  }
  let html = files[entry];

  html = html.replace(/<link\b([^>]*)>/gi, (m, attrs: string) => {
    const rel = (htmlAttr(attrs, 'rel') ?? '').toLowerCase();
    const href = htmlAttr(attrs, 'href') ?? '';
    if (!rel.split(/\s+/).includes('stylesheet') || !href) return m;
    if (/^(https?:)?\/\//i.test(href)) return m;
    const r = wsResolveImport(entry, href, files);
    if (!r || files[r] === undefined) {
      errors.push({ path: entry, line: lineAt(html, Math.max(0, html.indexOf(m))), message: 'не найден стиль «' + href + '»' });
      return m;
    }
    styles.push(r);
    return '<style data-ws-src="' + href + '">\n' + inlineCss(files, r, errors, new Set()) + '\n</style>';
  });

  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, attrs: string, _inner: string) => {
    const src = htmlAttr(attrs, 'src');
    if (!src) return m;
    if (/^(https?:)?\/\//i.test(src)) return m;
    const type = (htmlAttr(attrs, 'type') ?? '').toLowerCase();
    const r = wsResolveImport(entry, src, files);
    if (!r || files[r] === undefined) {
      errors.push({ path: entry, line: lineAt(html, Math.max(0, html.indexOf(m))), message: 'не найден скрипт «' + src + '»' });
      return m;
    }
    if (type === 'module') {
      const b = bundleFrom(files, r, errors, warnings);
      modules.push(...b.modules);
      return '<script data-ws-entry="' + src + '">\n' + b.code + '\n</script>';
    }
    return '<script>\n' + files[r] + '\n</script>';
  });

  // Значок вкладки: если в проекте своего нет — ставим значок с буквой названия.
  if (!hasFaviconLink(html)) {
    const t = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
    const title = (t ? t[1] : '').trim() || project.name || 'Сайт';
    const link = faviconLinks(siteFavicon(title));
    if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (h) => h + '\n' + link);
  }

  return { ok: errors.length === 0, html, modules, styles, errors, warnings };
}

/** Все замечания по проекту: сборка, package.json, мелочи. */
export function wsLint(project: WsProject): WsIssue[] {
  const out: WsIssue[] = [];
  const files = wsFiles(project);
  const build = wsBuildPreview(project);
  for (const e of build.errors) out.push({ ...e, level: e.level ?? 'error' });
  for (const w of build.warnings) out.push({ path: '', message: w, level: 'warn' });
  for (const [path, content] of Object.entries(files)) {
    if (path === 'package.json') {
      try {
        JSON.parse(content);
      } catch (e) {
        out.push({ path, line: 1, message: 'package.json не разбирается: ' + ((e as Error)?.message || ''), level: 'error' });
      }
    }
    if (/\.html?$/i.test(path) && !/<title[^>]*>[^<]+<\/title>/i.test(content)) {
      out.push({ path, message: 'нет <title>', level: 'warn' });
    }
  }
  for (const m of wsProjectMap(project).missing) {
    if (build.errors.some((e) => e.path === m.from && e.message.includes(m.spec))) continue;
    out.push({ path: m.from, message: 'импорт никуда не ведёт: ' + m.spec, level: 'error' });
  }
  return out;
}

/* ============================ стартовый проект ============================ */

/** Небольшой рабочий проект: HTML + CSS + два модуля JS с импортом. */
export function wsStarterProject(name = 'Лендинг'): WsProject {
  const files: Record<string, string> = {
    'index.html': [
      '<!doctype html>',
      '<html lang="ru">',
      '<head>',
      '  <meta charset="utf-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1" />',
      '  <title>Мой проект</title>',
      '  <link rel="stylesheet" href="./styles.css" />',
      '</head>',
      '<body>',
      '  <main class="wrap">',
      '    <h1>Проект готов к работе</h1>',
      '    <p class="lead">Это настоящий проект: HTML, CSS и модули JS лежат отдельными файлами.</p>',
      '    <button id="btn" class="btn">Нажми меня</button>',
      '    <p id="out" class="out"></p>',
      '  </main>',
      '  <script type="module" src="./src/main.js"></script>',
      '</body>',
      '</html>',
      ''
    ].join('\n'),
    'styles.css': [
      ':root { color-scheme: light; }',
      '* { box-sizing: border-box; }',
      'body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; background: #f6f4ef; color: #1b1b1f; }',
      '.wrap { max-width: 640px; margin: 0 auto; padding: 48px 20px; }',
      'h1 { font-size: 32px; line-height: 1.15; margin: 0 0 12px; }',
      '.lead { font-size: 17px; line-height: 1.5; color: #55525c; margin: 0 0 24px; }',
      '.btn { font: inherit; font-weight: 600; border: 0; border-radius: 10px; padding: 12px 20px; background: #2f6bff; color: #fff; cursor: pointer; }',
      '.btn:hover { background: #2356d6; }',
      '.out { margin: 18px 0 0; font-size: 18px; min-height: 24px; }',
      ''
    ].join('\n'),
    'src/main.js': [
      "import { add, plural } from './lib/format.js';",
      '',
      "const out = document.querySelector('#out');",
      "const btn = document.querySelector('#btn');",
      'let count = 0;',
      '',
      "btn.addEventListener('click', () => {",
      '  count = add(count, 1);',
      "  out.textContent = 'Нажато ' + count + ' ' + plural(count, ['раз', 'раза', 'раз']);",
      "  console.log('клик', count);",
      '});',
      '',
      "console.log('проект запущен');",
      ''
    ].join('\n'),
    'src/lib/format.js': [
      'export function add(a, b) {',
      '  return a + b;',
      '}',
      '',
      'export function plural(n, forms) {',
      '  const n10 = n % 10;',
      '  const n100 = n % 100;',
      "  if (n10 === 1 && n100 !== 11) return forms[0];",
      '  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];',
      '  return forms[2];',
      '}',
      ''
    ].join('\n'),
    'package.json': [
      '{',
      '  "name": "my-project",',
      '  "private": true,',
      '  "version": "1.0.0",',
      '  "type": "module",',
      '  "scripts": {',
      '    "dev": "vite",',
      '    "build": "vite build",',
      '    "test": "node --test"',
      '  }',
      '}',
      ''
    ].join('\n'),
    'README.md': ['# Мой проект', '', '- `index.html` — точка входа', '- `styles.css` — стили', '- `src/main.js` — логика, `src/lib/format.js` — модуль-помощник', ''].join('\n')
  };
  const entries: Record<string, WsEntry> = {};
  for (const [path, content] of Object.entries(files)) {
    for (const dir of wsParents(path)) entries[dir] = { kind: 'dir', content: '' };
    entries[path] = { kind: 'file', content };
  }
  return { name, entries };
}

/** Проверка формы проекта из хранилища (после перезагрузки/импорта). */
export function normalizeWsProject(raw: unknown): WsProject {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const entries: Record<string, WsEntry> = {};
  const src = o.entries && typeof o.entries === 'object' ? (o.entries as Record<string, unknown>) : {};
  for (const [rawPath, rawEntry] of Object.entries(src)) {
    const path = wsNormPath(rawPath);
    if (!path) continue;
    const e = (rawEntry && typeof rawEntry === 'object' ? rawEntry : {}) as Record<string, unknown>;
    const kind = e.kind === 'dir' ? 'dir' : 'file';
    const content = kind === 'file' ? String(e.content ?? '').slice(0, WS_LIMITS.fileBytes) : '';
    entries[path] = { kind, content };
  }
  for (const path of Object.keys(entries)) {
    const e = entries[path];
    if (e.kind !== 'file') continue;
    for (const dir of wsParents(path)) {
      if (!entries[dir] || entries[dir].kind === 'file') entries[dir] = { kind: 'dir', content: '' };
    }
  }
  return { name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : 'Проект', entries };
}

/** Проверка истории из хранилища. */
export function normalizeWsHistory(raw: unknown): WsHistory {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const steps: WsStep[] = [];
  const src = Array.isArray(o.steps) ? o.steps : [];
  for (const s of src) {
    const so = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const changes: WsChange[] = [];
    for (const c of Array.isArray(so.changes) ? so.changes : []) {
      const co = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const path = wsNormPath(co.path);
      if (!path) continue;
      const norm = (x: unknown): WsEntry | null => {
        if (!x || typeof x !== 'object') return null;
        const xo = x as Record<string, unknown>;
        const kind = xo.kind === 'dir' ? 'dir' : 'file';
        return { kind, content: kind === 'file' ? String(xo.content ?? '') : '' };
      };
      changes.push({ path, before: norm(co.before), after: norm(co.after) });
    }
    steps.push({
      id: String(so.id ?? 's' + (steps.length + 1)),
      at: Number(so.at) || 0,
      title: String(so.title ?? 'Правка').slice(0, 120),
      changes
    });
  }
  const cursor = Math.max(0, Math.min(steps.length, Math.trunc(Number(o.cursor ?? steps.length)) || 0));
  return { steps, cursor };
}
