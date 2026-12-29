const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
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
  await page.locator('.composer-pill textarea').fill('Собери экран');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1600);
  const cursors = await page.locator('.agent-cursor').count();
  const cursorLabel = cursors ? await page.locator('.cursor-label').first().innerText() : '';
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/cursors.png' });
  await page.waitForTimeout(2000);
  const nodes = await page.locator('svg.canvas g[data-node]').count();
  const toolCalls = await page.locator('.tool-calls').count();
  console.log(JSON.stringify({ cursors, cursorLabel, nodes, toolCalls, errs }));
  await browser.close();
})();