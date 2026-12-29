/**
 * Проверка: истёкшая ссылка на картинку даёт агенту понятное сообщение.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8937/index.html?v=my0fulv1';
const log = (m) => process.stderr.write('[d] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);

const seeded = await page.evaluate(async () => {
  const node = {
    id: 'img1', type: 'image', name: 'Фото', x: 80, y: 80, w: 300, h: 300,
    rotation: 0, opacity: 1, visible: true, locked: false,
    fill: null, stroke: null, strokeWidth: 1, radius: 0,
    src: 'https://filecdn.minimax.chat/public/deadbeef/deadbeef.jpeg?Expires=1&Signature=x'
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
  return true;
});
log('посев: ' + seeded);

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
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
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
await page.waitForTimeout(3000);

const hints = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.hint-line')).map((h) => h.textContent.trim())
);
log('сообщения: ' + JSON.stringify(hints));

await browser.close();
console.log(JSON.stringify({ hints }, null, 2));
