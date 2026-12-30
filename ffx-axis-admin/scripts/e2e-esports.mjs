/**
 * Admin Esports Teams page e2e check (development helper).
 * Signs in with the dev admin account, opens /esports, visits every tab, screenshots it,
 * and reports console/API errors. Run: node scripts/e2e-esports.mjs
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const API = process.env.API_URL ?? 'http://localhost:8080';
const OUT = 'scripts/screenshots';
mkdirSync(OUT, { recursive: true });

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// Self-contained fixture: register 4 QA players and a "QA Phantom" team so the
// Team Management search + detail panels have a real 4/4 roster to show.
const stamp = Math.floor(1000 + Math.random() * 9000);
const seedUsers = [];
for (let i = 0; i < 4; i += 1) {
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `e2eqa${stamp}${i}@example.com`,
      password: 'TestPass123',
      realName: `QA Player ${i}`,
      username: `qaphantom${stamp}${i}`,
      ign: `QAP${i}`,
      gameUid: `6${stamp}00${i}`,
      gameRegion: 'India',
      profileImageUrl: '',
    },
  });
  if (reg.json?.ok) seedUsers.push({ token: reg.json.data.sessionToken, uid: reg.json.data.user.uid });
}
if (seedUsers.length === 4) {
  await api('/api/esports/team', {
    method: 'POST',
    token: seedUsers[0].token,
    body: { name: `QA Phantom ${stamp}`, bio: 'E2E admin test squad', playerUids: seedUsers.slice(1).map((u) => u.uid) },
  });
}

const CHROME =
  process.env.CHROME_PATH ?? 'C:\\Users\\dcs\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
const BASE = process.env.ADMIN_URL ?? 'http://localhost:3001';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const apiErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('response', async (r) => {
  if (r.url().includes('localhost:8080') && r.status() >= 400) {
    apiErrors.push(`${r.status()} ${r.url()} ${(await r.text().catch(() => '')).slice(0, 200)}`);
  }
});

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('input[type="email"]');
await page.fill('input[type="email"]', EMAIL);
await page.fill('input[type="password"]', PASSWORD);
await page.click('button:has-text("Sign in")');
await page.waitForFunction(() => !document.body.innerText.includes('Sign in with an admin account'), undefined, {
  timeout: 20000,
});

const results = {};
await page.goto(`${BASE}/esports`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1800);
await page.screenshot({ path: `${OUT}/esports-01-dashboard.png`, fullPage: true });
const dashText = await page.textContent('main');
results.dashboard = /Total registered teams/.test(dashText ?? '') && /Teams by section/.test(dashText ?? '');
results.hasEsportsNav = /Esports Teams/.test(await page.textContent('body') ?? '');

const tabs = [
  ['Team Management', 'esports-02-teams.png'],
  ['Categories', 'esports-03-categories.png'],
  ['Promotion & Ranking', 'esports-04-ranking.png'],
  ['History & Audit', 'esports-05-history.png'],
];
for (const [label, shot] of tabs) {
  await page.click(`button:has-text("${label}")`);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${OUT}/${shot}`, fullPage: true });
  results[label] = (await page.textContent('main'))?.includes('Esports Teams Management') ?? false;
}

// In Team Management: search the QA team and open detail.
await page.click('button:has-text("Team Management")');
await page.waitForTimeout(1200);
const search = page.locator('input[placeholder*="FFX-"]');
await search.fill('QA Phantom');
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/esports-06-team-search.png`, fullPage: true });
const rows = await page.locator('table tbody tr').count();
results.teamSearchRows = rows;
if (rows > 0) {
  await page.locator('table tbody tr').first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/esports-07-team-detail.png`, fullPage: true });
  const main = (await page.textContent('main')) ?? '';
  results.teamDetail = /Promotion, demotion/.test(main) && /Members \(4\/4\)/.test(main);
}

await browser.close();
// Cleanup: archive the QA team + remove its members so the fixture does not linger.
if (seedUsers.length === 4) {
  const adminLogin = await api('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  const token = adminLogin.json?.data?.sessionToken;
  if (token) {
    const found = await api('/api/admin/esports/teams?q=' + encodeURIComponent(`QA Phantom ${stamp}`), { token });
    for (const team of found.json?.data?.teams ?? []) {
      await api(`/api/admin/esports/teams/${team.id}?reason=${encodeURIComponent('e2e cleanup')}`, { method: 'DELETE', token });
    }
  }
}
console.log(JSON.stringify({ results, apiErrors, consoleErrors: errors.slice(0, 10) }, null, 2));
if (Object.values(results).some((v) => v === false) || apiErrors.length > 0) process.exit(1);