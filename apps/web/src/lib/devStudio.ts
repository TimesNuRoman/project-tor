/**
 * Состояние рабочей среды разработчика: проект (файлы и папки), история шагов
 * с откатом, черновик открытого файла с диффом, превью, консоль страницы и
 * подключение к серверу (файлы на диске, терминал, git, тесты).
 */
import { create } from 'zustand';
import {
  normalizeWsHistory,
  normalizeWsProject,
  wsBuildPreview,
  wsCommit,
  wsDelete,
  wsDiff,
  wsEmptyHistory,
  wsFiles,
  wsLint,
  wsDir,
  wsJoin,
  wsMkdir,
  wsMove,
  wsNormPath,
  wsRedo,
  wsRename,
  wsRollback,
  wsStarterProject,
  wsUndo,
  wsWriteFile,
  type WsChange,
  type WsDiffLine,
  type WsEntry,
  type WsHistory,
  type WsIssue,
  type WsPlan,
  type WsProject
} from '@panel/core';
import { useEditor } from '../state';
import { MOCK_PATHS, mockSnap, writeMockFile, type MockLinkInfo, type MockSnap } from './mockLink';
import { getToken } from './api';
import { hostToken } from './hostAuth';
import { wsHealth, wsServerFs, wsServerTree } from './wsApi';

export interface DevLog {
  id: number;
  kind: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
  at: number;
}

export interface DevPreview {
  html: string;
  ok: boolean;
  errors: WsIssue[];
  modules: string[];
  styles: string[];
}

export type DevServer = 'off' | 'checking' | 'on' | 'error';

const KEY = 'panel.devstudio.v1';
const SERVER_PID = 'dev';

function projectFromSnap(snap: MockSnap): WsProject {
  const entries: Record<string, WsEntry> = {};
  for (const f of snap.files) entries[f.path] = { kind: 'file', content: f.content };
  return { name: 'Макет', entries };
}

/** Стартовое состояние среды — текущий макет: файлы это исходник активного листа. */
export function devStarter(): { project: WsProject; history: WsHistory; active: string | null } {
  return { project: projectFromSnap(mockSnap()), history: wsEmptyHistory(), active: 'index.html' };
}

/** Старый демо-проект «Лендинг» из прошлых версий — заменяем на текущий макет. */
function isLegacyDemo(project: WsProject): boolean {
  return project.name === 'Лендинг' && !!project.entries['src/main.js'] && !!project.entries['package.json'];
}

/** Накладывает файлы активного листа макета на проект среды; связанные файлы помечает. */
function mergeMock(
  project: WsProject,
  linked: Record<string, 'rw' | 'ro'>,
  snap: MockSnap
): { project: WsProject; linked: Record<string, 'rw' | 'ro'> } {
  const entries = { ...project.entries };
  const nextLinked: Record<string, 'rw' | 'ro'> = {};
  // лист перестал быть кодовым — его связанные файлы убираем
  for (const p of MOCK_PATHS) {
    if (linked[p] && !snap.files.some((f) => f.path === p) && entries[p]?.kind === 'file') delete entries[p];
  }
  for (const f of snap.files) {
    const cur = entries[f.path];
    if (!cur || cur.kind !== 'file' || cur.content !== f.content) entries[f.path] = { kind: 'file', content: f.content };
    nextLinked[f.path] = f.mode;
  }
  return { project: { ...project, name: 'Макет', entries }, linked: nextLinked };
}

function sameEntries(a: Record<string, WsEntry>, b: Record<string, WsEntry>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = a[k];
    const y = b[k];
    if (!y || x.kind !== y.kind || x.content !== y.content) return false;
  }
  return true;
}

/** Правки связанных файлов сразу уходят в код активного листа макета. */
function pushLinkedToMock(project: WsProject, linked: Record<string, 'rw' | 'ro'>): void {
  for (const p of MOCK_PATHS) {
    if (linked[p] !== 'rw') continue;
    const e = project.entries[p];
    if (e && e.kind === 'file') writeMockFile(p, e.content);
  }
}

export function devProjectFiles(project: WsProject): Record<string, string> {
  return wsFiles(project);
}

function loadSaved(): { project: WsProject; history: WsHistory; active: string | null } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.project && raw.project.entries) {
      const project = normalizeWsProject(raw.project);
      const history = normalizeWsHistory(raw.history);
      const active = typeof raw.active === 'string' && project.entries[raw.active]?.kind === 'file' ? raw.active : null;
      if (Object.keys(project.entries).length && !isLegacyDemo(project)) return { project, history, active };
    }
  } catch {
    /* localStorage недоступен или данные битые — начнём с чистого проекта */
  }
  return devStarter();
}

function persist(project: WsProject, history: WsHistory, active: string | null): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ project, history, active }));
  } catch {
    /* переполнение localStorage не должно ронять правку */
  }
}

function derive(project: WsProject, mockHtml = ''): { preview: DevPreview; issues: WsIssue[] } {
  const out = wsBuildPreview(project);
  // index.html кодового листа — фрагмент <body> макета, ему не нужен <title>
  const issues = wsLint(project).filter((i) => !(i.message === 'нет <title>' && MOCK_PATHS.includes(i.path)));
  return {
    preview: { html: mockHtml || out.html, ok: out.ok, errors: out.errors, modules: out.modules, styles: out.styles },
    issues
  };
}

let logSeq = 1;

interface DevState {
  open: boolean;
  project: WsProject;
  history: WsHistory;
  active: string | null;
  /** Активный лист макета, с которым связана среда. */
  mock: MockLinkInfo;
  /** Страница активного листа для живого превью среды. */
  mockHtml: string;
  /** Связанные файлы листа: rw — правится в коде, ro — снимок блочного листа. */
  linked: Record<string, 'rw' | 'ro'>;
  /** Подтянуть файлы и превью из текущего макета (вызывается при изменениях документа). */
  syncFromMock: () => void;
  /** Черновик открытого файла (null — совпадает с сохранённым). */
  buffer: string | null;
  diff: WsDiffLine[] | null;
  issues: WsIssue[];
  preview: DevPreview;
  logs: DevLog[];
  server: DevServer;
  serverMsg: string;
  /** На сервере в папке проекта уже есть файлы: она главная, а не проект «Макет» в браузере. */
  remote: boolean;
  /** Папка проекта на диске сервера (как её видит терминал и git). */
  dir: string;
  pid: string;
  flash: string;
  openStudio: () => void;
  closeStudio: () => void;
  setFlash: (s: string) => void;
  select: (path: string) => void;
  setBuffer: (text: string) => void;
  previewDiff: () => void;
  hideDiff: () => void;
  applyBuffer: () => void;
  discardBuffer: () => void;
  /** Записать файл целиком (руками или агентом) отдельным шагом истории. */
  writeFile: (path: string, content: string, title?: string) => string | null;
  /** Перемотать историю на позицию cursor (0 — пусто, steps.length — всё применено). */
  jumpTo: (cursor: number) => void;
  createFile: (path: string, content?: string) => string | null;
  createFolder: (path: string) => string | null;
  renamePath: (path: string, name: string) => string | null;
  movePath: (path: string, to: string) => string | null;
  removePath: (path: string) => string | null;
  rollbackTo: (stepIndex: number) => void;
  undoStep: () => void;
  redoStep: () => void;
  refresh: () => void;
  pushLog: (kind: DevLog['kind'], text: string) => void;
  clearLogs: () => void;
  connectServer: () => Promise<void>;
  /** Перечитать папку проекта с сервера: если там есть файлы, работать с ними, а не с «Макетом». */
  syncFromServer: () => Promise<string | null>;
  disconnectServer: () => void;
  resetProject: () => void;
}

const initial = loadSaved();
const bootSnap = mockSnap();
const bootMerged = mergeMock(initial.project, {}, bootSnap);
const initDerived = derive(bootMerged.project, bootSnap.html);
/** Документ, с которым среда уже сверена (сравнение по ссылке — дешево). */
let syncedDoc: unknown = null;

/** Очередь отправки правок на сервер: шаги уходят строго по порядку. */
let pushChain: Promise<void> = Promise.resolve();

/** Дождаться, пока правки доедут до диска сервера (или сервер отвалился). */
export function awaitDevPush(): Promise<void> {
  return pushChain.catch(() => undefined);
}

/** Копирует изменения шага на сервер (если он подключён). */
function pushChanges(pid: string, changes: WsChange[]): void {
  const st = useDevStudio.getState();
  // В серверном режиме главные файлы — на диске: правки «Макета» их не перезаписывают.
  if (st.server !== 'on' || st.remote || !changes.length) return;
  pushChain = pushChain
    .then(async () => {
      for (const ch of changes) if (ch.after === null) await wsServerFs(pid, { op: 'delete', path: ch.path });
      for (const ch of changes) {
        if (ch.after === null) continue;
        if (ch.after.kind === 'dir') await wsServerFs(pid, { op: 'mkdir', path: ch.path });
        else await wsServerFs(pid, { op: 'write', path: ch.path, content: ch.after.content });
      }
    })
    .catch(() => {
      /* сервер пропал — редактор продолжает работать в браузере */
    });
}

/** На диске только файлы листа макета — это старая копия «Макета», а не отдельный проект. */
function isMockOnly(entries: { path: string; dir: boolean }[]): boolean {
  const files = entries.filter((e) => !e.dir);
  return files.every((e) => MOCK_PATHS.includes(e.path));
}

function remapActive(active: string | null, from: string, to: string): string | null {
  if (!active) return active;
  if (active === from) return to;
  if (active.startsWith(from + '/')) return to + active.slice(from.length);
  return active;
}

export const useDevStudio = create<DevState>((set, get) => {
  const commitPlan = (plan: WsPlan, title: string, nextActive?: string | null): string | null => {
    const st = get();
    if (!plan.ok) return plan.error || 'Не получилось';
    const r = wsCommit(st.project, st.history, plan, title);
    const d = derive(r.project, st.mockHtml);
    const act = nextActive === undefined ? st.active : nextActive;
    const active = act && r.project.entries[act]?.kind === 'file' ? act : null;
    set({
      project: r.project,
      history: r.history,
      active,
      buffer: null,
      diff: null,
      preview: d.preview,
      issues: d.issues
    });
    persist(r.project, r.history, active);
    pushChanges(`${st.pid}`, plan.changes);
    pushLinkedToMock(r.project, st.linked);
    return null;
  };

  return {
    open: false,
    project: bootMerged.project,
    history: initial.history,
    active: initial.active && bootMerged.project.entries[initial.active]?.kind === 'file' ? initial.active : 'index.html',
    mock: bootSnap.info,
    mockHtml: bootSnap.html,
    linked: bootMerged.linked,
    buffer: null,
    diff: null,
    issues: initDerived.issues,
    preview: initDerived.preview,
    logs: [],
    server: 'off',
    serverMsg: '',
    remote: false,
    dir: '',
    pid: SERVER_PID,
    flash: '',

    syncFromMock: () => {
      const doc = useEditor.getState().doc;
      if (doc === syncedDoc) return;
      syncedDoc = doc;
      const st = get();
      const snap = mockSnap(doc);
      const merged = mergeMock(st.project, st.linked, snap);
      const infoSame =
        snap.info.sheetId === st.mock.sheetId &&
        snap.info.sheetName === st.mock.sheetName &&
        snap.info.isCode === st.mock.isCode &&
        snap.info.sheetCount === st.mock.sheetCount &&
        snap.info.w === st.mock.w &&
        snap.info.h === st.mock.h;
      if (infoSame && snap.html === st.mockHtml && sameEntries(st.project.entries, merged.project.entries)) return;
      const entries = merged.project.entries;
      const keepActive = st.active && entries[st.active]?.kind === 'file' ? st.active : 'index.html';
      const actChanged = keepActive !== st.active;
      // если содержимое открытого файла изменилось в макете — буфер устарел
      let buffer = st.buffer;
      let diff = st.diff;
      if (!actChanged && keepActive && st.project.entries[keepActive]?.kind === 'file' && buffer !== null) {
        const before = st.project.entries[keepActive] as WsEntry;
        const after = entries[keepActive];
        if (after.kind === 'file' && after.content !== before.content) {
          buffer = null;
          diff = null;
        }
      }
      const d = derive(merged.project, snap.html);
      set({
        project: merged.project,
        linked: merged.linked,
        mock: snap.info,
        mockHtml: snap.html,
        active: keepActive,
        buffer: actChanged ? null : buffer,
        diff: actChanged ? null : diff,
        preview: d.preview,
        issues: d.issues
      });
      persist(merged.project, st.history, keepActive);
      if (st.server === 'on') {
        const changes: WsChange[] = [];
        for (const p of MOCK_PATHS) {
          const before = st.project.entries[p] ?? null;
          const after = entries[p] ?? null;
          if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ path: p, before, after });
        }
        pushChanges(st.pid, changes);
      }
    },
    openStudio: () => {
      get().syncFromMock();
      const d = derive(get().project, get().mockHtml);
      set({ open: true, preview: d.preview, issues: d.issues });
    },
    closeStudio: () => set({ open: false }),
    setFlash: (s) => set({ flash: s }),

    select: (path) => {
      const st = get();
      if (st.project.entries[path]?.kind !== 'file') return;
      set({ active: path, buffer: null, diff: null });
      persist(st.project, st.history, path);
    },
    setBuffer: (text) => set({ buffer: text }),
    previewDiff: () => {
      const st = get();
      if (!st.active || st.buffer === null) return;
      const saved = st.project.entries[st.active]?.kind === 'file' ? st.project.entries[st.active].content : '';
      set({ diff: wsDiff(saved, st.buffer) });
    },
    hideDiff: () => set({ diff: null }),
    discardBuffer: () => set({ buffer: null, diff: null }),

    applyBuffer: () => {
      const st = get();
      if (!st.active) return;
      if (st.linked[st.active] === 'ro') {
        set({ flash: 'Это снимок блочного листа — сначала «Перевести в код»', buffer: null, diff: null });
        return;
      }
      const text = st.buffer ?? (st.project.entries[st.active]?.kind === 'file' ? st.project.entries[st.active].content : '');
      const plan = wsWriteFile(st.project, st.active, text);
      if (!plan.ok) {
        set({ flash: plan.error || 'Не получилось' });
        return;
      }
      if (!plan.changes.length) {
        set({ buffer: null, diff: null });
        return;
      }
      const title = 'Правка: ' + st.active;
      const r = wsCommit(st.project, st.history, plan, title);
      const d = derive(r.project, st.mockHtml);
      set({
        project: r.project,
        history: r.history,
        buffer: null,
        diff: null,
        preview: d.preview,
        issues: d.issues,
        flash: 'Шаг «' + title + '» в истории'
      });
      persist(r.project, r.history, st.active);
      pushChanges(st.pid, plan.changes);
      pushLinkedToMock(r.project, st.linked);
    },

    writeFile: (path, content, title) => {
      const st = get();
      const norm = wsNormPath(path);
      if (norm && st.linked[norm] === 'ro') return 'Это снимок блочного листа — сначала «Перевести в код»';
      const plan = wsWriteFile(st.project, path, content);
      if (!plan.ok) return plan.error || 'Не получилось';
      if (!plan.changes.length) return null;
      return commitPlan(plan, title || 'Правка: ' + (norm || path), st.active ?? norm);
    },

    jumpTo: (cursor) => {
      const st = get();
      const total = st.history.steps.length;
      const target = Math.max(0, Math.min(total, Math.trunc(cursor)));
      if (target === st.history.cursor) return;
      let project = st.project;
      let history = st.history;
      if (target < history.cursor) {
        const r = wsRollback(project, history, target - 1);
        project = r.project;
        history = r.history;
      } else {
        while (history.cursor < target) {
          const nx = wsRedo(project, history);
          if (!nx.ok) break;
          project = nx.project;
          history = nx.history;
        }
      }
      const d = derive(project, st.mockHtml);
      const active = st.active && project.entries[st.active]?.kind === 'file' ? st.active : null;
      set({ project, history, active, buffer: null, diff: null, preview: d.preview, issues: d.issues });
      persist(project, history, active);
      pushLinkedToMock(project, st.linked);
      if (st.server === 'on') {
        const before = st.project.entries;
        const after = project.entries;
        const changes: WsChange[] = [];
        for (const path of Object.keys(before)) {
          if (!after[path]) changes.push({ path, before: before[path], after: null });
        }
        for (const path of Object.keys(after)) {
          const a = after[path];
          const b = before[path];
          if (!b || b.kind !== a.kind || (a.kind === 'file' && b.kind === 'file' && a.content !== b.content)) {
            changes.push({ path, before: b ?? null, after: a });
          }
        }
        pushChanges(st.pid, changes);
      }
    },

    createFile: (path, content = '') => {
      const st = get();
      const norm = wsNormPath(path);
      if (norm && st.linked[norm] === 'ro') return 'Это снимок блочного листа — сначала «Перевести в код»';
      return commitPlan(wsWriteFile(st.project, path, content), 'Создан файл: ' + path, norm);
    },
    createFolder: (path) => {
      const st = get();
      return commitPlan(wsMkdir(st.project, path), 'Папка: ' + path);
    },
    renamePath: (path, name) => {
      const st = get();
      const src = wsNormPath(path);
      if (!src) return 'Некорректный путь';
      if (st.linked[src]) return 'Файл листа макета — переименуйте лист в редакторе';
      const dest = wsJoin(wsDir(src), name);
      if (!dest) return 'Некорректное имя';
      const plan = wsRename(st.project, src, name);
      if (!plan.ok) return plan.error || 'Не получилось';
      return commitPlan(plan, 'Переименовано: ' + src + ' → ' + dest, remapActive(st.active, src, dest));
    },
    movePath: (path, to) => {
      const st = get();
      const src = wsNormPath(path);
      const dest = wsNormPath(to);
      if (!src || !dest) return 'Некорректный путь';
      if (st.linked[src]) return 'Файл листа макета — перенесите лист в редакторе';
      const plan = wsMove(st.project, src, dest);
      if (!plan.ok) return plan.error || 'Не получилось';
      return commitPlan(plan, 'Перенос: ' + src + ' → ' + dest, remapActive(st.active, src, dest));
    },
    removePath: (path) => {
      const st = get();
      if (st.linked[path]) return 'Файл листа макета — удалите лист в редакторе';
      const act = st.active && (st.active === path || st.active.startsWith(path + '/')) ? null : st.active;
      return commitPlan(wsDelete(st.project, path), 'Удалено: ' + path, act);
    },

    rollbackTo: (stepIndex) => {
      const st = get();
      const r = wsRollback(st.project, st.history, stepIndex);
      const d = derive(r.project, st.mockHtml);
      let active = st.active && r.project.entries[st.active]?.kind === 'file' ? st.active : null;
      // если открытый файл исчез — возьмём первый восстановленный файл
      if (!active) {
        const restored = r.project.entries;
        if (st.active) {
          for (let i = st.history.cursor - 1; i > stepIndex; i--) {
            for (const ch of st.history.steps[i].changes) {
              if (ch.path === st.active && ch.before && ch.before.kind === 'file') active = ch.path;
            }
          }
        }
        if (!active) active = Object.keys(restored).find((p) => restored[p].kind === 'file') ?? null;
      }
      set({ project: r.project, history: r.history, active, buffer: null, diff: null, preview: d.preview, issues: d.issues });
      persist(r.project, r.history, active);
      pushLinkedToMock(r.project, st.linked);
      // на сервер: всё, что реально вернулось/удалено
      const changes: WsChange[] = [];
      for (let i = st.history.cursor - 1; i > r.history.cursor - 1; i--) {
        for (const ch of st.history.steps[i].changes) changes.push({ path: ch.path, before: null, after: ch.before });
      }
      pushChanges(st.pid, changes);
    },

    undoStep: () => {
      const st = get();
      if (st.history.cursor <= 0) return;
      get().rollbackTo(st.history.cursor - 2);
    },
    redoStep: () => {
      const st = get();
      if (st.history.cursor >= st.history.steps.length) return;
      const step = st.history.steps[st.history.cursor];
      const r = wsRedo(st.project, st.history);
      const d = derive(r.project, st.mockHtml);
      const active = st.active && r.project.entries[st.active]?.kind === 'file' ? st.active : null;
      set({ project: r.project, history: r.history, active, buffer: null, diff: null, preview: d.preview, issues: d.issues });
      persist(r.project, r.history, active);
      pushChanges(st.pid, step.changes);
      pushLinkedToMock(r.project, st.linked);
    },

    refresh: () => {
      const d = derive(get().project, get().mockHtml);
      set({ preview: d.preview, issues: d.issues });
    },

    pushLog: (kind, text) => {
      const rec: DevLog = { id: logSeq++, kind, text: String(text ?? '').slice(0, 4000), at: Date.now() };
      const logs = get().logs.concat(rec);
      set({ logs: logs.length > 200 ? logs.slice(logs.length - 200) : logs });
    },
    clearLogs: () => set({ logs: [] }),

    connectServer: async () => {
      const st = get();
      set({ server: 'checking', serverMsg: '' });
      const alive = await wsHealth();
      if (!alive) {
        set({ server: 'error', serverMsg: 'Сервер не отвечает. Терминал, git и тесты работают в приложении Project Tor на компьютере (там сервер поднимается сам) или после «npm start» в папке server.' });
        return;
      }
      if (!getToken() && !(await hostToken())) {
        set({ server: 'error', serverMsg: 'Сервер отвечает, но нужен вход: вкладка «Проект» → регистрация или вход.' });
        return;
      }
      try {
        // Сначала смотрим, что уже лежит в папке проекта на диске сервера.
        // Если там настоящий проект (клон, файлы агента) — он и главный: ничего не затираем «Макетом».
        const tree = await wsServerTree(st.pid);
        const entries = Array.isArray(tree?.entries) ? tree.entries : [];
        const dir = String(tree?.dir ?? '');
        if (entries.some((e) => !e.dir) && !isMockOnly(entries)) {
          // на диске настоящий проект (клон, код) — он главный
          set({ server: 'on', serverMsg: 'подключён', remote: true, dir });
          return;
        }
        // папка пустая или в ней только старая копия «Макета» — переносим проект «Макет» на диск сервера
        const files = wsFiles(st.project);
        for (const ch of Object.keys(st.project.entries).filter((p) => st.project.entries[p].kind === 'dir')) {
          await wsServerFs(st.pid, { op: 'mkdir', path: ch });
        }
        for (const [path, content] of Object.entries(files)) {
          await wsServerFs(st.pid, { op: 'write', path, content });
        }
        set({ server: 'on', serverMsg: 'подключён', remote: false, dir });
      } catch (e) {
        set({ server: 'error', serverMsg: String((e as Error)?.message || e) });
      }
    },

    syncFromServer: async () => {
      const st = get();
      try {
        const tree = await wsServerTree(st.pid);
        const entries = Array.isArray(tree?.entries) ? tree.entries : [];
        const dir = String(tree?.dir ?? '');
        if (!entries.some((e) => !e.dir) || isMockOnly(entries)) {
          set({ server: 'on', serverMsg: 'подключён', remote: false, dir });
          return 'В папке проекта на сервере пока только файлы «Макета» или пусто' + (dir ? ' (' + dir + ')' : '') + '. Код проекта появится там после dev write или dev git op=clone url=… — тогда dev начнёт работать прямо с диском.';
        }
        set({ server: 'on', serverMsg: 'подключён', remote: true, dir });
        return null;
      } catch (e) {
        return String((e as Error)?.message || e);
      }
    },

    disconnectServer: () => set({ server: 'off', serverMsg: '', remote: false }),

    resetProject: () => {
      const snap = mockSnap();
      const merged = mergeMock(projectFromSnap(snap), {}, snap);
      const d = derive(merged.project, snap.html);
      set({
        project: merged.project,
        linked: merged.linked,
        mock: snap.info,
        mockHtml: snap.html,
        history: wsEmptyHistory(),
        active: 'index.html',
        buffer: null,
        diff: null,
        preview: d.preview,
        issues: d.issues,
        logs: [],
        flash: 'Среда синхронизирована с макетом'
      });
      persist(merged.project, wsEmptyHistory(), 'index.html');
    }
  };
});
