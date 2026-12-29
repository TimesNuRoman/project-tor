const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=22#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const mic = await page.locator('.ico-btn.mic').count();
  const ta = await page.locator('.composer-pill textarea').boundingBox();
  const foot = await page.locator('.pill-actions').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-composer.png' });
  console.log(JSON.stringify({ mic, textAboveIcons: foot.y > ta.y, errs }));
  await browser.close();
})();