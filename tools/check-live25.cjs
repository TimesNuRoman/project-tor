const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=24#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const zoomVisible = await page.locator('.zoom-controls').isVisible();
  const mic = await page.locator('.ico-btn.mic').count();
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-mobile-final.png' });
  console.log(JSON.stringify({ zoomVisible, mic, errs }));
  await browser.close();
})();