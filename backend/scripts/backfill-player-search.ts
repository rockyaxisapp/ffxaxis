/**
 * One-off backfill: adds `ignLower` and UID-prefix keywords to existing
 * playerSearch docs so search works by Free Fire IGN/UID for old profiles.
 * Run: npx tsx scripts/backfill-player-search.ts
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

const snap = await db.collection('playerSearch').get();
let updated = 0;
for (const doc of snap.docs) {
  const data = doc.data();
  const keywords: string[] = Array.isArray(data.keywords) ? data.keywords : [];
  const set = new Set<string>(keywords);
  const ign = String(data.ign ?? '').trim().toLowerCase();
  const uid = String(data.gameUid ?? '').trim();
  if (uid) {
    set.add(uid);
    for (let i = 2; i <= Math.min(uid.length, 15); i += 1) set.add(uid.slice(0, i));
  }
  const patch: Record<string, unknown> = {
    ignLower: ign,
    keywords: Array.from(set).slice(0, 140),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await doc.ref.set(patch, { merge: true });
  updated += 1;
}
console.log(`backfilled ${updated} playerSearch docs`);