const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(400);
  const card = await page.locator('.agent-float').boundingBox();
  const comp = await page.locator('.composer-pill').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-full-chat.png' });
  console.log(JSON.stringify({ fullCardH: Math.round(card.height), composerH: Math.round(comp.height), composerBottom: Math.round(comp.y + comp.height), viewportH: 844 }));
  await browser.close();
})();