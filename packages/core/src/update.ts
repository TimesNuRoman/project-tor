/**
 * Обновления приложения: версия, разбор файла обновлений и релиза GitHub,
 * сравнение сборок. Чистые данные и функции — без сети и без файлов.
 */

/** Версия приложения (совпадает с package.json и tauri.conf.json). */
export const APP_VERSION = '0.1.0';

/** Откуда приложение узнаёт о новой версии (файл лежит на сайте рядом с index.html). */
export const UPDATE_MANIFEST_URL = 'https://panel-editor.space.mcode.io/update.json';

/** Репозиторий GitHub, в релизах которого лежат новые сборки. */
export const UPDATE_GITHUB_REPO = 'TimesNuRoman/project-tor';

/** Откуда взяты сведения об обновлении. */
export type UpdateSource = 'github' | 'site';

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

/** Файл обновлений, который отдаёт сайт (update.json), или релиз GitHub. */
export interface UpdateManifest {
  version: string;
  build: string;
  releasedAt: string;
  notes: string[];
  installer: UpdateInstaller | null;
  /** Источник сведений: релиз на GitHub или файл сайта. */
  source?: UpdateSource;
  /** Репозиторий GitHub (owner/repo), если источник — GitHub. */
  repo?: string;
  /** Страница релиза на GitHub. */
  releaseUrl?: string;
}

/** Версия сборки приложения для сравнения. */
export interface CurrentVersion {
  version: string;
  build?: string;
}

/** Ассет релиза GitHub (нужные поля ответа API). */
export interface GithubReleaseAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
  digest?: string | null;
  content_type?: string;
}

/** Релиз GitHub (нужные поля ответа API /repos/{owner}/{repo}/releases/latest). */
export interface GithubRelease {
  tag_name?: string;
  name?: string;
  body?: string | null;
  published_at?: string;
  created_at?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubReleaseAsset[];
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
  const source: UpdateSource = r.source === 'github' ? 'github' : 'site';
  const repo = typeof r.repo === 'string' && r.repo.trim() ? r.repo.trim() : '';
  const releaseUrl = typeof r.releaseUrl === 'string' && r.releaseUrl.trim() ? r.releaseUrl.trim() : '';
  return {
    version,
    build,
    releasedAt,
    notes,
    installer,
    source,
    ...(repo ? { repo } : {}),
    ...(releaseUrl ? { releaseUrl } : {})
  };
}

/** Тег релиза GitHub: v<версия>-<сборка> (сборка необязательна). */
export function releaseTag(version: string, build?: string): string {
  const v = String(version ?? '').trim().replace(/^v/i, '');
  const b = String(build ?? '').trim();
  return 'v' + v + (b ? '-' + b : '');
}

/** Разбирает тег релиза: «v0.1.0-my97db1r» → версия 0.1.0, сборка my97db1r. */
export function parseReleaseTag(tag: string): { version: string; build: string } {
  const raw = String(tag ?? '').trim().replace(/^v/i, '');
  if (!raw) throw new Error('В релизе GitHub не указан тег версии');
  const m = /^(\d+(?:\.\d+)*)(?:[-+_](.+))?$/.exec(raw);
  if (!m) throw new Error('Тег релиза «' + String(tag).trim() + '» не похож на версию — нужен вид v0.1.0 или v0.1.0-сборка');
  return { version: m[1], build: (m[2] ?? '').trim() };
}

/** Заметки из описания релиза и контрольная сумма установщика, если она там указана. */
export function parseReleaseNotes(body: string | null | undefined): { notes: string[]; sha256: string } {
  const notes: string[] = [];
  let sha256 = '';
  for (const rawLine of String(body ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^<!--.*-->$/.test(line)) continue;
    const sha = /^sha256\s*[:=]\s*([0-9a-f]{64})$/i.exec(line);
    if (sha) {
      sha256 = sha[1].toLowerCase();
      continue;
    }
    if (/^(build|сборка)\s*[:=]/i.test(line)) continue;
    const text = line.replace(/^[-*•]\s+/, '').trim();
    if (text) notes.push(text);
  }
  return { notes, sha256 };
}

/**
 * Разбирает релиз GitHub в тот же вид, что и update.json:
 * тег даёт версию и сборку, описание — список изменений,
 * ассет-установщик (.exe) — ссылку, размер и sha256.
 */
export function parseGithubRelease(raw: unknown, repo?: string): UpdateManifest {
  const r = raw as GithubRelease | null;
  if (!r || typeof r !== 'object') throw new Error('GitHub вернул пустой ответ о релизе');
  if (r.draft) throw new Error('Последний релиз на GitHub — черновик');
  if (r.prerelease) throw new Error('Последний релиз на GitHub — предварительный');
  const { version, build } = parseReleaseTag(String(r.tag_name ?? ''));
  const parsed = parseReleaseNotes(r.body);
  const releasedAt = String(r.published_at ?? r.created_at ?? '').slice(0, 10);
  const assets = Array.isArray(r.assets) ? r.assets : [];
  const exe =
    assets.find((a) => /setup.*\.exe$/i.test(String(a?.name ?? ''))) ??
    assets.find((a) => /\.exe$/i.test(String(a?.name ?? '')));
  let installer: UpdateInstaller | null = null;
  if (exe && typeof exe.browser_download_url === 'string' && exe.browser_download_url.trim()) {
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(exe.digest ?? '').trim());
    installer = {
      url: exe.browser_download_url.trim(),
      size: Number(exe.size) > 0 ? Number(exe.size) : 0,
      sha256: (digest ? digest[1] : parsed.sha256).toLowerCase(),
      name: String(exe.name ?? '').trim() || 'project-tor-setup.exe'
    };
  }
  const releaseUrl = typeof r.html_url === 'string' && r.html_url.trim() ? r.html_url.trim() : '';
  return {
    version,
    build,
    releasedAt,
    notes: parsed.notes,
    installer,
    source: 'github',
    ...(repo ? { repo } : {}),
    ...(releaseUrl ? { releaseUrl } : {})
  };
}
