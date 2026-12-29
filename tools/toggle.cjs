const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 250, box.y + 250); await page.mouse.down();
  await page.mouse.move(box.x + 450, box.y + 380, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(250);
  const sel = () => page.evaluate(() => document.querySelectorAll('.statusbar span')[2]?.textContent);
  const afterDraw = await sel();
  await page.mouse.click(box.x + 300, box.y + 300);   // тап по узлу
  await page.waitForTimeout(200);
  const afterTap = await sel();
  await page.mouse.click(box.x + 300, box.y + 300);   // повторный тап
  await page.waitForTimeout(200);
  const afterSecond = await sel();
  console.log(JSON.stringify({ afterDraw, afterTap, afterSecond, errs }));
  await browser.close();
})();