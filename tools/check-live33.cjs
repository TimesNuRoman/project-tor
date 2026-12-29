const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=34#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1100);
  const fab = await page.locator('.model-fab .pick-model').boundingBox();
  const inComposer = await page.locator('.composer .pick-model').isVisible();
  await page.locator('.model-fab .pick-model').click();
  await page.waitForTimeout(300);
  const menu = await page.locator('.pick-menu').count();
  console.log(JSON.stringify({ right: Math.round(fab.x), bottom: Math.round(fab.y + fab.height), inComposer, menu, errs }));
  await browser.close();
})();