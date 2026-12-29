const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.getByTitle('Сабагенты').click();
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    const m = document.querySelector('.pick-menu');
    if (!m) return 'none';
    const cs = getComputedStyle(m);
    return { style: m.getAttribute('style'), left: cs.left, right: cs.right, position: cs.position, transform: cs.transform, rect: m.getBoundingClientRect().toJSON() };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();