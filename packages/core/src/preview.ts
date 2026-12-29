import type { Document, SheetCode } from './types';
import { activeSheetOf, codeDocument, codeIsEmpty } from './code';
import { listSheets, syncActiveSheet } from './sheets';
import { exportHtml } from './export/html';

/** Короткое описание листа для браузерного просмотра макета. */
export interface PreviewPage {
  id: string;
  name: string;
  w: number;
  h: number;
  /** Лист в режиме кода (HTML/CSS/JS) — живая интерактивная страница. */
  code: boolean;
  /** В коде есть адаптивные правила (@media/@container): можно смотреть как телефон. */
  adaptive: boolean;
}

/** Есть ли в коде страницы адаптивные правила (медиазапросы, контейнеры). */
export function isAdaptiveCode(code?: SheetCode | null): boolean {
  if (!code) return false;
  const src = String(code.html ?? '') + '\n' + String(code.css ?? '');
  return /@media\b|@container\b/i.test(src);
}

/** Листы документа, пригодные для просмотра в браузере (активный лист синхронизирован). */
export function previewPages(doc: Document): PreviewPage[] {
  const synced = syncActiveSheet(doc);
  return listSheets(synced).map((s) => {
    const code = s.code && !codeIsEmpty(s.code) ? s.code : null;
    return {
      id: s.id,
      name: s.name,
      w: Math.round(Number(s.w) || 1200),
      h: Math.round(Number(s.h) || 800),
      code: !!code,
      adaptive: !!code && isAdaptiveCode(code)
    };
  });
}

/**
 * HTML-страница макета для показа в браузере (iframe с песочницей).
 * Лист в режиме кода отдаётся как есть (вместе со скриптами), лист из блоков —
 * статичной страницей с абсолютно спозиционированными узлами.
 */
export function previewSheetHtml(doc: Document, sheetId?: string, opts: { title?: string } = {}): string {
  const synced = syncActiveSheet(doc);
  const sheets = listSheets(synced);
  const sheet = sheets.find((s) => s.id === sheetId) ?? activeSheetOf(synced) ?? sheets[0];
  if (!sheet) {
    return '<!doctype html><html lang="ru"><head><meta charset="utf-8" /><title>Макет</title></head><body></body></html>';
  }
  const title = String(opts.title ?? '').trim() || sheet.name || 'Макет';
  if (sheet.code && !codeIsEmpty(sheet.code)) {
    return codeDocument(sheet.code, {
      title,
      w: sheet.w,
      h: sheet.h,
      background: sheet.background
    });
  }
  const { code: _code, ...plain } = sheet;
  const one: Document = {
    version: 1,
    size: { w: sheet.w, h: sheet.h },
    background: sheet.background,
    nodes: sheet.nodes,
    sheets: [plain]
  };
  return exportHtml(one, { title });
}
