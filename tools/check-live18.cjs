const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=17#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const h = await page.locator('.agent-float').evaluate(el => Math.round(el.getBoundingClientRect().height));
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-mobile-collapsed.png' });
  const dock = await page.locator('.rail .icon-btn').count();
  const more = await page.locator('.chat-tabs .ghost-btn').allTextContents();
  console.log(JSON.stringify({ floatH: h, dockIconsVisible: dock, tabButtons: more, errs }));
  await browser.close();
})();