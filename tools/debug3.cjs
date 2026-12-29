const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: '+e.message));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const canvas = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1,y1,x2,y2) => {
    await page.mouse.move(canvas.x+x1, canvas.y+y1);
    await page.mouse.down();
    await page.mouse.move(canvas.x+x2, canvas.y+y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(120);
  };
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(120,120,420,320);
  await page.getByRole('button', { name: /Эллипс/ }).click();
  await drag(480,120,700,300);
  await page.getByRole('button', { name: /Фрейм/ }).click();
  await drag(120,400,700,700);
  const count = await page.getByRole('button', { name: /Текст/ }).count();
  const names = await page.locator('button').evaluateAll(els => els.map(e => e.textContent));
  const html = await page.locator('.toolbar').innerHTML();
  console.log(JSON.stringify({ count, names, toolbar: html.slice(0,600), errs }, null, 2));
  await browser.close();
})();