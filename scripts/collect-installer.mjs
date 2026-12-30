/**
 * Находит собранный установщик NSIS и копирует его в корень репозитория
 * под именем project-tor-setup-<версия>-x64.exe (это имя ждёт publish-update.mjs).
 * Печатает путь для следующих шагов (в Actions — в GITHUB_OUTPUT как exe=...).
 */
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const dirs = [
  'apps/desktop/src-tauri/target/release/bundle/nsis',
  'apps/desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis'
];
let found = null;
for (const rel of dirs) {
  const dir = join(root, rel);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!/\.exe$/i.test(f)) continue;
    const p = join(dir, f);
    if (!found || statSync(p).mtimeMs > statSync(found).mtimeMs) found = p;
  }
}
if (!found) {
  throw new Error('Установщик NSIS не найден — сначала собери его (npx tauri build --bundles nsis)');
}
const name = 'project-tor-setup-' + version + '-x64.exe';
copyFileSync(found, join(root, name));
console.log('установщик:', name, '(' + statSync(join(root, name)).size + ' байт, из ' + found + ')');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'exe=' + name + '\n');
