/**
 * Проверка: прокрутка работает, проекты и настройки — разные окна.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;
const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8944/index.html?v=my1imdgo';
const log = (m) => process.stderr.write('[s2] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);

// 1. Лендинг прокручивается.
const landing = await page.evaluate(() => {
  const el = document.querySelector('.landing');
  const before = el.scrollTop;
  el.scrollTop = 500;
  const after = el.scrollTop;
  const last = el.scrollHeight - el.clientHeight;
  return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, before, after, maxScroll: last };
});
log('лендинг: ' + JSON.stringify(landing));

// 2. Кнопка «Настройки» ведёт в отдельное окно.
const toSettings = await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Настройки/.test(x.textContent || ''));
  if (!b) return false;
  b.click();
  return true;
});
await page.waitForTimeout(900);
const settings = await page.evaluate(() => ({
  hash: location.hash,
  screen: !!document.querySelector('.screen'),
  isSettings: !!document.querySelector('.settings-body'),
  projectsHere: !!document.querySelector('.project-grid'),
  cards: document.querySelectorAll('.settings-card').length
}));
log('после «Настройки»: ' + JSON.stringify(settings));

// 3. Настройки прокручиваются отдельно.
const setScroll = await page.evaluate(() => {
  const el = document.querySelector('.screen');
  el.scrollTop = 400;
  return { scrollTop: el.scrollTop, max: el.scrollHeight - el.clientHeight, sh: el.scrollHeight, ch: el.clientHeight };
});
log('прокрутка настроек: ' + JSON.stringify(setScroll));

// 4. Кнопка «Проекты» — назад к списку.
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('button')).find((x) => /Проекты/.test(x.textContent || ''));
  if (b) b.click();
});
await page.waitForTimeout(900);
const projects = await page.evaluate(() => ({
  hash: location.hash,
  grid: !!document.querySelector('.project-grid'),
  settingsHere: !!document.querySelector('.settings-body'),
  search: !!document.querySelector('.screen-search'),
  cards: document.querySelectorAll('.project-card').length
}));
log('окно проектов: ' + JSON.stringify(projects));

const ps = await page.evaluate(() => {
  const el = document.querySelector('.screen');
  el.scrollTop = 300;
  return { scrollTop: el.scrollTop, max: el.scrollHeight - el.clientHeight };
});
log('прокрутка проектов: ' + JSON.stringify(ps));

log('ошибки: ' + JSON.stringify(errors.slice(0, 4)));
await browser.close();
