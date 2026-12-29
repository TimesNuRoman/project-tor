const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('https://panel-editor.space.mcode.io/?v=48#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  const build = await page.locator('.statusbar .hint-key').innerText();
  const lockInComposer = await page.locator('.composer .ico-btn[title="Ключ MiniMax"]').count();
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-chat-stages.png' });
  console.log(JSON.stringify({ build, lockInComposer, errs }));
  await browser.close();
})();