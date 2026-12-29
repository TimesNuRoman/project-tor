const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(async () => {
    try {
      const res = await fetch('https://text.pollinations.ai/models');
      return { ok: res.ok, status: res.status, head: (await res.text()).slice(0, 80) };
    } catch (e) {
      return { error: String(e) };
    }
  });
  console.log(JSON.stringify(r));
  await browser.close();
})();