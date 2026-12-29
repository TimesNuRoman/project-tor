const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(300);
  await page.getByTitle('Развернуть на весь экран').click();
  await page.waitForTimeout(400);
  const comp = await page.locator('.composer-pill').boundingBox();
  const list = await page.locator('.chat-list').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/fullscreen-chat.png' });
  console.log(JSON.stringify({ compBottom: Math.round(comp.y + comp.height), viewportH: 940, listBottom: Math.round(list.y + list.height) }));
  await browser.close();
})();