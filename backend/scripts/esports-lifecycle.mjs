/**
 * Full Esports Teams lifecycle smoke test (development only).
 *
 * Signs in as the dev admin, registers 4 throwaway player accounts via the
 * public registration API, creates a team, checks privacy + one-team-per-user
 * rules, exercises invitations, admin promotion/ranking/swap, and cleans up
 * the test teams (archives) at the end.
 *
 * Run: node scripts/esports-lifecycle.mjs
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

const rand = Math.floor(1000 + Math.random() * 9000);
const players = [0, 1, 2, 3].map((i) => ({
  email: `ffxteam${Date.now()}${i}${rand}@example.com`,
  password: 'TestPass123',
  realName: `Team Test ${i}`,
  username: `teamtest${rand}${i}`,
  ign: `TTPlayer${i}`,
  gameUid: `9${rand}000${i}`,
  gameRegion: 'India',
  profileImageUrl: '',
}));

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

function check(label, cond, detail) {
  if (cond) console.log(`PASS  ${label}`);
  else {
    console.log(`FAIL  ${label}`, detail ?? '');
    process.exitCode = 1;
  }
}

const admin = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
check('admin login', admin.json?.ok === true && admin.json.data.user.role === 'admin', admin.json);
const adminToken = admin.json.data.sessionToken;

// Register four players through the public API.
const sessions = [];
for (const p of players) {
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: {
      email: p.email,
      password: p.password,
      realName: p.realName,
      username: p.username,
      ign: p.ign,
      gameUid: p.gameUid,
      gameRegion: p.gameRegion,
      profileImageUrl: p.profileImageUrl,
    },
  });
  if (!reg.json?.ok) {
    console.log('REGISTER FAILED', p.email, reg.status, reg.json);
    process.exit(1);
  }
  sessions.push({ token: reg.json.data.sessionToken, uid: reg.json.data.user.uid, username: p.username, ign: p.ign, gameUid: p.gameUid });
}
console.log('REGISTERED', sessions.map((s) => `@${s.username}`).join(', '));

const [leader, p2, p3, p4] = sessions;

// Search must find the new players (player search index is synced at registration).
const search = await call('/api/esports/players/search?q=' + encodeURIComponent(p2.username), { token: leader.token });
check('username search finds player', (search.json?.data?.players ?? []).some((p) => p.uid === p2.uid), search.json);

// Creating with only 2 players must fail server-side.
const badCreate = await call('/api/esports/team', { method: 'POST', token: leader.token, body: { name: 'Incomplete', bio: '', playerUids: [p2.uid] } });
check('rejects teams with fewer than 4', badCreate.status === 400, badCreate.json);

// Creating with a duplicate player must fail.
const dupCreate = await call('/api/esports/team', { method: 'POST', token: leader.token, body: { name: 'Dup Squad', bio: '', playerUids: [leader.uid, p2.uid, p3.uid] } });
check('rejects duplicate players', dupCreate.status === 400, dupCreate.json);

// Valid team creation.
const created = await call('/api/esports/team', { method: 'POST', token: leader.token, body: { name: `Test Squad ${rand}`, bio: 'Smoke test squad', playerUids: [p2.uid, p3.uid, p4.uid] } });
check('team created in Normal', created.status === 201 && created.json?.data?.team?.categoryName === 'Normal', created.json);
const team = created.json?.data?.team;
check('leader sees private Team ID', typeof team?.teamIdCode === 'string' && /^FFX-/.test(team.teamIdCode), team?.teamIdCode);

// Second team creation by the same user must fail.
const second = await call('/api/esports/team', { method: 'POST', token: leader.token, body: { name: 'Second Squad', bio: '', playerUids: [p2.uid, p3.uid, p4.uid] } });
check('creator cannot create a second team', second.status === 409, second.json);

// Public listing must not leak the private Team ID.
const list = await call('/api/esports/teams?categoryId=normal', { token: p2.token });
const listed = (list.json?.data?.teams ?? []).find((t) => t.id === team.id);
check('public listing contains team card', Boolean(listed), list.status);
check('public listing hides private Team ID', listed && !('teamIdCode' in listed) && !JSON.stringify(listed).includes(team.teamIdCode));
check('public card has 4 members and leader', listed?.members?.length === 4 && listed?.leader?.uid === leader.uid, listed?.memberCount);

// Member cannot view Team ID endpoint.
const memberId = await call('/api/esports/team/me/team-id', { token: p2.token });
check('member cannot view Team ID', memberId.status === 403, memberId.json);
const leaderId = await call('/api/esports/team/me/team-id', { token: leader.token });
check('leader can view Team ID', leaderId.status === 200 && leaderId.json?.data?.teamIdCode === team.teamIdCode, leaderId.json);

// Admin dashboard reflects the new team.
const dash = await call('/api/admin/esports/dashboard', { token: adminToken });
check('dashboard counts team + 4 members', dash.json?.data?.totalTeams >= 1 && dash.json?.data?.activeMembers >= 4, dash.json);

// Admin search by Team ID (case-insensitive) and by player UID.
const byId = await call('/api/admin/esports/teams?q=' + encodeURIComponent(team.teamIdCode.toLowerCase()), { token: adminToken });
check('admin search by Team ID', (byId.json?.data?.teams ?? []).some((t) => t.id === team.id), byId.json?.data?.total);
const byUid = await call('/api/admin/esports/teams?q=' + encodeURIComponent(p2.gameUid), { token: adminToken });
check('admin search by player Free Fire UID', (byUid.json?.data?.teams ?? []).some((t) => t.id === team.id), byUid.json?.data?.total);

// Promotion conflict + ranking rules: move team to MTN rank 1.
const promo = await call(`/api/admin/esports/teams/${team.id}/promote`, {
  method: 'POST',
  token: adminToken,
  body: { targetCategoryId: 'mtn', ranking: 1, conflict: 'error', reason: 'Smoke test promotion' },
});
check('admin can promote team to MTN #1', promo.status === 200 && promo.json?.data?.team?.categoryName === 'MTN' && promo.json?.data?.team?.ranking === 1, promo.json);

const history = await call('/api/esports/team/me/history', { token: leader.token });
check('leader sees qualification history', (history.json?.data?.history ?? []).some((h) => h.previousCategoryName === 'Normal' && h.newCategoryName === 'MTN' && h.newRanking === 1), history.json?.data?.history?.length);

// Mali gap check: MTN requires a ranking.
const noRank = await call(`/api/admin/esports/teams/${team.id}/promote`, {
  method: 'POST',
  token: adminToken,
  body: { targetCategoryId: 'htn', ranking: null, conflict: 'error', reason: 'should fail' },
});
check('MTN/HTN requires a ranking', noRank.status === 400, noRank.json);

// Move to Normal clears ranking.
const demote = await call(`/api/admin/esports/teams/${team.id}/promote`, {
  method: 'POST',
  token: adminToken,
  body: { targetCategoryId: 'normal', ranking: 1, conflict: 'error', reason: 'Demote' },
});
check('Normal has no ranking (ranking rejected)', demote.status === 400, demote.json);

// Invitations: remove a member, invite them back, accept.
const removed = await call(`/api/esports/team/me/members/${p4.uid}`, { method: 'DELETE', token: leader.token });
check('leader can remove a member', removed.status === 200, removed.json);

const invited = await call('/api/esports/team/me/invitations', { method: 'POST', token: leader.token, body: { uid: p4.uid } });
check('leader can invite a replacement', invited.status === 201 && invited.json?.data?.invitation?.status === 'pending', invited.json);
const inviteId = invited.json?.data?.invitation?.id;

const myInvites = await call('/api/esports/invitations', { token: p4.token });
check('invited player sees invitation', (myInvites.json?.data?.invitations ?? []).some((i) => i.id === inviteId && i.status === 'pending'), myInvites.json?.data?.invitations?.length);

const accepted = await call(`/api/esports/invitations/${inviteId}/accept`, { method: 'POST', token: p4.token });
check('invited player can accept', accepted.status === 200 && accepted.json?.data?.invitation?.status === 'accepted', accepted.json);

// One active team per user: p4 is now in the team again; another team cannot add them.
// A member cannot invite (leader-only).
const memberInvite = await call('/api/esports/team/me/invitations', { method: 'POST', token: p2.token, body: { uid: p4.uid } });
check('non-leader cannot invite', memberInvite.status === 403, memberInvite.json);

// Suspension blocks public listing.
const suspend = await call(`/api/admin/esports/teams/${team.id}`, { method: 'PATCH', token: adminToken, body: { status: 'suspended', reason: 'Smoke test suspend' } });
check('admin can suspend team', suspend.status === 200 && suspend.json?.data?.team?.status === 'suspended', suspend.json);
const listAfterSuspend = await call('/api/esports/teams?categoryId=normal', { token: p2.token });
check('suspended team hidden from public listing', !(listAfterSuspend.json?.data?.teams ?? []).some((t) => t.id === team.id));

// Archive the test team via admin delete so it does not pollute listings.
const del = await call(`/api/admin/esports/teams/${team.id}?reason=${encodeURIComponent('Smoke test cleanup')}`, { method: 'DELETE', token: adminToken });
check('admin can archive (delete) team', del.status === 200, del.json);

console.log('DONE exitCode=' + (process.exitCode ?? 0));