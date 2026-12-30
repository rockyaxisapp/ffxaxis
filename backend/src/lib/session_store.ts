import { randomUUID } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';

import { firestore } from './firebase.js';

/**
 * Server-controlled session records.
 *
 * Every issued session JWT carries a unique `jti`. A session is only accepted
 * while its `sessions/{jti}` document exists and has not expired, so logout
 * can revoke access immediately even though the JWT signature is still valid.
 */

const SESSIONS = 'sessions';

export interface SessionRecord {
  jti: string;
  uid: string;
  createdAt: number;
  expiresAt: number;
}

function sessionRef(jti: string) {
  return firestore().collection(SESSIONS).doc(jti);
}

export async function createSessionRecord(uid: string, expiresAtMs: number): Promise<string> {
  const jti = randomUUID();
  await sessionRef(jti).create({
    uid,
    createdAt: Timestamp.fromMillis(Date.now()),
    expiresAt: Timestamp.fromMillis(expiresAtMs),
  });
  return jti;
}

/** Returns the session record if it exists, has not expired and belongs to [uid]. */
export async function getActiveSession(jti: string, uid: string): Promise<SessionRecord | null> {
  const snapshot = await sessionRef(jti).get();
  if (!snapshot.exists) return null;

  const data = snapshot.data() ?? {};
  if (data.uid !== uid) return null;

  const expiresAt =
    data.expiresAt instanceof Timestamp ? data.expiresAt.toMillis() : Number(data.expiresAt ?? 0);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;

  return { jti, uid, createdAt: Number(data.createdAt ?? 0), expiresAt };
}

/** Revokes a session. Safe to call for sessions that do not exist. */
export async function revokeSession(jti: string): Promise<void> {
  await sessionRef(jti).delete();
}

/** Revokes every active session belonging to a user (used on account deletion). */
export async function revokeAllSessionsForUser(uid: string): Promise<number> {
  const snap = await firestore().collection(SESSIONS).where('uid', '==', uid).get().catch(() => null);
  if (!snap || snap.empty) return 0;
  const batch = firestore().batch();
  let count = 0;
  for (const doc of snap.docs) {
    batch.delete(doc.ref);
    count += 1;
    if (count % 400 === 0) await batch.commit();
  }
  await batch.commit().catch(() => undefined);
  return count;
}
