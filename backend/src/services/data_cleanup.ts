import { Timestamp } from 'firebase-admin/firestore';

import { firestore } from '../lib/firebase.js';

/**
 * Backend data cleanup — replaces Firestore TTL policies (which require the
 * paid Blaze plan). Runs periodically from the server entrypoint and on the
 * admin maintenance trigger. Deletes only clearly expired records, in bounded
 * batches, and never touches user profiles/teams/matches.
 *
 * Collections handled:
 *  - `sessions`                — expired session records (expiresAt in the past)
 *  - `teammateRequests`        — expired Find-Teammates requests (expiresAt < now)
 *  - `esportsTeamInvitations`  — pending invitations whose expiresAt has passed
 *                                (marked `expired`, not deleted, so history stays)
 */

export interface CleanupResult {
  sessionsDeleted: number;
  teammateRequestsDeleted: number;
  invitationsExpired: number;
}

const BATCH_LIMIT = 250;

/** Deletes expired `sessions/{jti}` documents (already rejected by requireSession). */
export async function cleanupExpiredSessions(): Promise<number> {
  const db = firestore();
  const now = Timestamp.fromMillis(Date.now());
  let deleted = 0;
  try {
    const snap = await db.collection('sessions').where('expiresAt', '<', now).limit(BATCH_LIMIT).get();
    if (snap.empty) return 0;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted = snap.size;
  } catch (err) {
    console.warn('[cleanup] sessions failed', err);
  }
  return deleted;
}

/** Deletes expired `teammateRequests` documents. */
export async function cleanupExpiredTeammateRequests(): Promise<number> {
  const db = firestore();
  const now = Timestamp.fromMillis(Date.now());
  let deleted = 0;
  try {
    const snap = await db.collection('teammateRequests').where('expiresAt', '<', now).limit(BATCH_LIMIT).get();
    if (snap.empty) return 0;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted = snap.size;
  } catch (err) {
    console.warn('[cleanup] teammateRequests failed', err);
  }
  return deleted;
}

/** Marks expired pending team invitations as `expired` (keeps history). */
export async function expireStaleTeamInvitations(): Promise<number> {
  const db = firestore();
  const now = Timestamp.fromMillis(Date.now());
  let count = 0;
  try {
    const snap = await db
      .collection('esportsTeamInvitations')
      .where('status', '==', 'pending')
      .where('expiresAt', '<', now)
      .limit(BATCH_LIMIT)
      .get();
    if (snap.empty) return 0;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.update(doc.ref, { status: 'expired', resolvedAt: Timestamp.now() }));
    await batch.commit();
    count = snap.size;
  } catch (err) {
    console.warn('[cleanup] invitations failed', err);
  }
  return count;
}

/** Runs all cleanup tasks; safe to call repeatedly. */
export async function runDataCleanup(): Promise<CleanupResult> {
  const [sessionsDeleted, teammateRequestsDeleted, invitationsExpired] = await Promise.all([
    cleanupExpiredSessions(),
    cleanupExpiredTeammateRequests(),
    expireStaleTeamInvitations(),
  ]);
  return { sessionsDeleted, teammateRequestsDeleted, invitationsExpired };
}