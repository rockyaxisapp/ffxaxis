/**
 * Admin Matches page e2e for the enhanced UI (dev).
 * Run: node scripts/e2e-matches.mjs
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.ADMIN_URL ?? 'http://localhost:3001';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';
const OUT = 'scripts/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:\\Users\\dcs\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const errors = [];
const apiErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('response', async (r) => {
  if (r.url().includes('localhost:8080') && r.status() >= 400) apiErrors.push(`${r.status()} ${r.url()}`);
});

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('input[type="email"]');
await page.fill('input[type="email"]', EMAIL);
await page.fill('input[type="password"]', PASSWORD);
await page.click('button:has-text("Sign in")');
await page.waitForFunction(() => !document.body.innerText.includes('Sign in with an admin account'), undefined, { timeout: 20000 });

const results = {};
await page.goto(`${BASE}/matches`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/m-dashboard.png`, fullPage: true });
results.dashboard = /Esports Match Management/.test((await page.textContent('main')) ?? '');

for (const [label, shot] of [
  ['All Matches', 'm-all.png'],
  ['Create Match', 'm-create.png'],
  ['Room Credentials', 'm-credentials.png'],
  ['Reports & Moderation', 'm-reports.png'],
  ['Match Categories', 'm-categories.png'],
  ['Settings', 'm-settings.png'],
  ['Field Definitions', 'm-fields.png'],
  ['Disputes', 'm-disputes.png'],
]) {
  await page.click(`button:has-text("${label}")`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/${shot}`, fullPage: true });
  results[label] = true;
}

// Open All Matches, verify seeded rows, open one detail
await page.click('button:has-text("All Matches")');
await page.waitForTimeout(1200);
const rows = await page.locator('table tbody tr').count();
results.matchRows = rows;
await page.screenshot({ path: `${OUT}/m-all-list.png`, fullPage: true });
if (rows > 0) {
  await page.locator('table tbody tr').first().click();
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${OUT}/m-detail.png`, fullPage: true });
  const main = (await page.textContent('main')) ?? '';
  results.detail = /Team Registrations/.test(main) && /Room Credentials/.test(main) && /Result & Winner/.test(main);
}

// Room Credentials panel: open Manage on the first item
await page.click('button:has-text("Room Credentials")');
await page.waitForTimeout(1200);
const manage = page.locator('button:has-text("Manage")').first();
if (await manage.count()) {
  await manage.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/m-credentials-editor.png`, fullPage: true });
  results.credentialsEditor = /Room ID/.test((await page.textContent('main')) ?? '');
}

await browser.close();
console.log(JSON.stringify({ results, apiErrors, consoleErrors: errors.slice(0, 6) }, null, 2));
if (Object.values(results).some((v) => v === false) || apiErrors.length > 0) process.exit(1);