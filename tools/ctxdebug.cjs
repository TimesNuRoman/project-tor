const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByTitle('Add to context').click();
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const pop = document.querySelector('.context-pop');
    if (!pop) return 'no-pop';
    const r = pop.getBoundingClientRect();
    const cs = getComputedStyle(pop);
    const btn = pop.querySelector('button');
    const br = btn.getBoundingClientRect();
    const top = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2);
    return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, z: cs.zIndex, pos: cs.position, op: cs.opacity,
             btn: { x: br.x, y: br.y, w: br.width, h: br.height }, topEl: top ? top.className || top.tagName : null };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();