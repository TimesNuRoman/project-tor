const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=6#/app', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /Настройки/ }).click();
  await page.waitForTimeout(400);
  const mail = await page.getByLabel('Почта').count();
  const reg = await page.getByRole('button', { name: 'Регистрация' }).count();
  const login = await page.getByRole('button', { name: 'Войти' }).count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-noreg.png' });
  console.log(JSON.stringify({ mail, reg, login, errs }));
  await browser.close();
})();