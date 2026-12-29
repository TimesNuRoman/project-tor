/**
 * Проверка живого адреса: лендинг с фичами и окно проектов.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'https://panel-editor.space.mcode.io/index.html?v=my1h1v44';
const log = (m) => process.stderr.write('[L] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(2500);
log('штамп: ' + await page.evaluate(() => window.__PANEL_BUILD));

const landing = await page.evaluate(() => ({
  badge: !!document.querySelector('.hero-badge'),
  features: document.querySelectorAll('.feature').length,
  whats: document.querySelectorAll('.feature-what').length,
  hows: document.querySelectorAll('.feature-how').length,
  steps: document.querySelectorAll('.how-steps li').length
}));
log('лендинг: ' + JSON.stringify(landing));

await page.goto(URL + '#/app/workspace', { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(2200);
const ws = await page.evaluate(() => ({
  screen: !!document.querySelector('.workspace'),
  cards: document.querySelectorAll('.project-card').length,
  blocks: Array.from(document.querySelectorAll('.workspace-settings .block-title')).map((b) => b.textContent),
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  panelFits: (() => {
    const p = document.querySelector('.workspace-settings');
    if (!p) return false;
    const r = p.getBoundingClientRect();
    return r.right <= document.documentElement.clientWidth + 1;
  })()
}));
log('окно проектов: ' + JSON.stringify(ws));
await page.screenshot({ path: '/workspace/panel/live-workspace.png' });
log('ошибки: ' + JSON.stringify(errors.slice(0, 4)));
await browser.close();
