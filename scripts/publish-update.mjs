/**
 * Готовит к публикации файл обновлений и установщик в dist сайта:
 *   node publish-update.mjs <distDir> <exePath> <notesFile|-> [baseUrl]
 * Копирует exe в dist/download/, пишет dist/update.json (build берётся из dist/index.html)
 * и (если задан GITHUB_TOKEN) создаёт релиз GitHub с тегом v<версия>-<сборка> и установщиком.
 *
 * Переменные окружения:
 *   GITHUB_TOKEN / GH_TOKEN — токен для релиза (в Actions — secrets.GITHUB_TOKEN)
 *   GITHUB_REPO             — owner/repo (по умолчанию TimesNuRoman/project-tor)
 *   GITHUB_API_BASE         — база API GitHub
 *   RELEASE_MODE            — release | draft | build (build — только собрать, без релиза)
 *   RELEASE_DRAFT=1         — создать черновик релиза (то же, что RELEASE_MODE=draft)
 *   RELEASE_NOTES           — заметки текстом (каждый пункт с новой строки), если файл не передан ('-')
 *   SKIP_GITHUB=1           — не создавать релиз
 */
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const [distArg, exeArg, notesArg, baseArg] = process.argv.slice(2);
const dist = resolve(distArg || 'apps/web/dist');
const exe = resolve(exeArg || 'project-tor-setup-0.1.0-x64.exe');
const baseUrl = (baseArg || 'https://panel-editor.space.mcode.io').replace(/\/$/, '');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const m = html.match(/window\.__PANEL_BUILD = "([^"]+)"/);
if (!m) throw new Error('в dist/index.html нет window.__PANEL_BUILD — сначала собери веб');
const build = m[1];
const rootPkg = JSON.parse(readFileSync(resolve(dist, '../../../package.json'), 'utf8'));
const version = rootPkg.version;

function noteText(n) {
  if (typeof n === 'string') return n.trim();
  if (n && typeof n === 'object') {
    const t = String(n.title ?? '').trim();
    const x = String(n.text ?? '').trim();
    return t && x ? t + ' — ' + x : t || x;
  }
  return String(n ?? '').trim();
}

function parseNotes(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map(noteText).filter(Boolean);
    } catch {
      /* не JSON — разберём как строки */
    }
  }
  return text
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);
}

const notesSource =
  notesArg && notesArg !== '-' ? readFileSync(resolve(notesArg), 'utf8') : String(process.env.RELEASE_NOTES ?? '');
const notes = parseNotes(notesSource);

const body = readFileSync(exe);
const sha256 = createHash('sha256').update(body).digest('hex');
const size = body.length;
// Имя установщика уникально для сборки: CDN кэширует одинаковые URL,
// и новый файл под старым именем отдавался бы старым (sha256 не сойдётся).
const base = basename(exe).replace(/-x64\.exe$/i, '').replace(/\.exe$/i, '');
const name = base + '-' + build + '-x64.exe';
const dir = join(dist, 'download');
mkdirSync(dir, { recursive: true });
// в dist держим только текущий установщик, чтобы деплой не раздувался
for (const f of readdirSync(dir)) {
  if (/\.exe$/i.test(f) && f !== name) rmSync(join(dir, f), { force: true });
}
copyFileSync(exe, join(dir, name));
const manifest = {
  version,
  build,
  releasedAt: new Date().toISOString().slice(0, 10),
  notes,
  installer: { url: baseUrl + '/download/' + name, size, sha256, name }
};
writeFileSync(join(dist, 'update.json'), JSON.stringify(manifest, null, 2) + '\n');

// --- GitHub Releases: релиз с тегом v<версия>-<сборка> и установщик в ассетах ---
// Приложение проверяет последний релиз на GitHub (см. packages/core/src/update.ts):
// тег даёт версию и сборку, описание — заметки, ассет .exe — установщик.
const token = String(process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '').trim();
const repo = String(process.env.GITHUB_REPO ?? 'TimesNuRoman/project-tor').trim();
const apiBase = String(process.env.GITHUB_API_BASE ?? 'https://api.github.com').replace(/\/$/, '');
const mode = String(process.env.RELEASE_MODE ?? '').trim().toLowerCase();
const draft = mode === 'draft' || process.env.RELEASE_DRAFT === '1';
const skip = mode === 'build' || process.env.SKIP_GITHUB === '1';
const tag = 'v' + version + (build ? '-' + build : '');
let release = null;
if (token && !skip) {
  const ghHeaders = {
    authorization: 'Bearer ' + token,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'Project-Tor'
  };
  const notesBody =
    (notes.length ? notes.map((n) => '- ' + n).join('\n') : '') + '\n\nbuild: ' + build + '\nsha256: ' + sha256;
  const relRes = await fetch(apiBase + '/repos/' + repo + '/releases', {
    method: 'POST',
    headers: { ...ghHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      tag_name: tag,
      name: 'Project Tor ' + version + ' · ' + build,
      body: notesBody,
      draft,
      prerelease: false
    })
  });
  const rel = await relRes.json().catch(() => ({}));
  if (!relRes.ok || !rel.id) throw new Error('GitHub не создал релиз: ' + (rel.message || relRes.status));
  const uploadUrl = String(rel.upload_url || '').replace(/\{[^}]*\}$/, '') + '?name=' + encodeURIComponent(name);
  const assetBody = readFileSync(join(dir, name));
  const upRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: { ...ghHeaders, 'content-type': 'application/octet-stream', 'content-length': String(assetBody.length) },
    body: assetBody
  });
  const up = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !up.id) throw new Error('GitHub не принял установщик: ' + (up.message || upRes.status));
  release = { tag, draft, releaseId: rel.id, releaseUrl: rel.html_url, assetUrl: up.browser_download_url, assetId: up.id };
}
// Опубликованный релиз: установщик берётся из ассетов GitHub, а не из архива сайта
// (у загрузки сайта лимит 200 МиБ, а установщик уже больше 110 МБ).
if (release && !release.draft) {
  manifest.installer.url = release.assetUrl;
  writeFileSync(join(dist, 'update.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const f of readdirSync(dir)) {
    if (/\.exe$/i.test(f)) rmSync(join(dir, f), { force: true });
  }
}
if (!release) {
  console.log('GitHub: релиз не создавался (' + (skip ? 'режим ' + (mode || 'skip') : 'нет GITHUB_TOKEN/GH_TOKEN') + ')');
}

const result = {
  build,
  version,
  size,
  sha256,
  notes: notes.length,
  url: manifest.installer.url,
  exe: join(dir, name),
  updateJson: join(dist, 'update.json'),
  release
};
console.log(JSON.stringify(result, null, 1));

// Итог в сводку запуска GitHub Actions, если есть куда писать.
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  const lines = [
    '### Project Tor ' + version + ' · ' + build,
    '',
    '- Установщик: `' + name + '` (' + size + ' байт)',
    '- sha256: `' + sha256 + '`',
    '- Заметок: ' + notes.length,
    '- Ссылка на сайте: ' + manifest.installer.url
  ];
  if (release) {
    lines.push('- Релиз GitHub: ' + release.releaseUrl + (release.draft ? ' (черновик — опубликуй вручную)' : ''));
  } else {
    lines.push('- Релиз GitHub: не создавался');
  }
  appendFileSync(summaryFile, lines.join('\n') + '\n');
}
