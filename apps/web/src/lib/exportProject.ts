/**
 * Экспорт проекта: PDF, PNG, SVG, HTML и .design.
 * Работает целиком в браузере: SVG листа растеризуется в canvas, для PDF
 * страницы встраиваются в минимальный PDF-файл (JPEG/DCTDecode) без зависимостей.
 */
import {
  exportHtml,
  exportSvg,
  listSheets,
  serializeDesign,
  switchSheet,
  syncActiveSheet,
  type Document
} from '@panel/core';

export type ExportFormat = 'pdf' | 'png' | 'svg' | 'html' | 'design';
export type ExportDest = 'share' | 'download' | 'storage' | 'drive';

export interface ExportSheetInfo {
  id: string;
  name: string;
  w: number;
  h: number;
  isActive: boolean;
}

/** Список листов проекта для выбора: что и на какую страницу сохранять. */
export function exportSheetList(doc: Document): ExportSheetInfo[] {
  const synced = syncActiveSheet(doc);
  const active = synced.activeSheetId ?? '';
  return listSheets(synced).map((s) => ({
    id: s.id,
    name: s.name || 'Лист',
    w: Math.round(s.w),
    h: Math.round(s.h),
    isActive: s.id === active
  }));
}

/** Документ с выбранным активным листом (не меняет исходный проект). */
export function docForSheet(doc: Document, sheetId?: string): Document {
  const synced = syncActiveSheet(doc);
  if (!sheetId) return synced;
  if (!synced.sheets || !synced.sheets.length) return synced;
  if (synced.activeSheetId === sheetId) return synced;
  return switchSheet(synced, sheetId);
}

export function slugFile(title: string): string {
  const t = (title || '').trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (t || 'project').slice(0, 80);
}

function strBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < buf.length; i += step) {
    bin += String.fromCharCode(...buf.subarray(i, i + step));
  }
  return btoa(bin);
}

/** Скачать файл напрямую (без побочного сохранения в Хранилище). */
export function downloadExportFile(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Растеризует SVG в картинку нужной ширины (PNG или JPEG для PDF). */
async function rasterizeSvg(
  svg: string,
  w: number,
  h: number,
  outWidth: number,
  type: 'image/png' | 'image/jpeg',
  quality = 0.92
): Promise<{ dataUrl: string; width: number; height: number }> {
  const scale = outWidth / Math.max(1, w);
  const cw = Math.max(1, Math.round(outWidth));
  const ch = Math.max(1, Math.round(h * scale));
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = new Image();
  img.decoding = 'sync';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Не удалось отрисовать лист для экспорта. Попробуй SVG или HTML.'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузер не дал холст для экспорта.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, cw, ch);
  try {
    return { dataUrl: canvas.toDataURL(type, quality), width: cw, height: ch };
  } catch {
    throw new Error('В листе есть внешние картинки — браузер запретил их сохранение в картинку. Попробуй SVG или HTML.');
  }
}

/** Минимальный PDF из JPEG-страниц (каждая страница — вписанное изображение). */
function buildPdf(pages: { jpeg: Uint8Array; w: number; h: number }[]): Blob {
  const A4_W = 595.28;
  const A4_H = 841.89;
  const total = 2 + pages.length * 3;
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const push = (data: string | Uint8Array) => {
    const b = typeof data === 'string' ? strBytes(data) : data;
    chunks.push(b);
    offset += b.length;
  };
  const offsets: number[] = [];
  const beginObj = (id: number) => {
    offsets[id] = offset;
    push(id + ' 0 obj\n');
  };
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  beginObj(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ');
  beginObj(2);
  push('<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>\nendobj\n');
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imgId = 5 + i * 3;
    const landscape = p.w >= p.h;
    const pw = landscape ? A4_H : A4_W;
    const ph = landscape ? A4_W : A4_H;
    beginObj(pageId);
    push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw.toFixed(2) + ' ' + ph.toFixed(2) + '] ' +
        '/Resources << /XObject << /Im0 ' + imgId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>\nendobj\n'
    );
    const content = 'q\n' + pw.toFixed(2) + ' 0 0 ' + ph.toFixed(2) + ' 0 0 cm\n/Im0 Do\nQ\n';
    beginObj(contentId);
    push('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\nendobj\n');
    beginObj(imgId);
    push(
      '<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n'
    );
    push(p.jpeg);
    push('\nendstream\nendobj\n');
  }
  const xrefAt = offset;
  let xref = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
  for (let id = 1; id <= total; id++) {
    xref += String(offsets[id] || 0).padStart(10, '0') + ' 00000 n \n';
  }
  push(xref);
  push('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');
  return new Blob(chunks as unknown as BlobPart[], { type: 'application/pdf' });
}

export interface ExportOptions {
  title: string;
  /** Для PDF — какие листы включить (в порядке списка); для остальных — первый id. */
  sheetIds?: string[];
}

export interface ExportFile {
  blob: Blob;
  name: string;
  mime: string;
}

export const EXPORT_MIME: Record<ExportFormat, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  html: 'text/html',
  design: 'application/json'
};

export const EXPORT_EXT: Record<ExportFormat, string> = {
  pdf: 'pdf',
  png: 'png',
  svg: 'svg',
  html: 'html',
  design: 'design'
};

/** Собирает файл выбранного формата для проекта. */
export async function makeExportFile(doc: Document, format: ExportFormat, opts: ExportOptions): Promise<ExportFile> {
  const base = slugFile(opts.title);
  const mime = EXPORT_MIME[format];
  const name = base + '.' + EXPORT_EXT[format];
  if (format === 'design') {
    const text = serializeDesign(syncActiveSheet(doc), { title: opts.title });
    return { blob: new Blob([text], { type: mime }), name, mime };
  }
  const sheets = exportSheetList(doc);
  if (!sheets.length) throw new Error('В проекте нет листов для экспорта.');
  if (format === 'pdf') {
    const ids = (opts.sheetIds && opts.sheetIds.length ? opts.sheetIds : [sheets.find((s) => s.isActive)?.id ?? sheets[0].id]).filter((id) =>
      sheets.some((s) => s.id === id)
    );
    if (!ids.length) throw new Error('Выбери хотя бы один лист для PDF.');
    const pages: { jpeg: Uint8Array; w: number; h: number }[] = [];
    for (const id of ids) {
      const d = docForSheet(doc, id);
      const svg = exportSvg(d);
      const w = Math.max(1, d.size.w);
      const h = Math.max(1, d.size.h);
      const r = await rasterizeSvg(svg, w, h, 1600, 'image/jpeg', 0.92);
      const jpeg = base64ToBytes(r.dataUrl.split(',')[1] || '');
      pages.push({ jpeg, w: r.width, h: r.height });
    }
    return { blob: buildPdf(pages), name, mime };
  }
  // PNG / SVG / HTML: один выбранный лист (по умолчанию активный).
  const wantId = opts.sheetIds?.[0];
  const d = docForSheet(doc, wantId || sheets.find((s) => s.isActive)?.id || sheets[0].id);
  if (format === 'html') {
    return { blob: new Blob([exportHtml(d, { title: opts.title })], { type: mime }), name, mime };
  }
  const svg = exportSvg(d);
  if (format === 'svg') {
    return { blob: new Blob([svg], { type: mime }), name, mime };
  }
  const w = Math.max(1, d.size.w);
  const h = Math.max(1, d.size.h);
  const r = await rasterizeSvg(svg, w, h, Math.min(2400, Math.max(1200, Math.round(w * 1.5))), 'image/png');
  const png = base64ToBytes(r.dataUrl.split(',')[1] || '');
  return { blob: new Blob([png as unknown as BlobPart], { type: mime }), name, mime };
}
