const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const box = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1,y1,x2,y2) => {
    await page.mouse.move(box.x+x1, box.y+y1);
    await page.mouse.down();
    await page.mouse.move(box.x+x2, box.y+y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  };
  const titles = async () => page.locator('.selection-bar .sb-btn[title]').evaluateAll(els => els.map(e => e.getAttribute('title')));
  // прямоугольник
  await page.locator('.rail .icon-btn').nth(3).click();
  await drag(200, 150, 420, 320);
  const rectBar = await titles();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/bar-rect.png' });
  // текст
  await page.locator('.rail .icon-btn').nth(6).click();
  await drag(200, 420, 480, 460);
  const textBar = await titles();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/bar-text.png' });
  // два узла: выделение рамкой
  await page.locator('.rail .icon-btn').nth(0).click();
  await page.keyboard.down('Control');
  await drag(120, 120, 520, 480);
  await page.keyboard.up('Control');
  const multiBar = await titles();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/bar-multi.png' });
  console.log(JSON.stringify({ rectBar, textBar, multiBar, errs }));
  await browser.close();
})();