const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  // сворачиваем чат
  await page.locator('.chat-collapse').click();
  await page.waitForTimeout(400);
  const strip = await page.locator('.agent-float').count();
  const fab = await page.locator('.agent-fab').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-fab.png' });
  // открываем обратно
  await page.locator('.agent-fab').click();
  await page.waitForTimeout(400);
  const back = await page.locator('.agent-float').count();
  console.log(JSON.stringify({ stripAfterCollapse: strip, fabShown: fab, reopened: back, errs }));
  await browser.close();
})();