/**
 * Verifies the new Match enhancement features (dev):
 *  - categories Normal/MTN/HTN/True Adam/Nepal Best present
 *  - eligibility categories + min/max rank + override + requirements
 *  - override team can register despite rule; non-override blocked
 *  - category requirements text on detail eligibility
 *  - credentials overview endpoint + reminder maintenance
 * Run: node scripts/match-enhancements.mjs
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}
let fail = 0;
const check = (label, cond, detail) => {
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${cond ? '' : ' ' + JSON.stringify(detail ?? '').slice(0, 300)}`);
  if (!cond) fail += 1;
};

const admin = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
const token = admin.json.data.sessionToken;
const stamp = Math.floor(1000 + Math.random() * 9000);

// 1. Categories: True Adam and Nepal Best exist
const cats = await call('/api/admin/matches/categories', { token });
const names = (cats.json?.data?.categories ?? []).map((c) => c.name);
check('categories include True Adam & Nepal Best', names.includes('True Adam') && names.includes('Nepal Best') && ['Normal', 'MTN', 'HTN'].every((n) => names.includes(n)), names);

// 2. Register 4 players + team
const users = [];
for (let i = 0; i < 4; i += 1) {
  const reg = await call('/api/auth/register', { method: 'POST', body: { email: `enhtest${stamp}${i}@example.com`, password: 'TestPass123', realName: `Enh ${i}`, username: `enht${stamp}${i}`, ign: `ENH${i}`, gameUid: `4${stamp}00${i}`, gameRegion: 'India', profileImageUrl: '' } });
  if (reg.json?.ok) users.push({ token: reg.json.data.sessionToken, uid: reg.json.data.user.uid });
}
check('4 players registered', users.length === 4);
const team = await call('/api/esports/team', { method: 'POST', token: users[0].token, body: { name: `ENH Squad ${stamp}`, bio: 'Enhancement test', playerUids: users.slice(1).map((u) => u.uid) } });
const teamId = team.json?.data?.team?.id;
check('team created (Normal)', team.status === 201 && team.json?.data?.team?.categoryName === 'Normal', team.json);
const teamCode = team.json?.data?.team?.teamIdCode;

// 3. Create match restricted to MTN only + min rank 1 + max rank 99 -> leader in Normal is NOT eligible
const match = await call('/api/admin/matches/matches', {
  method: 'POST', token,
  body: {
    title: `ENH MTN Ranked ${stamp}`, description: 'rank eligibility test', categoryId: 'mtn', status: 'active',
    eligibility: { categoryIds: ['mtn'], allTeams: false, allowlistTeamIds: [], blocklistTeamIds: [], overrideTeamIds: [], minTeamRanking: 1, maxTeamRanking: 99, minTeamMembers: 4, maxTeamMembers: 4, requireFreeFireProfile: true, customRequirements: 'Captains must be verified.' },
    capacity: { unlimitedRegistrations: true, maxRegisteredTeams: null, roomCapacity: 32, waitlist: false, registrationOpensAt: null, registrationClosesAt: null, allowCancel: true },
  },
});
check('match created with category MTN', match.status === 201 && match.json?.data?.match?.categoryName === 'MTN', match.json);
const matchId = match.json?.data?.match?.id;

const elig1 = await call(`/api/matches/${matchId}/eligibility`, { token: users[0].token });
check('Normal team blocked from MTN-only match', elig1.json?.data?.eligible === false && /MTN/.test(elig1.json?.data?.reason ?? ''), elig1.json?.data?.reason);
check('requirements returned (categories, rank, custom)', (elig1.json?.data?.requirements ?? []).some((r) => /MTN/.test(r)) && (elig1.json?.data?.requirements ?? []).some((r) => /#1/.test(r)) && (elig1.json?.data?.requirements ?? []).some((r) => /Captains must be verified/.test(r)), elig1.json?.data?.requirements);

const regBlocked = await call(`/api/matches/${matchId}/register`, { method: 'POST', token: users[0].token });
check('ineligible team cannot register (backend)', regBlocked.status === 403 && regBlocked.json?.error?.code === 'not_eligible', regBlocked.json);

// 4. Admin override: overrideTeamIds = [teamId] → team can register
const patched = await call(`/api/admin/matches/matches/${matchId}`, { method: 'PATCH', token, body: { eligibility: { categoryIds: ['mtn'], allTeams: false, allowlistTeamIds: [], blocklistTeamIds: [], overrideTeamIds: [teamId], minTeamRanking: 1, maxTeamRanking: 99, minTeamMembers: 4, maxTeamMembers: 4, requireFreeFireProfile: true, customRequirements: 'Captains must be verified.' } } });
check('admin override saved', patched.status === 200 && patched.json?.data?.match?.eligibility?.overrideTeamIds?.includes(teamId), patched.json?.error ?? 'ok');
const elig2 = await call(`/api/matches/${matchId}/eligibility`, { token: users[0].token });
check('overridden team is now eligible', elig2.json?.data?.eligible === true, elig2.json);
const regOk = await call(`/api/matches/${matchId}/register`, { method: 'POST', token: users[0].token });
check('overridden team registers successfully', regOk.status === 201 && regOk.json?.data?.match?.registeredPlayers === 4, regOk.json);

// 5. Credentials overview endpoint includes the match
const overview = await call('/api/admin/matches/credentials', { token });
check('credentials overview lists the match', overview.status === 200 && (overview.json?.data?.items ?? []).some((i) => i.matchId === matchId), overview.status);

// 6. Settings include reminderLeadMinutes
const settings = await call('/api/admin/matches/settings', { token });
check('settings expose reminderLeadMinutes', settings.status === 200 && typeof settings.json?.data?.settings?.reminderLeadMinutes === 'number', settings.json?.data?.settings);

// 7. Maintenance (reminders etc.) responds
const maint = await call('/api/admin/matches/maintenance/run', { method: 'POST', token, body: {} });
check('maintenance returns reminders count', maint.status === 200 && typeof maint.json?.data?.remindedMatches === 'number', maint.json);

// Cleanup: delete the match; cancel team registration
await call(`/api/admin/matches/matches/${matchId}?reason=e2e`, { method: 'DELETE', token });
console.log('DONE fail=' + fail + ' teamCode=' + teamCode);
process.exit(fail ? 1 : 0);