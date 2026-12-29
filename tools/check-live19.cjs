const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=18#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(350);
  const menu = await page.locator('.context-pop button').allTextContents();
  await page.getByRole('button', { name: 'Design library' }).click();
  await page.waitForTimeout(400);
  const tabs = await page.locator('.lib-tabs button').allTextContents();
  const bg = await page.locator('.context-drawer').evaluate(el => getComputedStyle(el).backgroundColor);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-library.png' });
  console.log(JSON.stringify({ menu, tabs, bg, errs }));
  await browser.close();
})();