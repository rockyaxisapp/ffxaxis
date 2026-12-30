/**
 * Development cleanup: removes the throwaway `teamtest*` users and any
 * esports teams they still own (created by scripts/esports-lifecycle.mjs).
 * Run: npx tsx scripts/cleanup-esports-test-data.ts
 */
import 'dotenv/config';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (getApps().length === 0) {
  const localPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'service-account.json');
  const parsed = JSON.parse(readFileSync(localPath, 'utf8'));
  initializeApp({ credential: cert(parsed), projectId: parsed.project_id });
}
const db = getFirestore();

const users = await db.collection('users').get();
const testUsers = users.docs.filter((d) => {
  const u = String(d.data().username ?? '');
  return u.startsWith('teamtest') || u.startsWith('qa') || u.startsWith('mt') || u.startsWith('mto');
});
const uids = testUsers.map((d) => d.id);
console.log('test users found:', uids.length);

// Remove their memberships / pointers / search docs / usernames.
const batch = db.batch();
for (const doc of testUsers) {
  const username = String(doc.data().username ?? '').toLowerCase();
  batch.delete(doc.ref);
  batch.delete(db.collection('playerSearch').doc(doc.id));
  if (username) batch.delete(db.collection('usernames').doc(username));
  batch.delete(db.collection('esportsUserTeam').doc(doc.id));
}
// Remove any esports member docs / invitations for these users.
for (const uid of uids) {
  const members = await db.collection('esportsTeamMembers').where('uid', '==', uid).get();
  members.docs.forEach((m) => batch.delete(m.ref));
  const invites = await db.collection('esportsTeamInvitations').where('invitedUid', '==', uid).get();
  invites.docs.forEach((i) => batch.delete(i.ref));
}
await batch.commit();

// Delete test teams (names starting with "Test Squad") and their members/history/ids.
const teams = await db.collection('esportsTeams').get();
const testTeams = teams.docs.filter((d) => {
  const n = String(d.data().name ?? '');
  return n.startsWith('Test Squad') || n.startsWith('QA ') || n.startsWith('Match Squad ') || n.startsWith('FFx Axis Demo Squad');
});
console.log('test teams found:', testTeams.length);
for (const team of testTeams) {
  const b = db.batch();
  b.delete(team.ref);
  const key = String(team.data().teamIdCode ?? '').toUpperCase();
  if (key) b.delete(db.collection('esportsTeamIds').doc(key));
  const members = await db.collection('esportsTeamMembers').where('teamId', '==', team.id).get();
  members.docs.forEach((m) => b.delete(m.ref));
  const invites = await db.collection('esportsTeamInvitations').where('teamId', '==', team.id).get();
  invites.docs.forEach((i) => b.delete(i.ref));
  const history = await db.collection('esportsTeamQualificationHistory').where('teamId', '==', team.id).get();
  history.docs.forEach((h) => b.delete(h.ref));
  const pointers = await db.collection('esportsUserTeam').where('teamId', '==', team.id).get();
  pointers.docs.forEach((p) => b.delete(p.ref));
  await b.commit();
  void FieldValue;
}

// Delete test matches starting with "MTN Test Match" + their related docs.
const matchTests = (await db.collection('esportsMatches').get()).docs.filter((d) => {
  const t = String(d.data().title ?? '');
  return t.startsWith('MTN Test Match') || t.startsWith('DEMO ·');
});
for (const match of matchTests) {
  const b = db.batch();
  b.delete(match.ref);
  for (const col of ['matchRegistrations', 'matchCredentials', 'matchResults', 'matchDisputes', 'matchReports', 'matchAuditLogs']) {
    const snap = await db.collection(col).where('matchId', '==', match.id).get();
    snap.docs.forEach((d) => b.delete(d.ref));
  }
  await b.commit();
}
console.log('cleanup complete (users + teams + test matches)');