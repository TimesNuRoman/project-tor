const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=7#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  const rail = await page.locator('.rail .icon-btn').count();
  const toolbar = await page.locator('.toolbar').count();
  await page.locator('.rail .icon-btn').nth(3).hover();
  await page.waitForTimeout(350);
  const tip = await page.locator('.tip').count();
  const tipText = tip ? await page.locator('.tip').innerText() : '';
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-rail.png' });
  console.log(JSON.stringify({ rail, toolbar, tip, tipText, errs }));
  await browser.close();
})();