const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const fab = await page.locator('.model-fab .pick-model').boundingBox();
  const inComposer = await page.locator('.composer .pick-model').isVisible();
  await page.locator('.model-fab .pick-model').click();
  await page.waitForTimeout(300);
  const menuOpen = await page.locator('.pick-menu').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/model-bottom-right.png' });
  console.log(JSON.stringify({ fabRight: Math.round(fab.x), fabBottom: Math.round(fab.y + fab.height), inComposerVisible: inComposer, menuOpen, errs }));
  await browser.close();
})();