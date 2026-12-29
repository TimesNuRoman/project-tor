const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const closed = await page.locator('.panel.open').count();
  const canvasBox = await page.locator('svg.canvas').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/panels-closed.png' });
  // открыть слои
  await page.locator('.rail .icon-btn').nth(8).click();
  await page.waitForTimeout(400);
  const layersOpen = await page.locator('.panel.layers.open').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/panels-layers.png' });
  console.log(JSON.stringify({ closed, layersOpen, canvasW: Math.round(canvasBox.width), errs }));
  await browser.close();
})();