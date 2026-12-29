import {
  activeSheetOf,
  codeFromPage,
  codeIsEmpty,
  listSheets,
  previewSheetHtml,
  setSheetCode,
  switchSheet,
  type Document,
  type SheetCode
} from '@panel/core';
import { useEditor } from '../state';

/**
 * Связка «макет ↔ среда разработки»: один и тот же проект.
 * Файлы среды — это исходник активного листа макета:
 *   index.html  = code.html (или снимок блочного листа, только чтение)
 *   styles.css  = code.css
 *   script.js   = code.js
 * Правка файла сразу обновляет лист макета, а правка макета — файлы и превью.
 */
export const MOCK_HTML = 'index.html';
export const MOCK_CSS = 'styles.css';
export const MOCK_JS = 'script.js';
export const MOCK_PATHS = [MOCK_HTML, MOCK_CSS, MOCK_JS];

export type MockFileMode = 'rw' | 'ro';

export interface MockFile {
  path: string;
  content: string;
  mode: MockFileMode;
}

export interface MockLinkInfo {
  sheetId: string;
  sheetName: string;
  /** Лист в режиме кода — файлы можно править. */
  isCode: boolean;
  sheetCount: number;
  /** Размер листа макета — по нему масштабируется живое превью среды. */
  w: number;
  h: number;
}

export interface MockSnap {
  info: MockLinkInfo;
  files: MockFile[];
  /** Страница активного листа для живого превью (тот же рендер, что «Смотреть в браузере»). */
  html: string;
}

/** Снимок связки с макетом: информация о листе, файлы-исходники и страница превью. */
export function mockSnap(doc: Document = useEditor.getState().doc): MockSnap {
  const sheets = listSheets(doc);
  const sheet = activeSheetOf(doc) ?? sheets[0];
  const code = sheet?.code && !codeIsEmpty(sheet.code) ? sheet.code : null;
  const sheetId = sheet?.id ?? 'sheet_1';
  const title = sheet?.name || 'Макет';
  const info: MockLinkInfo = {
    sheetId,
    sheetName: sheet?.name ?? 'Лист 1',
    isCode: !!code,
    sheetCount: sheets.length,
    w: Math.max(1, Math.round(Number(sheet?.w) || doc.size.w || 1200)),
    h: Math.max(1, Math.round(Number(sheet?.h) || doc.size.h || 800))
  };
  const html = previewSheetHtml(doc, sheetId, { title });
  const files: MockFile[] = code
    ? [
        { path: MOCK_HTML, content: String(code.html ?? ''), mode: 'rw' },
        { path: MOCK_CSS, content: String(code.css ?? ''), mode: 'rw' },
        { path: MOCK_JS, content: String(code.js ?? ''), mode: 'rw' }
      ]
    : [{ path: MOCK_HTML, content: html, mode: 'ro' }];
  return { info, files, html };
}

function partOf(path: string): 'html' | 'css' | 'js' | null {
  if (path === MOCK_HTML) return 'html';
  if (path === MOCK_CSS) return 'css';
  if (path === MOCK_JS) return 'js';
  return null;
}

/** Записывает файл в код активного листа макета. Ошибка, если лист собран из блоков. */
export function writeMockFile(path: string, content: string): string | null {
  const part = partOf(path);
  if (!part) return null;
  const st = useEditor.getState();
  const doc = st.doc;
  const sheet = activeSheetOf(doc);
  const code = sheet?.code && !codeIsEmpty(sheet.code) ? sheet.code : null;
  if (!sheet || !code) return 'Лист макета собран из блоков — сначала «Перевести в код»';
  if (String(code[part] ?? '') === content) return null;
  const next: SheetCode = {
    html: String(code.html ?? ''),
    css: String(code.css ?? ''),
    js: String(code.js ?? ''),
    [part]: content
  };
  st.commit(setSheetCode(doc, next, sheet.id), 'код: ' + path);
  return null;
}

/** Переводит активный лист макета из блоков в код (тот же HTML, что и в экспорте). */
export function convertActiveSheetToCode(): string | null {
  const st = useEditor.getState();
  const doc = st.doc;
  const sheet = activeSheetOf(doc);
  const page = previewSheetHtml(doc, sheet?.id, { title: sheet?.name || 'Макет' });
  const code = codeFromPage(page);
  if (!code.html && !code.css && !code.js) code.html = '<p>Пустой лист</p>';
  if (!code.html) code.html = '<div class="canvas"></div>';
  st.commit(setSheetCode(doc, code, sheet?.id), 'макет → код');
  return null;
}

/** Переключает активный лист макета — среда разработки переедет на его исходник. */
export function switchMockSheet(sheetId: string): void {
  const st = useEditor.getState();
  if (st.doc.activeSheetId === sheetId) return;
  st.commit(switchSheet(st.doc, sheetId), 'лист макета');
}
