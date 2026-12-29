const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const btn = await page.getByTitle('Сабагенты').boundingBox();
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(300);
  const menu = await page.locator('.pick-menu').boundingBox();
  console.log(JSON.stringify({ btn, menu }));
  await browser.close();
})();