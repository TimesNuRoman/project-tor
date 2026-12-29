const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/grid-zoom1.png' });
  // зум 300% через Ctrl+колело
  const box = await page.locator('svg.canvas').boundingBox();
  await page.mouse.move(box.x + 500, box.y + 400);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/grid-zoom3.png' });
  const badge = await page.locator('.zoom-badge').count();
  console.log(JSON.stringify({ badge }));
  await browser.close();
})();