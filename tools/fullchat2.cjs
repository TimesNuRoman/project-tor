const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(400);
  const comp = await page.locator('.composer-pill').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/full-chat-anchored.png' });
  // десктоп: низ карточки должен совпадать с низом окна (минус статус-бар)
  console.log(JSON.stringify({ compBottom: Math.round(comp.y + comp.height), viewportH: 940 }));
  await browser.close();
})();