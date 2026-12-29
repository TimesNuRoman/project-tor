const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=36#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 220, box.y + 200); await page.mouse.down();
  await page.mouse.move(box.x + 460, box.y + 340, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(400);
  const chips = await page.locator('.attach-chip').count();
  const chipText = chips ? await page.locator('.attach-chip').first().innerText() : '';
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-attach.png' });
  console.log(JSON.stringify({ chips, chipText, errs }));
  await browser.close();
})();