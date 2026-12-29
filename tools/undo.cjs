const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 220, box.y + 220); await page.mouse.down();
  await page.mouse.move(box.x + 430, box.y + 360, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const nodesBefore = await page.locator('svg.canvas g[data-node]').count();
  // отмена
  await page.locator('.canvas-actions .icon-btn').first().click();
  await page.waitForTimeout(300);
  const afterUndo = await page.locator('svg.canvas g[data-node]').count();
  // повтор
  await page.locator('.canvas-actions .icon-btn').nth(1).click();
  await page.waitForTimeout(300);
  const afterRedo = await page.locator('svg.canvas g[data-node]').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/undo-top-right.png' });
  console.log(JSON.stringify({ nodesBefore, afterUndo, afterRedo, errs }));
  await browser.close();
})();