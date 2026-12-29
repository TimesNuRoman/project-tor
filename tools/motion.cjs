const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 340, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(250);
  const pop = await page.locator('.node-pop').count();
  // открыть панель слоёв — проверим анимацию
  await page.locator('.rail .icon-btn').nth(8).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/motion-01.png' });
  console.log(JSON.stringify({ pop, errs }));
  await browser.close();
})();