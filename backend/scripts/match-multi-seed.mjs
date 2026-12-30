/**
 * Comprehensive multi-match demo/test data (dev):
 *  - 3 teams (Normal) with 4 players each
 *  - matches in Normal / MTN / HTN / True Adam / Nepal Best + a custom category
 *  - statuses: active, playing, expired, success (with published winner), draft
 *  - registrations from multiple teams, credentials released for one
 * Run: node scripts/match-multi-seed.mjs ; clean up with scripts/match-multi-cleanup.ts
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const admin = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
const token = admin.json.data.sessionToken;
const stamp = Math.floor(1000 + Math.random() * 9000);
console.log('stamp', stamp);

// 3 teams with 4 players each (12 users)
const teams = [];
let n = 0;
for (let t = 0; t < 3; t += 1) {
  const members = [];
  for (let i = 0; i < 4; i += 1) {
    n += 1;
    const reg = await call('/api/auth/register', {
      method: 'POST',
      body: { email: `mtseed${stamp}${n}@example.com`, password: 'TestPass123', realName: `Seed ${n}`, username: `mts${stamp}${n}`, ign: `MTS${n}`, gameUid: `3${stamp}0${n}`, gameRegion: 'India', profileImageUrl: '' },
    });
    if (!reg.json?.ok) { console.log('reg fail', reg.json); continue; }
    members.push({ token: reg.json.data.sessionToken, uid: reg.json.data.user.uid, username: `mts${stamp}${n}` });
  }
  const created = await call('/api/esports/team', { method: 'POST', token: members[0].token, body: { name: `Seed Squad ${stamp}-${t + 1}`, bio: 'Multi-match seed team', playerUids: members.slice(1).map((m) => m.uid) } });
  if (created.status === 201) teams.push({ id: created.json.data.team.id, code: created.json.data.team.teamIdCode, name: created.json.data.team.name, leader: members[0], members });
  else console.log('team fail', created.json);
}
console.log('teams', teams.map((t) => `${t.name} (${t.code})`).join(', '));

// Custom match category
const customCat = await call('/api/admin/matches/categories', { method: 'POST', token, body: { name: `Weekend Cup ${stamp}`, kind: 'custom', description: 'Custom weekend tournament', isActive: true } });
console.log('custom category', customCat.status, customCat.json?.data?.category?.id ?? customCat.json?.error?.message);
const customCatId = customCat.json?.data?.category?.id ?? '';

const hourFromNow = new Date(Date.now() + 45 * 60_000);
const dateStr = hourFromNow.toISOString().slice(0, 10);
const matchBase = {
  description: 'Automated multi-match seed for UI verification.',
  organizer: { kind: 'default', name: '', description: '', profileImageUrl: '', website: '', socialLinks: [], buttons: [] },
  buttons: [{ title: 'Join Live', url: 'https://example.com/live', icon: '', visible: true, order: 0 }],
  socialLinks: [{ platform: 'youtube', title: 'Watch Live', url: 'https://youtube.com/@ffxaxis', icon: '', visible: true, order: 0 }],
  schedule: { matchDate: `${dateStr}T00:00:00.000Z`, startTime: '20:00', endTime: '22:00', timezone: 'Asia/Kathmandu' },
  capacity: { unlimitedRegistrations: false, maxRegisteredTeams: 16, roomCapacity: 24, waitlist: true, registrationOpensAt: null, registrationClosesAt: null, allowCancel: true },
  eligibility: { categoryIds: [], allTeams: true, allowlistTeamIds: [], blocklistTeamIds: [], overrideTeamIds: [], minTeamRanking: null, maxTeamRanking: null, minTeamMembers: 4, maxTeamMembers: 4, requireFreeFireProfile: true, customRequirements: '' },
  rulesText: 'No hacking, no teaming. Squad of 4 players required.',
  competitionType: 'esports', registrationEnabled: true,
};

const specs = [
  { title: 'SEED · Normal Open Arena', categoryId: 'normal', status: 'active' },
  { title: 'SEED · MTN Weekly Showdown', categoryId: 'mtn', status: 'active' },
  { title: 'SEED · HTN Champions Clash', categoryId: 'htn', status: 'playing' },
  { title: 'SEED · True Adam Elite Cup', categoryId: 'true-adam', status: 'active' },
  { title: 'SEED · Nepal Best Championship', categoryId: 'nepal-best', status: 'success' },
  { title: 'SEED · Normal Friday Scrims', categoryId: 'normal', status: 'expired' },
  { title: 'SEED · Custom Weekend Cup', categoryId: customCatId || 'custom', categoryName: customCatId ? undefined : 'Weekend Cup', status: 'draft' },
];

const matches = [];
for (const spec of specs) {
  const r = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...matchBase, ...spec, categoryName: spec.categoryName ?? '' } });
  if (r.status === 201) {
    matches.push(r.json.data.match);
    console.log('match', r.json.data.match.status, r.json.data.match.categoryName, '·', spec.title);
  } else console.log('match fail', spec.title, r.json?.error?.message);
}

// Register teams on the active/playing matches (captain-only)
const active = matches.filter((m) => m.status === 'active' || m.status === 'playing');
for (const m of active) {
  for (const team of teams) {
    const r = await call(`/api/matches/${m.id}/register`, { method: 'POST', token: team.leader.token });
    if (r.status === 201) console.log('  registered', team.name, '→', m.title, r.json.data.match.registeredTeams + ' teams / ' + r.json.data.match.registeredPlayers + ' players');
    else console.log('  register fail', team.name, '→', m.title, r.status, r.json?.error?.message);
  }
}

// Release credentials on the MTN active match; keep True Adam private; schedule Nepal Best
const mtn = matches.find((m) => m.categoryId === 'mtn' && m.status === 'active');
if (mtn) {
  await call(`/api/admin/matches/matches/${mtn.id}/credentials`, { method: 'PUT', token, body: { roomId: '64251364', roomPassword: 'ffxaxis', releaseMode: 'immediate', releaseAt: null, visible: true, note: 'Join 5 minutes early' } });
  console.log('credentials released for', mtn.title);
}
const ta = matches.find((m) => m.categoryId === 'true-adam');
if (ta) {
  await call(`/api/admin/matches/matches/${ta.id}/credentials`, { method: 'PUT', token, body: { roomId: '77441122', roomPassword: 'adam2026', releaseMode: 'manual', releaseAt: null, visible: false, note: 'Locked until release' } });
  console.log('credentials saved PRIVATE for', ta.title);
}

// Publish winner on Nepal Best success match
const nb = matches.find((m) => m.categoryId === 'nepal-best' && m.status === 'success');
if (nb && teams[0]) {
  await call(`/api/admin/matches/matches/${nb.id}/status`, { method: 'POST', token, body: { status: 'active', reason: 'seed' } });
  await call(`/api/matches/${nb.id}/register`, { method: 'POST', token: teams[0].leader.token });
  await call(`/api/admin/matches/matches/${nb.id}/result`, { method: 'PUT', token, body: { winner: { teamId: teams[0].id, title: 'Champions', customTeamName: '', customLeaderName: '', customTeamImage: '', description: 'Dominant run in the Nepal Best Championship.' }, runnerUpTeamId: '', thirdPlaceTeamId: '', notes: 'GG WP', media: [], disputeWindowHours: 48 } });
  await call(`/api/admin/matches/matches/${nb.id}/result/status`, { method: 'POST', token, body: { action: 'verify', reason: 'checked' } });
  await call(`/api/admin/matches/matches/${nb.id}/result/status`, { method: 'POST', token, body: { action: 'publish', reason: 'official' } });
  console.log('published winner for', nb.title);
}

console.log('SEED_DONE stamp=' + stamp);