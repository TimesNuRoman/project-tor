const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto('http://127.0.0.1:8892/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  // рисуем линию
  await page.getByLabel('Линия').click();
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(600, 450, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/tools/line1.png' });
  // выделяем и смотрим рамку
  await page.getByLabel('Выбор').click().catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/tools/line2.png' });
  // крутим за ручку
  const handle = page.locator('svg circle[fill="#ffffff"]').first();
  const box = await handle.boundingBox();
  console.log('rotate handle box:', JSON.stringify(box));
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 90, { steps: 14 });
    await page.mouse.up();
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/workspace/panel/tools/line3.png' });
  await browser.close();
})();