const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForSelector('.toolbar', { timeout: 20000 });
  const tabs = await page.locator('.tabs button').allTextContents();
  await page.getByRole('button', { name: 'Агент' }).click();
  await page.waitForTimeout(300);
  const agent = await page.locator('.inspector').innerText();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-agent.png' });
  console.log(JSON.stringify({ tabs, agent: agent.slice(0, 160), errs }));
  await browser.close();
})();