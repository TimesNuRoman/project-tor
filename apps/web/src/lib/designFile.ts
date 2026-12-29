/**
 * Сохранение и открытие макета в собственном формате Project Tor — `.design`.
 * Старые файлы `.pen` / `.json` открываются как раньше.
 */
import {
  DESIGN_ACCEPT,
  designFileName,
  parseDesign,
  serializeDesign,
  type Document
} from '@panel/core';
import { downloadText, localActiveId, localProjects, pickFile } from './persist';

export { DESIGN_ACCEPT };

/** Название текущего проекта — из него получается имя файла. */
export function designTitle(): string {
  try {
    const aid = localActiveId();
    const p = localProjects().find((x) => x.id === aid);
    if (p?.title?.trim()) return p.title.trim();
  } catch {
    /* localStorage может быть недоступен */
  }
  return '';
}

/** Скачать текущий макет в `.design`. Возвращает имя файла. */
export function saveDesign(doc: Document, title?: string): string {
  const t = (title ?? designTitle()).trim();
  const name = designFileName(t);
  downloadText(name, serializeDesign(doc, t ? { title: t } : {}), 'application/json');
  return name;
}

/**
 * Открыть `.design` (или старый `.pen` / `.json`) и вернуть макет.
 * Если диалог отменили — null; если файл плохой — ошибка с объяснением.
 */
export async function openDesign(): Promise<Document | null> {
  const file = await pickFile(DESIGN_ACCEPT);
  if (!file) return null;
  return parseDesign(await file.text()).doc;
}
