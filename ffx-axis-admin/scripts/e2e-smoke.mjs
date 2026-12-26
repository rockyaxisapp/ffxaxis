/**
 * Admin panel end-to-end smoke test (development helper).
 *
 * Signs in with a real admin account against the running backend, then visits
 * every management page and screenshots it. Run with:
 *   node scripts/e2e-smoke.mjs
 * Env: ADMIN_EMAIL, ADMIN_PASSWORD (defaults to the local dev admin account).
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
page.on('response', async (r) => {
  if (r.url().includes('localhost:8080') && r.status() >= 400) {
    console.log('API ERROR', r.status(), r.url(), (await r.text().catch(() => '')).slice(0, 200));
  }
});

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('input[type="email"]');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/01-login.png` });

await page.fill('input[type="email"]', EMAIL);
await page.fill('input[type="password"]', PASSWORD);
await page.click('button:has-text("Sign in")');
await page.waitForTimeout(2500);
console.log('AFTER LOGIN CLICK:', (await page.textContent('body'))?.slice(0, 160));
console.log('MAIN TEXT:', await page.locator('main').textContent().catch(() => 'NO MAIN'));
// Wait for the dashboard to finish loading (the login + /api/admin/me calls).
await page.waitForFunction(
  () => document.body.innerText.includes('Registered users') || document.body.innerText.includes('Admin access'),
  undefined,
  { timeout: 20000 },
);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/02-dashboard.png` });
const dashboardText = await page.textContent('body');

const pages = [
  ['devices', '03-devices.png'],
  ['sensitivity', '04-sensitivity.png'],
  ['store', '05-store.png'],
  ['community', '08-community.png'],
  ['community/comments', '09-community-comments.png'],
  ['community/creators', '10-community-creators.png'],
  ['community/notifications', '11-community-notifications.png'],
  ['overrides', '06-overrides.png'],
  ['activity', '07-activity.png'],
];

const results = { dashboardHasStats: /Registered users/i.test(dashboardText ?? '') };
for (const [path, shot] of pages) {
  await page.goto(`${BASE}/${path}`, { waitUntil: 'networkidle' });
  // Community pages render only when the admin session is verified.
  await page.waitForFunction(() => !document.body.innerText.includes('Sign in with an admin account'), undefined, {
    timeout: 15000,
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/${shot}` });
  const text = await page.textContent('body');
  results[path] = !(text ?? '').includes('Sign in with an admin account');
}

// Exercise the sensitivity page: open the editor and read a generated draft.
await page.goto(`${BASE}/sensitivity`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
results.sensitivityRows = await page.locator('table tbody tr').count();

await browser.close();

console.log(JSON.stringify({ results, consoleErrors: errors.slice(0, 10) }, null, 2));
if (!results.dashboardHasStats || errors.length > 0) process.exit(1);
