const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.removeItem('panel.token'); localStorage.removeItem('panel.serverUrl'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(300);
  const hint = await page.locator('.chat-hint').first().innerText();
  // модель по умолчанию
  await page.locator('.composer .pick-model').click();
  await page.waitForTimeout(300);
  const models = await page.locator('.pick-menu button').allTextContents();
  await page.keyboard.press('Escape');
  // отправляем запрос — идёт напрямую в Pollinations
  await page.locator('.composer-pill textarea').fill('Скажи одним словом: работает?');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(6000);
  const msgs = await page.locator('.agent-msg').count();
  const body = await page.locator('.agent-body').first().innerText().catch(() => '');
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/serverless-agent.png' });
  console.log(JSON.stringify({ hint, models, msgs, body: body.slice(0, 160), errs }));
  await browser.close();
})();