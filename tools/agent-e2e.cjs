const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  // гостевая сессия на тестовом сервере
  await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8796/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await res.json();
    localStorage.setItem('panel.token', j.token);
    localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8796');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  // открываем чат полностью
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(400);
  await page.locator('.composer-pill textarea').fill('Собери экран');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
  const nodes = await page.locator('svg.canvas g[data-node]').count();
  const layers = await page.locator('.layer').count();
  const msg = await page.locator('.agent-msg').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/agent-e2e.png' });
  console.log(JSON.stringify({ nodesOnCanvas: nodes, layers, agentMessages: msg, errs }));
  await browser.close();
})();