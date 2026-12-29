/**
 * Фото и файлы, которые агент показывает в чате (инструмент show):
 * MIME по расширению, текст → data URL, безопасное имя файла.
 */
import { storageFileName } from './files';

/** Одно вложение из ответа агента: фото или файл. */
export interface ShownFile {
  kind: 'image' | 'file';
  name: string;
  mime: string;
  /** Размер содержимого в байтах (для текстовых файлов считаем по UTF-8). */
  size?: number;
  /** data URL: у картинки — сам кадр, у файла — содержимое для скачивания. */
  url: string;
  /** Подпись под фото. */
  caption?: string;
  /** Открыть сразу в отдельном окне (параметр window инструмента show). */
  win?: boolean;
  /** HTML-код страницы или отчёта: открывается страницей в отдельном окне (действие page). */
  page?: string;
}

const MIME_BY_EXT: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  xml: 'application/xml',
  yml: 'text/yaml',
  yaml: 'text/yaml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  zip: 'application/zip'
};

/** MIME по имени файла (неизвестное расширение — поток байтов). */
export function showMime(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
  const i = base.lastIndexOf('.');
  const ext = i > 0 ? base.slice(i + 1).toLowerCase() : '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/** Байты строки в UTF-8 (кириллица занимает по два байта). */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const c2 = text.charCodeAt(i + 1);
      if (c2 >= 0xdc00 && c2 <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        i += 1;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Строка → base64 (UTF-8, без зависимости от btoa/буфера). */
export function base64Utf8(text: string): string {
  const bytes = utf8Bytes(text);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

/** Размер строки в байтах UTF-8. */
export function textFileSize(text: string): number {
  return utf8Bytes(text).length;
}

/** Текст как data URL файла — ссылку можно скачать и открыть. */
export function textFileUrl(name: string, content: string): string {
  return 'data:' + showMime(name) + ';base64,' + base64Utf8(content);
}

/** Текстовый файл для показа в чате: безопасное имя, MIME, размер, data URL. */
export function shownTextFile(name: string, content: string, caption?: string): ShownFile {
  const safe = storageFileName(name, 'file.txt');
  return {
    kind: 'file',
    name: safe,
    mime: showMime(safe),
    size: textFileSize(content),
    url: textFileUrl(safe, content),
    ...(caption ? { caption } : {})
  };
}
