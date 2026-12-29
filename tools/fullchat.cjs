const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  // раскрыть чат полностью
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(500);
  const list = await page.locator('.chat-list').boundingBox();
  const comp = await page.locator('.composer-pill').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/full-chat.png' });
  console.log(JSON.stringify({ listBottom: Math.round(list.y + list.height), compTop: Math.round(comp.y), composerAtBottom: comp.y >= list.y + list.height - 5 }));
  await browser.close();
})();