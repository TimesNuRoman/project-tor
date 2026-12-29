const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=16#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Add image or file' }).click();
  await page.waitForTimeout(300);
  await page.locator('input[type=file]').setInputFiles(['/tmp/wide.png', '/tmp/tall.png']);
  await page.waitForTimeout(1000);
  const sizes = await page.evaluate(() => [...document.querySelectorAll('svg.canvas image')].map(i => ({
    w: Math.round(i.getAttribute('width')), h: Math.round(i.getAttribute('height'))
  })));
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-image-fit.png' });
  console.log(JSON.stringify({ sizes, errs }));
  await browser.close();
})();