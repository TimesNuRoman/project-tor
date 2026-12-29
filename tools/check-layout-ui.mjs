/**
 * Проверка панели раскладки: включаем авто-лейаут на фрейме из UI.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8939/index.html?v=my0gtwjo';
const log = (m) => process.stderr.write('[ui] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1500);

// Фрейм с тремя текстами БЕЗ авто-лейаута — координаты вручную, как раньше.
await page.evaluate(async () => {
  const mk = (id, text, size, weight, y) => ({
    id, type: 'text', name: text.slice(0, 18), x: 20, y, w: 380, h: size + 5,
    rotation: 0, opacity: 1, visible: true, locked: false, fill: '#0B0B0B',
    stroke: null, strokeWidth: 1, radius: 0, text, fontSize: size, fontWeight: weight,
    fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25
  });
  const kids = [
    mk('k1', 'Фон по контуру: волос', 20, 700, 10),
    mk('k2', 'Полупрозрачные края, а не режет кадр по прямой линии.', 15, 400, 40),
    mk('k3', 'Ретушь без пластика', 20, 700, 70)
  ];
  const f = {
    id: 'f1', type: 'frame', name: 'Блок', x: 100, y: 100, w: 420, h: 200,
    rotation: 0, opacity: 1, visible: true, locked: false, fill: '#FFFFFF',
    stroke: null, strokeWidth: 1, radius: 0, children: kids
  };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 900 }, background: '#FFFFFF',
      nodes: [f],
      sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 900, background: '#FFFFFF', nodes: [f] }],
      activeSheetId: 'sheet_1'
    }, 'current');
    tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error);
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

// Выбираем фрейм и открываем «Свойства».
await page.evaluate(() => {
  const n = document.querySelector('[data-node="f1"]');
  if (!n) return;
  const r = n.getBoundingClientRect();
  const x = r.left + 8, y = r.top + 8;
  n.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  n.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
});
await page.waitForTimeout(700);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.rail button')).find((x) => /Свойства/.test(x.getAttribute('aria-label') || ''));
  if (b) b.click();
});
await page.waitForTimeout(900);

const before = await page.evaluate(() =>
  Array.from(document.querySelectorAll('svg.canvas text')).map((t) => Math.round(t.getBoundingClientRect().y))
);
log('y до: ' + JSON.stringify(before));

// Включаем колонку в панели раскладки.
const clicked = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.insp-btn')).find((x) => /Колонка|Включить/.test(x.textContent || ''));
  if (!b) return null;
  b.click();
  return b.textContent.trim();
});
log('нажата кнопка: ' + clicked);
await page.waitForTimeout(1800);

const after = await page.evaluate(() =>
  Array.from(document.querySelectorAll('svg.canvas text')).map((t) => Math.round(t.getBoundingClientRect().y))
);
log('y после: ' + JSON.stringify(after));

const overlaps = await page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('svg.canvas text'));
  const boxes = texts.map((t) => t.getBoundingClientRect());
  let n = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) n++;
    }
  }
  return n;
});
log('пересечений после: ' + overlaps);
await page.screenshot({ path: '/workspace/panel/output/layout-ui.png' });
console.log(JSON.stringify({ clicked, before, after, overlaps, errors }, null, 2));
await browser.close();
