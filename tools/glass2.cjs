const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  // --- мобильный: скролл и колонка инструментов
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const m = await ctx.newPage();
  await m.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await m.waitForTimeout(800);
  await m.mouse.wheel(0, 600);
  await m.waitForTimeout(300);
  const scrollY = await m.evaluate(() => window.scrollY);
  await m.locator('.rail-toggle').click();
  await m.waitForTimeout(400);
  await m.screenshot({ path: '/workspace/panel/docs/screenshots/mobile-rail2.png' });
  const colBox = await m.locator('.rail.mobile-open').boundingBox();
  const toggleBox = await m.locator('.rail-toggle').boundingBox();
  // --- десктоп: стекло
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const box = await page.locator('svg.canvas').boundingBox();
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down();
  await page.mouse.move(box.x + 700, box.y + 480, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(250);
  await page.locator('.rail .icon-btn').nth(3).click();
  await page.mouse.move(box.x + 380, box.y + 250); await page.mouse.down();
  await page.mouse.move(box.x + 780, box.y + 430, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(300);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Design library' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Шейдеры' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Матовое стекло/ }).click();
  await page.waitForTimeout(600);
  const glass = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('svg.canvas g[data-node]')];
    return nodes.length;
  });
  const hasFilter = await page.locator('svg.canvas filter').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/glass-node.png' });
  console.log(JSON.stringify({ scrollY, colBox, toggleBox, glass, hasFilter }));
  await browser.close();
})();