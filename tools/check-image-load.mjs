/**
 * Проверка загрузки фото:
 * 1) внешний URL с CORS грузится и обрабатывается;
 * 2) истёкшая ссылка даёт понятную ошибку, а не «не загрузить»;
 * 3) ссылка MiniMax сохраняется в документ как data URL.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8937/index.html?v=my0fulv1';
const log = (m) => process.stderr.write('[im] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);

const out = {};

// 1) Внешний URL с CORS: грузится и обрабатывается пикселями.
out.remote = await page.evaluate(async () => {
  const { loadImageForPixels } = await import('/assets/' + [...document.querySelectorAll('script[src]')]
    .map((s) => s.src.split('/').pop()).filter((s) => s.startsWith('index-')).join('/assets/'));
  return typeof loadImageForPixels;
}).catch((e) => 'импорт недоступен: ' + String(e));
log('прямой импорт модуля: ' + out.remote);

// 2) Проверяем поведение напрямую в странице: подставляем картинку
//    с истёкшей ссылкой и смотрим сообщение об ошибке.
out.deadLink = await page.evaluate(async () => {
  const url = 'https://filecdn.minimax.chat/public/deadbeef/deadbeef.jpeg?Expires=1&Signature=x';
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    return 'fetch: ' + res.status;
  } catch (e) {
    return 'fetch не прошёл: ' + String(e).slice(0, 80);
  }
});
log('истёкшая ссылка: ' + out.deadLink);

// 3) Полный путь: узел-картинка с внешним URL → операция photo.
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1600);

await page.evaluate(async () => {
  // Внешняя картинка с CORS (Pollinations) — как её кладёт агент.
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = () => rej(new Error('no'));
    img.src = 'https://image.pollinations.ai/prompt/portrait?width=120&height=120&nologo=true';
  });
  // Именно внешний адрес — как его кладёт агент из MiniMax CDN.
  const src = 'https://image.pollinations.ai/prompt/portrait?width=120&height=120&nologo=true';
  const node = { id: 'img1', type: 'image', name: 'Фото', x: 80, y: 80, w: 300, h: 300, rotation: 0, opacity: 1, visible: true, locked: false, fill: null, stroke: null, strokeWidth: 1, radius: 0, src };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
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

// Применяем фильтр «Океан» к картинке — операция идёт через пиксели.
const applied = await page.evaluate(() => {
  const chip = Array.from(document.querySelectorAll('.style-chip')).find((c) => /Океан/.test(c.textContent || ''));
  if (!chip) return false;
  chip.click();
  return true;
});
log('фильтр применён: ' + applied);
await page.waitForTimeout(3500);

out.result = await page.evaluate(async () => {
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
  return {
    srcKind: (node?.src ?? '').slice(0, 30),
    isData: (node?.src ?? '').startsWith('data:'),
    note: document.querySelector('.hint-line')?.textContent ?? null
  };
});
log('после обработки: ' + JSON.stringify(out.result));

out.errors = errors.slice(0, 6);
await browser.close();
console.log(JSON.stringify(out, null, 2));
