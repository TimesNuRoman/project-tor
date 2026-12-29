const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('https://panel-editor.space.mcode.io/?v=32#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const b = document.querySelector('.model-fab .pick-model');
    const r = b.getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }, top: el ? (el.className || el.tagName) : null };
  });
  console.log(JSON.stringify(info));
  await browser.close();
})();