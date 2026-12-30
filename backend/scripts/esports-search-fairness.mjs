/**
 * Checks the new search + fairness features against the running backend.
 * Run: node scripts/esports-search-fairness.mjs
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

let fail = 0;
function check(label, cond, detail) {
  if (cond) console.log(`PASS  ${label}`);
  else {
    console.log(`FAIL  ${label}`, detail ?? '');
    fail += 1;
  }
}

const login = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
const token = login.json?.data?.sessionToken;
check('admin login', Boolean(token));
const adminUid = login.json.data.user.uid;
if (adminUid) {
  const admin = await call(`/api/players/${adminUid}`, { token });
  const p = admin.json?.data?.player;
  console.log('admin profile:', p ? { username: p.username, ign: p.ign, gameUid: p.gameUid } : admin.json);
  if (p?.gameUid) {
    const byUid = await call(`/api/esports/players/search?q=${encodeURIComponent(p.gameUid)}`, { token });
    check('search by Free Fire UID finds the player', (byUid.json?.data?.players ?? []).some((x) => x.uid === adminUid), byUid.json?.data?.players?.length);
    const byIgn = await call(`/api/esports/players/search?q=${encodeURIComponent(p.ign)}`, { token });
    check('search by Free Fire IGN finds the player', (byIgn.json?.data?.players ?? []).some((x) => x.uid === adminUid), byIgn.json?.data?.players?.length);
  }
  if (p?.username) {
    const byName = await call(`/api/esports/players/search?q=${encodeURIComponent(p.username)}`, { token });
    check('search by @username finds the player', (byName.json?.data?.players ?? []).some((x) => x.uid === adminUid), byName.json?.data?.players?.length);
  }
}

const dash = await call('/api/admin/esports/dashboard', { token });
check('dashboard loads', dash.status === 200, dash.json);

const integrity = await call('/api/admin/esports/integrity', { token });
check('integrity report loads', integrity.status === 200 && Array.isArray(integrity.json?.data?.issues), integrity.json);
console.log('integrity issues:', integrity.json?.data?.issues?.length ?? 'n/a', JSON.stringify((integrity.json?.data?.issues ?? []).slice(0, 3)));

for (const q of ['FFX-', '@player', 'test', '123456']) {
  const r = await call(`/api/admin/esports/teams?q=${encodeURIComponent(q)}`, { token });
  check(`admin search "${q}" responds`, r.status === 200 && typeof r.json?.data?.total === 'number', r.status);
  console.log(`   "${q}" -> total ${r.json?.data?.total}, mode ${r.json?.data?.searchMode}`);
}

console.log('DONE fail=' + fail);
process.exit(fail ? 1 : 0);