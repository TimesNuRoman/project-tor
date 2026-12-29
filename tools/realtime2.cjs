const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8798/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await res.json();
    localStorage.setItem('panel.token', j.token);
    localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8798');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(300);
  await page.locator('.composer-pill textarea').fill('Собери экран');
  await page.keyboard.press('Enter');
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(300);
    const len = await page.evaluate(() => {
      const el = document.querySelector('.agent-body');
      return el ? el.innerText.length : 0;
    });
    samples.push(len);
  }
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/realtime.png' });
  const nodes = await page.locator('svg.canvas g[data-node]').count();
  console.log(JSON.stringify({ samples, nodes, errs }));
  await browser.close();
})();