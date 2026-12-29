const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const body = await page.locator('.start').innerText();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/start-nolocal.png' });
  const serverMentions = (body.match(/сервер/gi) || []).length;
  console.log(JSON.stringify({ serverMentions, body: body.slice(0, 220), errs }));
  await browser.close();
})();