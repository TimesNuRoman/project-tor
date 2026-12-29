const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=43#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    localStorage.setItem('panel.minimaxKey', 'REDACTED_MINIMAX_KEY_USE_ENV_MINIMAX_API_KEY');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.locator('.composer .pick-model').click();
  await page.waitForTimeout(300);
  const models = await page.locator('.pick-menu button').allTextContents();
  const active = await page.locator('.pick-menu button.active').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-models.png' });
  console.log(JSON.stringify({ models, active, errs }));
  await browser.close();
})();