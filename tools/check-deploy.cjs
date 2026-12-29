const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type()==='error') errs.push('console: '+m.text()); });
  await page.goto('https://panel-editor.space.mcode.io/', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForSelector('.toolbar', { timeout: 20000 });
  const box = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1,y1,x2,y2) => {
    await page.mouse.move(box.x+x1, box.y+y1);
    await page.mouse.down();
    await page.mouse.move(box.x+x2, box.y+y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(140,140,460,360);
  await page.getByRole('button', { name: /Эллипс/ }).click();
  await drag(540,150,760,340);
  await page.getByRole('button', { name: /Текст/ }).click();
  await drag(180,500,460,560);
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/deployed-01.png' });
  const status = await page.locator('.statusbar').textContent();
  console.log(JSON.stringify({ status, errs }));
  await browser.close();
})();