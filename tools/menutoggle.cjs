const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const pick = page.locator('[data-pick="agents"]');
  await pick.click();
  await page.waitForTimeout(300);
  const open1 = await page.locator('.pick-menu').count();
  await pick.click();
  await page.waitForTimeout(300);
  const open2 = await page.locator('.pick-menu').count();
  await pick.click();
  await page.waitForTimeout(300);
  const open3 = await page.locator('.pick-menu').count();
  // клик по холсту закрывает
  await pick.click();
  await page.waitForTimeout(200);
  await page.mouse.click(900, 300);
  await page.waitForTimeout(300);
  const open4 = await page.locator('.pick-menu').count();
  console.log(JSON.stringify({ open1, open2, open3, openAfterOutsideClick: open4, errs }));
  await browser.close();
})();