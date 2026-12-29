const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.removeItem('panel.minimaxKey'); localStorage.removeItem('panel.token'); localStorage.removeItem('panel.serverUrl'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  // открыть модалку ключа кнопкой в композере
  await page.getByTitle('Ключ MiniMax').click();
  await page.waitForTimeout(400);
  const modal = await page.locator('.key-modal').count();
  await page.locator('.key-modal input').fill('sk-cp-test');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.waitForTimeout(500);
  const key = await page.evaluate(() => localStorage.getItem('panel.minimaxKey'));
  const note = await page.locator('.chat-hint').first().innerText().catch(() => '');
  // список моделей
  await page.locator('.composer .pick-model').click();
  await page.waitForTimeout(300);
  const models = await page.locator('.pick-menu button').allTextContents();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/key-modal.png' });
  console.log(JSON.stringify({ modal, key, note, models: models.slice(0, 4), errs }));
  await browser.close();
})();