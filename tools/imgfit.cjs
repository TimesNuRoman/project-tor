const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Add image or file' }).click();
  await page.waitForTimeout(300);
  await page.locator('input[type=file]').setInputFiles(['/tmp/wide.png', '/tmp/tall.png']);
  await page.waitForTimeout(900);
  const sizes = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('svg.canvas image')];
    return imgs.map(i => ({ w: Math.round(i.getAttribute('width')), h: Math.round(i.getAttribute('height')) }));
  });
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/image-fit.png' });
  console.log(JSON.stringify({ sizes, errs }));
  await browser.close();
})();