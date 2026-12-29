const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const card = await page.locator('.agent-float').boundingBox();
  const ta = await page.locator('.composer-pill textarea').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-chat-height.png' });
  console.log(JSON.stringify({ cardH: Math.round(card.height), cardBottom: Math.round(card.y + card.height), viewportH: 844, taH: Math.round(ta.height) }));
  await browser.close();
})();