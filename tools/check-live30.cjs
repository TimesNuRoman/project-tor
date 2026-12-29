const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=29#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const card = await page.locator('.agent-float').boundingBox();
  const ta = await page.locator('.composer-pill textarea').boundingBox();
  const toggleVisible = await page.locator('.chat-toggle').isVisible();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-mobile-low.png' });
  console.log(JSON.stringify({ cardH: Math.round(card.height), cardBottom: Math.round(card.y + card.height), taH: Math.round(ta.height), toggleVisible, errs }));
  await browser.close();
})();