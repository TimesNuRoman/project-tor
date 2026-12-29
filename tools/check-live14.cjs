const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=13#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  const more = await page.locator('.chat-tabs button').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-tabs.png' });
  console.log(JSON.stringify({ tabButtons: more, errs }));
  await browser.close();
})();