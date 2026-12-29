const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  const titles = await page.locator('.rail.mobile-open .icon-btn').evaluateAll(els => els.map(e => e.getAttribute('title')));
  console.log(JSON.stringify(titles));
  await browser.close();
})();