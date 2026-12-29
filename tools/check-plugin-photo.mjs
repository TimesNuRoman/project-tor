/**
 * Проверка: плагин с фото-шагами реально применяется к картинке.
 *
 * Работаем через UI приложения: кладём картинку в хранилище, открываем
 * панель знаний → плагины → применяем «Ретушь и удаление фона».
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8934/index.html?v=my0e47pl';

const browser = await chromium.launch({
  executablePath: EXEC,
  args: ['--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const out = { steps: [] };

// 1. Кладём документ с картинкой в IndexedDB (доска читает оттуда).
out.seeded = await page.evaluate(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 60;
  canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 60, 60);
  ctx.fillStyle = '#cc2020';
  ctx.fillRect(20, 20, 20, 20);
  const src = canvas.toDataURL('image/png');

  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const doc = {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: [
      { id: 'img1', type: 'image', name: 'Фото', x: 100, y: 100, w: 240, h: 240, rotation: 0, opacity: 1, visible: true, locked: false, fill: null, stroke: null, strokeWidth: 1, radius: 0, src }
    ]
  };
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put(doc, 'current');
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
  db.close();
  return true;
});

// 2. Перезагружаем, чтобы приложение взяло документ из хранилища.
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// 3. Открываем панель знаний.
await page.evaluate(() => {
  window.location.hash = '#/app/editor';
});
await page.waitForTimeout(800);

out.steps.push('hash: ' + await page.evaluate(() => window.location.hash));

// Ищем кнопку открытия правой панели/вкладки «Знания».
const opened = await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('button'));
  const hit = btns.find((b) => /знани/i.test(b.textContent || '') || /знани/i.test(b.title || ''));
  if (hit) { hit.click(); return hit.textContent.trim(); }
  return null;
});
out.steps.push('кнопка знаний: ' + opened);
await page.waitForTimeout(600);

// 4. Вкладка «Плагины».
await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('button'));
  const hit = btns.find((b) => /^Плагины/i.test((b.textContent || '').trim()));
  if (hit) hit.click();
});
await page.waitForTimeout(700);

// 5. Раскрываем карточку «Ретушь и удаление фона» и жмём «Применить на доску».
const found = await page.evaluate(() => {
  const cards = Array.from(document.querySelectorAll('.plugin-card-head'));
  const card = cards.find((c) => /Ретушь и удаление фона/.test(c.textContent || ''));
  if (!card) return null;
  card.click();
  return card.textContent.trim().slice(0, 120);
});
out.steps.push('карточка: ' + found);
await page.waitForTimeout(500);

const applied = await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('.plugin-card-actions button'));
  const hit = btns.find((b) => /Применить на доску/.test(b.textContent || ''));
  if (!hit) return null;
  hit.click();
  return true;
});
out.steps.push('применение: ' + applied);
await page.waitForTimeout(2500);

// 6. Читаем пиксели картинки на доске из сохранённого документа.
out.pixels = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const doc = await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readonly');
    const req = tx.objectStore('projects').get('current');
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  db.close();
  const node = doc?.nodes?.find((n) => n.id === 'img1');
  if (!node?.src) return { error: 'нет картинки' };
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('не загрузилась'));
    i.src = node.src;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const cx = c.getContext('2d');
  cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, c.width, c.height).data;
  const at = (x, y) => {
    const i = (y * c.width + x) * 4;
    return [d[i], d[i + 1], d[i + 2], d[i + 3]];
  };
  return {
    size: [c.width, c.height],
    corner: at(2, 2),
    center: at(30, 30)
  };
});

out.errors = errors.slice(0, 8);
await browser.close();
console.log(JSON.stringify(out, null, 2));
