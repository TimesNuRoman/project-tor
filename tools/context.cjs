const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(400);
  const items = await page.locator('.context-pop button').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/context-menu.png' });
  await page.getByRole('button', { name: 'Choose a style' }).click();
  await page.waitForTimeout(500);
  const styles = await page.locator('.style-card .style-name').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/context-drawer.png' });
  // применяем стиль
  await page.locator('.style-card').first().click();
  await page.waitForTimeout(400);
  const drawerLeft = await page.locator('.context-drawer').count();
  console.log(JSON.stringify({ items, styles, drawerLeft, errs }));
  await browser.close();
})();