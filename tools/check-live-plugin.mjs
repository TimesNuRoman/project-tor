/**
 * Проверка живого адреса: новый бандл отдаётся и плагины на месте.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'https://panel-editor.space.mcode.io/index.html?v=my0e47pl';

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(2500);

const out = { url: page.url(), title: await page.title() };

// Открываем «Знания» → «Плагины» и смотрим список.
await page.evaluate(() => { window.location.hash = '#/app/editor'; });
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) =>
    /знани/i.test(x.textContent || '') || /знани/i.test(x.title || '')
  );
  if (b) b.click();
});
await page.waitForTimeout(800);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /^Плагины/i.test((x.textContent || '').trim()));
  if (b) b.click();
});
await page.waitForTimeout(1000);

out.plugins = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.plugin-card-title')).map((c) => c.textContent.trim())
);

// Метка сборки в статус-баре.
out.stamp = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('*')).find((e) =>
    /my0e47pl/.test(e.textContent || '') && e.children.length === 0
  );
  return el ? el.textContent.trim() : null;
});

out.errors = errors.slice(0, 6);
await browser.close();
console.log(JSON.stringify(out, null, 2));
