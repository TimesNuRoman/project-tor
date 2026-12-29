/**
 * Файлы хранилища: одна классификация на ядро и интерфейс.
 *
 * По имени и MIME определяем вид файла (картинка, SVG, PDF, HTML, архив,
 * макет .design, код), а размер показываем по-человечески — «1,4 МБ».
 */

export type StorageKind = 'image' | 'svg' | 'pdf' | 'html' | 'archive' | 'design' | 'code' | 'other';

/** Виды файлов в порядке показа: подписи для фильтров (множественное число). */
export const STORAGE_KINDS: { id: StorageKind; label: string; one: string }[] = [
  { id: 'image', label: 'Картинки', one: 'Картинка' },
  { id: 'svg', label: 'SVG', one: 'SVG' },
  { id: 'pdf', label: 'PDF', one: 'PDF' },
  { id: 'html', label: 'HTML', one: 'HTML' },
  { id: 'archive', label: 'Архивы', one: 'Архив' },
  { id: 'design', label: 'Макеты', one: 'Макет' },
  { id: 'code', label: 'Код', one: 'Код' },
  { id: 'other', label: 'Прочее', one: 'Файл' }
];

const EXT_KIND: Record<string, StorageKind> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', avif: 'image',
  bmp: 'image', ico: 'image', tif: 'image', tiff: 'image',
  svg: 'svg',
  pdf: 'pdf',
  html: 'html', htm: 'html',
  zip: 'archive', rar: 'archive', '7z': 'archive', gz: 'archive', tgz: 'archive', tar: 'archive',
  design: 'design', pen: 'design',
  json: 'code', css: 'code', js: 'code', mjs: 'code', ts: 'code', tsx: 'code', jsx: 'code',
  txt: 'code', md: 'code', csv: 'code', xml: 'code', yml: 'code', yaml: 'code'
};

/** Расширение файла без точки, в нижнем регистре ('' — если его нет). */
export function fileExt(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
  const i = base.lastIndexOf('.');
  if (i <= 0 || i === base.length - 1) return '';
  return base.slice(i + 1).toLowerCase();
}

/** Вид файла по имени и MIME: сначала расширение, потом тип. */
export function storageKindOf(name: string, mime = ''): StorageKind {
  const ext = fileExt(name);
  if (ext && EXT_KIND[ext]) return EXT_KIND[ext];
  const m = String(mime ?? '').toLowerCase().split(';')[0].trim();
  if (m === 'image/svg+xml') return 'svg';
  if (m === 'application/pdf') return 'pdf';
  if (m === 'text/html' || m === 'application/xhtml+xml') return 'html';
  if (
    m === 'application/zip' || m === 'application/x-zip-compressed' || m === 'application/x-tar' ||
    m === 'application/gzip' || m === 'application/x-7z-compressed' || m === 'application/vnd.rar'
  ) return 'archive';
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/json' || m.endsWith('+json') || m.startsWith('text/') || m === 'application/javascript' || m === 'application/xml')
    return 'code';
  return 'other';
}

/** Подпись вида файла для фильтров: «Картинки», «PDF», «Архивы». */
export function storageKindLabel(kind: StorageKind): string {
  return STORAGE_KINDS.find((k) => k.id === kind)?.label ?? 'Прочее';
}

/** Подпись одного файла: «Картинка», «PDF», «Архив». */
export function storageKindOne(kind: StorageKind): string {
  return STORAGE_KINDS.find((k) => k.id === kind)?.one ?? 'Файл';
}

/** Размер по-человечески: «512 Б», «1,4 КБ», «2,3 МБ». */
export function formatFileSize(bytes: number): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 Б';
  if (n < 1024) return Math.round(n) + ' Б';
  const units = ['КБ', 'МБ', 'ГБ'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const txt = v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace('.', ',');
  return txt + ' ' + units[i];
}

/** Безопасное имя файла: без путей и запрещённых символов, не длиннее 120 знаков. */
export function storageFileName(name: string, fallback = 'file'): string {
  let base = String(name ?? '').trim().split(/[\\/]/).pop() ?? '';
  base = base.replace(/[\u0000-\u001f<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim();
  base = base.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!base) base = fallback;
  return base.slice(0, 120);
}
