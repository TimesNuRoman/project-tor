const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(async () => {
    const out = {};
    for (const model of ['gpt-oss', 'openai-fast', 'gpt-oss-20b']) {
      try {
        const res = await fetch('https://text.pollinations.ai/openai', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: 'say ok' }], stream: true })
        });
        out[model] = { ok: res.ok, status: res.status, head: (await res.text()).slice(0, 90) };
      } catch (e) { out[model] = { error: String(e) }; }
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
})();