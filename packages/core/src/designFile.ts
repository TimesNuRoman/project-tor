/**
 * Собственный формат файлов Project Tor — `.design`.
 *
 * Внутри — JSON с сигнатурой и версией, чтобы файлы нельзя было спутать
 * с чужими и чтобы формат можно было развивать без потери старых макетов:
 *
 *   { "format": "project-tor/design", "version": 1, "app": "Project Tor",
 *     "savedAt": "2026-12-24T18:00:00.000Z", "title": "Мой макет", "doc": { ... } }
 *
 * Старые файлы `.pen` и `.json` (голый документ) по-прежнему открываются.
 */
import type { Document } from './types';

export const DESIGN_FORMAT = 'project-tor/design';
export const DESIGN_VERSION = 1;
export const DESIGN_EXT = '.design';
/** Что принимает диалог открытия: новый формат и старые файлы. */
export const DESIGN_ACCEPT = '.design,.pen,.json,application/json';

export interface DesignEnvelope {
  format: typeof DESIGN_FORMAT;
  version: number;
  app: 'Project Tor';
  savedAt: string;
  title?: string;
  doc: Document;
}

export interface DesignMeta {
  /** Имя макета — попадёт в заголовок файла. */
  title?: string;
  /** Момент сохранения: Date, миллисекунды или ISO-строка. */
  savedAt?: Date | number | string;
}

export interface ParsedDesign {
  doc: Document;
  /** design — новый формат, pen — старый .pen/.json. */
  kind: 'design' | 'pen';
  version: number;
  title?: string;
  savedAt?: string;
}

function isoNow(savedAt?: Date | number | string): string {
  if (savedAt instanceof Date) return savedAt.toISOString();
  if (typeof savedAt === 'number') return new Date(savedAt).toISOString();
  if (typeof savedAt === 'string' && savedAt.trim()) return savedAt;
  return new Date().toISOString();
}

/** Собирает содержимое файла `.design` из документа. */
export function serializeDesign(doc: Document, meta: DesignMeta = {}): string {
  const env: DesignEnvelope = {
    format: DESIGN_FORMAT,
    version: DESIGN_VERSION,
    app: 'Project Tor',
    savedAt: isoNow(meta.savedAt),
    doc
  };
  const title = (meta.title ?? '').trim();
  if (title) env.title = title.slice(0, 120);
  return JSON.stringify(env, null, 2);
}

/** Проверяет, что это документ макета. */
function asDoc(value: unknown): Document | null {
  if (!value || typeof value !== 'object') return null;
  const d = value as { nodes?: unknown };
  if (!Array.isArray(d.nodes)) return null;
  return value as Document;
}

/**
 * Читает файл `.design`, а также старый `.pen` / `.json` с голым документом.
 * Некорректный файл — понятная ошибка на русском.
 */
export function parseDesign(text: string): ParsedDesign {
  if (!text || !text.trim()) throw new Error('Файл пустой.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Это не файл Project Tor: внутри не JSON.');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('Файл повреждён: ожидался объект макета.');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.format === 'string') {
    if (obj.format !== DESIGN_FORMAT) {
      throw new Error('Неизвестный формат «' + obj.format + '». Нужен файл ' + DESIGN_EXT + ' проекта Project Tor.');
    }
    const version = typeof obj.version === 'number' ? obj.version : 0;
    if (version > DESIGN_VERSION) {
      throw new Error(
        'Файл сохранён более новой версией Project Tor (версия ' +
          version +
          ', поддерживается ' +
          DESIGN_VERSION +
          '). Обнови приложение.'
      );
    }
    const doc = asDoc(obj.doc);
    if (!doc) throw new Error('Файл ' + DESIGN_EXT + ' повреждён: внутри нет макета.');
    const out: ParsedDesign = { doc, kind: 'design', version };
    if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title;
    if (typeof obj.savedAt === 'string') out.savedAt = obj.savedAt;
    return out;
  }
  const legacy = asDoc(obj);
  if (legacy) {
    return {
      doc: legacy,
      kind: 'pen',
      version: typeof legacy.version === 'number' ? legacy.version : 1
    };
  }
  throw new Error('Не похоже на макет Project Tor: нужен файл ' + DESIGN_EXT + ' или старый .pen.');
}

/** Имя файла из названия макета: «Мой сайт» → «мой-сайт.design». */
export function designFileName(title?: string): string {
  const slug = (title ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return (slug || 'project') + DESIGN_EXT;
}
