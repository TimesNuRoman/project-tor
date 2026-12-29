const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=3', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForSelector('.toolbar', { timeout: 20000 });
  await page.waitForTimeout(500);
  const head = await page.locator('.chat-head').innerText();
  const composer = await page.locator('.composer textarea').getAttribute('placeholder');
  await page.getByTitle('Развернуть на весь экран').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-chat.png' });
  console.log(JSON.stringify({ head, composer, expanded: await page.locator('.agent-drawer.expanded').count(), errs }));
  await browser.close();
})();