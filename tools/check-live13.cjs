const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=12#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(350);
  const items = await page.locator('.context-pop button').allTextContents();
  await page.getByRole('button', { name: 'Pick a skill' }).click();
  await page.waitForTimeout(400);
  const skills = await page.locator('.skill-item b').allTextContents();
  const drawerWidth = await page.locator('.context-drawer').evaluate(el => el.getBoundingClientRect().width);
  console.log(JSON.stringify({ items, skills, drawerWidth, errs }));
  await browser.close();
})();