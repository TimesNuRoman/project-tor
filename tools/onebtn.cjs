const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const buttons = await page.locator('.float-actions .icon-btn').count();
  await page.locator('.float-actions .icon-btn').click();
  await page.waitForTimeout(400);
  const full = await page.locator('.agent-float.full').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/one-button.png' });
  await page.locator('.float-actions .icon-btn').click();
  await page.waitForTimeout(300);
  const compact = await page.locator('.agent-float.full').count();
  console.log(JSON.stringify({ buttons, fullAfterClick: full, compactAfterSecond: compact, errs }));
  await browser.close();
})();