const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const out = {};
  for (const url of ['https://b0f0c4d49f5cde.app.lhr.life/', 'https://pksss-47-253-4-207.run.pinggy-free.link/']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 40000 });
      await page.waitForTimeout(1200);
      out[url] = { toolbar: await page.locator('.toolbar').count(), title: await page.title(), errs };
    } catch (e) { out[url] = { error: String(e).slice(0,120) }; }
    await page.close();
  }
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();