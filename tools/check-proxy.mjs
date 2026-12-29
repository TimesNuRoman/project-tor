/**
 * Проверка: картинка с сервера без CORS обрабатывается через прокси.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const APP = 'http://127.0.0.1:8815/index.html?v=my0g4dba';
const BASE = 'http://127.0.0.1:8815';
const log = (m) => process.stderr.write('[p] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(APP, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

// Регистрация и вход, чтобы работал прокси (он требует авторизации).
const reg = await page.evaluate(async (base) => {
  const r = await fetch(base + '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'proxy@test.dev', password: 'pass12345' })
  });
  const d = await r.json().catch(() => ({}));
  return d.token ?? '';
}, BASE);
log('токен: ' + (reg ? 'есть' : 'нет'));

await page.evaluate(({ base, token }) => {
  localStorage.setItem('panel.serverUrl', base);
  localStorage.setItem('panel.token', token);
}, { base: BASE, token: reg });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1600);

// Кладём картинку с хоста БЕЗ CORS (Wikimedia).
await page.evaluate(async () => {
  const node = {
    id: 'img1', type: 'image', name: 'Фото', x: 80, y: 80, w: 300, h: 300,
    rotation: 0, opacity: 1, visible: true, locked: false,
    fill: null, stroke: null, strokeWidth: 1, radius: 0,
    src: 'http://127.0.0.1:8898/img'
  };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF',
      nodes: [node],
      sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 800, background: '#FFFFFF', nodes: [node] }],
      activeSheetId: 'sheet_1'
    }, 'current');
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
  db.close();
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1600);
await page.evaluate(() => {
  const n = document.querySelector('[data-node="img1"]');
  if (!n) return;
  const r = n.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  n.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  n.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
});
await page.waitForTimeout(600);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.rail button')).find((x) => /Свойства/.test(x.getAttribute('aria-label') || ''));
  if (b) b.click();
});
await page.waitForTimeout(900);
await page.evaluate(() => {
  const chip = Array.from(document.querySelectorAll('.style-chip')).find((c) => /Океан/.test(c.textContent || ''));
  if (chip) chip.click();
});
await page.waitForTimeout(4000);

const res = await page.evaluate(async () => {
  const db = await new Promise((res2, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res2(r.result);
    r.onerror = () => rej(r.error);
  });
  const doc = await new Promise((res2) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get('current');
    req.onsuccess = () => res2(req.result);
    req.onerror = () => res2(undefined);
  });
  db.close();
  const node = doc?.nodes?.find((n) => n.id === 'img1');
  return {
    srcKind: (node?.src ?? '').slice(0, 30),
    isData: (node?.src ?? '').startsWith('data:'),
    hints: Array.from(document.querySelectorAll('.hint-line')).map((h) => h.textContent.trim())
  };
});
log('результат: ' + JSON.stringify(res));
console.log(JSON.stringify(res, null, 2));
await browser.close();
