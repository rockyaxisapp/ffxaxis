import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';

/**
 * Advanced Group Management permission engine.
 *
 * Extends the existing `groups` collection (see chat_service GroupInfo) with:
 *  - visibilityMode: public | private | restricted | invite_only | approval
 *  - rankAccess: { [admin-created rankId]: hidden | view_only | view_join_approval | join_auto | full }
 *  - rolePermissions: { owner|admin|manager|moderator|member: [permission...] }
 *  - memberPermissionOverrides: { uid: [permission...] }
 *  - maxMembers, requireApproval, publicCanViewAnnouncements, profile fields (cover, links, socials, category, status)
 *
 * Team RANK (admin-created esports team category) decides access/eligibility;
 * group ROLE decides what a member can do INSIDE the group. They are separate.
 */

export const GROUPS = 'groups';
export const GROUP_MEMBERS = 'conversationMembers';
export const CONVERSATIONS = 'conversations';
export const GROUP_JOIN_REQUESTS = 'groupJoinRequests';
export const GROUP_ANNOUNCEMENTS = 'groupAnnouncements';
export const GROUP_MATCH_SHARES = 'groupMatchShares';

export type VisibilityMode = 'public' | 'private' | 'restricted' | 'invite_only' | 'approval';
export type RankAccess = 'hidden' | 'view_only' | 'view_join_approval' | 'join_auto' | 'full';
export type GroupRole = 'owner' | 'admin' | 'manager' | 'moderator' | 'member';
export type GroupPermission =
  | 'send_messages'
  | 'delete_messages'
  | 'edit_others_messages'
  | 'pin_messages'
  | 'publish_announcements'
  | 'add_remove_members'
  | 'approve_join_requests'
  | 'invite_members'
  | 'manage_group_info'
  | 'manage_roles_permissions'
  | 'share_matches'
  | 'manage_settings';

/** Default role → permission matrix (used when a group has no custom rolePermissions). */
export const DEFAULT_ROLE_PERMISSIONS: Record<GroupRole, GroupPermission[]> = {
  owner: [
    'send_messages', 'delete_messages', 'edit_others_messages', 'pin_messages', 'publish_announcements',
    'add_remove_members', 'approve_join_requests', 'invite_members', 'manage_group_info',
    'manage_roles_permissions', 'share_matches', 'manage_settings',
  ],
  admin: [
    'send_messages', 'delete_messages', 'edit_others_messages', 'pin_messages', 'publish_announcements',
    'add_remove_members', 'approve_join_requests', 'invite_members', 'manage_group_info',
    'manage_roles_permissions', 'share_matches', 'manage_settings',
  ],
  manager: [
    'send_messages', 'delete_messages', 'pin_messages', 'publish_announcements',
    'add_remove_members', 'approve_join_requests', 'invite_members', 'share_matches',
  ],
  moderator: [
    'send_messages', 'delete_messages', 'pin_messages', 'approve_join_requests', 'invite_members',
  ],
  member: ['send_messages', 'share_matches'],
};

export interface GroupAccessDoc {
  visibility?: string;
  visibilityMode?: VisibilityMode;
  rankAccess?: Record<string, RankAccess>;
  defaultRankAccess?: RankAccess;
  rolePermissions?: Partial<Record<GroupRole, GroupPermission[]>>;
  memberPermissionOverrides?: Record<string, GroupPermission[]>;
  maxMembers?: number;
  requireApproval?: boolean;
  publicCanViewAnnouncements?: boolean;
  status?: 'active' | 'inactive' | 'archived';
  archived?: boolean;
  ownerId?: string;
  adminIds?: string[];
  [key: string]: unknown;
}

function docData(snap: FirebaseFirestore.DocumentSnapshot): DocumentData {
  return snap.data() ?? {};
}

/** Reads the group doc by conversationId. */
export async function getGroupDoc(conversationId: string): Promise<GroupAccessDoc | null> {
  const snap = await firestore().collection(GROUPS).doc(conversationId).get();
  if (!snap.exists) return null;
  return docData(snap) as GroupAccessDoc;
}

/** Returns the user's active team RANK (admin-created esports team category id), or null. */
export async function getUserTeamRank(uid: string): Promise<string | null> {
  const db = firestore();
  try {
    const pointer = await db.collection('esportsUserTeam').doc(uid).get();
    const teamId = pointer.exists ? String(pointer.data()?.teamId ?? '') : '';
    if (!teamId) return null;
    const team = await db.collection('esportsTeams').doc(teamId).get();
    if (!team.exists) return null;
    if (String(team.data()?.status ?? 'active') !== 'active') return null;
    return String(team.data()?.categoryId ?? '') || null;
  } catch {
    return null;
  }
}

/** Returns the user's membership record for a conversation, or null. */
export async function getMemberRole(conversationId: string, uid: string): Promise<{ role: GroupRole; muted: boolean; status: string } | null> {
  const snap = await firestore().collection(GROUP_MEMBERS).doc(`${conversationId}_${uid}`).get();
  if (!snap.exists) return null;
  const d = snap.data() ?? {};
  const status = String(d.status ?? 'active');
  if (status !== 'active') return null;
  return {
    role: (String(d.role ?? 'member') as GroupRole),
    muted: d.muted === true,
    status,
  };
}

/** Rank access effective for a user (not a member): explicit rank map → default → visibility-mode default. */
export function effectiveRankAccess(group: GroupAccessDoc, rankId: string | null): RankAccess {
  const map = group.rankAccess ?? {};
  if (rankId && map[rankId]) return map[rankId];
  if (group.defaultRankAccess) return group.defaultRankAccess;
  // Backward-compatible defaults from legacy fields.
  const mode = group.visibilityMode;
  if (mode === 'private' || mode === 'invite_only') return 'hidden';
  if (mode === 'approval') return 'view_join_approval';
  if (mode === 'restricted') return 'hidden';
  if (group.visibility === 'private') return 'hidden';
  return 'full';
}

/** Whether a non-member can SEE the group (discovery/profile) with the given rank. */
export function canSeeGroup(group: GroupAccessDoc, rankId: string | null): boolean {
  if (group.status === 'archived' || group.archived) return false;
  // An explicit rank access of "hidden" always hides the group from that rank
  // (even for public groups) — the admin asked for it explicitly.
  if (rankId && group.rankAccess?.[rankId] === 'hidden') return false;
  if (group.visibilityMode) {
    if (group.visibilityMode === 'public') return true;
    return effectiveRankAccess(group, rankId) !== 'hidden';
  }
  // Legacy: public groups are discoverable.
  return group.visibility === 'public' || group.visibility === undefined;
}

/** Whether a non-member can VIEW the group's messages (read-only access without joining). */
export function canViewMessagesAsNonMember(group: GroupAccessDoc, rankId: string | null): boolean {
  return effectiveRankAccess(group, rankId) === 'view_only';
}

/** Whether a non-member can JOIN directly (no approval needed). */
export function canJoinDirectly(group: GroupAccessDoc, rankId: string | null): boolean {
  const access = effectiveRankAccess(group, rankId);
  if (group.visibilityMode === 'invite_only') return false;
  return access === 'join_auto' || access === 'full';
}

/** Whether a non-member must request approval to join. */
export function needsApproval(group: GroupAccessDoc, rankId: string | null): boolean {
  const access = effectiveRankAccess(group, rankId);
  if (group.visibilityMode === 'invite_only') return false;
  if (group.requireApproval) return access !== 'hidden';
  return access === 'view_join_approval' || group.visibilityMode === 'approval';
}

/** Permissions for a member (role perms, with per-member override replacing them).
 *  Supports custom roles (any role name present in `rolePermissions`). */
export function permissionsForMember(group: GroupAccessDoc, uid: string, role: string): Set<GroupPermission> {
  if (role === 'owner') return new Set(DEFAULT_ROLE_PERMISSIONS.owner);
  const override = group.memberPermissionOverrides?.[uid];
  if (Array.isArray(override)) return new Set(override as GroupPermission[]);
  const rolePerms = group.rolePermissions as Record<string, GroupPermission[]> | undefined;
  const custom = rolePerms?.[role];
  if (Array.isArray(custom)) return new Set(custom);
  const defaults = DEFAULT_ROLE_PERMISSIONS[role as GroupRole];
  if (defaults) return new Set(defaults);
  // Unknown custom role with no configured permissions → least privilege.
  return new Set();
}

export interface MemberAccess {
  isMember: boolean;
  role: GroupRole | null;
  muted: boolean;
  permissions: Set<GroupPermission>;
  rankId: string | null;
}

/** Computes the effective access of a user for a group (all checks in one place). */
export async function getMemberAccess(conversationId: string, uid: string): Promise<MemberAccess> {
  const [group, membership, rankId] = await Promise.all([
    getGroupDoc(conversationId),
    getMemberRole(conversationId, uid),
    getUserTeamRank(uid),
  ]);
  if (!group) return { isMember: false, role: null, muted: false, permissions: new Set(), rankId };
  if (!membership) {
    return { isMember: false, role: null, muted: false, permissions: new Set(), rankId };
  }
  return {
    isMember: true,
    role: membership.role,
    muted: membership.muted,
    permissions: permissionsForMember(group, uid, membership.role),
    rankId,
  };
}

/** Throws 403 if the user lacks the given permission in a group. */
export async function assertGroupPermission(conversationId: string, uid: string, permission: GroupPermission): Promise<MemberAccess> {
  const access = await getMemberAccess(conversationId, uid);
  if (!access.isMember) {
    throw new ApiError(403, 'not_a_member', 'You are not a member of this group');
  }
  if (!access.permissions.has(permission)) {
    throw new ApiError(403, 'forbidden', `Your role does not allow this action (${permission})`);
  }
  return access;
}

/** Throws 403 when the group is inactive/archived. */
export function assertGroupActive(group: GroupAccessDoc): void {
  if (group.status === 'archived' || group.archived) {
    throw new ApiError(409, 'group_archived', 'This group is archived');
  }
  if (group.status === 'inactive') {
    throw new ApiError(409, 'group_inactive', 'This group is inactive');
  }
}

/* ------------------------------------------------------------------ */
/* Join requests                                                        */
/* ------------------------------------------------------------------ */

export interface JoinRequestView {
  id: string;
  conversationId: string;
  uid: string;
  username: string;
  message: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string | null;
  decidedBy?: string;
  decidedAt?: string | null;
}

function mapJoinRequest(id: string, data: DocumentData): JoinRequestView {
  const toIso = (v: unknown): string | null =>
    v instanceof Timestamp ? v.toDate().toISOString() : typeof v === 'string' ? v : null;
  return {
    id,
    conversationId: String(data.conversationId ?? ''),
    uid: String(data.uid ?? ''),
    username: String(data.username ?? ''),
    message: String(data.message ?? ''),
    status: (String(data.status ?? 'pending') as JoinRequestView['status']),
    createdAt: toIso(data.createdAt),
    decidedBy: data.decidedBy ? String(data.decidedBy) : undefined,
    decidedAt: toIso(data.decidedAt),
  };
}

/** Creates (or re-uses) a pending join request for a non-member. */
export async function createJoinRequest(uid: string, conversationId: string, message = ''): Promise<JoinRequestView> {
  const db = firestore();
  const existing = await db
    .collection(GROUP_JOIN_REQUESTS)
    .where('conversationId', '==', conversationId)
    .where('uid', '==', uid)
    .get();
  const pending = existing.docs.find((d) => d.data().status === 'pending');
  if (pending) return mapJoinRequest(pending.id, pending.data());
  const ref = db.collection(GROUP_JOIN_REQUESTS).doc();
  const now = FieldValue.serverTimestamp();
  await ref.set({
    conversationId,
    uid,
    username: String((await db.collection('users').doc(uid).get()).data()?.username ?? ''),
    message,
    status: 'pending',
    createdAt: now,
    decidedBy: null,
    decidedAt: null,
  });
  const saved = await ref.get();
  return mapJoinRequest(saved.id, saved.data() ?? {});
}

export async function listJoinRequests(conversationId: string, status: JoinRequestView['status'] = 'pending'): Promise<JoinRequestView[]> {
  const snap = await firestore()
    .collection(GROUP_JOIN_REQUESTS)
    .where('conversationId', '==', conversationId)
    .where('status', '==', status)
    .get();
  return snap.docs.map((d) => mapJoinRequest(d.id, d.data())).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function decideJoinRequest(requestId: string, decision: 'approved' | 'rejected', adminUid: string): Promise<JoinRequestView> {
  const db = firestore();
  const ref = db.collection(GROUP_JOIN_REQUESTS).doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'request_not_found', 'Join request not found');
  if (snap.data()?.status !== 'pending') throw new ApiError(409, 'request_resolved', 'Join request is already resolved');
  await ref.update({ status: decision, decidedBy: adminUid, decidedAt: FieldValue.serverTimestamp() });
  const saved = await ref.get();
  return mapJoinRequest(saved.id, saved.data() ?? {});
}

export async function cancelJoinRequest(uid: string, conversationId: string): Promise<void> {
  const snap = await firestore()
    .collection(GROUP_JOIN_REQUESTS)
    .where('conversationId', '==', conversationId)
    .where('uid', '==', uid)
    .where('status', '==', 'pending')
    .get();
  await Promise.all(snap.docs.map((d) => d.ref.update({ status: 'cancelled', decidedAt: FieldValue.serverTimestamp() })));
}

/* ------------------------------------------------------------------ */
/* Group announcements                                                  */
/* ------------------------------------------------------------------ */

export interface GroupAnnouncementView {
  id: string;
  conversationId: string;
  title: string;
  body: string;
  pinned: boolean;
  authorId: string;
  authorName: string;
  createdAt: string | null;
}

export async function publishGroupAnnouncement(
  conversationId: string,
  author: { uid: string; name: string },
  input: { title: string; body: string; pinned: boolean },
): Promise<GroupAnnouncementView> {
  const ref = firestore().collection(GROUP_ANNOUNCEMENTS).doc();
  await ref.set({
    conversationId,
    title: input.title,
    body: input.body,
    pinned: input.pinned,
    authorId: author.uid,
    authorName: author.name,
    createdAt: FieldValue.serverTimestamp(),
  });
  const saved = await ref.get();
  const d = saved.data() ?? {};
  return {
    id: saved.id,
    conversationId,
    title: String(d.title ?? ''),
    body: String(d.body ?? ''),
    pinned: d.pinned === true,
    authorId: String(d.authorId ?? ''),
    authorName: String(d.authorName ?? ''),
    createdAt: d.createdAt instanceof Timestamp ? d.createdAt.toDate().toISOString() : null,
  };
}

export async function listGroupAnnouncements(conversationId: string): Promise<GroupAnnouncementView[]> {
  const snap = await firestore().collection(GROUP_ANNOUNCEMENTS).where('conversationId', '==', conversationId).get();
  return snap.docs
    .map((d) => {
      const x = d.data();
      return {
        id: d.id,
        conversationId,
        title: String(x.title ?? ''),
        body: String(x.body ?? ''),
        pinned: x.pinned === true,
        authorId: String(x.authorId ?? ''),
        authorName: String(x.authorName ?? ''),
        createdAt: x.createdAt instanceof Timestamp ? x.createdAt.toDate().toISOString() : null,
      };
    })
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}