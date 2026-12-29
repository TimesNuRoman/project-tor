const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const zoomVisible = await page.locator('.zoom-controls').isVisible();
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(400);
  const handleIcons = await page.locator('.float-actions .icon-btn svg').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-icons.png' });
  console.log(JSON.stringify({ zoomVisible, handleIcons, errs }));
  await browser.close();
})();