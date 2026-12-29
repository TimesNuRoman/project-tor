const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=27#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1100);
  const tabs = await page.locator('.chat-tabs').boundingBox();
  const toggle = await page.locator('.chat-toggle').boundingBox();
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(400);
  const full = await page.locator('.agent-float.full').count();
  console.log(JSON.stringify({ sameRow: Math.abs(tabs.y - toggle.y) < 24, toggleAtRight: toggle.x > tabs.x + tabs.width - 120, toggledToFull: full, errs }));
  await browser.close();
})();