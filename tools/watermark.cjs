const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('https://panel-editor.space.mcode.io/?v=33#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const found = [];
    const walk = (root, depth = 0) => {
      for (const el of root.querySelectorAll('*')) {
        const txt = (el.textContent || '').trim();
        if (txt.includes('Created by') && txt.length < 80) {
          const r = el.getBoundingClientRect();
          found.push({ tag: el.tagName, cls: el.className, id: el.id, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, txt: txt.slice(0, 60) });
        }
        if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
      }
    };
    walk(document);
    return found.slice(0, 6);
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();