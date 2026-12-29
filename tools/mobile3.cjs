const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const closed = await page.locator('.panel.open').count();
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  // в колонке: 8 инструментов, затем Слои (индекс 8)
  await page.locator('.rail.mobile-open .icon-btn').nth(8).click();
  await page.waitForTimeout(500);
  const open = await page.locator('.panel.layers.open').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-sheet.png' });
  console.log(JSON.stringify({ closed, open, errs }));
  await browser.close();
})();