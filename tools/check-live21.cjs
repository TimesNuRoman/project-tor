const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=20#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  const closed = await page.locator('.panel.open').count();
  await page.locator('.rail .icon-btn').nth(9).click();
  await page.waitForTimeout(400);
  const sideOpen = await page.locator('.panel.inspector.open').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-panels.png' });
  console.log(JSON.stringify({ closed, sideOpen, errs }));
  await browser.close();
})();