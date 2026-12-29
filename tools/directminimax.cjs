const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.removeItem('panel.token');
    localStorage.removeItem('panel.serverUrl');
    localStorage.setItem('panel.minimaxKey', 'REDACTED_MINIMAX_KEY_USE_ENV_MINIMAX_API_KEY');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const model = await page.locator('.composer .pick-model .pick-label').innerText().catch(() => '—');
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(300);
  await page.locator('.composer-pill textarea').fill('Скажи одним словом: работает?');
  await page.keyboard.press('Enter');
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(400);
    const txt = await page.evaluate(() => document.querySelector('.agent-body')?.innerText ?? '');
    samples.push(txt.slice(0, 40));
  }
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/direct-minimax.png' });
  console.log(JSON.stringify({ model, samples, errs }));
  await browser.close();
})();