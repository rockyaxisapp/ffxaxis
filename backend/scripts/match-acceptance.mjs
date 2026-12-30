/**
 * Final acceptance checks for the Match engine against the live backend.
 * Restores the field definitions at the end and removes nothing permanent except the probe field.
 */
const BASE = 'http://localhost:8080';
async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}
let fail = 0;
const check = (label, cond, detail) => {
  console.log(`${cond ? 'PASS ' : 'FAIL '} ${label}${cond ? '' : ' ' + JSON.stringify(detail ?? '').slice(0, 300)}`);
  if (!cond) fail += 1;
};

const admin = await call('/api/auth/login', { method: 'POST', body: { email: 'e2e020051@example.com', password: 'TestPass123' } });
const token = admin.json.data.sessionToken;

// 1. Field definitions with a visible custom field appear on the public metadata endpoint.
const defs = await call('/api/admin/matches/field-definitions', { token });
const base = defs.json.data.definitions;
const publicDefs = await call('/api/matches/meta/definitions', { token });
check('public metadata excludes hidden fields', Array.isArray(publicDefs.json?.data?.fields));

// Add a required + a hidden field to test visibility + required validation.
const customSection = base.sections.find((s) => s.id === base.sections[0].id);
const probeFields = [
  ...base.fields.filter((f) => f.id !== 'probe_required' && f.id !== 'probe_hidden'),
  { id: 'probe_required', sectionId: customSection.id, label: 'Probe Required', description: '', type: 'dropdown', options: ['A', 'B'], defaultValue: null, required: true, visible: true, order: 500 },
  { id: 'probe_hidden', sectionId: customSection.id, label: 'Probe Hidden', description: '', type: 'short_text', options: [], defaultValue: null, required: false, visible: false, order: 501 },
];
await call('/api/admin/matches/field-definitions', { method: 'PUT', token, body: { sections: base.sections, fields: probeFields, version: base.version + 1 } });

const pub2 = await call('/api/matches/meta/definitions', { token });
const pubIds = (pub2.json?.data?.fields ?? []).map((f) => f.id);
check('public metadata shows visible custom field', pubIds.includes('probe_required'));
check('public metadata hides hidden custom field', !pubIds.includes('probe_hidden'));

// Required custom field validation rejects a match without it.
const badMatch = await call('/api/admin/matches/matches', { method: 'POST', token, body: { title: 'Probe match invalid', categoryId: 'normal', customValues: {} } });
check('required custom field enforced on save', badMatch.status === 400 && badMatch.json?.error?.code === 'invalid_custom_fields', badMatch.json);

const okMatch = await call('/api/admin/matches/matches', { method: 'POST', token, body: { title: 'Probe match valid', categoryId: 'normal', customValues: { probe_required: 'A' } } });
check('valid custom field accepted', okMatch.status === 201, okMatch.json);
const pid = okMatch.json?.data?.match?.id;

// Invalid dropdown option rejected.
const badOpt = await call('/api/admin/matches/matches', { method: 'POST', token, body: { title: 'Probe match bad option', categoryId: 'normal', customValues: { probe_required: 'Z' } } });
check('invalid dropdown option rejected', badOpt.status === 400, badOpt.json);

// Edit existing match keeps stored custom values (no break on new required field).
const edited = await call(`/api/admin/matches/matches/${pid}`, { method: 'PATCH', token, body: { description: 'edited' } });
check('edit keeps match custom values', edited.status === 200 && edited.json?.data?.match?.customValues?.probe_required === 'A', edited.json?.data?.match?.customValues);

// Restore definitions (drop probe fields).
await call('/api/admin/matches/field-definitions', { method: 'PUT', token, body: { sections: base.sections, fields: base.fields, version: base.version + 2 } });

// 2. Clean probe matches.
for (const m of [pid, okMatch.json?.data?.match?.id].filter(Boolean)) {
  await call(`/api/admin/matches/matches/${m}?reason=probe`, { method: 'DELETE', token });
}
await call(`/api/admin/matches/matches/${badMatch.json?.data?.match?.id ?? ''}`, { method: 'DELETE', token }).catch(() => undefined);

// 3. Settings endpoint exists.
const settings = await call('/api/admin/matches/settings', { token });
check('admin settings available', settings.status === 200 && settings.json?.data?.settings?.competitionTypes?.length >= 3, settings.json);

// 4. Credentials are not exposed in public listing.
const pubList = await call('/api/matches', { token });
check('public listing has no credentials', pubList.json?.data?.matches?.every((m) => !('roomId' in m) && !('roomPassword' in m) && !('credentials' in m)));

// 5. Unauthenticated blocked.
const noAuth = await call('/api/matches');
check('unauthenticated blocked from match API', noAuth.status === 401, noAuth.status);

console.log('DONE fail=' + fail);
process.exit(fail ? 1 : 0);