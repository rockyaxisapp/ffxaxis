/**
 * Demo/visual seed for the three sections: eSports Matches, Competitive Matches, My Matches.
 * Run: node scripts/seed-sections-demo.mjs
 */
const BASE = 'http://localhost:8080';
async function call(p, { method = 'GET', token, body } = {}) {
  const r = await fetch(BASE + p, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const a = await call('/api/auth/login', { method: 'POST', body: { email: 'e2e020051@example.com', password: 'TestPass123' } });
const token = a.json.data.sessionToken;
const stamp = Math.floor(1000 + Math.random() * 9000);
const soon = new Date(Date.now() + 2 * 3600_000);
const dateStr = soon.toISOString().slice(0, 10);
const base = {
  description: 'FFx Axis demo match',
  status: 'active',
  schedule: { matchDate: `${dateStr}T00:00:00.000Z`, startTime: '20:00', endTime: '21:30', timezone: 'Asia/Kathmandu' },
  capacity: { unlimitedRegistrations: false, maxRegisteredTeams: 32, roomCapacity: 40, waitlist: true, registrationOpensAt: null, registrationClosesAt: null, allowCancel: true },
  organizer: { kind: 'default', name: '', description: '', profileImageUrl: '', website: '', socialLinks: [], buttons: [] },
  buttons: [{ title: 'Join Live', url: 'https://example.com/live', icon: '', visible: true, order: 0 }],
  socialLinks: [{ platform: 'youtube', title: 'Watch Live', url: 'https://youtube.com/@ffxaxis', icon: '', visible: true, order: 0 }],
};
const esports = [
  ['SEED · Normal Arena', 'normal', 'active'],
  ['SEED · MTN Weekly Showdown', 'mtn', 'active'],
  ['SEED · HTN Champions', 'htn', 'playing'],
  ['SEED · True Adam Elite Cup', 'true-adam', 'active'],
  ['SEED · Nepal Best Finals', 'nepal-best', 'success'],
];
for (const [title, categoryId, status] of esports) {
  const r = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title, categoryId, status, competitionType: 'esports' } });
  console.log('esports', r.status, title, r.json?.data?.match?.classification ?? r.json?.error?.message);
}
const comp = [
  ['SEED · Fun Friday Match', 'fun', 'active', 'individual'],
  ['SEED · Community Tournament', 'tournament', 'active', 'team'],
  ['SEED · FFx Axis Giveaway', 'giveaway', 'active', 'individual'],
  ['SEED · Private Invite Night', 'private', 'active', 'individual'],
];
for (const [title, competitionType, status, registrationType] of comp) {
  const r = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title, categoryId: 'normal', competitionType, status, registrationType, visibility: competitionType === 'private' ? 'hidden' : 'public', approvalMode: competitionType === 'tournament' ? 'manual' : 'auto' } });
  console.log('competitive', r.status, title, r.json?.data?.match?.classification ?? r.json?.error?.message);
}
// Feature a competitive match
const list = await call('/api/admin/matches/matches?limit=100', { token });
const feat = list.json.data.matches.find((m) => m.title.includes('Community Tournament'));
if (feat) { await call(`/api/admin/matches/matches/${feat.id}/feature`, { method: 'POST', token, body: { featured: true } }); console.log('featured', feat.title); }
console.log('SEED_DONE stamp=' + stamp);