const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=25#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1100);
  const buttons = await page.locator('.float-actions .icon-btn').count();
  await page.locator('.float-actions .icon-btn').click();
  await page.waitForTimeout(400);
  const full = await page.locator('.agent-float.full').count();
  console.log(JSON.stringify({ buttons, toggledToFull: full, errs }));
  await browser.close();
})();