const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const m = await page.evaluate(() => {
    const f = document.querySelector('.agent-float');
    const body = document.querySelector('.float-body');
    const chat = document.querySelector('.chat');
    const comp = document.querySelector('.composer');
    const r = (el) => el ? { h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) } : null;
    return { float: r(f), body: r(body), chat: r(chat), composer: r(comp), overflow: getComputedStyle(f).overflow };
  });
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-collapsed.png' });
  console.log(JSON.stringify(m, null, 2));
  await browser.close();
})();