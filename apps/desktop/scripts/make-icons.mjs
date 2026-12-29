/**
 * Иконки приложения из favicon.svg: PNG нужных размеров и icon.ico для Windows.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '/usr/local/lib/node_modules/playwright/index.js';

const { chromium } = pkg;
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const out = resolve(here, '../src-tauri/icons');
mkdirSync(out, { recursive: true });
const svg = resolve(root, 'apps/web/public/favicon.svg');

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--no-sandbox']
});
for (const size of [32, 128, 256, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent('<body style="margin:0;background:transparent">' + (await import('node:fs')).readFileSync(svg, 'utf8') + '</body>');
  await page.screenshot({ path: resolve(out, size + 'x' + size + '.png'), omitBackground: true });
  await page.close();
}
await browser.close();

execFileSync('python3', [
  '-c',
  "from PIL import Image; im = Image.open(r'" + resolve(out, '256x256.png') + "'); im.save(r'" + resolve(out, 'icon.ico') + "', sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])"
]);
console.log('icons →', out);
