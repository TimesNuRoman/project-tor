const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=10#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(350);
  const opts = await page.locator('.pick-menu button').allTextContents();
  const fits = await page.evaluate(() => {
    const m = document.querySelector('.pick-menu');
    const r = m.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), ok: r.top >= 0 && r.bottom <= window.innerHeight };
  });
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-menu.png' });
  console.log(JSON.stringify({ opts, fits, errs }));
  await browser.close();
})();