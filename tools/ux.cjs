const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const box = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1,y1,x2,y2,opts={}) => {
    await page.mouse.move(box.x+x1, box.y+y1);
    await page.mouse.down(opts);
    await page.mouse.move(box.x+x2, box.y+y2, { steps: 14 });
    await page.mouse.up(opts);
    await page.waitForTimeout(200);
  };
  // рисуем два прямоугольника
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(150, 150, 400, 330);
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(600, 150, 850, 330);
  // тянем второй к первому, чтобы поймать привязку
  await page.getByRole('button', { name: /Выбор/ }).click();
  await page.mouse.move(box.x + 700, box.y + 240);
  await page.mouse.down();
  await page.mouse.move(box.x + 470, box.y + 240, { steps: 18 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-snap.png' });
  await page.mouse.up();
  await page.waitForTimeout(200);
  // контекстное меню
  await page.mouse.click(box.x + 250, box.y + 240, { button: 'right' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-menu.png' });
  await page.keyboard.press('Escape');
  // палитра команд
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  await page.keyboard.type('экспорт');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-palette.png' });
  await page.keyboard.press('Escape');
  // справка
  await page.keyboard.press('?');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-help.png' });
  await page.keyboard.press('Escape');
  // светлая тема + текст
  await page.getByRole('button', { name: '☾' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/ux-light.png' });
  console.log(JSON.stringify({ errs, layers: await page.locator('.layer').count(), bar: await page.locator('.selection-bar').count() }));
  await browser.close();
})();