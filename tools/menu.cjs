const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(350);
  const menuBox = await page.locator('.pick-menu').boundingBox();
  const clipped = await page.evaluate(() => {
    const m = document.querySelector('.pick-menu');
    if (!m) return 'no-menu';
    const r = m.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), fitsTop: r.top >= 0, fitsBottom: r.bottom <= window.innerHeight };
  });
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/menu-fixed.png' });
  console.log(JSON.stringify({ menuBox, clipped, errs }));
  await browser.close();
})();