/**
 * Собирает сервер в один ESM-файл для sidecar: без tsx и без node_modules.
 * better-sqlite3 заменяется на встроенный node:sqlite (server-shim/sqlite.cjs).
 */
import { build } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const out = resolve(here, '../src-tauri/resources/server');
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [resolve(root, 'server/src/index.ts')],
  outfile: resolve(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  legalComments: 'none',
  alias: { 'better-sqlite3': resolve(here, '../server-shim/sqlite.cjs') },
  // OAuth-приложения Project Tor (Cloudflare и GitHub) вшиваются в серверный бандл
  // установщика из секретов сборки; в исходниках и в dev их нет.
  define: {
    __PANEL_BUILT_ENV__: JSON.stringify({
      PANEL_CF_OAUTH_CLIENT_ID: process.env.PANEL_CF_OAUTH_CLIENT_ID ?? '',
      GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID ?? '',
      GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET ?? '',
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? '',
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET ?? '',
      YANDEX_CLIENT_ID: process.env.YANDEX_CLIENT_ID ?? '',
      YANDEX_CLIENT_SECRET: process.env.YANDEX_CLIENT_SECRET ?? '',
      VK_CLIENT_ID: process.env.VK_CLIENT_ID ?? '',
      VK_CLIENT_SECRET: process.env.VK_CLIENT_SECRET ?? '',
      TIKTOK_CLIENT_KEY: process.env.TIKTOK_CLIENT_KEY ?? '',
      TIKTOK_CLIENT_SECRET: process.env.TIKTOK_CLIENT_SECRET ?? ''
    })
  },
  // нативный движок вырезания фона: .node и .dll в бандл не завернуть — кладём node_modules рядом
  external: ['onnxruntime-node', 'ntgcalls'],
  // CJS-зависимости зовут require('node:…') и __dirname — в ESM-сборке даём им настоящие require/__dirname.
  banner: {
    js:
      "import { createRequire as __panelCreateRequire } from 'node:module';" +
      "import { fileURLToPath as __panelF2U } from 'node:url';" +
      "import { dirname as __panelDirname } from 'node:path';" +
      'const require = __panelCreateRequire(import.meta.url);' +
      'const __filename = __panelF2U(import.meta.url);' +
      'const __dirname = __panelDirname(__filename);'
  },
  logLevel: 'info'
});

// PowerShell-помощник фоновых окон Windows (изолированный computer use).
copyFileSync(resolve(root, 'server/src/iso-helper.ps1'), resolve(out, 'iso-helper.ps1'));

// WASM-декодер Opus (opusscript) читает .wasm рядом с бандлом — кладём его в папку сервера.
const opusWasm = resolve(root, 'server/node_modules/opusscript/build/opusscript_native_wasm.wasm');
if (existsSync(opusWasm)) copyFileSync(opusWasm, resolve(out, 'opusscript_native_wasm.wasm'));
else console.warn('opusscript wasm не найден: голосовые OGG Opus работать не будут');

writeFileSync(
  resolve(out, 'entry.mjs'),
  `/**
 * Точка входа sidecar: данные и секрет сессии лежат в папке приложения,
 * сервер слушает только localhost.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dataDir = process.env.PANEL_DATA_DIR || join(process.cwd(), 'data');
mkdirSync(dataDir, { recursive: true });

if (!process.env.SESSION_SECRET) {
  const file = join(dataDir, 'session.secret');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  process.env.SESSION_SECRET = readFileSync(file, 'utf8').trim();
}
process.env.PANEL_DB = process.env.PANEL_DB || join(dataDir, 'panel.db');
process.env.HOST = process.env.HOST || '127.0.0.1';
// статику отдаёт окно приложения, серверу она не нужна
process.env.PANEL_STATIC_DIR = process.env.PANEL_STATIC_DIR || join(dataDir, 'no-static');

await import('./server.mjs');
`
);
console.log('server bundle:', resolve(out, 'server.mjs'));

// onnxruntime-node для серверного вырезания фона: только то, что нужно в рантайме —
// package.json, dist/*.js, onnxruntime-common и бинарники выбранных платформ.
const ortArg = arg('--ort');
const ortPlatforms = (ortArg ? String(ortArg) : process.platform + '-' + process.arch)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function copyOrtRuntime() {
  const ortNode = resolve(root, 'server/node_modules/onnxruntime-node');
  const common = resolve(root, 'node_modules/onnxruntime-common');
  const dest = resolve(out, 'node_modules');
  rmSync(dest, { recursive: true, force: true });
  if (!existsSync(ortNode)) {
    console.warn('onnxruntime-node не установлен — вырезание фона на сервере будет выключено');
    return;
  }
  const pkgOut = resolve(dest, 'onnxruntime-node');
  mkdirSync(resolve(pkgOut, 'dist'), { recursive: true });
  copyFileSync(resolve(ortNode, 'package.json'), resolve(pkgOut, 'package.json'));
  for (const f of readdirSync(resolve(ortNode, 'dist'))) {
    if (f.endsWith('.js')) copyFileSync(resolve(ortNode, 'dist', f), resolve(pkgOut, 'dist', f));
  }
  for (const p of ortPlatforms) {
    const [osName, arch] = p.split('-');
    const from = resolve(ortNode, 'bin/napi-v6', osName, arch);
    if (!existsSync(from)) {
      console.warn('onnxruntime-node: нет бинарников для ' + p);
      continue;
    }
    const to = resolve(pkgOut, 'bin/napi-v6', osName, arch);
    mkdirSync(to, { recursive: true });
    cpSync(from, to, { recursive: true });
    // GPU-часть onnxruntime (DirectML.dll, dxcompiler.dll, dxil.dll) подключается
    // через delay-load и нужна только устройству DML: мы считаем на CPU, поэтому
    // эти три файла не тянем — установщик легче на ~15 МБ.
    if (osName === 'win32') {
      for (const f of ['DirectML.dll', 'dxcompiler.dll', 'dxil.dll']) rmSync(resolve(to, f), { force: true });
    }
  }
  if (existsSync(common)) {
    const cOut = resolve(dest, 'onnxruntime-common');
    mkdirSync(resolve(cOut, 'dist'), { recursive: true });
    copyFileSync(resolve(common, 'package.json'), resolve(cOut, 'package.json'));
    cpSync(resolve(common, 'dist'), resolve(cOut, 'dist'), { recursive: true });
  }
  console.log('onnxruntime для сервера →', pkgOut, ortPlatforms.join(', '));
}

copyOrtRuntime();

// ntgcalls: нативный модуль звонков Telegram — кладём пакет и его бинарник рядом с бандлом.
function copyNtgcalls() {
  const nm = resolve(here, '../src-tauri/resources/server/node_modules');
  const srcPkg = resolve(root, 'server/node_modules/ntgcalls');
  if (!existsSync(srcPkg)) {
    console.warn('ntgcalls не установлен — звонки Telegram в сервере будут недоступны');
    return;
  }
  const destPkg = resolve(nm, 'ntgcalls');
  mkdirSync(destPkg, { recursive: true });
  for (const f of ['package.json', 'index.js', 'index.mjs', 'index.d.ts']) {
    if (existsSync(resolve(srcPkg, f))) copyFileSync(resolve(srcPkg, f), resolve(destPkg, f));
  }
  // Только бинарник целевой платформы: на Windows-сборке это @ntgcalls/win32-x64
  // (linux-варианты в установщик не попадают).
  const plat = process.platform + '-' + process.arch;
  const candidates = [plat, plat + '-musl'].filter((n, i) => i === 1 ? (process.platform === 'linux' && !existsSync(resolve(root, 'server/node_modules/@ntgcalls', plat))) : existsSync(resolve(root, 'server/node_modules/@ntgcalls', n)));
  if (!candidates.length) {
    console.warn('ntgcalls: нет бинарника @ntgcalls/' + plat + ' — звонки Telegram будут недоступны');
    return;
  }
  for (const name of candidates) {
    const from = resolve(root, 'server/node_modules/@ntgcalls', name);
    const to = resolve(nm, '@ntgcalls', name);
    mkdirSync(to, { recursive: true });
    cpSync(from, to, { recursive: true });
  }
  console.log('ntgcalls →', destPkg, candidates.join(', '));
}
copyNtgcalls();

// Фронт для телефона: личный сервер на компьютере отдаёт само приложение
// (доступ с других устройств). Большие каталоги, нужные только окну редактора,
// не копируем — установщик не раздувается.
const dist = resolve(root, 'apps/web/dist');
const webOut = resolve(here, '../src-tauri/resources/web');
if (existsSync(dist)) {
  rmSync(webOut, { recursive: true, force: true });
  mkdirSync(webOut, { recursive: true });
  // tts и tts-ref сервер берёт с сайта, телефону эти файлы не нужны — не дублируем в установщике.
  const SKIP = new Set(['download', 'models', 'ort', 'gifs', 'tts', 'tts-ref']);
  for (const name of readdirSync(dist)) {
    if (SKIP.has(name)) continue;
    cpSync(resolve(dist, name), resolve(webOut, name), { recursive: true });
  }
  console.log('web for phone →', webOut);
} else {
  console.warn('apps/web/dist не найден — телефону нечего будет отдавать (собери фронт)');
}
