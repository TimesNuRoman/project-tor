const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const groups = [...document.querySelectorAll('.rail.mobile-open > .rail-group')];
    return groups.map(g => ({
      display: getComputedStyle(g).display,
      dir: getComputedStyle(g).flexDirection,
      kids: g.querySelectorAll('.icon-btn').length,
      rect: g.getBoundingClientRect().toJSON()
    }));
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();