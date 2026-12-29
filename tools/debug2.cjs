const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('console', m => { if (m.type()==='error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: '+e.message+' | '+(e.stack||'').split('\n').slice(0,4).join(' ')));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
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
  const buttons = await page.locator('button').allTextContents();
  console.log(JSON.stringify({ buttons, errs }, null, 2));
  await browser.close();
})();