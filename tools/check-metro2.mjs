/**
 * Проверка: Metro-стиль, плитки без текста, прокрутка, шапка на телефоне.
 */
import pkg from '/usr/local/lib/node_modules/playwright/index.js';
const { chromium } = pkg;

const EXEC = '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const URL = 'http://127.0.0.1:8945/index.html?v=my1jv4pq';
const log = (m) => process.stderr.write('[m] ' + m + '\n');

const browser = await chromium.launch({ executablePath: EXEC, args: ['--no-sandbox'] });

// Телефон.
const mob = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await mob.goto(URL, { waitUntil: 'domcontentloaded' });
await mob.waitForTimeout(1800);
const landing = await mob.evaluate(() => {
  const el = document.querySelector('.landing');
  el.scrollTop = 900;
  const tile = document.querySelector('.tile');
  const cs = tile ? getComputedStyle(tile) : null;
  return {
    scrollTop: el.scrollTop,
    max: el.scrollHeight - el.clientHeight,
    tiles: document.querySelectorAll('.tile').length,
    tileRadius: cs?.borderRadius,
    tileBg: cs?.backgroundColor,
    tileText: (tile?.textContent || '').trim(),
    tileParas: tile ? tile.querySelectorAll('p').length : -1,
    steps: document.querySelectorAll('.step').length,
    bg: getComputedStyle(document.querySelector('.landing')).backgroundColor
  };
});
log('лендинг: ' + JSON.stringify(landing));
await mob.screenshot({ path: '/tmp/panelshots/m2-landing-mob.png', fullPage: true });

// Окно проектов: шапка не вылезает за край.
await mob.goto(URL + '#/app/projects', { waitUntil: 'domcontentloaded' });
await mob.waitForTimeout(1500);
const projects = await mob.evaluate(() => {
  const top = document.querySelector('.screen-top');
  const r = top.getBoundingClientRect();
  const actions = document.querySelector('.screen-top-actions');
  const ar = actions.getBoundingClientRect();
  return {
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    topRight: Math.round(r.right),
    actionsRight: Math.round(ar.right),
    innerW: window.innerWidth,
    fits: ar.right <= window.innerWidth + 1,
    grid: !!document.querySelector('.project-grid'),
    settingsHere: !!document.querySelector('.settings-body'),
    search: !!document.querySelector('.screen-search')
  };
});
log('проекты: ' + JSON.stringify(projects));
await mob.screenshot({ path: '/tmp/panelshots/m2-projects-mob.png' });

// Настройки отдельным окном.
await mob.goto(URL + '#/app/settings', { waitUntil: 'domcontentloaded' });
await mob.waitForTimeout(1500);
const settings = await mob.evaluate(() => {
  const el = document.querySelector('.screen');
  el.scrollTop = 400;
  return {
    hash: location.hash,
    settings: !!document.querySelector('.settings-body'),
    projectsHere: !!document.querySelector('.project-grid'),
    cards: document.querySelectorAll('.settings-card').length,
    scrollable: el.scrollHeight - el.clientHeight,
    scrollTop: el.scrollTop
  };
});
log('настройки: ' + JSON.stringify(settings));
await mob.screenshot({ path: '/tmp/panelshots/m2-settings-mob.png' });

await browser.close();
