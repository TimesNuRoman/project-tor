const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=35#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.mouse.move(box.x + 500, box.y + 400);
  for (let i = 0; i < 8; i++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control'); await page.waitForTimeout(70); }
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-grid.png' });
  console.log(JSON.stringify({ errs }));
  await browser.close();
})();