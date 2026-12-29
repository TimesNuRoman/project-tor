/**
 * Проверка инструментов цвета: фильтры, сдвиг оттенка, перекраска.
 * Зелёный квадрат на картинке должен стать синим.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8936/index.html?v=my0flmsg';
const log = (m) => process.stderr.write('[c] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

// Сначала открываем редактор: пока мы на стартовом экране,
// приложение перезаписывает хранилище пустым документом.
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  // Маршрут редактора нужен в хэше: после перезагрузки приложение
  // возвращается на стартовый экран, если хэш прежний.
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1500);

// Картинка: зелёный квадрат на белом фоне.
await page.evaluate(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 60; canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 60, 60);
  ctx.fillStyle = '#00C020'; ctx.fillRect(15, 15, 30, 30);
  const src = canvas.toDataURL('image/png');
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    const node = { id: 'img1', type: 'image', name: 'Фото', x: 80, y: 80, w: 300, h: 300, rotation: 0, opacity: 1, visible: true, locked: false, fill: null, stroke: null, strokeWidth: 1, radius: 0, src };
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF',
      nodes: [node],
      sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 800, background: '#FFFFFF', nodes: [node] }],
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
});
await page.waitForTimeout(1800);
log('в редакторе, узлов на холсте: ' + await page.evaluate(() => document.querySelectorAll('[data-node]').length));

// Выбираем картинку кликом по узлу.
const picked = await page.evaluate(() => {
  const n = document.querySelector('[data-node="img1"]');
  if (!n) return false;
  const r = n.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  n.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  n.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  return true;
});
log('узел выбран: ' + picked);
await page.waitForTimeout(700);

// Открываем панель «Свойства».
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.rail button')).find((x) => /Свойства/.test(x.getAttribute('aria-label') || x.getAttribute('title') || ''));
  if (b) b.click();
});
await page.waitForTimeout(1000);

const out = { steps: [] };
out.sections = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.panel .field > label')).map((l) => l.textContent.trim())
);
log('секции инспектора: ' + JSON.stringify(out.sections));

out.controls = await page.evaluate(() => ({
  filters: Array.from(document.querySelectorAll('.style-chip .style-name')).map((c) => c.textContent.trim()),
  colorButtons: Array.from(document.querySelectorAll('.insp-btn'))
    .map((b) => b.textContent.trim())
    .filter((t) => /Зелёный|Поменять|Сдвинуть/.test(t))
}));
log('фильтры: ' + JSON.stringify(out.controls.filters));
log('кнопки цвета: ' + JSON.stringify(out.controls.colorButtons));

// Нажимаем «Зелёный → синий».
const clicked = await page.evaluate(() => {
  // Кнопка из блока «Перекраска цвета» — с заголовком-предсказанием.
  const b = Array.from(document.querySelectorAll('.insp-btn')).find(
    (x) => /Зелёный → синий/.test(x.textContent || '') && x.getAttribute('title')
  );
  if (!b) return false;
  b.click();
  return true;
});
log('нажата перекраска: ' + clicked);
await page.waitForTimeout(2500);

out.pixels = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const doc = await new Promise((res) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get('current');
    req.onsuccess = () => res(req.result); req.onerror = () => res(undefined);
  });
  db.close();
  const node = doc?.nodes?.find((n) => n.id === 'img1');
  if (!node?.src) return { error: 'нет картинки' };
  const img = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('no')); i.src = node.src;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext('2d'); cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, c.width, c.height).data;
  const at = (x, y) => { const i = (y * c.width + x) * 4; return [d[i], d[i+1], d[i+2], d[i+3]]; };
  return { center: at(30, 30), corner: at(2, 2) };
});
log('пиксели после перекраски: ' + JSON.stringify(out.pixels));

// Теперь фильтр «Океан».
const filterClicked = await page.evaluate(() => {
  const chip = Array.from(document.querySelectorAll('.style-chip')).find((c) => /Океан/.test(c.textContent || ''));
  if (!chip) return false;
  chip.click();
  return true;
});
log('нажат фильтр Океан: ' + filterClicked);
await page.waitForTimeout(2500);

out.afterFilter = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const doc = await new Promise((res) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get('current');
    req.onsuccess = () => res(req.result); req.onerror = () => res(undefined);
  });
  db.close();
  const node = doc?.nodes?.find((n) => n.id === 'img1');
  const img = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('no')); i.src = node.src;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const cx = c.getContext('2d'); cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, c.width, c.height).data;
  const i = (30 * c.width + 30) * 4;
  return [d[i], d[i+1], d[i+2], d[i+3]];
});
log('пиксель после фильтра: ' + JSON.stringify(out.afterFilter));

out.errors = errors.slice(0, 6);
await browser.close();
console.log(JSON.stringify(out, null, 2));
