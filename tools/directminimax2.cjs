const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4174/', { waitUntil: 'domcontentloaded' });
  const r = await page.evaluate(async () => {
    const key = 'REDACTED_MINIMAX_KEY_USE_ENV_MINIMAX_API_KEY';
    const out = {};
    try {
      const res = await fetch('https://api.minimax.io/v1/text/chatcompletion_v2', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: 'MiniMax-M3.1-Flash', messages: [{ role: 'user', content: 'say ok' }], stream: false })
      });
      out.post = { ok: res.ok, status: res.status, body: (await res.text()).slice(0, 160) };
    } catch (e) { out.postError = String(e); }
    try {
      const res2 = await fetch('https://api.minimax.io/v1/text/chatcompletion_v2', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: 'MiniMax-M3.1-Flash', messages: [{ role: 'user', content: 'say ok' }], stream: true })
      });
      out.stream = { ok: res2.ok, status: res2.status, head: (await res2.text()).slice(0, 120) };
    } catch (e) { out.streamError = String(e); }
    return out;
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
})();