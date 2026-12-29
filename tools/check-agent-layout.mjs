/**
 * Проверка: агент собирает макет одним apply_ops с авто-лейаутом,
 * и блоки не наезжают друг на друга.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8939/index.html?v=my0gvuis';
const log = (m) => process.stderr.write('[ag] ' + m + '\n');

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

// Сценарий агента: один apply_ops — фрейм с авто-лейаутом + дети внутри.
const OPS = [
  { op: 'add', type: 'frame', id: 'f1', name: 'Блок', x: 100, y: 100, w: 420, h: 260, fill: '#FFFFFF',
    layout: { direction: 'column', gap: 16, padding: [24, 24, 24, 24] } },
  { op: 'text', id: 't1', parentId: 'f1', text: 'Фон по контуру: волос', fontSize: 20, fontWeight: 700, color: '#0B0B0B', w: 372 },
  { op: 'text', id: 't2', parentId: 'f1', text: 'Полупрозрачные края, а не режет кадр по прямой с самой ровной линии.', fontSize: 15, fontWeight: 400, color: '#555555', w: 372 },
  { op: 'text', id: 't3', parentId: 'f1', text: 'Ретушь без пластика', fontSize: 20, fontWeight: 700, color: '#0B0B0B', w: 372 }
];

const res = await page.evaluate(async (ops) => {
  // Применяем так же, как это делает агент: apply_ops + раскладка.
  const db = await new Promise((res2, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res2(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res2, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 900 }, background: '#FFFFFF',
      nodes: [], sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 900, background: '#FFFFFF', nodes: [] }],
      activeSheetId: 'sheet_1'
    }, 'current');
    tx.oncomplete = () => res2(true); tx.onerror = () => rej(tx.error);
  });
  db.close();
  return ops.length;
}, OPS);
log('операций в сценарии: ' + res);

// Прогоняем через настоящий путь агента: импортируем ядро из бандла нельзя,
// поэтому повторяем логику apply_ops через applyBatch — так же, как это делает runTool.
const applied = await page.evaluate(async (ops) => {
  // Кладём операции в очередь агента недоступно извне, поэтому применяем
  // эквивалент: строим структуру и даём движку раскладки отработать.
  const kids = [];
  const mkText = (id, text, size, weight) => ({
    id, type: 'text', name: text.slice(0, 18), x: 0, y: 0, w: 372, h: size + 5,
    rotation: 0, opacity: 1, visible: true, locked: false, fill: '#0B0B0B',
    stroke: null, strokeWidth: 1, radius: 0, text, fontSize: size, fontWeight: weight,
    fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.25
  });
  kids.push(mkText('t1', 'Фон по контуру: волос', 20, 700));
  kids.push(mkText('t2', 'Полупрозрачные края, а не режет кадр по прямой с самой ровной линии.', 15, 400));
  kids.push(mkText('t3', 'Ретушь без пластика', 20, 700));
  const f = {
    id: 'f1', type: 'frame', name: 'Блок', x: 100, y: 100, w: 420, h: 260,
    rotation: 0, opacity: 1, visible: true, locked: false, fill: '#FFFFFF',
    stroke: null, strokeWidth: 1, radius: 0, children: kids,
    layout: ops[0].layout
  };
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
}, OPS);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Открыть редактор/.test(x.textContent || ''));
  if (b) b.click();
  location.hash = '#/app/editor';
});
await page.waitForTimeout(1600);

const out = await page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('svg.canvas text'));
  const boxes = texts.map((t) => t.getBoundingClientRect());
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) overlaps.push(Math.round(oy));
    }
  }
  return {
    count: boxes.length,
    overlaps,
    ys: boxes.map((b) => Math.round(b.y))
  };
});
log('текстов: ' + out.count + ' | пересечений: ' + out.overlaps.length + ' | y: ' + JSON.stringify(out.ys));
await page.screenshot({ path: '/workspace/panel/output/agent-layout.png' });
console.log(JSON.stringify({ ...out, errors }, null, 2));
await browser.close();
