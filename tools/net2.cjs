const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(async () => {
    const out = {};
    try {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-oss', messages: [{ role: 'user', content: 'say ok' }], stream: false })
      });
      out.post = { ok: res.ok, status: res.status, body: (await res.text()).slice(0, 200) };
    } catch (e) { out.postError = String(e); }
    try {
      const res2 = await fetch('https://text.pollinations.ai/gpt-oss?model=gpt-oss&prompt=say%20ok&stream=false');
      out.get = { ok: res2.ok, status: res2.status, body: (await res2.text()).slice(0, 120) };
    } catch (e) { out.getError = String(e); }
    return out;
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
})();