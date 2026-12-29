const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const toggle = await page.locator('.rail-toggle').count();
  const toggleVisible = await page.locator('.rail-toggle').isVisible();
  // открыть столбец инструментов
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  const column = await page.locator('.rail.mobile-open').count();
  const tools = await page.locator('.rail.mobile-open .icon-btn').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-tools.png' });
  // закрыть столбец и раскрыть чат
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(300);
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(500);
  const expanded = await page.locator('.app.chat-expanded').count();
  const toggleHidden = !(await page.locator('.rail-toggle').isVisible());
  const ph = await page.locator('.composer-pill textarea').getAttribute('placeholder');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-chat.png' });
  console.log(JSON.stringify({ toggle, toggleVisible, column, tools, expanded, toggleHidden, ph, errs }));
  await browser.close();
})();