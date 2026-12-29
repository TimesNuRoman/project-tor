/**
 * Просмотр макета в интерактивном режиме браузера.
 *
 * Макет (текущая работа, локальный или облачный проект) открывается поверх
 * редактора в окне-браузере: лист в режиме кода — как живая страница со
 * скриптами, лист из блоков — статичной страницей. Листы макета становятся
 * «страницами» с историей назад/вперёд. Сам редактор и чат при этом остаются
 * смонтированными: генерация ответа не прерывается, а кнопка «Перечитать»
 * забирает свежую версию макета.
 */
import { create } from 'zustand';
import { previewPages, syncActiveSheet, type Document, type PreviewPage } from '@panel/core';
import { useEditor } from '../state';
import { api } from './api';
import { useCloud } from './cloud';
import { loadLocal, loadLocalProjectDoc, localActiveId, localProjects } from './persist';
import { saveLocal } from './persist';
import { trackFeatureUse } from './usageStats';

export type PreviewSource =
  | { kind: 'current' }
  | { kind: 'local'; id: string }
  | { kind: 'cloud'; id: string };

/** Как показывать страницу: вписать по ширине, телефон, планшет, ПК (ширина листа). */
export type PreviewWidth = 'auto' | 'fit' | 'phone' | 'tablet' | 'desktop';

export function previewSourceKey(src: PreviewSource): string {
  return src.kind === 'current' ? 'current' : src.kind + ':' + src.id;
}

export function parsePreviewSource(raw: string | null | undefined): PreviewSource | null {
  const t = String(raw ?? '').trim();
  if (!t || t === 'current') return t === 'current' ? { kind: 'current' } : null;
  if (t.startsWith('local:') && t.length > 6) return { kind: 'local', id: t.slice(6) };
  if (t.startsWith('cloud:') && t.length > 6) return { kind: 'cloud', id: t.slice(6) };
  return null;
}

/** Ссылка на автономную страницу просмотра (для новой вкладки и закладок). */
export function previewHash(src: PreviewSource, sheetId?: string): string {
  const q = new URLSearchParams();
  q.set('src', previewSourceKey(src));
  if (sheetId) q.set('sheet', sheetId);
  return '#/app/preview?' + q.toString();
}

export function parsePreviewHash(hash: string): { source: PreviewSource; sheetId?: string } | null {
  if (!hash.startsWith('#/app/preview')) return null;
  const i = hash.indexOf('?');
  if (i < 0) return { source: { kind: 'current' } };
  const q = new URLSearchParams(hash.slice(i + 1));
  const source = parsePreviewSource(q.get('src') ?? 'current');
  if (!source) return null;
  return { source, sheetId: q.get('sheet') || undefined };
}

function friendlyError(e: unknown): string {
  const err = e as Error & { data?: { error?: string } };
  const msg = String(err?.message ?? '');
  const code = String(err?.data?.error ?? '');
  if (/failed to fetch|network|load failed|fetch/i.test(msg)) {
    return 'Нет связи с сервером. Проверь интернет и адрес сервера в настройках.';
  }
  if (code === 'unauthorized' || /unauthorized|401/i.test(msg)) {
    return 'Нужно войти в аккаунт, чтобы открыть облачный проект.';
  }
  if (code === 'not_found' || /404|not found/i.test(msg)) {
    return 'Проект не найден на сервере — возможно, он удалён.';
  }
  return msg || 'Не удалось открыть макет';
}

function currentTitle(): string {
  const cl = useCloud.getState();
  if (cl.projectId) return cl.projects.find((p) => p.id === cl.projectId)?.title ?? 'Текущий макет';
  const loc = localActiveId();
  if (loc) return localProjects().find((p) => p.id === loc)?.title ?? 'Текущий макет';
  return 'Текущий макет';
}

async function loadSource(source: PreviewSource): Promise<{ doc: Document; title: string }> {
  if (source.kind === 'current') {
    let cur = syncActiveSheet(useEditor.getState().doc);
    const hasContent = (d: Document) =>
      d.nodes.length > 0 || (d.sheets ?? []).some((s) => !!s.code && (s.code.html || s.code.css || s.code.js));
    // Новая вкладка/перезагрузка: редактор мог ещё не гидратироваться из базы.
    if (!hasContent(cur)) {
      const saved = await loadLocal();
      if (saved && hasContent(saved)) cur = syncActiveSheet(saved);
    }
    return { doc: cur, title: currentTitle() };
  }
  if (source.kind === 'local') {
    const doc = await loadLocalProjectDoc(source.id);
    if (!doc) throw new Error('Локальный проект не найден в этом браузере');
    const title = localProjects().find((p) => p.id === source.id)?.title ?? 'Макет';
    return { doc, title };
  }
  const res = await api.loadProject(source.id);
  const doc = res?.project?.doc;
  if (!doc) throw new Error('Сервер не отдал макет проекта');
  return { doc, title: res.project.title || 'Макет' };
}

function pickSheet(doc: Document, pages: PreviewPage[], want?: string): string {
  if (want && pages.some((p) => p.id === want)) return want;
  const active = pages.find((p) => p.id === doc.activeSheetId);
  return active?.id ?? pages[0]?.id ?? '';
}

interface PreviewState {
  open: boolean;
  source: PreviewSource;
  doc: Document | null;
  title: string;
  pages: PreviewPage[];
  sheetId: string;
  history: string[];
  hIndex: number;
  loading: boolean;
  error: string;
  widthMode: PreviewWidth;
  reloadTick: number;

  openPreview(source?: PreviewSource, sheetId?: string): Promise<void>;
  reloadPreview(): Promise<void>;
  closePreview(): void;
  goSheet(id: string, push?: boolean): void;
  back(): void;
  forward(): void;
  setWidthMode(w: PreviewWidth): void;
}

let openSeq = 0;

export const useMockPreview = create<PreviewState>((set, get) => ({
  open: false,
  source: { kind: 'current' },
  doc: null,
  title: '',
  pages: [],
  sheetId: '',
  history: [],
  hIndex: -1,
  loading: false,
  error: '',
  widthMode: 'auto',
  reloadTick: 0,

  openPreview: async (source = { kind: 'current' }, sheetId) => {
    const seq = ++openSeq;
    set({
      open: true,
      source,
      doc: null,
      title: '',
      pages: [],
      sheetId: '',
      history: [],
      hIndex: -1,
      loading: true,
      error: '',
      widthMode: 'auto',
      reloadTick: 0
    });
    try {
      const { doc, title } = await loadSource(source);
      if (seq !== openSeq || !get().open) return;
      const d = syncActiveSheet(doc);
      const pages = previewPages(d);
      const sid = pickSheet(d, pages, sheetId);
      set({
        doc: d,
        title,
        pages,
        sheetId: sid,
        history: sid ? [sid] : [],
        hIndex: sid ? 0 : -1,
        loading: false,
        error: '',
        widthMode: 'auto',
        reloadTick: 1
      });
    } catch (e) {
      if (seq !== openSeq || !get().open) return;
      set({ loading: false, error: friendlyError(e), doc: null, pages: [] });
    }
  },

  reloadPreview: async () => {
    const { source, sheetId } = get();
    const seq = ++openSeq;
    if (!get().doc) {
      await get().openPreview(source, sheetId);
      return;
    }
    try {
      const { doc, title } = await loadSource(source);
      if (seq !== openSeq || !get().open) return;
      const d = syncActiveSheet(doc);
      const pages = previewPages(d);
      const sid = pickSheet(d, pages, sheetId);
      const same = sid === sheetId;
      set((s) => ({
        doc: d,
        title,
        pages,
        sheetId: sid,
        history: same ? s.history : sid ? [sid] : [],
        hIndex: same ? s.hIndex : sid ? 0 : -1,
        loading: false,
        error: '',
        reloadTick: s.reloadTick + 1
      }));
    } catch (e) {
      if (seq !== openSeq || !get().open) return;
      set((s) => ({ error: friendlyError(e), reloadTick: s.reloadTick + 1 }));
    }
  },

  closePreview: () => {
    openSeq += 1;
    set({
      open: false,
      doc: null,
      pages: [],
      title: '',
      sheetId: '',
      history: [],
      hIndex: -1,
      loading: false,
      error: '',
      reloadTick: 0
    });
  },

  goSheet: (id, push = true) => {
    const { pages, history, hIndex, sheetId } = get();
    if (!pages.some((p) => p.id === id)) return;
    if (!push) {
      set({ sheetId: id });
      return;
    }
    if (sheetId === id) return;
    const list = history.slice(0, hIndex + 1);
    if (list[list.length - 1] !== id) list.push(id);
    set({ sheetId: id, history: list, hIndex: list.length - 1 });
  },

  back: () => {
    const { hIndex, history } = get();
    if (hIndex <= 0) return;
    const id = history[hIndex - 1];
    if (!id) return;
    set({ hIndex: hIndex - 1, sheetId: id });
  },

  forward: () => {
    const { hIndex, history } = get();
    if (hIndex < 0 || hIndex >= history.length - 1) return;
    const id = history[hIndex + 1];
    if (!id) return;
    set({ hIndex: hIndex + 1, sheetId: id });
  },

  setWidthMode: (widthMode) => set({ widthMode })
}));

/** Открыть текущий макет редактора в окне браузера (заодно сохраняем его для новой вкладки). */
export function openCurrentPreview(sheetId?: string): void {
  trackFeatureUse('preview:open');
  const doc = useEditor.getState().doc;
  void saveLocal(doc);
  void useMockPreview.getState().openPreview({ kind: 'current' }, sheetId);
}

/** Открыть макет проекта по источнику (из списка проектов, из адреса и т. п.). */
export function openPreviewSource(source: PreviewSource, sheetId?: string): void {
  void useMockPreview.getState().openPreview(source, sheetId);
}
