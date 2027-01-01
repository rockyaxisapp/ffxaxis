import { Router, type Request } from 'express';

import { asyncHandler } from '../lib/async_handler.js';
import { ApiError } from '../lib/errors.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  GroupAnnouncementSchema,
  GroupJoinDecisionSchema,
  GroupJoinRequestSchema,
  GroupRoleAssignSchema,
  ShareMatchToGroupsSchema,
  AdminGroupPatchSchema,
} from '../schemas/chat_schemas.js';
import {
  assertGroupActive,
  assertGroupPermission,
  canJoinDirectly,
  canSeeGroup,
  canViewMessagesAsNonMember,
  cancelJoinRequest,
  createJoinRequest,
  decideJoinRequest,
  getGroupDoc,
  getMemberAccess,
  getUserTeamRank,
  listGroupAnnouncements,
  listJoinRequests,
  needsApproval,
  publishGroupAnnouncement,
} from '../services/group_access.js';
import * as chat from '../services/chat_service.js';

function uid(req: Request): string {
  return req.session!.sub;
}

/* ------------------------------------------------------------------ */
/* User-facing group discovery / access / join                          */
/* ------------------------------------------------------------------ */

export const groupRouter = Router();
groupRouter.use(requireSession);

/** GET /api/groups/discover — groups the caller can see (by rank + visibility). */
groupRouter.get(
  '/discover',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const rankId = await getUserTeamRank(me);
    const all = await chat.adminListGroups().catch(() => []);
    const visible = all.filter((g) => canSeeGroup(g as unknown as Record<string, unknown>, rankId));
    res.json({ ok: true, data: { groups: visible, rankId } });
  }),
);

/** GET /api/groups/:conversationId/access — caller's access/eligibility for a group. */
groupRouter.get(
  '/:conversationId/access',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const conversationId = req.params.conversationId ?? '';
    const group = await getGroupDoc(conversationId);
    if (!group) throw new ApiError(404, 'group_not_found', 'Group not found');
    const access = await getMemberAccess(conversationId, me);
    const rankId = access.rankId;
    const canSee = access.isMember || canSeeGroup(group, rankId);
    if (!canSee) {
      // Hidden from this rank — do not reveal the group exists.
      throw new ApiError(404, 'group_not_found', 'Group not found');
    }
    res.json({
      ok: true,
      data: {
        isMember: access.isMember,
        role: access.role,
        muted: access.muted,
        permissions: Array.from(access.permissions),
        rankId,
        canSee: true,
        canJoinDirectly: !access.isMember && canJoinDirectly(group, rankId),
        needsApproval: !access.isMember && needsApproval(group, rankId),
        canViewMessages: access.isMember || canViewMessagesAsNonMember(group, rankId),
        visibilityMode: group.visibilityMode ?? null,
      },
    });
  }),
);

/** POST /api/groups/:conversationId/join — join directly or create a join request. */
groupRouter.post(
  '/:conversationId/join',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const conversationId = req.params.conversationId ?? '';
    const body = GroupJoinRequestSchema.parse(req.body ?? {});
    const group = await getGroupDoc(conversationId);
    if (!group) throw new ApiError(404, 'group_not_found', 'Group not found');
    assertGroupActive(group);
    const access = await getMemberAccess(conversationId, me);
    if (access.isMember) throw new ApiError(409, 'already_member', 'You are already a member');
    const rankId = access.rankId;
    if (!canSeeGroup(group, rankId)) throw new ApiError(404, 'group_not_found', 'Group not found');

    if (canJoinDirectly(group, rankId)) {
      // Enforce member limit.
      if (group.maxMembers && group.maxMembers > 0) {
        const count = (await chat.listMembers(conversationId)).length;
        if (count >= group.maxMembers) throw new ApiError(409, 'group_full', 'This group is full');
      }
      await chat.systemAddGroupMember(conversationId, me);
      // Notify the group that a new member joined (mute-aware).
      void import('../services/group_notify.js').then((n) => n.notifyMemberChange(conversationId, String((group as { name?: string }).name ?? 'Group'), me, 'added')).catch(() => undefined);
      res.json({ ok: true, data: { joined: true, pending: false } });
      return;
    }
    if (needsApproval(group, rankId)) {
      const request = await createJoinRequest(me, conversationId, body.message);
      void import('../services/group_notify.js')
        .then(async (n) => {
          const user = await chat.getChatUser(me).catch(() => null);
          await n.notifyJoinRequest(conversationId, String((group as { name?: string }).name ?? 'Group'), user?.username || user?.realName || 'A player');
        })
        .catch(() => undefined);
      res.status(201).json({ ok: true, data: { joined: false, pending: true, request } });
      return;
    }
    throw new ApiError(403, 'cannot_join', 'You are not allowed to join this group');
  }),
);

/** DELETE /api/groups/:conversationId/join — cancel my pending join request. */
groupRouter.delete(
  '/:conversationId/join',
  asyncHandler(async (req, res) => {
    await cancelJoinRequest(uid(req), req.params.conversationId ?? '');
    res.json({ ok: true, data: { cancelled: true } });
  }),
);

/** POST /api/groups/:conversationId/leave — leave a group. */
groupRouter.post(
  '/:conversationId/leave',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const conversationId = req.params.conversationId ?? '';
    const access = await getMemberAccess(conversationId, me);
    if (!access.isMember) throw new ApiError(403, 'not_a_member', 'You are not a member');
    if (access.role === 'owner') throw new ApiError(400, 'owner_cannot_leave', 'Transfer ownership before leaving');
    await chat.systemRemoveGroupMember(conversationId, me);
    res.json({ ok: true, data: { left: true } });
  }),
);

/* ------------------------------------------------------------------ */
/* Announcements + match sharing                                        */
/* ------------------------------------------------------------------ */

/** GET /api/groups/:conversationId/announcements — members (or public view groups). */
groupRouter.get(
  '/:conversationId/announcements',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const conversationId = req.params.conversationId ?? '';
    const group = await getGroupDoc(conversationId);
    if (!group) throw new ApiError(404, 'group_not_found', 'Group not found');
    const access = await getMemberAccess(conversationId, me);
    const allowed = access.isMember || canSeeGroup(group, access.rankId) ? true : false;
    if (!access.isMember && !(allowed && group.publicCanViewAnnouncements)) {
      throw new ApiError(403, 'forbidden', 'You cannot view this group\'s announcements');
    }
    res.json({ ok: true, data: { announcements: await listGroupAnnouncements(conversationId) } });
  }),
);

/** POST /api/groups/:conversationId/announcements — requires publish_announcements. */
groupRouter.post(
  '/:conversationId/announcements',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const conversationId = req.params.conversationId ?? '';
    const input = GroupAnnouncementSchema.parse(req.body ?? {});
    await assertGroupPermission(conversationId, me, 'publish_announcements');
    const user = await chat.getChatUser(me).catch(() => null);
    const announcement = await publishGroupAnnouncement(conversationId, { uid: me, name: user?.realName || user?.username || 'Admin' }, input);
    void (async () => {
      try {
        const n = await import('../services/group_notify.js');
        const g = await getGroupDoc(conversationId);
        await n.notifyGroupAnnouncement(conversationId, String((g as { name?: string } | null)?.name ?? 'Group'), input.title, input.body, user?.realName || user?.username || 'Admin');
      } catch {
        // best-effort
      }
    })();
    res.status(201).json({ ok: true, data: { announcement } });
  }),
);

/** POST /api/groups/share-match — share an existing match into one or more groups. */
groupRouter.post(
  '/share-match',
  asyncHandler(async (req, res) => {
    const me = uid(req);
    const input = ShareMatchToGroupsSchema.parse(req.body ?? {});
    const shared: string[] = [];
    const skipped: { conversationId: string; reason: string }[] = [];
    for (const conversationId of input.conversationIds) {
      try {
        const access = await getMemberAccess(conversationId, me);
        if (!access.isMember) {
          skipped.push({ conversationId, reason: 'not_member' });
          continue;
        }
        if (!access.permissions.has('share_matches')) {
          skipped.push({ conversationId, reason: 'forbidden' });
          continue;
        }
        const sharedMsg = await chat.sendGroupMatchShare(me, conversationId, input.matchId, input.note);
        shared.push(conversationId);
        // Notify the group about the shared match (mute-aware).
        void (async () => {
          try {
            const n = await import('../services/group_notify.js');
            const g = await getGroupDoc(conversationId);
            const user = await chat.getChatUser(me).catch(() => null);
            await n.notifyMatchShared(
              conversationId,
              String((g as { name?: string } | null)?.name ?? 'Group'),
              me,
              user?.realName || user?.username || 'Member',
              String((sharedMsg as unknown as { text?: string })?.text ?? 'Match'),
              sharedMsg.id,
            );
          } catch {
            // best-effort
          }
        })();
      } catch (err) {
        skipped.push({ conversationId, reason: err instanceof Error ? err.message : 'error' });
      }
    }
    res.json({ ok: true, data: { shared, skipped } });
  }),
);

/* ------------------------------------------------------------------ */
/* Admin: advanced config + join requests + roles                       */
/* ------------------------------------------------------------------ */

export const groupAdminRouter = Router();
groupAdminRouter.use(requireSession, requireAdmin);

/** PATCH /api/admin/chats/groups/:conversationId/advanced — advanced access config. */
groupAdminRouter.patch(
  '/:conversationId/advanced',
  asyncHandler(async (req, res) => {
    const patch = AdminGroupPatchSchema.parse(req.body ?? {});
    const group = await chat.adminUpdateGroup(req.params.conversationId ?? '', patch as Record<string, unknown>);
    res.json({ ok: true, data: { group } });
  }),
);

/** GET /api/admin/chats/groups/:conversationId/join-requests */
groupAdminRouter.get(
  '/:conversationId/join-requests',
  asyncHandler(async (req, res) => {
    const status = (req.query.status as 'pending' | 'approved' | 'rejected' | 'cancelled') ?? 'pending';
    res.json({ ok: true, data: { requests: await listJoinRequests(req.params.conversationId ?? '', status) } });
  }),
);

/** POST /api/admin/chats/groups/join-requests/:requestId/decide */
groupAdminRouter.post(
  '/join-requests/:requestId/decide',
  asyncHandler(async (req, res) => {
    const input = GroupJoinDecisionSchema.parse(req.body ?? {});
    const request = await decideJoinRequest(req.params.requestId ?? '', input.decision, uid(req));
    if (input.decision === 'approved') {
      const group = await getGroupDoc(request.conversationId);
      if (group?.maxMembers && group.maxMembers > 0) {
        const count = (await chat.listMembers(request.conversationId)).length;
        if (count >= group.maxMembers) throw new ApiError(409, 'group_full', 'This group is full');
      }
      await chat.systemAddGroupMember(request.conversationId, request.uid);
    }
    // Notify the requester of the decision.
    void import('../services/group_notify.js')
      .then(async (n) => {
        const g = await getGroupDoc(request.conversationId);
        await n.notifyJoinDecision(request.uid, request.conversationId, String((g as { name?: string } | null)?.name ?? 'Group'), input.decision);
      })
      .catch(() => undefined);
    res.json({ ok: true, data: { request } });
  }),
);

/** POST /api/admin/chats/groups/:conversationId/roles — assign role by username. */
groupAdminRouter.post(
  '/:conversationId/roles',
  asyncHandler(async (req, res) => {
    const conversationId = req.params.conversationId ?? '';
    const input = GroupRoleAssignSchema.parse(req.body ?? {});
    const db = (await import('../lib/firebase.js')).firestore();
    const clean = input.username.trim().replace(/^@+/, '').toLowerCase();
    const byLower = await db.collection('users').where('usernameLower', '==', clean).limit(1).get().catch(() => null);
    let targetUid = byLower && !byLower.empty ? byLower.docs[0]!.id : '';
    if (!targetUid) {
      const byName = await db.collection('users').where('username', '==', input.username.trim().replace(/^@+/, '')).limit(1).get().catch(() => null);
      if (byName && !byName.empty) targetUid = byName.docs[0]!.id;
    }
    if (!targetUid) throw new ApiError(404, 'user_not_found', `No user found with username @${input.username.replace(/^@+/, '')}`);
    await chat.adminSetGroupMemberRole(conversationId, targetUid, input.role as never);
    void import('../services/group_notify.js')
      .then(async (n) => {
        const g = await getGroupDoc(conversationId);
        await n.notifyMemberChange(conversationId, String((g as { name?: string } | null)?.name ?? 'Group'), targetUid, 'role', input.role);
      })
      .catch(() => undefined);
    res.json({ ok: true, data: { uid: targetUid, role: input.role } });
  }),
);

/* ------------------------------------------------------------------ */
/* Admin: group member management                                       */
/* ------------------------------------------------------------------ */

/** GET /api/admin/chats/groups/:conversationId/members — members with roles. */
groupAdminRouter.get(
  '/:conversationId/members',
  asyncHandler(async (req, res) => {
    const conversationId = req.params.conversationId ?? '';
    const members = await chat.listMembers(conversationId);
    const db = (await import('../lib/firebase.js')).firestore();
    const enriched = await Promise.all(
      members.map(async (m) => {
        const user = await db.collection('users').doc(m.userId).get().catch(() => null);
        return {
          userId: m.userId,
          role: m.role,
          muted: m.muted,
          username: String(user?.data()?.username ?? ''),
          realName: String(user?.data()?.realName ?? user?.data()?.displayName ?? ''),
          avatar: String(user?.data()?.profileImageUrl ?? user?.data()?.photoUrl ?? ''),
        };
      }),
    );
    res.json({ ok: true, data: { members: enriched } });
  }),
);

/** DELETE /api/admin/chats/groups/:conversationId/members/:uid — kick a member. */
groupAdminRouter.delete(
  '/:conversationId/members/:uid',
  asyncHandler(async (req, res) => {
    await chat.systemRemoveGroupMember(req.params.conversationId ?? '', req.params.uid ?? '');
    res.json({ ok: true, data: { removed: true } });
  }),
);

/** POST /api/admin/chats/groups/:conversationId/members/:uid/mute — mute / unmute. */
groupAdminRouter.post(
  '/:conversationId/members/:uid/mute',
  asyncHandler(async (req, res) => {
    const muted = (req.body ?? {}).muted === true;
    const db = (await import('../lib/firebase.js')).firestore();
    await db
      .collection('conversationMembers')
      .doc(`${req.params.conversationId}_${req.params.uid}`)
      .update({ muted, mutedUntil: muted ? null : null })
      .catch(() => undefined);
    res.json({ ok: true, data: { uid: req.params.uid, muted } });
  }),
);

/** PATCH /api/admin/chats/groups/:conversationId/member-permissions — per-member override map. */
groupAdminRouter.patch(
  '/:conversationId/member-permissions',
  asyncHandler(async (req, res) => {
    const overrides = (req.body ?? {}).overrides as Record<string, string[]> | undefined;
    if (!overrides || typeof overrides !== 'object') {
      throw new ApiError(400, 'invalid_payload', 'overrides map is required');
    }
    const group = await chat.adminUpdateGroup(req.params.conversationId ?? '', { memberPermissionOverrides: overrides });
    res.json({ ok: true, data: { group } });
  }),
);

/** POST /api/admin/chats/groups/:conversationId/members/:uid/role — set a member's role by uid. */
groupAdminRouter.post(
  '/:conversationId/members/:uid/role',
  asyncHandler(async (req, res) => {
    const role = String((req.body ?? {}).role ?? '');
    const baseRoles = ['admin', 'manager', 'moderator', 'member'];
    const g = await getGroupDoc(req.params.conversationId ?? '');
    const customRoles = Array.isArray((g as { customRoles?: unknown } | null)?.customRoles) ? ((g as { customRoles: string[] }).customRoles) : [];
    if (!baseRoles.includes(role) && !customRoles.includes(role)) {
      throw new ApiError(400, 'invalid_role', 'Invalid role');
    }
    await chat.adminSetGroupMemberRole(req.params.conversationId ?? '', req.params.uid ?? '', role as never);
    res.json({ ok: true, data: { uid: req.params.uid, role } });
  }),
);