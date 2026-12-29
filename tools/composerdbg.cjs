const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const m = await page.evaluate(() => {
    const comp = document.querySelector('.composer');
    const kids = [...comp.children].map(el => ({ cls: el.className, h: Math.round(el.getBoundingClientRect().height), disp: getComputedStyle(el).display }));
    const pill = comp.querySelector('.composer-pill');
    const pk = [...pill.children].map(el => ({ cls: el.className, h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width), disp: getComputedStyle(el).display }));
    return { kids, pk, composerH: Math.round(comp.getBoundingClientRect().height) };
  });
  console.log(JSON.stringify(m, null, 2));
  await browser.close();
})();