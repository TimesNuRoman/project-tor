const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  let turn = 0;
  await page.route('**/anthropic/v1/messages', async (route) => {
    turn += 1;
    let body;
    if (turn === 1) {
      body = 'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Привет! Что нарисовать?' } }) + '\n\n';
    } else if (turn === 2) {
      body = 'data: ' + JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't1', name: 'add_rect' } }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"x":10,"y":10,"w":100,"h":100}' } }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'content_block_stop', index: 0 }) + '\n\n';
    } else {
      body = 'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Готово.' } }) + '\n\n';
    }
    await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body });
  });
  await page.addInitScript(() => { localStorage.setItem('panel.minimaxKey', 'sk-test-fake'); });
  await page.goto('http://127.0.0.1:8918/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('.composer-pill textarea').fill('привет');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  console.log('«привет» → узлов:', await page.locator('svg g[data-node]').count());
  await page.locator('.composer-pill textarea').fill('сделай экран');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  console.log('«сделай экран» → узлов:', await page.locator('svg g[data-node]').count());
  await page.getByTitle('Развернуть переписку').click().catch(() => {});
  await page.waitForTimeout(500);
  const msgs = await page.locator('.agent-msg').allInnerTexts();
  console.log('реплики:', JSON.stringify(msgs.map((m) => m.slice(0, 60))));
  await browser.close();
})();