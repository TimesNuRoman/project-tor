const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=39#/', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(800);
  const hero = await page.locator('.hero h1').innerText().catch(() => '—');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-landing.png' });
  await page.goto('https://panel-editor.space.mcode.io/?v=39#/app', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const projects = await page.locator('.projects-head h2').innerText().catch(() => '—');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-start.png' });
  console.log(JSON.stringify({ hero, projects, errs }));
  await browser.close();
})();