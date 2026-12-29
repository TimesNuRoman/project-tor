const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.route('**/api/ai/models', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: ['MiniMax-M2', 'MiniMax-M1', 'MiniMax-Text-01'] }) }));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByTitle(/Модель:/).click();
  await page.waitForTimeout(300);
  const items = await page.locator('.pick-menu button').allTextContents();
  const active = await page.locator('.pick-menu button.active').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/model-picker.png' });
  console.log(JSON.stringify({ items, active }));
  await browser.close();
})();