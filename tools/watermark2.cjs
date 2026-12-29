const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  await page.goto('https://panel-editor.space.mcode.io/?v=33#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(2500);
  const before = await page.locator('.minimax-ball-content').count();
  // нажимаем крестик у плашки
  const cls = await page.evaluate(() => {
    const el = document.querySelector('.minimax-ball-content');
    return el ? (el.parentElement ? el.parentElement.className : '') : 'none';
  });
  await page.evaluate(() => {
    const ball = document.querySelector('.minimax-ball');
    if (!ball) return;
    const btns = ball.querySelectorAll('button, [class*=close], svg');
    btns.forEach(b => { try { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); } catch {} });
  });
  await page.waitForTimeout(800);
  const after = await page.locator('.minimax-ball-content').count();
  const visible = await page.evaluate(() => {
    const el = document.querySelector('.minimax-ball');
    if (!el) return 'removed';
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { display: cs.display, opacity: cs.opacity, w: Math.round(r.width), h: Math.round(r.height) };
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const afterReload = await page.locator('.minimax-ball-content').count();
  console.log(JSON.stringify({ before, after, visible, afterReload, cls }));
  await browser.close();
})();