// Сведения о последнем релизе Project Tor на GitHub.
// Используется эндпоинтами /api/latest и /download, чтобы кнопка «Скачать»
// всегда вела на самый свежий установщик.

export const REPO = 'TimesNuRoman/project-tor';
export const RELEASES_PAGE = `https://github.com/${REPO}/releases`;

// Кэш в памяти изолята: не дёргаем GitHub на каждый запрос.
let memo = { at: 0, data: null };
const TTL = 10 * 60 * 1000;

export async function latestRelease(env) {
  const now = Date.now();
  if (memo.data && now - memo.at < TTL) return memo.data;

  const headers = {
    'User-Agent': 'project-tor-landing',
    Accept: 'application/vnd.github+json',
  };
  const token = env?.GH_TOKEN || env?.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(
    `https://api.github.com/repos/${REPO}/releases?per_page=10`,
    { headers, cf: { cacheTtl: 600, cacheEverything: true } },
  );
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const list = await res.json();

  const rel = (Array.isArray(list) ? list : []).find((r) => !r.draft && !r.prerelease);
  if (!rel) throw new Error('нет опубликованных релизов');

  const assets = (rel.assets || []).map((a) => ({
    name: a.name,
    size: a.size,
    url: a.browser_download_url,
    downloads: a.download_count || 0,
    kind: /\.exe$/i.test(a.name) ? 'windows'
      : /\.apk$/i.test(a.name) ? 'android'
      : /\.(msi|dmg|AppImage|deb)$/i.test(a.name) ? 'desktop'
      : 'other',
  }));

  const data = {
    tag: rel.tag_name,
    name: rel.name,
    published_at: rel.published_at,
    notes: rel.body || '',
    page: rel.html_url,
    assets,
  };
  memo = { at: now, data };
  return data;
}

// Список последних релизов для ленты «Обновления» на лендинге.
let memoList = { at: 0, data: null };
export async function recentReleases(env, limit = 6) {
  const now = Date.now();
  if (memoList.data && now - memoList.at < TTL) return memoList.data.slice(0, limit);

  const headers = {
    'User-Agent': 'project-tor-landing',
    Accept: 'application/vnd.github+json',
  };
  const token = env?.GH_TOKEN || env?.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(
    `https://api.github.com/repos/${REPO}/releases?per_page=10`,
    { headers, cf: { cacheTtl: 600, cacheEverything: true } },
  );
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const list = await res.json();
  const data = (Array.isArray(list) ? list : [])
    .filter((x) => !x.draft && !x.prerelease)
    .slice(0, limit)
    .map((x) => ({
      tag: x.tag_name,
      name: x.name || x.tag_name,
      published_at: x.published_at,
      page: x.html_url,
      notes: (x.body || '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s+/, '').replace(/^#+\s*/, '').trim()).filter(Boolean).join(' '),
    }));
  memoList = { at: now, data };
  return data;
}

// APK для Android из того же релиза (клиент к компьютеру).
export function androidAsset(release) {
  const assets = release?.assets || [];
  return assets.find((a) => a.kind === 'android') || null;
}

// Главный установщик: сначала Windows .exe, иначе первый ассет.
export function primaryAsset(release) {
  const assets = release?.assets || [];
  return assets.find((a) => a.kind === 'windows')
    || assets.find((a) => a.kind === 'desktop')
    || assets[0]
    || null;
}
