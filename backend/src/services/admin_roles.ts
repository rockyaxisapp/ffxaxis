import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';

/**
 * Admin role management.
 *
 *  - Only super admins (SUPER_ADMIN_EMAILS — comma separated emails/uids, or
 *    the PRIMARY_SUPER_ADMIN) may assign or revoke admin/moderator access.
 *  - The primary super admin can never be demoted or revoked.
 *  - Every change is recorded in `adminRoleChanges` with actor + timestamp.
 *  - A non-super admin cannot escalate their own role or another admin's role.
 */

const USERS = 'users';
const ROLE_CHANGES = 'adminRoleChanges';

export type AssignableRole = 'user' | 'moderator' | 'admin';
export type ActorRole = 'user' | 'moderator' | 'admin';

export interface AdminRoleChangeView {
  id: string;
  uid: string;
  username: string;
  fromRole: string;
  toRole: string;
  changedBy: string;
  changedByEmail: string;
  changedAt: string | null;
  reason: string;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function superAdminSet(): Set<string> {
  // Read straight from process.env so admin config can be adjusted at runtime
  // (and in tests) without depending on the cached env snapshot.
  const raw = process.env.SUPER_ADMIN_EMAILS ?? '';
  const list = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const primary = (process.env.PRIMARY_SUPER_ADMIN ?? '').trim().toLowerCase();
  if (primary) list.push(primary);
  return new Set(list);
}

export function primarySuperAdmin(): string {
  return (process.env.PRIMARY_SUPER_ADMIN ?? '').trim().toLowerCase();
}

/** True when the actor email/uid is a configured super admin. */
export function isSuperAdmin(actor: { uid: string; email?: string }): boolean {
  const set = superAdminSet();
  const email = (actor.email ?? '').trim().toLowerCase();
  return (email && set.has(email)) || set.has(actor.uid.trim().toLowerCase());
}

/** True when the target user is the protected primary super admin. */
export function isPrimarySuperAdmin(target: { uid: string; email?: string }): boolean {
  const primary = primarySuperAdmin();
  if (!primary) return false;
  return primary === target.uid.trim().toLowerCase() || primary === (target.email ?? '').trim().toLowerCase();
}

export interface AdminUserView {
  uid: string;
  username: string;
  email: string;
  realName: string;
  role: string;
  protectedPrimary: boolean;
}

function mapAdminUser(uid: string, d: DocumentData): AdminUserView {
  return {
    uid,
    username: str(d.username),
    email: str(d.email),
    realName: str(d.realName ?? d.displayName),
    role: str(d.role, 'user'),
    protectedPrimary: isPrimarySuperAdmin({ uid, email: str(d.email) }),
  };
}

/** Finds a user by their @username (exact, case-insensitive). */
export async function findUserByUsername(username: string): Promise<AdminUserView | null> {
  const clean = username.trim().replace(/^@+/, '').toLowerCase();
  if (!clean) return null;
  const db = firestore();
  // Fast path: usernameLower index if it exists.
  const byLower = await db.collection(USERS).where('usernameLower', '==', clean).limit(1).get().catch(() => null);
  if (byLower && !byLower.empty) {
    const doc = byLower.docs[0]!;
    return mapAdminUser(doc.id, doc.data());
  }
  // Fallback: exact username field.
  const byName = await db.collection(USERS).where('username', '==', username.trim().replace(/^@+/, '')).limit(1).get().catch(() => null);
  if (byName && !byName.empty) {
    const doc = byName.docs[0]!;
    return mapAdminUser(doc.id, doc.data());
  }
  // Fallback: playerSearch usernameLower.
  const ps = await db.collection('playerSearch').where('usernameLower', '==', clean).limit(1).get().catch(() => null);
  if (ps && !ps.empty) {
    const doc = await db.collection(USERS).doc(ps.docs[0]!.id).get().catch(() => null);
    if (doc?.exists) return mapAdminUser(doc.id, doc.data() ?? {});
  }
  return null;
}

/** Lists admins / moderators / admins-in-the-request (optional). */
export async function listAdmins(includeModerators = true): Promise<AdminUserView[]> {
  const db = firestore();
  const collect = async (role: string) => {
    const snap = await db.collection(USERS).where('role', '==', role).limit(200).get().catch(() => null);
    return snap ? snap.docs.map((d) => mapAdminUser(d.id, d.data())) : [];
  };
  const results = await Promise.all(includeModerators ? [collect('admin'), collect('moderator')] : [collect('admin')]);
  return results.flat().sort((a, b) => a.username.localeCompare(b.username));
}

/** Records a role change in `adminRoleChanges`. */
async function recordRoleChange(
  actor: { uid: string; email?: string },
  target: { uid: string; username: string },
  fromRole: string,
  toRole: string,
  reason: string,
): Promise<void> {
  await firestore().collection(ROLE_CHANGES).doc().set({
    uid: target.uid,
    username: target.username,
    fromRole,
    toRole,
    changedBy: actor.uid,
    changedByEmail: actor.email ?? '',
    changedAt: FieldValue.serverTimestamp(),
    reason,
  }).catch(() => undefined);
}

export async function listRoleChanges(limit = 100): Promise<AdminRoleChangeView[]> {
  const snap = await firestore()
    .collection(ROLE_CHANGES)
    .orderBy('changedAt', 'desc')
    .limit(Math.min(limit, 200))
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((doc) => {
    const d = doc.data();
    const changedAt = d.changedAt instanceof Timestamp ? d.changedAt.toDate().toISOString() : typeof d.changedAt === 'string' ? d.changedAt : null;
    return {
      id: doc.id,
      uid: str(d.uid),
      username: str(d.username),
      fromRole: str(d.fromRole, 'user'),
      toRole: str(d.toRole, 'user'),
      changedBy: str(d.changedBy),
      changedByEmail: str(d.changedByEmail),
      changedAt,
      reason: str(d.reason),
    };
  });
}

/**
 * Assigns a role to a user (found by username).
 * Only super admins may call this. Never demotes the primary super admin.
 */
export async function assignRole(
  actor: { uid: string; email?: string },
  targetUsername: string,
  role: AssignableRole,
  reason = '',
): Promise<AdminUserView> {
  if (!isSuperAdmin(actor)) {
    throw new ApiError(403, 'forbidden', 'Only super admins can change admin roles.');
  }
  if (role === 'user' && targetUsername.trim().toLowerCase() === (actor.email ?? '').trim().toLowerCase()) {
    // optional self-guard; allowed to assign but see below
  }
  const target = await findUserByUsername(targetUsername);
  if (!target) throw new ApiError(404, 'user_not_found', `No user found with username @${targetUsername.replace(/^@+/, '')}`);
  if (target.uid === actor.uid && role !== 'admin') {
    throw new ApiError(400, 'cannot_demote_self', 'You cannot remove your own admin access.');
  }
  if (isPrimarySuperAdmin(target) && role !== target.role) {
    throw new ApiError(403, 'protected_primary_admin', 'The primary super admin cannot be demoted or have their role changed.');
  }
  if (target.role === role) {
    return target; // idempotent
  }
  await firestore().collection(USERS).doc(target.uid).update({
    role,
    roleUpdatedAt: FieldValue.serverTimestamp(),
    roleUpdatedBy: actor.uid,
  });
  await recordRoleChange(actor, { uid: target.uid, username: target.username || targetUsername }, target.role, role, reason);
  const saved = await firestore().collection(USERS).doc(target.uid).get();
  return mapAdminUser(target.uid, saved.data() ?? {});
}