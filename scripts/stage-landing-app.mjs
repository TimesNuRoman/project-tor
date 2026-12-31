/**
 * Собирает веб-приложение под Cloudflare Pages (projecttor.sparkfly.org/app/)
 * и кладёт его в landing/app вместе с общими ресурсами (brand, fonts, photos, иконки).
 * Запуск из корня репозитория: node scripts/stage-landing-app.mjs
 */
import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, 'apps', 'web');
const dist = join(web, 'dist');
const distApp = join(web, 'dist-app');
const landing = join(root, 'landing');
const appDir = join(landing, 'app');

if (!existsSync(join(dist, 'index.html'))) {
  throw new Error('нет apps/web/dist — сначала собери веб (npm run build -w @panel/web)');
}
console.log('Сборка веб-приложения для /app/ (PANEL_BASE=/app/)…');
execSync('npx vite build --outDir dist-app', {
  cwd: web,
  stdio: 'inherit',
  env: { ...process.env, PANEL_BASE: '/app/' },
  shell: true
});
if (!existsSync(join(distApp, 'index.html'))) throw new Error('vite не собрал dist-app');

for (const dir of ['app', 'brand', 'fonts', 'photos']) {
  rmSync(join(landing, dir), { recursive: true, force: true });
}
mkdirSync(appDir, { recursive: true });
// Тяжёлые ресурсы для локальных моделей/озвучки на ПК в Cloudflare Pages не нужны
// (и Pages не принимает файлы больше 25 МиБ — models/ormbg-q8.onnx весит 42 МиБ).
const SKIP_APP_DIRS = new Set(['models', 'ort', 'tts', 'tts-ref', 'gifs']);
cpSync(distApp, appDir, {
  recursive: true,
  filter: (src) => {
    const rel = relative(distApp, src);
    if (!rel) return true;
    return !SKIP_APP_DIRS.has(rel.split(sep)[0]);
  }
});
for (const dir of ['brand', 'fonts', 'photos']) {
  cpSync(join(dist, dir), join(landing, dir), { recursive: true });
}
for (const file of ['favicon.ico', 'favicon.svg', 'favicon-32x32.png', 'favicon-16x16.png', 'apple-touch-icon.png', 'manifest.json']) {
  const src = join(dist, file);
  if (existsSync(src)) copyFileSync(src, join(landing, file));
}
if (!existsSync(join(appDir, 'index.html'))) throw new Error('landing/app/index.html не появился');
console.log('landing/app готов');
