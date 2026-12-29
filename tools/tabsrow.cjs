const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const tabs = await page.locator('.chat-tabs').boundingBox();
  const toggle = await page.locator('.chat-toggle').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/tabs-row.png' });
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(400);
  const full = await page.locator('.agent-float.full').count();
  console.log(JSON.stringify({ sameRow: Math.abs(tabs.y - toggle.y) < 24, tabsY: Math.round(tabs.y), toggleY: Math.round(toggle.y), toggledToFull: full, errs }));
  await browser.close();
})();