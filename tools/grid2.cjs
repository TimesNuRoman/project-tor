const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  // рисуем узел, чтобы было видно сетку
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down();
  await page.mouse.move(box.x + 460, box.y + 340, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/grid-fixed-1.png' });
  // зум
  await page.mouse.move(box.x + 500, box.y + 400);
  for (let i = 0; i < 8; i++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control'); await page.waitForTimeout(70); }
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/grid-fixed-3.png' });
  console.log('ok');
  await browser.close();
})();