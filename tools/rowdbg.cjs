const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    const row = document.querySelector('.chat-tabs');
    const btn = document.querySelector('.chat-toggle');
    const cs = getComputedStyle(btn);
    return { rowW: Math.round(row.getBoundingClientRect().width), rowDisplay: getComputedStyle(row).display,
             btnMarginLeft: cs.marginLeft, btnX: Math.round(btn.getBoundingClientRect().x),
             rowX: Math.round(row.getBoundingClientRect().x) };
  });
  console.log(JSON.stringify(info));
  await browser.close();
})();