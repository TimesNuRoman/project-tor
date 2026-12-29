const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=26#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1100);
  const pick = page.locator('[data-pick="agents"]');
  await pick.click();
  await page.waitForTimeout(300);
  const open1 = await page.locator('.pick-menu').count();
  await pick.click();
  await page.waitForTimeout(300);
  const open2 = await page.locator('.pick-menu').count();
  console.log(JSON.stringify({ open1, closedOnSecondClick: open2 === 0, errs }));
  await browser.close();
})();