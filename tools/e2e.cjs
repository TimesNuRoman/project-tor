const { chromium } = require('playwright');
const { spawn } = require('child_process');

function mcpCall(method, params, extra = {}) {
  return new Promise((resolve) => {
    const child = spawn('node', ['/workspace/panel/packages/mcp-bridge/bin/panel-mcp.mjs'], {
      env: { ...process.env, PANEL_SERVER: 'http://127.0.0.1:8788', PANEL_TOKEN: extra.token, NODE_PATH: '/usr/local/lib/node_modules' },
      cwd: '/workspace/panel/packages/mcp-bridge'
    });
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id === 1 && msg.result?.serverInfo) {
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: params.name, arguments: params.arguments || {} } }) + '\n');
        } else if (msg.id === 2) {
          child.kill();
          resolve(msg.result);
        }
      }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }) + '\n');
    setTimeout(() => { child.kill(); resolve({ error: 'timeout' }); }, 15000);
  });
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Проект' }).click();
  await page.waitForTimeout(300);
  await page.locator('.inspector input').first().fill('http://127.0.0.1:8788');
  await page.getByRole('button', { name: /Применить адрес/ }).click();
  await page.waitForTimeout(300);
  await page.locator('.inspector input').nth(1).fill('roma+' + Date.now() + '@example.com');
  await page.locator('.inspector input[type=password]').fill('secret123');
  await page.getByRole('button', { name: 'Регистрация' }).click();
  await page.waitForTimeout(1200);
  const account = await page.locator('.inspector').innerText();
  const token = await page.evaluate(() => localStorage.getItem('panel.token'));
  // рисуем прямоугольник и сохраняем
  const box = await page.locator('svg.canvas').boundingBox();
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await page.mouse.move(box.x + 150, box.y + 150);
  await page.mouse.down();
  await page.mouse.move(box.x + 450, box.y + 330, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Сохранить дизайн на сервер/ }).click();
  await page.waitForTimeout(900);
  const status = await page.locator('.inspector .note').first().innerText();
  // MCP: внешний агент создаёт узел
  const mcp = await mcpCall('tools/call', { name: 'create_node', arguments: { type: 'text', name: 'От MCP', x: 600, y: 400, text: 'Привет' } }, { token });
  await page.waitForTimeout(600);
  const layers = await page.locator('.layer').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/e2e-01.png' });
  console.log(JSON.stringify({ account: account.slice(0, 200), status, mcp, layers, errs }, null, 2));
  await browser.close();
})();