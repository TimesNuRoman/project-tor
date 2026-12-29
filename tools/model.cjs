const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByTitle(/Модель:/).click();
  await page.waitForTimeout(300);
  const items = await page.locator('.pick-menu button').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/model-picker.png' });
  const w = await page.locator('.pick-model').boundingBox();
  console.log(JSON.stringify({ items, modelBtnW: Math.round(w.width), errs }));
  await browser.close();
})();