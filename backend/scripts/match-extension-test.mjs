/**
 * Extension smoke test: Competitive Matches + My Matches (dev).
 * Run: node scripts/match-extension-test.mjs
 */
const BASE = process.env.API_URL ?? 'http://localhost:8080';
const EMAIL = process.env.ADMIN_EMAIL ?? 'e2e020051@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'TestPass123';
let fail = 0;
const check = (label, cond, detail) => {
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${cond ? '' : ' ' + JSON.stringify(detail ?? '').slice(0, 300)}`);
  if (!cond) fail += 1;
};
async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}

const admin = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
const token = admin.json.data.sessionToken;
const stamp = Math.floor(1000 + Math.random() * 9000);

// Competition types
const types = await call('/api/matches/competition-types', { token });
const typeIds = (types.json?.data?.competitionTypes ?? []).map((t) => t.id);
check('default competition types include fun, tournament, giveaway, private', ['fun', 'tournament', 'giveaway', 'private'].every((t) => typeIds.includes(t)), typeIds);

// Custom competition type created by admin appears publicly
const customType = await call('/api/admin/matches/competition-types', { method: 'POST', token, body: { id: `special-events-${stamp}`, label: `Special Events ${stamp}`, active: true, order: 50, defaultRegistrationType: 'individual' } });
check('admin creates custom competition type', customType.status === 201, customType.json);
const types2 = await call('/api/matches/competition-types', { token });
check('custom type appears in public competition types', (types2.json?.data?.competitionTypes ?? []).some((t) => t.id === `special-events-${stamp}`));

// Register 1 test user (individual)
const regU = await call('/api/auth/register', { method: 'POST', body: { email: `extt${stamp}@example.com`, password: 'TestPass123', realName: 'Ext User', username: `extt${stamp}`, ign: `EXT${stamp}`, gameUid: `2${stamp}001`, gameRegion: 'India', profileImageUrl: '' } });
check('test user registered', regU.json?.ok === true, regU.json);
const uToken = regU.json.data.sessionToken;

// Create eSports match + competitive matches (fun / tournament / giveaway / private)
const base = { description: 'ext test', status: 'active', schedule: { matchDate: new Date(Date.now() + 3 * 3600_000).toISOString(), startTime: '20:00', endTime: '21:00', timezone: 'Asia/Kathmandu' } };
const esports = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title: `EXT eSports ${stamp}`, categoryId: 'mtn', competitionType: 'esports' } });
check('esports match classified esports', esports.status === 201 && esports.json?.data?.match?.classification === 'esports', esports.json?.data?.match?.classification);
const fun = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title: `EXT Fun ${stamp}`, categoryId: 'normal', competitionType: 'fun', registrationType: 'individual', maxPlayers: 1, description: 'Casual fun match' } });
check('fun match classified competitive (individual)', fun.status === 201 && fun.json?.data?.match?.classification === 'competitive' && fun.json?.data?.match?.registrationType === 'individual', fun.json?.data?.match);
const tour = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title: `EXT Tournament ${stamp}`, categoryId: 'normal', competitionType: 'tournament', registrationType: 'team' } });
check('tournament match competitive', tour.status === 201 && tour.json?.data?.match?.classification === 'competitive', tour.json?.data?.match);
const give = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title: `EXT Giveaway ${stamp}`, categoryId: 'normal', competitionType: 'giveaway', registrationType: 'individual' } });
check('giveaway match competitive', give.status === 201 && give.json?.data?.match?.classification === 'competitive');
const priv = await call('/api/admin/matches/matches', { method: 'POST', token, body: { ...base, title: `EXT Private ${stamp}`, categoryId: 'normal', competitionType: 'private', visibility: 'hidden', registrationType: 'individual', eligibility: { categoryIds: [], allTeams: true, allowlistTeamIds: [], blocklistTeamIds: [], overrideTeamIds: [], minTeamRanking: null, maxTeamRanking: null, minTeamMembers: null, maxTeamMembers: null, requireFreeFireProfile: true, customRequirements: '' } } });
check('hidden private match created', priv.status === 201 && priv.json?.data?.match?.visibility === 'hidden');

// eSports feed contains only esports
const esFeed = await call(`/api/matches/search?classification=esports`, { token });
const esTitles = (esFeed.json?.data?.matches ?? []).map((m) => m.title);
check('eSports feed excludes fun/tournament/giveaway/private', !esTitles.some((t) => /EXT (Fun|Tournament|Giveaway|Private)/.test(t)) && esTitles.some((t) => t.includes(`EXT eSports ${stamp}`)), esTitles.slice(0, 8));

// Competitive feed excludes esports
const compFeed = await call(`/api/matches/search?classification=competitive`, { token });
const compTitles = (compFeed.json?.data?.matches ?? []).map((m) => m.title);
check('competitive feed includes fun/tournament/giveaway', ['EXT Fun', 'EXT Tournament', 'EXT Giveaway'].every((t) => compTitles.some((x) => x.includes(t) && x.includes(String(stamp)))), compTitles.slice(0, 8));
check('competitive feed excludes esports', !compTitles.some((t) => t.includes(`EXT eSports ${stamp}`)));
const compFeedUser = await call(`/api/matches/search?classification=competitive`, { token: uToken });
const compTitlesUser = (compFeedUser.json?.data?.matches ?? []).map((m) => m.title);
check('hidden private match not in competitive feed for non-invited user', !compTitlesUser.some((t) => t.includes(`EXT Private ${stamp}`)), compTitlesUser.slice(0, 8));

// Filters: competitionType + gameMode + registration open + unlimited + q + sort
const byType = await call(`/api/matches/search?classification=competitive&competitionType=fun&q=${encodeURIComponent('EXT Fun ' + stamp)}`, { token });
check('filter by competitionType + search title', (byType.json?.data?.matches ?? []).length === 1 && byType.json.data.matches[0].title.includes(`EXT Fun ${stamp}`), byType.json?.data?.total);
const byReg = await call(`/api/matches/search?classification=competitive&registration=open&registrationType=individual`, { token });
check('filter registrationType=individual', (byReg.json?.data?.matches ?? []).every((m) => m.registrationType === 'individual'));

// Individual registration + duplicate prevention + capacity (maxPlayers=1) + waitlist
const r1 = await call(`/api/matches/${fun.json.data.match.id}/register`, { method: 'POST', token: uToken });
check('individual registration works', r1.status === 201 && r1.json?.data?.registration?.registrationType === 'individual' && r1.json?.data?.match?.registeredPlayers === 1, r1.json);
const r2 = await call(`/api/matches/${fun.json.data.match.id}/register`, { method: 'POST', token: uToken });
check('duplicate individual registration prevented', r2.status === 409, r2.status);

// My Matches includes eSports + competitive joined by the user
const my = await call('/api/matches/my', { token: uToken });
check('My Matches includes joined fun match', (my.json?.data?.entries ?? []).some((e) => e.match.id === fun.json.data.match.id && e.registration?.registrationType === 'individual'), my.json?.data?.total);
const myAll = await call('/api/matches/my?tab=upcoming', { token: uToken });
check('My Matches upcoming tab includes it', (myAll.json?.data?.entries ?? []).some((e) => e.match.id === fun.json.data.match.id), myAll.json?.data?.total);

// Save match (bookmark) + list
const save = await call('/api/matches/saved', { method: 'POST', token: uToken, body: { matchId: fun.json.data.match.id } });
check('save match toggles', save.json?.data?.saved === true);
const savedIds = await call('/api/matches/saved/ids', { token: uToken });
check('saved ids list includes match', (savedIds.json?.data?.matchIds ?? []).includes(fun.json.data.match.id));

// Private: non-invited user gets 404 on detail; after invite it's visible
const hiddenDetail = await call(`/api/matches/${priv.json.data.match.id}`, { token: uToken });
check('hidden private match inaccessible without invite', hiddenDetail.status === 404, hiddenDetail.status);
const invite = await call(`/api/admin/matches/matches/${priv.json.data.match.id}/invites`, { method: 'POST', token, body: { uid: regU.json.data.user.uid, expiresInHours: 48 } });
check('admin creates invite', invite.status === 201, invite.json);
const hiddenDetail2 = await call(`/api/matches/${priv.json.data.match.id}`, { token: uToken });
check('invited user can see private match', hiddenDetail2.status === 200, hiddenDetail2.status);
const privReg = await call(`/api/matches/${priv.json.data.match.id}/register`, { method: 'POST', token: uToken });
check('invited user registers for private match', privReg.status === 201, privReg.json);

// Featured + template + duplicate + announcement + bulk notify + export
const featured = await call(`/api/admin/matches/matches/${tour.json.data.match.id}/feature`, { method: 'POST', token, body: { featured: true, featuredOrder: 0 } });
check('admin features a match', featured.status === 200 && featured.json?.data?.match?.featured === true, featured.json?.error ?? '');
const compSorted = await call('/api/matches/search?classification=competitive&sort=recent', { token });
check('featured match pinned first', (compSorted.json?.data?.matches ?? [])[0]?.id === tour.json.data.match.id, (compSorted.json?.data?.matches ?? [])[0]?.title);
const tpl = await call('/api/admin/matches/templates', { method: 'POST', token, body: { name: `MTN Squad Template ${stamp}`, description: 'template test', config: esports.json.data.match.config, eligibility: esports.json.data.match.eligibility } });
check('admin saves a template', tpl.status === 201, tpl.json);
const tplList = await call('/api/admin/matches/templates', { token });
check('template listed', (tplList.json?.data?.templates ?? []).some((t) => t.name.includes(String(stamp))));
const dup = await call(`/api/admin/matches/matches/${esports.json.data.match.id}/duplicate`, { method: 'POST', token });
check('duplicate match creates draft', dup.status === 201 && dup.json?.data?.match?.status === 'draft' && dup.json.data.match.title.includes('(copy)'), dup.json?.data?.match?.title);
const ann = await call(`/api/admin/matches/matches/${tour.json.data.match.id}/announcements`, { method: 'POST', token, body: { title: 'Room update', body: 'Start delayed 10 minutes', pinned: true } });
check('admin adds announcement', ann.status === 201 && ann.json?.data?.match?.announcements?.length === 1, ann.json?.error ?? '');
const bulk = await call(`/api/admin/matches/matches/${tour.json.data.match.id}/notify`, { method: 'POST', token, body: { title: 'Heads up', body: 'Check in 15 min before start', target: 'all_registered' } });
check('admin bulk notify responds', bulk.status === 200 && typeof bulk.json?.data?.notified === 'number', bulk.json);
const exp = await call(`/api/admin/matches/matches/${tour.json.data.match.id}/registrations/export?format=csv`, { token });
check('registration export CSV responds', exp.status === 200);

// Cleanup
for (const m of [esports, fun, tour, give, priv, dup]) {
  const id = m.json?.data?.match?.id;
  if (id) await call(`/api/admin/matches/matches/${id}?reason=ext test`, { method: 'DELETE', token });
}
if (tpl.json?.data?.template?.id) await call(`/api/admin/matches/templates/${tpl.json.data.template.id}`, { method: 'DELETE', token });
await call(`/api/admin/matches/competition-types/special-events-${stamp}`, { method: 'DELETE', token });
console.log('DONE fail=' + fail);
process.exit(fail ? 1 : 0);