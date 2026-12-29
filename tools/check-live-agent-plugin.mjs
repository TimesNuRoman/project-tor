/**
 * Живой адрес: полный агентский сценарий — плагин с фото-шагом пишется
 * и применяется к картинке на доске.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'https://panel-editor.space.mcode.io/index.html?v=my0e47pl';

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(2500);

const out = { steps: [] };

// Документ с картинкой.
await page.evaluate(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 60; canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 60, 60);
  ctx.fillStyle = '#cc2020'; ctx.fillRect(20, 20, 20, 20);
  const src = canvas.toDataURL('image/png');
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({
      version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF',
      nodes: [{ id: 'img1', type: 'image', name: 'Фото', x: 100, y: 100, w: 240, h: 240, rotation: 0, opacity: 1, visible: true, locked: false, fill: null, stroke: null, strokeWidth: 1, radius: 0, src }]
    }, 'current');
    tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error);
  });
  db.close();
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
await page.evaluate(() => { window.location.hash = '#/app/editor'; });
await page.waitForTimeout(1200);

// Пишем плагин агента в хранилище знаний.
await page.evaluate(async () => {
  const now = Date.now();
  const plugin = {
    id: 'plug_live_agent', name: 'Плагин ретуши агента', description: 'Написан агентом',
    when: 'ретушь', icon: { kind: 'emoji', value: '🎯' },
    ops: [{ op: 'photo', action: 'remove_bg', mode: 'auto', target: 'last' }],
    finish: 'Проверь.', tags: ['фото'], author: 'agent', version: 1,
    changelog: [now + ' — создан'], createdAt: now, updatedAt: now
  };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const existing = await new Promise((res) => {
    const tx = db.transaction('knowledge', 'readonly');
    const req = tx.objectStore('knowledge').get('knowledge');
    req.onsuccess = () => res(req.result); req.onerror = () => res(undefined);
  });
  const state = existing ?? { approaches: [], memory: [] };
  const plugins = (state.plugins ?? []).filter((p) => p.id !== plugin.id);
  plugins.push(plugin);
  await new Promise((res, rej) => {
    const tx = db.transaction('knowledge', 'readwrite');
    tx.objectStore('knowledge').put({ ...state, plugins }, 'knowledge');
    tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error);
  });
  db.close();
});

// Знания → Плагины → свой плагин → применить.
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /знани/i.test(x.textContent || '') || /знани/i.test(x.title || ''));
  if (b) b.click();
});
await page.waitForTimeout(800);
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /^Плагины/i.test((x.textContent || '').trim()));
  if (b) b.click();
});
await page.waitForTimeout(1000);

out.opened = await page.evaluate(() => {
  const card = Array.from(document.querySelectorAll('.plugin-card-head')).find((c) => /Плагин ретуши агента/.test(c.textContent || ''));
  if (!card) return false;
  card.click(); return true;
});
await page.waitForTimeout(500);
out.opLabel = await page.evaluate(() => {
  const op = document.querySelector('.plugin-ops .plugin-op');
  return op ? op.textContent.trim() : null;
});
out.applied = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.plugin-card-actions button')).find((x) => /Применить на доску/.test(x.textContent || ''));
  if (!b) return false;
  b.click(); return true;
});
await page.waitForTimeout(3000);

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
  return { corner: at(2, 2), center: at(30, 30) };
});

out.errors = errors.slice(0, 6);
await browser.close();
console.log(JSON.stringify(out, null, 2));
