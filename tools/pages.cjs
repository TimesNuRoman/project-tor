const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/page-landing.png' });
  await page.getByRole('button', { name: /Открыть редактор/ }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/page-start.png' });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/page-editor-compact.png' });
  console.log(JSON.stringify({
    theme: await page.evaluate(() => document.documentElement.dataset.theme),
    compact: await page.locator('.chat.compact').count(),
    errs
  }));
  await browser.close();
})();