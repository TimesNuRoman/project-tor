const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  // без аккаунта: кнопка "Открыть без аккаунта"
  const guestBtn = await page.getByRole('button', { name: /Открыть без аккаунта/ }).count();
  await page.getByRole('button', { name: /Открыть без аккаунта/ }).first().click();
  await page.waitForTimeout(600);
  const hash = await page.evaluate(() => location.hash);
  // настройки → гость
  await page.goto('http://127.0.0.1:4174/#/app', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Настройки/ }).click();
  await page.waitForTimeout(300);
  await page.locator('.start-settings input').first().fill('http://127.0.0.1:8788');
  await page.getByRole('button', { name: /Применить адрес/ }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Продолжить как гость/ }).click();
  await page.waitForTimeout(1200);
  const userChip = await page.locator('.user-chip').count();
  const chipText = userChip ? await page.locator('.user-chip').innerText() : '';
  // редактор: рисуем и сохраняем
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.getByTitle(/Прямоугольник/).click();
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 460, box.y + 360, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Проект' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Сохранить дизайн на сервер/ }).click();
  await page.waitForTimeout(900);
  const status = await page.locator('.inspector .note').first().innerText();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/guest-mode.png' });
  console.log(JSON.stringify({ guestBtn, hash, userChip, chipText, status, errs }));
  await browser.close();
})();