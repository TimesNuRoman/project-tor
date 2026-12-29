const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=5#/app', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  const guestBtn = await page.getByRole('button', { name: /Открыть без аккаунта/ }).count();
  const themeToggle = await page.getByTitle('Светлая / тёмная тема').count();
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-guest.png' });
  await page.getByRole('button', { name: /Открыть без аккаунта/ }).first().click();
  await page.waitForTimeout(700);
  const hash = await page.evaluate(() => location.hash);
  const editor = await page.locator('svg.canvas').count();
  console.log(JSON.stringify({ guestBtn, themeToggle, bg, hash, editor, errs }));
  await browser.close();
})();