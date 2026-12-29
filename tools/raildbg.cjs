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
    const rail = document.querySelector('.rail');
    const grp = rail.querySelector('.rail-group');
    const cs = getComputedStyle(rail);
    const gs = getComputedStyle(grp);
    return {
      rail: { rect: rail.getBoundingClientRect().toJSON(), pos: cs.position, w: cs.width, h: cs.height, display: cs.display, overflow: cs.overflow },
      group: { display: gs.display, flexDirection: gs.flexDirection, rect: grp.getBoundingClientRect().toJSON(), h: gs.height },
      icons: grp.querySelectorAll('.icon-btn').length
    };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();