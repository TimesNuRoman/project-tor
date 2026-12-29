const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const box = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1,y1,x2,y2,opts={}) => {
    await page.mouse.move(box.x+x1, box.y+y1);
    await page.mouse.down(opts);
    await page.mouse.move(box.x+x2, box.y+y2, { steps: 12 });
    await page.mouse.up(opts);
    await page.waitForTimeout(220);
  };
  const count = async () => page.locator('.layer').count();
  // 1. рисуем прямоугольник
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(200, 200, 400, 340);
  const afterDraw = await count();
  // 2. alt+drag = дублирование
  await page.getByRole('button', { name: /Выбор/ }).click();
  await page.keyboard.down('Alt');
  await drag(300, 270, 420, 270);
  await page.keyboard.up('Alt');
  const afterAlt = await count();
  // 3. shift+drag = только по оси X
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift');
  await drag(260, 260, 380, 420);
  await page.keyboard.up('Shift');
  const yVal = await page.locator('.inspector input').nth(3).inputValue();
  // 4. текст: двойной клик → правка на холсте
  await page.getByRole('button', { name: /Текст/ }).click();
  await drag(600, 600, 800, 640);
  await page.locator('[data-node]').last().dblclick();
  await page.waitForTimeout(300);
  const hasEditor = await page.locator('.inline-text').count();
  if (hasEditor) {
    await page.locator('.inline-text').fill('Правка на холсте');
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(300);
  }
  const textValue = await page.locator('.inspector textarea').inputValue();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-textedit.png' });
  console.log(JSON.stringify({ afterDraw, afterAlt, yAfterShiftDrag: yVal, hasEditor, textValue, errs }));
  await browser.close();
})();