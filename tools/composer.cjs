const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:4174/#/app/editor', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const mic = await page.locator('.ico-btn.mic').count();
  const pill = await page.locator('.composer-pill').boundingBox();
  const ta = await page.locator('.composer-pill textarea').boundingBox();
  const foot = await page.locator('.pill-actions').boundingBox();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/composer-new.png' });
  console.log(JSON.stringify({ mic, pillH: Math.round(pill.height), taTop: Math.round(ta.y), footTop: Math.round(foot.y), textAbove: foot.y > ta.y, errs }));
  await browser.close();
})();