const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=37#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const modelLabel = await page.locator('.composer .pick-model .pick-label').innerText().catch(() => '—');
  const hint = await page.locator('.chat-hint').first().innerText().catch(() => '—');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-final.png' });
  console.log(JSON.stringify({ modelLabel, hint, errs }));
  await browser.close();
})();