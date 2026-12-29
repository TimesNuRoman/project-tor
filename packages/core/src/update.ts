/**
 * Обновления приложения: версия, разбор файла обновлений и сравнение сборок.
 * Чистые данные и функции — без сети и без файлов.
 */

/** Версия приложения (совпадает с package.json и tauri.conf.json). */
export const APP_VERSION = '0.1.0';

/** Откуда приложение узнаёт о новой версии (файл лежит на сайте рядом с index.html). */
export const UPDATE_MANIFEST_URL = 'https://panel-editor.space.mcode.io/update.json';

/** Установщик новой версии. */
export interface UpdateInstaller {
  /** Прямая ссылка на файл установщика. */
  url: string;
  /** Размер в байтах. */
  size: number;
  /** Контрольная сумма sha256 (hex). */
  sha256: string;
  /** Имя файла. */
  name: string;
}

/** Файл обновлений, который отдаёт сайт (update.json). */
export interface UpdateManifest {
  version: string;
  build: string;
  releasedAt: string;
  notes: string[];
  installer: UpdateInstaller | null;
}

/** Версия сборки приложения для сравнения. */
export interface CurrentVersion {
  version: string;
  build?: string;
}

/** Числовая часть версии: «0.1.2» → [0, 1, 2]. */
export function versionParts(v: string): number[] {
  return String(v)
    .replace(/^v/i, '')
    .split(/[.\-+_]/)
    .map((x) => parseInt(x, 10) || 0);
}

/** Сравнивает версии: >0 — a новее b, <0 — старее, 0 — равны. */
export function compareVersions(a: string, b: string): number {
  const pa = versionParts(a);
  const pb = versionParts(b);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Метка сборки вида my517u1c (её печатает postbuild). */
export function isBuildStamp(s: string | undefined): boolean {
  return !!s && /^my[a-z0-9]{4,}$/i.test(s);
}

/**
 * Есть ли обновление: версия новее, либо та же версия, но сборка новее.
 * Сборки myXXXX — base36-время одинаковой длины, поэтому сравниваются строкой.
 */
export function isUpdateAvailable(current: CurrentVersion, manifest: UpdateManifest): boolean {
  const c = compareVersions(manifest.version, current.version);
  if (c > 0) return true;
  if (c < 0) return false;
  const a = manifest.build ?? '';
  const b = current.build ?? '';
  if (!a || !b || a === b) return false;
  if (isBuildStamp(a) && isBuildStamp(b)) return a > b;
  return true;
}

/** Разбирает update.json; бросает понятную ошибку, если файл не тот. */
export function parseUpdateManifest(raw: unknown): UpdateManifest {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') throw new Error('Файл обновлений пустой или не JSON');
  const version = typeof r.version === 'string' ? r.version.trim() : '';
  if (!version) throw new Error('В файле обновлений не указана версия');
  const build = typeof r.build === 'string' ? r.build.trim() : '';
  const releasedAt = typeof r.releasedAt === 'string' ? r.releasedAt.trim() : '';
  const notes: string[] = Array.isArray(r.notes)
    ? r.notes.map((n) => String(n).trim()).filter(Boolean)
    : typeof r.notes === 'string'
      ? r.notes.split('\n').map((s) => s.trim()).filter(Boolean)
      : [];
  let installer: UpdateInstaller | null = null;
  const ins = r.installer as Record<string, unknown> | undefined;
  if (ins && typeof ins === 'object' && typeof ins.url === 'string' && ins.url.trim()) {
    installer = {
      url: ins.url.trim(),
      size: Number(ins.size) > 0 ? Number(ins.size) : 0,
      sha256: typeof ins.sha256 === 'string' ? ins.sha256.trim().toLowerCase() : '',
      name: typeof ins.name === 'string' && ins.name.trim() ? ins.name.trim() : 'project-tor-setup.exe'
    };
  }
  return { version, build, releasedAt, notes, installer };
}
