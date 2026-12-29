const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type()==='error') errs.push('c:'+m.text()); });
  await page.goto('http://127.0.0.1:4174/#/app', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8788'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Настройки/ }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Продолжить как гость/ }).click();
  await page.waitForTimeout(1500);
  const st = await page.evaluate(async () => {
    const t = localStorage.getItem('panel.token');
    const r = await fetch('http://127.0.0.1:8788/api/me', { headers: { authorization: 'Bearer ' + t } });
    return { token: t ? t.slice(0, 12) : null, me: r.status };
  });
  const chip = await page.locator('.user-chip').count();
  console.log(JSON.stringify({ st, chip, errs: errs.slice(0, 3) }));
  await browser.close();
})();