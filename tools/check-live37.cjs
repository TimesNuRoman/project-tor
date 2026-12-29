const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=38#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1000);
  const helpers = await page.evaluate(() => {
    const t = document.body.innerText;
    return { landing: t.includes('Агентный векторный редактор') };
  });
  console.log(JSON.stringify({ helpers, errs }));
  await browser.close();
})();