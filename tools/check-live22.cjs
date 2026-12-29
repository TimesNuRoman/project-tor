const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=21#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1100);
  const w = await page.locator('.pick-model').boundingBox();
  const title = await page.locator('.pick-model').getAttribute('title');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-model.png' });
  console.log(JSON.stringify({ modelBtnW: Math.round(w.width), title, errs }));
  await browser.close();
})();