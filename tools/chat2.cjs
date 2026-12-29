const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const ops = JSON.stringify({
    summary: 'Собрал экран',
    ops: [{ op: 'add_node', node: { id: 'n1', type: 'rect', name: 'Блок', x: 60, y: 60, w: 300, h: 160, rotation: 0, opacity: 1, visible: true, locked: false, fill: '#111111', stroke: null, strokeWidth: 1, radius: 12 } }]
  });
  await page.route('**/api/ai/chat', async (route) => {
    const body =
      'data: ' + JSON.stringify({ delta: 'Готово. Разложил экран на блоки и добавил рамку с закруглением. ' + 'Длинный текст для проверки усечения. '.repeat(12) + '\n\n' }) + '\n\n' +
      'data: ' + JSON.stringify({ delta: ops }) + '\n\n' +
      'data: ' + JSON.stringify({ done: true }) + '\n\n';
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  // логин
  await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8788/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'roma2@example.com', password: 'secret123' })
    });
    const j = await res.json();
    if (j.token) { localStorage.setItem('panel.token', j.token); localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8788'); }
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(300);
  await page.locator('.composer-pill textarea').fill('Собери экран лендинга');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const tabs = await page.locator('.chat-tab').count();
  const showMore = await page.locator('.show-more').count();
  await page.getByRole('button', { name: '+ New' }).click();
  await page.waitForTimeout(400);
  const tabs2 = await page.locator('.chat-tab').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/chat-tabs.png' });
  console.log(JSON.stringify({ tabs, tabs2, showMore, errs }));
  await browser.close();
})();