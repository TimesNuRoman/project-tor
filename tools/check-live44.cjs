const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=46#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  await page.getByTitle('Ключ MiniMax').click();
  await page.waitForTimeout(400);
  const box = await page.locator('.key-modal').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-key-modal-final.png' });
  console.log(JSON.stringify({ top: Math.round(box.y), bottom: Math.round(box.y + box.height), errs }));
  await browser.close();
})();