const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const lockInComposer = await page.locator('.composer .ico-btn[title="Ключ MiniMax"]').count();
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  await page.locator('.rail.mobile-open .icon-btn').nth(9).click(); // Свойства
  await page.waitForTimeout(500);
  const keyRow = await page.locator('.key-row').count();
  await page.locator('.key-row .link').click();
  await page.waitForTimeout(300);
  const input = await page.locator('.key-row input').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/key-row.png' });
  console.log(JSON.stringify({ lockInComposer, keyRow, input, errs }));
  await browser.close();
})();