const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto('https://b0f0c4d49f5cde.app.lhr.life/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.toolbar', { timeout: 30000 });
    console.log(JSON.stringify({ ok: true, toolbar: await page.locator('.toolbar').count() }));
  } catch (e) { console.log(JSON.stringify({ ok: false, err: String(e).slice(0, 200) })); }
  await browser.close();
})();