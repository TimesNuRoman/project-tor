const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 } });
  const page = await ctx.newPage();
  await page.goto('https://panel-editor.space.mcode.io/?v=42#/app/editor', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { localStorage.removeItem('panel.token'); localStorage.removeItem('panel.serverUrl'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.locator('.chat-toggle').click();
  await page.waitForTimeout(300);
  await page.locator('.composer-pill textarea').fill('Нарисуй шапку и заголовок');
  await page.keyboard.press('Enter');
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(400);
    const len = await page.evaluate(() => {
      const el = document.querySelector('.agent-body');
      return el ? el.innerText.length : 0;
    });
    const txt = await page.evaluate(() => document.querySelector('.agent-body')?.innerText?.slice(0, 60) ?? '');
    samples.push({ len, txt });
  }
  await page.screenshot({ path: '/workspace/panel/docs/screenshots/live-agent-answer.png' });
  console.log(JSON.stringify(samples));
  await browser.close();
})();