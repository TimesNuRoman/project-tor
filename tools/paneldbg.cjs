const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.locator('.rail-toggle').click();
  await page.waitForTimeout(400);
  await page.locator('.rail.mobile-open .icon-btn').nth(9).click();
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    const p = document.querySelector('.panel.inspector');
    if (!p) return 'no-panel';
    const cs = getComputedStyle(p);
    const r = p.getBoundingClientRect();
    return { cls: p.className, transform: cs.transform, opacity: cs.opacity, visibility: cs.visibility, z: cs.zIndex, pos: cs.position, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
  });
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/panel-mobile.png' });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();