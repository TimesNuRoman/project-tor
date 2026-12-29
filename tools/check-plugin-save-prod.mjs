/**
 * Регрессия на production-бандле: запись знаний не должна затирать плагины.
 * Сценарий: в хранилище лежит плагин → пишем знание → плагин обязан остаться.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8935/index.html?v=my0f28te';
const log = (m) => process.stderr.write('[check] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(1500);
log('загрузились');

const readStore = () => page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const data = await new Promise((res) => {
    const tx = db.transaction('knowledge', 'readonly');
    const req = tx.objectStore('knowledge').get('knowledge');
    req.onsuccess = () => res(req.result);
    req.onerror = () => res(undefined);
  });
  db.close();
  return {
    plugins: data?.plugins?.length ?? null,
    memory: data?.memory?.length ?? null,
    pluginNames: (data?.plugins ?? []).map((p) => p.name)
  };
});

await page.evaluate(async () => {
  const now = Date.now();
  const plugin = {
    id: 'plug_keep_me', name: 'Плагин, который должен уцелеть',
    description: 'Проверка сохранения', when: 'проверка',
    icon: { kind: 'emoji', value: 'L' },
    ops: [{ op: 'photo', action: 'remove_bg', target: 'last' }],
    finish: '', tags: ['фото'], author: 'agent', version: 1,
    changelog: [], createdAt: now, updatedAt: now
  };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('knowledge', 'readwrite');
    tx.objectStore('knowledge').put({ approaches: [], memory: [], plugins: [plugin] }, 'knowledge');
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
  db.close();
});
log('плагин посеян');

await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(2000);
log('перезагрузились');

const before = await readStore();
log('до: ' + JSON.stringify(before));

// В редактор и в панель знаний.
await page.evaluate(() => { window.location.hash = '#/app/editor'; });
await page.waitForTimeout(1200);
const opened = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /знани/i.test(x.textContent || '') || /знани/i.test(x.title || ''));
  if (b) { b.click(); return b.textContent.trim(); }
  return null;
});
log('кнопка знаний: ' + opened);
await page.waitForTimeout(800);

await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /^Хранилище/i.test((x.textContent || '').trim()));
  if (b) b.click();
});
await page.waitForTimeout(600);

await page.evaluate(() => {
  const ta = document.querySelector('.knowledge-note textarea');
  if (!ta) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, 'Знание пользователя');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(300);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.knowledge-note button')).find((x) => /Записать в хранилище/.test(x.textContent || ''));
  if (b) b.click();
});
await page.waitForTimeout(1500);
log('знание записано');

const after = await readStore();
log('после: ' + JSON.stringify(after));

// Плагин виден в панели?
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /^Плагины/i.test((x.textContent || '').trim()));
  if (b) b.click();
});
await page.waitForTimeout(900);
const visible = await page.evaluate(() => Array.from(document.querySelectorAll('.plugin-card-title')).map((c) => c.textContent.trim()));

const result = { before, after, visible, errors: errors.slice(0, 6) };
await browser.close();
console.log(JSON.stringify(result, null, 2));
