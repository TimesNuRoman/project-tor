/**
 * Проверка синхронизации плагинов с сервером.
 *
 * Сценарий: плагин лежит в локальном хранилище → приложение стартует
 * с включённым серверным режимом → синк отправляет плагин в аккаунт.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 8801;
const DB = join(mkdtempSync(join(tmpdir(), 'panel-sync-')), 'panel.db');
const BASE = 'http://127.0.0.1:' + PORT;
const APP = 'http://127.0.0.1:8935/index.html?v=my0erdf3';

const log = (m) => process.stderr.write('[sync] ' + m + '\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('npx', ['tsx', 'src/index.ts'], {
  cwd: '/workspace/panel/server',
  env: { ...process.env, PORT: String(PORT), PANEL_DB: DB },
  stdio: ['ignore', 'ignore', 'pipe']
});
server.stderr.on('data', (d) => {
  const s = String(d);
  if (/error|Error/.test(s)) log('server-err: ' + s.trim().slice(0, 160));
});

let up = false;
for (let i = 0; i < 50; i++) {
  await wait(500);
  try {
    const res = await fetch(BASE + '/api/health');
    if (res.ok) { up = true; break; }
  } catch { /* ждём */ }
}
if (!up) { log('сервер не поднялся'); server.kill(); process.exit(1); }
log('сервер поднялся');

// Регистрация и вход.
const email = 'sync@test.dev';
const pass = 'pass12345';
async function auth(path) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: pass })
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
let a = await auth('/api/auth/register');
let token = a.data.token || a.data.user?.token;
if (!token) {
  a = await auth('/api/auth/login');
  token = a.data.token || a.data.user?.token;
}
log('токен: ' + (token ? 'есть' : 'нет'));
if (!token) { server.kill(); process.exit(1); }

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(1500);

// 1. Включаем серверный режим и кладём плагин в хранилище ДО старта приложения.
await page.evaluate(({ url, token }) => {
  localStorage.setItem('panel.serverUrl', url);
  localStorage.setItem('panel.token', token);
}, { url: BASE, token });
log('серверный режим и токен в localStorage');

await page.evaluate(async () => {
  const now = Date.now();
  const plugin = {
    id: 'plug_sync_test', name: 'Плагин для синка',
    description: 'Проверка синхронизации', when: 'синк',
    icon: { kind: 'emoji', value: 'S' },
    ops: [{ op: 'photo', action: 'remove_bg', target: 'last' }],
    finish: '', tags: ['фото'], author: 'agent', version: 1,
    changelog: [], createdAt: now, updatedAt: now
  };
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('panel', 2);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const tx = db.transaction('knowledge', 'readwrite');
    tx.objectStore('knowledge').put({ approaches: [], memory: [], plugins: [plugin] }, 'knowledge');
    tx.oncomplete = () => res(true);
    tx.onerror = () => rej(tx.error);
  });
  db.close();
});
log('плагин посеян в хранилище');

// 2. Перезагружаем — приложение стартует и синхронизирует.
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(5000);
log('перезагрузились, ждём синк');

// 3. Проверяем сервер.
const list = await fetch(BASE + '/api/plugins', { headers: { authorization: 'Bearer ' + token } });
const data = await list.json().catch(() => ({}));

const result = {
  serverStatus: list.status,
  serverPlugins: (data.plugins ?? []).map((p) => ({ id: p.id, name: p.name, ops: p.ops?.length ?? 0 })),
  errors: errors.slice(0, 6)
};
await browser.close();
server.kill();
console.log(JSON.stringify(result, null, 2));
