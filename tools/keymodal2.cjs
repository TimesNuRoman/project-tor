const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByTitle('Ключ MiniMax').click();
  await page.waitForTimeout(400);
  const box = await page.locator('.key-modal').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/key-modal-fixed.png' });
  console.log(JSON.stringify({ modalTop: Math.round(box.y), modalBottom: Math.round(box.y + box.height), viewport: 844, errs }));
  await browser.close();
})();