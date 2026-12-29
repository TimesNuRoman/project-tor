const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=40#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { localStorage.removeItem('panel.token'); localStorage.removeItem('panel.serverUrl'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  // открываем чат и отправляем
  const fab = await page.locator('.agent-fab').count();
  if (fab) { await page.locator('.agent-fab').click(); await page.waitForTimeout(400); }
  const model = await page.locator('.composer .pick-model .pick-label').innerText().catch(() => '—');
  await page.locator('.composer-pill textarea').fill('Хай');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3500);
  const compactRow = await page.locator('.compact-row').first().innerText().catch(() => '');
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(600);
  const body = await page.locator('.agent-body').first().innerText().catch(() => '');
  const userMsg = await page.locator('.bubble.user').first().innerText().catch(() => '');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-mobile-send.png' });
  console.log(JSON.stringify({ fab, model, userMsg, body: body.slice(0, 120), errs }));
  await browser.close();
})();