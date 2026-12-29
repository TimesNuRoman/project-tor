/**
 * Проверка авто-лейаута вживую: агент создаёт фрейм с direction=column,
 * добавляет детей — они встают сами, без наездов.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8939/index.html?v=my0grvrl';
const log = (m) => process.stderr.write('[a] ' + m + '\n');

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

// Создаём фрейм с авто-лейаутом и кладём в него детей — как это делает агент.
const res = await page.evaluate(async () => {
  const core = await import('/assets/' + [...document.querySelectorAll('script[src]')]
    .map((s) => s.src.split('/').pop()).filter((s) => s.startsWith('index-')).join('/assets/'));
  return typeof core;
});
log('ядро в бандле: ' + res);

// Через API-инструменты приложения недоступны напрямую, поэтому строим
// структуру так же, как это делает агент: add_frame + дети с parentId.
const made = await page.evaluate(async () => {
  const mk = (id, type, extra) => ({
    id, type, name: id, x: 0, y: 0, w: 0, h: 0, rotation: 0, opacity: 1,
    visible: true, locked: false, fill: null, stroke: null, strokeWidth: 1, radius: 0,
    ...extra
  });
  const kid1 = mk('k1', 'text', { text: 'Фон по контуру: волос', fontSize: 20, fontWeight: 700, w: 400, h: 25, fill: '#0B0B0B', fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25 });
  const kid2 = mk('k2', 'text', { text: 'Полупрозрачные края, а не режет кадр по прямой с самой ровной линии — так сохраняется объём волос.', fontSize: 15, fontWeight: 400, w: 400, h: 19, fill: '#555555', fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25 });
  const kid3 = mk('k3', 'text', { text: 'Ретушь без пластика', fontSize: 20, fontWeight: 700, w: 400, h: 25, fill: '#0B0B0B', fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25 });
  const kid4 = mk('k4', 'text', { text: 'Тон кожи и мимики остаются, как у человека на фото.', fontSize: 15, fontWeight: 400, w: 400, h: 19, fill: '#555555', fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25 });
  const f = mk('f1', 'frame', {
    w: 400, h: 300, fill: '#FFFFFF',
    layout: { direction: 'column', gap: 16, padding: [24, 24, 24, 24], align: 'start', justify: 'start' },
    children: [kid1, kid2, kid3, kid4]
  });
  const db = await new Promise((res2, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res2(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res2, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 900 }, background: '#FFFFFF',
      nodes: [f],
      sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 900, background: '#FFFFFF', nodes: [f] }],
      activeSheetId: 'sheet_1'
    }, 'current');
    tx.oncomplete = () => res2(true); tx.onerror = () => rej(tx.error);
  });
  db.close();
  return true;
});
log('структура создана: ' + made);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1800);

const out = await page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('svg.canvas text'));
  const boxes = texts.map((t) => {
    const r = t.getBoundingClientRect();
    return { text: (t.textContent || '').slice(0, 24), x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 2 && oy > 2) overlaps.push({ a: a.text, b: b.text, oy: Math.round(oy) });
    }
  }
  return { count: boxes.length, overlaps, boxes: boxes.map((b) => ({ t: b.text, y: Math.round(b.y), h: Math.round(b.h) })) };
});

log('текстов на холсте: ' + out.count + ' | пересечений: ' + out.overlaps.length);
log(JSON.stringify(out.boxes, null, 1));
await page.screenshot({ path: '/workspace/panel/output/autolayout.png' });
console.log(JSON.stringify({ overlaps: out.overlaps, count: out.count, errors }, null, 2));
await browser.close();
