const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(async () => {
    const out = {};
    for (const url of ['https://api.minimax.io/v1/models', 'https://text.pollinations.ai/models', 'https://api.minimax.io/anthropic/v1/messages']) {
      try {
        const res = await fetch(url);
        out[url] = { ok: res.ok, status: res.status };
      } catch (e) { out[url] = { error: String(e).slice(0, 60) }; }
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
})();