/**
 * Проверка на настоящем холсте: лендинг из HTML ложится без наездов.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8939/index.html?v=my0gi5yf';
const log = (m) => process.stderr.write('[c] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);

const HTML = `
<div style="display:flex; flex-direction:column; gap:24px; padding:40px; width:1200px; font-family:Manrope; background:#ffffff">
  <div style="display:flex; flex-direction:column; gap:8px">
    <h3 style="font-size:20px; font-weight:700; margin:0">Фон по контуру: волос</h3>
    <p style="font-size:15px; margin:0; color:#555">Полупрозрачные края, а не режет кадр по прямой с самой ровной линии — так сохраняется объём волос.</p>
  </div>
  <div style="display:flex; flex-direction:column; gap:8px">
    <h3 style="font-size:20px; font-weight:700; margin:0">Ретушь без пластика</h3>
    <p style="font-size:15px; margin:0; color:#555">Тон кожи и мимики остаются, как у человека на фото, а не как у манекена.</p>
  </div>
</div>
`;

// Кладём на доску через конвертер приложения.
await page.evaluate((html) => {
  const fn = window.__panelHtml;
  const res = fn(html, { width: 1200, height: 900 });
  const db = new Promise((resolve, reject) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return db.then((d) => new Promise((resolve) => {
    const tx = d.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 900 }, background: '#FFFFFF',
      nodes: res.nodes,
      sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 900, background: '#FFFFFF', nodes: res.nodes }],
      activeSheetId: 'sheet_1'
    }, 'current');
    tx.oncomplete = () => { d.close(); resolve(true); };
    tx.onerror = () => reject(tx.error);
  }));
}, HTML);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1800);

// Ищем пересечения прямо на отрисованном SVG.
const res = await page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('svg.canvas text'));
  const boxes = texts.map((t) => {
    const r = t.getBoundingClientRect();
    return { text: (t.textContent || '').slice(0, 26), x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 2 && oy > 2) overlaps.push({ a: a.text, b: b.text, ox: Math.round(ox), oy: Math.round(oy) });
    }
  }
  return { count: boxes.length, overlaps, boxes: boxes.map((b) => ({ t: b.text, y: Math.round(b.y), h: Math.round(b.h) })) };
});

log('текстовых блоков на холсте: ' + res.count + ' | пересечений: ' + res.overlaps.length);
log(JSON.stringify(res.boxes, null, 1));
if (res.overlaps.length) log('ПЕРЕСЕЧЕНИЯ: ' + JSON.stringify(res.overlaps, null, 1));

await page.screenshot({ path: '/workspace/panel/output/html-landing.png' });
log('скриншот сохранён');

out.errors = errors.slice(0, 5);
console.log(JSON.stringify({ overlaps: res.overlaps, count: res.count, errors }, null, 2));
await browser.close();
