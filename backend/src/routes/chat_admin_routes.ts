import { Router } from 'express';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AdminBroadcastSchema,
  AdminChatSettingsSchema,
  AdminGroupCreateSchema,
  AdminGroupPatchSchema,
  AdminMembershipSchema,
  AdminModerationSchema,
  AdminRestrictUserSchema,
} from '../schemas/chat_schemas.js';
import {
  adminAddAllEligibleUsers,
  adminAddMembers,
  adminBroadcastMessage,
  adminCreateGroup,
  adminListGroups,
  adminUpdateGroup,
  deliverDueBroadcasts,
  getChatSettings,
  getChatStats,
  listReports,
  resolveReport,
  setMessagingRestriction,
  updateChatSettings,
  getMessagingRestriction,
} from '../services/chat_service.js';
import { logCommunityActivity } from '../services/community_service.js';

export const chatAdminRouter = Router();
chatAdminRouter.use(requireSession, requireAdmin);

function actor(req: Express.Request) {
  return { uid: req.session!.sub, email: req.session!.email };
}

/* ---------------------------------------------------------------- */
/* Overview / stats                                                  */
/* ---------------------------------------------------------------- */

chatAdminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: await getChatStats() });
  }),
);

/* ---------------------------------------------------------------- */
/* Reports & moderation (authorized workflow only)                   */
/* ---------------------------------------------------------------- */

chatAdminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ ok: true, data: { reports: await listReports(status) } });
  }),
);

chatAdminRouter.patch(
  '/reports/:reportId',
  asyncHandler(async (req, res) => {
    const input = AdminModerationSchema.parse(req.body);
    const report = await resolveReport(actor(req).uid, req.params.reportId ?? '', input.status, input.note);
    await logCommunityActivity(actor(req), `chat.report.${input.status}`, report.id, {
      targetType: report.targetType,
      targetId: report.targetId,
    });
    res.json({ ok: true, data: { report } });
  }),
);

/** Suspend / restrict a user's messaging privileges. */
chatAdminRouter.post(
  '/users/:uid/restriction',
  asyncHandler(async (req, res) => {
    const input = AdminRestrictUserSchema.parse(req.body);
    await setMessagingRestriction(req.params.uid ?? '', input);
    await logCommunityActivity(actor(req), `chat.user_restriction.${input.mode}`, req.params.uid ?? '', {
      hours: input.hours,
      reason: input.reason,
    });
    res.json({ ok: true, data: { updated: true } });
  }),
);

chatAdminRouter.get(
  '/users/:uid/restriction',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { restriction: await getMessagingRestriction(req.params.uid ?? '') } });
  }),
);

/* ---------------------------------------------------------------- */
/* Global chat settings / limits                                     */
/* ---------------------------------------------------------------- */

chatAdminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { settings: await getChatSettings() } });
  }),
);

chatAdminRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const patch = AdminChatSettingsSchema.parse(req.body);
    const settings = await updateChatSettings(patch);
    await logCommunityActivity(actor(req), 'chat.settings.update', 'global', { ...patch });
    res.json({ ok: true, data: { settings } });
  }),
);

/* ---------------------------------------------------------------- */
/* Group management                                                  */
/* ---------------------------------------------------------------- */

chatAdminRouter.get(
  '/groups',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { groups: await adminListGroups() } });
  }),
);

chatAdminRouter.post(
  '/groups',
  asyncHandler(async (req, res) => {
    const input = AdminGroupCreateSchema.parse(req.body);
    const group = await adminCreateGroup(actor(req).uid, input);
    await logCommunityActivity(actor(req), 'chat.group.create', group.conversationId, { name: group.name });
    res.status(201).json({ ok: true, data: { group } });
  }),
);

chatAdminRouter.patch(
  '/groups/:conversationId',
  asyncHandler(async (req, res) => {
    const patch = AdminGroupPatchSchema.parse(req.body);
    if (patch.archived === undefined && Object.keys(patch).length === 0) {
      throw new ApiError(400, 'validation_failed', 'Nothing to update');
    }
    const group = await adminUpdateGroup(req.params.conversationId ?? '', patch);
    await logCommunityActivity(actor(req), 'chat.group.update', group.conversationId, { ...patch });
    res.json({ ok: true, data: { group } });
  }),
);

chatAdminRouter.post(
  '/groups/:conversationId/members',
  asyncHandler(async (req, res) => {
    const input = AdminMembershipSchema.parse(req.body);
    const result = await adminAddMembers(req.params.conversationId ?? '', input.userIds, input.role);
    await logCommunityActivity(actor(req), 'chat.group.members.add', req.params.conversationId ?? '', {
      count: result.added,
      role: input.role,
    });
    res.json({ ok: true, data: result });
  }),
);

chatAdminRouter.post(
  '/groups/:conversationId/members/all-users',
  asyncHandler(async (req, res) => {
    const result = await adminAddAllEligibleUsers(req.params.conversationId ?? '');
    await logCommunityActivity(actor(req), 'chat.group.members.add_all', req.params.conversationId ?? '', result);
    res.json({ ok: true, data: result });
  }),
);

/* ---------------------------------------------------------------- */
/* Official announcements inside groups                              */
/* ---------------------------------------------------------------- */

chatAdminRouter.post(
  '/groups/broadcast',
  asyncHandler(async (req, res) => {
    const input = AdminBroadcastSchema.parse(req.body);
    const result = await adminBroadcastMessage(actor(req).uid, input);
    await logCommunityActivity(actor(req), 'chat.group.broadcast', input.allOfficialGroups ? 'all-official' : input.groupIds.join(','), {
      sent: result.sent,
      skipped: result.skipped,
      pinned: input.pinned,
    });
    res.status(201).json({ ok: true, data: result });
  }),
);

chatAdminRouter.post(
  '/broadcasts/deliver-due',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { delivered: await deliverDueBroadcasts() } });
  }),
);

/* ---------------------------------------------------------------- */
/* Audit log                                                         */
/* ---------------------------------------------------------------- */

chatAdminRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    const snapshot = await (await import('../lib/firebase.js')).firestore()
      .collection('adminActivityLogs')
      .orderBy('createdAt', 'desc')
      .limit(Math.min(Math.max(Number.isFinite(limit) ? limit : 50, 1), 100))
      .get();
    const activity = snapshot.docs
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          action: String(data.action ?? ''),
          target: String(data.target ?? ''),
          actorEmail: String(data.actorEmail ?? ''),
          createdAt: data.createdAt && typeof data.createdAt.toDate === 'function' ? data.createdAt.toDate().toISOString() : null,
        };
      })
      .filter((entry) => entry.action.startsWith('chat.'));
    res.json({ ok: true, data: { activity } });
  }),
);
