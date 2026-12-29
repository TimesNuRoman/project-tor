const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8796/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await res.json();
    localStorage.setItem('panel.token', j.token);
    localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8796');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(300);
  await page.locator('.composer-pill textarea').fill('Проверка истории');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  const before = await page.locator('.bubble.user').count();
  // сворачиваем и разворачиваем чат
  await page.locator('.float-actions .icon-btn').nth(1).click();
  await page.waitForTimeout(500);
  const collapsed = await page.locator('.agent-float').count();
  await page.locator('.agent-fab').click().catch(() => {});
  await page.waitForTimeout(600);
  const afterCollapse = await page.locator('.bubble.user').count();
  // перезагрузка страницы
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(400);
  const afterReload = await page.locator('.bubble.user').count();
  console.log(JSON.stringify({ before, collapsed, afterCollapse, afterReload, errs }));
  await browser.close();
})();