const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=9#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  const modelBtn = await page.getByTitle('Модель').count();
  const subBtn = await page.getByTitle('Сабагенты').count();
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(250);
  const options = await page.locator('.pick-menu button').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-pickers.png' });
  console.log(JSON.stringify({ modelBtn, subBtn, options, errs }));
  await browser.close();
})();