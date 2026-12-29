const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  let turn = 0;
  await page.route('**/anthropic/v1/messages', async (route) => {
    turn += 1;
    const call = (name, args) =>
      'data: ' + JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't' + turn, name: name } }) + String.fromCharCode(10,10) +
      'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) } }) + String.fromCharCode(10,10) +
      'data: ' + JSON.stringify({ type: 'content_block_stop', index: 0 }) + String.fromCharCode(10,10);
    let body;
    if (turn === 1) body = 'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Размышляю о макете' } }) + String.fromCharCode(10,10);
    else if (turn === 2) body = call('add_rect', { x: 100, y: 100, w: 200, h: 150, fill: '#FFF' });
    else if (turn === 3) body = call('add_text', { text: 'Заголовок', x: 120, y: 120, w: 300, fontSize: 32 });
    else body = 'data: ' + JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Собрал макет из трёх блоков.' } }) + String.fromCharCode(10,10);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body });
  });
  await page.addInitScript(() => { localStorage.setItem('panel.minimaxKey', 'sk-test-fake'); });
  await page.goto('http://127.0.0.1:8928/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.locator('.composer-pill textarea').fill('Собери макет');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  await page.getByTitle('Развернуть переписку').click().catch(() => {});
  await page.waitForTimeout(600);
  console.log('блоков размышлений:', await page.locator('.reasoning').count(), '| шагов:', await page.locator('.agent-step').count(), '| ответ:', await page.locator('.agent-answer-title').count());
  console.log('текст ответа:', JSON.stringify((await page.locator('.agent-body').first().innerText().catch(() => '')).slice(0, 80)));
  await page.screenshot({ path: '/workspace/panel/tools/chatblocks.png' });
  await browser.close();
})();