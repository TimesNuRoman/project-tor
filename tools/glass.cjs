const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const box = await page.locator('svg.canvas').boundingBox();
  // яркий прямоугольник под карточкой чата
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 180, box.y + 420);
  await page.mouse.down();
  await page.mouse.move(box.x + 700, box.y + 700, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  // выберем жёлтый через инспектор? просто оставим
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/glass-01.png' });
  console.log('ok');
  await browser.close();
})();