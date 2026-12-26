/**
 * Community admin pages browser test.
 * Logs into the admin panel and visits every Community Management page,
 * asserting the pages render and checking for console errors.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const CHROME =
  process.env.CHROME_PATH ??
  'C:\\Users\\dcs\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
const BASE = process.env.ADMIN_URL ?? 'http://localhost:3001';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';
const OUT = 'scripts/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.evaluate(() => window.localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('input[type="email"]', { timeout: 20000 });
await page.fill('input[type="email"]', EMAIL);
await page.fill('input[type="password"]', PASSWORD);
await page.getByRole('button', { name: /sign in/i }).click();
await page.waitForTimeout(3000);

const pages = [
  ['community', 'c1-community.png', /Announcement/i],
  ['community/comments', 'c2-comments.png', /Comment/i],
  ['community/creators', 'c3-creators.png', /Creator/i],
  ['community/notifications', 'c4-notifications.png', /Notification/i],
];

const results = {};
for (const [path, shot, pattern] of pages) {
  await page.goto(`${BASE}/${path}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${shot}` });
  const text = (await page.textContent('body')) ?? '';
  results[path] = { rendered: pattern.test(text), length: text.length };
}

await browser.close();
console.log(JSON.stringify({ results, consoleErrors: errors.slice(0, 10) }, null, 2));
if (errors.length > 0) process.exit(1);
