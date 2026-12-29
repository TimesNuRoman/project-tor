const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  // логин гостевой сессией
  await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8788/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await res.json();
    localStorage.setItem('panel.token', j.token);
    localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8788');
  });
  await page.route('**/api/ai/models', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: ['MiniMax-M2', 'MiniMax-M1', 'MiniMax-Text-01'] }) }));
  await page.route('**/api/ai/chat', async (route) => {
    const ops = [{ op: 'add_node', node: { id: 'n1', type: 'rect', name: 'Блок', x: 80, y: 80, w: 240, h: 140, rotation: 0, opacity: 1, visible: true, locked: false, fill: '#111111', stroke: null, strokeWidth: 1, radius: 8 } }];
    const body =
      'data: ' + JSON.stringify({ agent: 'Дизайнер', delta: 'Собрал композицию из трёх блоков.' }) + '\n\n' +
      'data: ' + JSON.stringify({ agent: 'Копирайтер', delta: 'Предложил заголовки для секций.' }) + '\n\n' +
      'data: ' + JSON.stringify({ done: true, ops }) + '\n\n';
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByTitle('Развернуть переписку').click();
  await page.waitForTimeout(300);
  // выбор числа сабагентов
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: '3 агента' }).click();
  await page.waitForTimeout(200);
  // выбор модели
  await page.getByTitle('Модель').click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'MiniMax-M1' }).click();
  await page.waitForTimeout(200);
  await page.locator('.composer-pill textarea').fill('Собери экран');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const agents = await page.locator('.agent-name').allTextContents();
  const model = await page.getByTitle('Модель').innerText();
  const sub = await page.getByTitle('Сабагенты').innerText();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/chat-models.png' });
  console.log(JSON.stringify({ agents, model, sub, errs }));
  await browser.close();
})();