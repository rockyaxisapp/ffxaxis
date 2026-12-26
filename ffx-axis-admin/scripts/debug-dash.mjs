import { chromium } from 'playwright-core';

const CHROME =
  process.env.CHROME_PATH ??
  'C:\\Users\\dcs\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
page.on('response', (r) => {
  if (r.url().includes('/api/')) console.log('API', r.status(), r.url());
});
await page.goto('http://localhost:3001', { waitUntil: 'networkidle' });
await page.fill('input[type="email"]', 'e2e020051@example.com');
await page.fill('input[type="password"]', 'TestPass123');
await page.click('button[type="submit"]');
await page.waitForTimeout(3000);
console.log('TOKEN?', await page.evaluate(() => !!localStorage.getItem('ffx-admin-session')));
console.log('BODY', (await page.textContent('body'))?.slice(0, 400));
await page.screenshot({ path: 'scripts/screenshots/debug-dash.png' });
await browser.close();
