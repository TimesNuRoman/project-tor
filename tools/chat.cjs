const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  // логин через локальный сервер
  const token = await page.evaluate(async () => {
    const res = await fetch('http://127.0.0.1:8788/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'roma2@example.com', password: 'secret123' })
    });
    const json = await res.json();
    if (json.token) localStorage.setItem('panel.token', json.token);
    localStorage.setItem('panel.serverUrl', 'http://127.0.0.1:8788');
    return json.token || 'no-token';
  });
  // мок ответа агента
  await page.route('**/api/ai/chat', async (route) => {
    const ops = JSON.stringify({
      summary: 'Собрал экран: шапка, заголовок, кнопка',
      ops: [
        { op: 'add_node', node: { id: 'n1', type: 'rect', name: 'Шапка', x: 60, y: 40, w: 1080, h: 72, rotation: 0, opacity: 1, visible: true, locked: false, fill: '#111111', stroke: null, strokeWidth: 1, radius: 0 } },
        { op: 'add_node', node: { id: 'n2', type: 'text', name: 'Заголовок', x: 60, y: 180, w: 620, h: 80, rotation: 0, opacity: 1, visible: true, locked: false, fill: '#111111', stroke: null, strokeWidth: 1, radius: 0, text: 'Лендинг для курса', fontSize: 48, fontWeight: 800, fontFamily: 'Manrope, system-ui, sans-serif', align: 'left', lineHeight: 1.15 } }
      ]
    });
    const body =
      'data: ' + JSON.stringify({ delta: 'Разложил экран на блоки.\n\n' }) + '\n\n' +
      'data: ' + JSON.stringify({ delta: ops }) + '\n\n' +
      'data: ' + JSON.stringify({ done: true }) + '\n\n';
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  // развернуть чат на весь экран
  await page.getByTitle('Развернуть на весь экран').click();
  await page.waitForTimeout(300);
  await page.locator('.composer textarea').fill('Собери экран лендинга');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/chat-reference.png' });
  console.log(JSON.stringify({
    msgs: await page.locator('.agent-msg').count(),
    toolCalls: await page.locator('.tool-calls').count(),
    expanded: await page.locator('.agent-drawer.expanded').count(),
    errs
  }));
  await browser.close();
})();