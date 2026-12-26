import { chromium } from 'playwright-core';

const CHROME =
  process.env.CHROME_PATH ??
  'C:\\Users\\dcs\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('requestfailed', (r) => console.log('REQFAIL', r.url(), r.failure()?.errorText));
page.on('response', async (r) => {
  if (r.url().includes('localhost:8080')) {
    console.log('API', r.status(), r.request().method(), r.url().replace('http://localhost:8080', ''));
    try {
      const body = await r.text();
      if (r.status() >= 400) console.log('  BODY', body.slice(0, 300));
    } catch {
      // ignore
    }
  }
});
await page.goto('http://localhost:3001', { waitUntil: 'networkidle' });
await page.waitForTimeout(3000);
console.log('AFTER LOAD:', (await page.textContent('body'))?.slice(0, 200));
await page.fill('input[type="email"]', 'e2e020051@example.com');
await page.fill('input[type="password"]', 'TestPass123');
await page.click('button[type="submit"]');
await page.waitForTimeout(6000);
console.log('TEXT:', (await page.textContent('body'))?.slice(0, 300));
await browser.close();
