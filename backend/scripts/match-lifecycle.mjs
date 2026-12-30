/**
 * Esports Match Management Engine — end-to-end smoke test (dev only).
 * Run: node scripts/match-lifecycle.mjs
 *
 * Covers: admin match creation, publish, custom fields, eligibility, captain-only
 * registration, duplicate prevention, 4-player counting, live counters, credentials
 * release (hidden → released → eligible only), status transitions, winner verification
 * + publication into the match card, dispute, reports + admin moderation, audit logs.
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';

const rand = Math.floor(1000 + Math.random() * 9000);
const players = [0, 1, 2, 3].map((i) => ({
  email: `matchtest${Date.now()}${i}${rand}@example.com`,
  password: 'TestPass123',
  realName: `Match Tester ${i}`,
  username: `mt${rand}${i}`,
  ign: `MTPlayer${i}`,
  gameUid: `7${rand}00${i}`,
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

let fail = 0;
function check(label, cond, detail) {
  if (cond) console.log(`PASS  ${label}`);
  else {
    console.log(`FAIL  ${label}`, detail !== undefined ? JSON.stringify(detail).slice(0, 400) : '');
    fail += 1;
  }
}

const admin = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
check('admin login', admin.json?.ok === true && admin.json.data.user.role === 'admin');
const adminToken = admin.json.data.sessionToken;

// Register 4 players
const sessions = [];
for (const p of players) {
  const reg = await call('/api/auth/register', { method: 'POST', body: p });
  if (!reg.json?.ok) {
    console.log('REGISTER FAILED', reg.status, reg.json);
    process.exit(1);
  }
  sessions.push({ token: reg.json.data.sessionToken, uid: reg.json.data.user.uid, username: p.username });
}
// Register an extra player (outsider)
const outsiderReg = await call('/api/auth/register', {
  method: 'POST',
  body: { email: `mto${Date.now()}${rand}@example.com`, password: 'TestPass123', realName: 'Outsider', username: `mto${rand}`, ign: 'Outsider', gameUid: `8${rand}001`, gameRegion: 'India', profileImageUrl: '' },
});
const outsider = { token: outsiderReg.json.data.sessionToken, uid: outsiderReg.json.data.user.uid };
console.log('registered', sessions.map((s) => s.username).join(', '), '+ outsider');

// Leader creates the team via the existing team system (4 players => one squad)
const [leader, p2, p3, p4] = sessions;
const created = await call('/api/esports/team', { method: 'POST', token: leader.token, body: { name: `Match Squad ${rand}`, bio: 'Match test squad', playerUids: [p2.uid, p3.uid, p4.uid] } });
check('team created (existing team system)', created.status === 201 && created.json?.data?.team?.members?.length === 4, created.json);
const teamId = created.json?.data?.team?.id;

// --- Admin setup: field definitions with a custom field ---
const defsBefore = await call('/api/admin/matches/field-definitions', { token: adminToken });
check('field definitions available', defsBefore.status === 200 && Array.isArray(defsBefore.json?.data?.definitions?.sections));
const sections = defsBefore.json.data.definitions.sections;
const customField = { id: 'custom_entry_fee', sectionId: sections[0].id, label: 'Entry Fee', description: 'Optional fee', type: 'short_text', options: [], defaultValue: null, required: false, visible: true, order: 99 };
const savedDefs = await call('/api/admin/matches/field-definitions', {
  method: 'PUT',
  token: adminToken,
  body: { sections, fields: [{ id: 'custom_entry_fee', sectionId: sections[0].id, label: 'Entry Fee', description: 'Optional fee', type: 'short_text', options: [], defaultValue: null, required: false, visible: true, order: 99 }], version: (defsBefore.json.data.definitions.version ?? 1) + 1 },
});
check('admin saves custom field definitions (versioned)', savedDefs.status === 200 && savedDefs.json?.data?.definitions?.fields?.some((f) => f.id === 'custom_entry_fee'), savedDefs.json);

// --- Categories ---
const cats = await call('/api/admin/matches/categories', { token: adminToken });
check('match categories include defaults', cats.status === 200 && ['mtn', 'htn', 'normal', 'custom'].every((id) => cats.json.data.categories.some((c) => c.id === id)), cats.json?.data?.categories?.map((c) => c.id));

// --- Create a match (draft) ---
const matchInput = {
  title: `MTN Test Match ${rand}`,
  description: 'Automated lifecycle test match',
  categoryId: 'mtn',
  status: 'draft',
  schedule: { matchDate: new Date(Date.now() + 2 * 3600_000).toISOString(), startTime: '20:00', endTime: '21:00', timezone: 'Asia/Kathmandu' },
  config: {
    gameMode: { value: 'battle_royale', custom: '' },
    maps: [{ value: 'bermuda', custom: '' }],
    team: { mode: 'squad', customMode: '', players: 4, minLevel: 1, spectators: 20, presetMode: 'classic' },
    gameplay: { movementSpeed: null, hp: null, jumpHeight: null, ep: null, revival: { kind: 'preset', value: 'yes' }, supplyGadget: null, ammoLimit: null },
    rules: { warChest: null, loadout: null, friendlyFire: null, headshot: null, gunAttributes: null, genericEnemyOutfit: null, inGameMission: null, preciseAim: null, inMatchQuests: null },
    characterSkills: { kind: 'preset', value: 'allow' },
    voice: { kind: 'preset', value: 'team' },
    environment: { kind: 'preset', value: 'day' },
    event: { eventGameplay: { kind: 'preset', value: 'yes' }, airdrop: null, quitOutPenalty: null, zoneShrinkSpeed: null, vehicles: null, outOfZoneDamage: null, highTierLootZone: null, movingSafeZone: null, deathSpectate: null, switchPositions: null, blockEmulators: { kind: 'preset', value: 'yes' } },
  },
  customValues: { custom_entry_fee: 'Free' },
  eligibility: { categoryIds: ['mtn', 'normal'], allTeams: false, allowlistTeamIds: [], blocklistTeamIds: [], overrideTeamIds: [teamId], minTeamRanking: null, maxTeamRanking: null, minTeamMembers: 4, maxTeamMembers: 4, requireFreeFireProfile: true, customRequirements: '' },
  capacity: { unlimitedRegistrations: false, maxRegisteredTeams: 2, roomCapacity: 2, waitlist: false, registrationOpensAt: null, registrationClosesAt: null, allowCancel: true },
  organizer: { kind: 'default', name: '', description: '', profileImageUrl: '', website: '', socialLinks: [], buttons: [] },
  buttons: [{ title: 'Join Live', url: 'https://example.com/live', icon: 'live', visible: true, order: 0 }],
  socialLinks: [{ platform: 'youtube', title: 'YouTube', url: 'https://youtube.com/@ffxaxis', icon: '', visible: true, order: 0 }],
  registrationEnabled: true,
  competitionType: 'esports',
};
const createdMatch = await call('/api/admin/matches/matches', { method: 'POST', token: adminToken, body: matchInput });
check('admin creates draft match', createdMatch.status === 201 && createdMatch.json?.data?.match?.status === 'draft', createdMatch.json);
const matchId = createdMatch.json?.data?.match?.id;

// Draft should not be publicly visible.
const publicDraft = await call(`/api/matches/${matchId}`, { token: leader.token });
check('draft match hidden from public', publicDraft.status === 404, publicDraft.status);

// Publish (active)
const published = await call(`/api/admin/matches/matches/${matchId}/status`, { method: 'POST', token: adminToken, body: { status: 'active', reason: 'lifecycle test publish' } });
check('admin publishes match (active)', published.status === 200 && published.json?.data?.match?.status === 'active', published.json);

// Public list includes it; winner hidden.
const list = await call('/api/matches?status=active', { token: leader.token });
check('public listing includes active match', (list.json?.data?.matches ?? []).some((m) => m.id === matchId), list.json?.data?.matches?.length);
check('no winner before publication', !(list.json?.data?.matches ?? []).find((m) => m.id === matchId)?.winner);

// Eligibility: leader eligible; outsider (no team) not eligible.
const eligLeader = await call(`/api/matches/${matchId}/eligibility`, { token: leader.token });
check('leader eligible', eligLeader.json?.data?.eligible === true, eligLeader.json);
const eligOutsider = await call(`/api/matches/${matchId}/eligibility`, { token: outsider.token });
check('teamless user not eligible + reason', eligOutsider.json?.data?.eligible === false && Boolean(eligOutsider.json?.data?.reason), eligOutsider.json);

// Non-captain registration blocked.
const memberReg = await call(`/api/matches/${matchId}/register`, { method: 'POST', token: p2.token });
check('non-captain cannot register', memberReg.status === 403, memberReg.status);

// Captain registration succeeds and adds 1 team + 4 players.
const reg1 = await call(`/api/matches/${matchId}/register`, { method: 'POST', token: leader.token });
check('captain registers team', reg1.status === 201 && reg1.json?.data?.registration?.status === 'confirmed', reg1.json);
check('1 team → 4 players counted', reg1.json?.data?.match?.registeredTeams === 1 && reg1.json?.data?.match?.registeredPlayers === 4, reg1.json?.data?.match);
check('roster snapshot stored with 4 players', reg1.json?.data?.registration?.roster?.length === 4, reg1.json?.data?.registration?.roster?.length);

// Duplicate registration blocked.
const reg2 = await call(`/api/matches/${matchId}/register`, { method: 'POST', token: leader.token });
check('duplicate registration prevented', reg2.status === 409, reg2.status);

// Credentials: not set → no creds; set as manual/hidden → not visible; release → visible to registered leader only.
const credBefore = await call(`/api/matches/${matchId}/credentials`, { token: leader.token });
check('no credentials before admin sets them', credBefore.json?.data?.hasCredentials === false && !credBefore.json?.data?.roomId, credBefore.json);
const setCred = await call(`/api/admin/matches/matches/${matchId}/credentials`, {
  method: 'PUT',
  token: adminToken,
  body: { roomId: 'ROOM-1234', roomPassword: 'secretpass', releaseMode: 'manual', releaseAt: null, visible: false, note: 'test room' },
});
check('admin sets hidden credentials', setCred.status === 200 && setCred.json?.data?.status?.released === false, setCred.json);
const credHidden = await call(`/api/matches/${matchId}/credentials`, { token: leader.token });
check('hidden credentials not exposed to registered leader', !credHidden.json?.data?.roomId && !credHidden.json?.data?.roomPassword, credHidden.json);
const credHiddenOutsider = await call(`/api/matches/${matchId}/credentials`, { token: outsider.token });
check('outsider sees no credentials', !credHiddenOutsider.json?.data?.roomId, credHiddenOutsider.json);

// Release now.
const released = await call(`/api/admin/matches/matches/${matchId}/credentials/release`, { method: 'POST', token: adminToken, body: { reason: 'test release' } });
check('admin releases credentials', released.status === 200 && released.json?.data?.status?.released === true, released.json);
const credVisible = await call(`/api/matches/${matchId}/credentials`, { token: leader.token });
check('released credentials visible to registered leader', credVisible.json?.data?.roomId === 'ROOM-1234' && credVisible.json?.data?.roomPassword === 'secretpass', credVisible.json);
const credOutsider2 = await call(`/api/matches/${matchId}/credentials`, { token: outsider.token });
check('released credentials NOT visible to non-participant', !credOutsider2.json?.data?.roomId, credOutsider2.json);

// Reserved-for-credentials check inside public match detail: detail has status but never raw creds.
const detail = await call(`/api/matches/${matchId}`, { token: leader.token });
check('match detail returns credential status not raw values', detail.json?.data?.credentials?.released === true && !('roomId' in (detail.json?.data?.credentials ?? {})), detail.json?.data?.credentials);

// --- Status transitions: playing → success via result publishing ---
const playing = await call(`/api/admin/matches/matches/${matchId}/status`, { method: 'POST', token: adminToken, body: { status: 'playing', reason: 'started' } });
check('admin moves match to playing', playing.status === 200 && playing.json?.data?.match?.status === 'playing', playing.json);

// Result: save winner (draft), verify, publish.
const saveResult = await call(`/api/admin/matches/matches/${matchId}/result`, { method: 'PUT', token: adminToken, body: { winner: { teamId, title: 'Champion', customTeamName: '', customLeaderName: '', customTeamImage: '', description: 'Great match' }, runnerUpTeamId: '', thirdPlaceTeamId: '', notes: 'gg', media: [{ url: 'https://example.com/shot.jpg', kind: 'image', caption: 'Final' }], disputeWindowHours: 48 } });
check('admin saves result with winner from Team System', saveResult.status === 200 && saveResult.json?.data?.result?.winner?.teamId === teamId && saveResult.json?.data?.result?.winner?.teamName === `Match Squad ${rand}`, saveResult.json);
const resultDraft = await call(`/api/matches/${matchId}/result`, { token: leader.token });
check('unverified result not shown publicly', resultDraft.json?.data?.result?.published === false && resultDraft.json?.data?.result?.winner === null, resultDraft.json?.data?.result);

await call(`/api/admin/matches/matches/${matchId}/result/status`, { method: 'POST', token: adminToken, body: { action: 'verify', reason: 'checked' } });
const pubResult = await call(`/api/admin/matches/matches/${matchId}/result/status`, { method: 'POST', token: adminToken, body: { action: 'publish', reason: 'official' } });
check('admin verifies and publishes result', pubResult.status === 200 && pubResult.json?.data?.result?.status === 'published', pubResult.json);

const matchAfter = await call(`/api/matches/${matchId}`, { token: leader.token });
check('winner appears in original match card after publish', matchAfter.json?.data?.match?.winner?.teamName === `Match Squad ${rand}` && matchAfter.json?.data?.match?.winner?.verified === true, matchAfter.json?.data?.match?.winner);
check('match moved to success on publish', matchAfter.json?.data?.match?.status === 'success', matchAfter.json?.data?.match?.status);
const publicResult = await call(`/api/matches/${matchId}/result`, { token: leader.token });
check('public result shows published winner + dispute window open', publicResult.json?.data?.result?.published === true && publicResult.json?.data?.result?.winner?.teamId === teamId && publicResult.json?.data?.result?.disputesOpen === true, publicResult.json?.data?.result?.disputesOpen);

// Dispute submission by registered leader.
const dispute = await call(`/api/matches/${matchId}/disputes`, { method: 'POST', token: leader.token, body: { title: 'Score mismatch', description: 'The score was recorded incorrectly', evidence: [] } });
check('registered leader submits dispute', dispute.status === 201 && dispute.json?.data?.dispute?.status === 'open', dispute.json);
const disputeOutsider = await call(`/api/matches/${matchId}/disputes`, { method: 'POST', token: outsider.token, body: { title: 'Not mine', description: 'Should fail because outsider', evidence: [] } });
check('non-participant cannot dispute', disputeOutsider.status === 403, disputeOutsider.status);
const decision = await call(`/api/admin/matches/disputes/${dispute.json.data.dispute.id}/decision`, { method: 'POST', token: adminToken, body: { decision: 'rejected', reason: 'No evidence' } });
check('admin decides dispute', decision.status === 200 && decision.json?.data?.dispute?.status === 'rejected', decision.json);

// Reports: leader reports a team, admin moderates.
const report = await call('/api/matches/reports', { method: 'POST', token: leader.token, body: { type: 'team', matchId, targetTeamId: teamId, targetPlayerUid: '', title: 'Test report', description: 'Automated test report description', evidence: [{ url: 'https://example.com/evidence.png', kind: 'image', name: 'ev.png' }] } });
check('user submits report', report.status === 201 && report.json?.data?.report?.status === 'pending', report.json);
const reportId = report.json?.data?.report?.id;
const myReports = await call('/api/matches/reports/mine', { token: leader.token });
check('user sees own report', (myReports.json?.data?.reports ?? []).some((r) => r.id === reportId), myReports.json?.data?.reports?.length);
const adminReports = await call(`/api/admin/matches/reports?matchId=${matchId}`, { token: adminToken });
check('admin lists match reports', adminReports.status === 200 && (adminReports.json?.data?.reports ?? []).some((r) => r.id === reportId), adminReports.json?.data?.reports?.length);
const moderated = await call(`/api/admin/matches/reports/${reportId}`, { method: 'PATCH', token: adminToken, body: { status: 'rejected', adminNote: 'Invalid', resolution: 'No action', action: 'none', reason: 'invalid' } });
check('admin moderates report (reject with reason)', moderated.status === 200 && moderated.json?.data?.report?.status === 'rejected' && moderated.json?.data?.report?.resolution === 'No action', moderated.json);

// Audit logs contain actions.
const audit = await call('/api/admin/matches/audit', { token: adminToken });
const actions = (audit.json?.data?.logs ?? []).filter((a) => a.matchId === matchId).map((a) => a.action);
check('audit logs recorded for match', actions.includes('match.create') && actions.includes('match.result.publish') && actions.includes('match.credentials.release'), actions);

// Non-admin cannot access admin endpoints.
const forbidden = await call('/api/admin/matches/dashboard', { token: leader.token });
check('non-admin blocked from admin match API', forbidden.status === 403, forbidden.status);

// Cancel registration removes counters (only before the match starts / 60-min cutoff).
// Re-open the match as active so the leave window allows cancellation.
await call(`/api/admin/matches/matches/${matchId}/status`, { method: 'POST', token: adminToken, body: { status: 'active', reason: 'test leave window' } });
const cancel = await call(`/api/matches/${matchId}/cancel-registration`, { method: 'POST', token: leader.token });
check('captain cancels registration', cancel.status === 200 && cancel.json?.data?.registration?.status === 'cancelled', cancel.json);
check('counters decremented after cancel', cancel.json?.data?.match?.registeredTeams === 0 && cancel.json?.data?.match?.registeredPlayers === 0, cancel.json?.data?.match);

console.log('MATCH_ID ' + matchId + ' TEAM_ID ' + teamId);
console.log('DONE fail=' + fail);
process.exit(fail ? 1 : 0);