const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=2', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForSelector('.toolbar', { timeout: 20000 });
  await page.waitForTimeout(600);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await page.mouse.move(box.x + 200, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 480, box.y + 300, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-final.png' });
  console.log(JSON.stringify({
    drawer: await page.locator('.agent-drawer').count(),
    presets: await page.locator('.preset').count(),
    artboard: await page.locator('svg.canvas rect[stroke="#d0d3da"]').count(),
    errs
  }));
  await browser.close();
})();