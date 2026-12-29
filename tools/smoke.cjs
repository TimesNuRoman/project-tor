const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const canvas = await page.locator('svg.canvas').boundingBox();
  const drag = async (x1, y1, x2, y2) => {
    await page.mouse.move(canvas.x + x1, canvas.y + y1);
    await page.mouse.down();
    await page.mouse.move(canvas.x + x2, canvas.y + y2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };

  // rect
  await page.getByRole('button', { name: /Прямоугольник/ }).click();
  await drag(120, 120, 420, 320);
  // ellipse
  await page.getByRole('button', { name: /Эллипс/ }).click();
  await drag(480, 120, 700, 300);
  // frame
  await page.getByRole('button', { name: /Фрейм/ }).click();
  await drag(120, 400, 700, 700);
  // text
  await page.getByRole('button', { name: /Текст/ }).click();
  await drag(160, 470, 420, 520);

  await page.waitForTimeout(300);
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/editor-01.png' });

  const counts = await page.evaluate(() => ({
    status: document.querySelector('.statusbar')?.textContent,
    layers: document.querySelectorAll('.layer').length
  }));
  console.log(JSON.stringify({ counts, errors }, null, 2));
  await browser.close();
})();
