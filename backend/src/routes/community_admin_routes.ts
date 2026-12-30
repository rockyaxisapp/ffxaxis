import { Router } from 'express';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AnnouncementInputSchema,
  AnnouncementPatchSchema,
  CommentModerationSchema,
  CommentRestrictionSchema,
  CommunityCategoryInputSchema,
  CommunityCategoryPatchSchema,
  CommunitySettingsSchema,
  JoinUsLinksSchema,
  CreatorAdminInputSchema,
  CreatorPatchSchema,
  NotificationSendSchema,
  NotificationTemplateInputSchema,
  REACTION_TYPES,
} from '../schemas/community_schemas.js';
import {
  createAnnouncement,
  createCategory,
  createCreator,
  deleteAnnouncement,
  deleteCategory,
  deleteCreator,
  deleteNotification,
  deleteNotificationTemplate,
  getAnalytics,
  getAnnouncement,
  getCommunitySettings,
  getJoinUsLinks,
  getCreator,
  hideComment,
  listAdminComments,
  listAnnouncements,
  listCategories,
  listCommentReports,
  listCommunityActivity,
  listCreators,
  listNotificationTemplates,
  listNotifications,
  logCommunityActivity,
  resolveCommentReport,
  saveNotificationTemplate,
  setCommentRestriction,
  updateAnnouncement,
  updateCategory,
  updateCommunitySettings,
  updateJoinUsLinks,
  updateCreator,
  type ActingUser,
} from '../services/community_service.js';
import { deliverDueScheduledNotifications, sendCommunityNotification } from '../services/community_notifications.js';
import { firestore } from '../lib/firebase.js';
import { FieldValue } from 'firebase-admin/firestore';

export const communityAdminRouter = Router();
communityAdminRouter.use(requireSession, requireAdmin);

function admin(req: Express.Request): ActingUser {
  return {
    uid: req.session!.sub,
    role: 'admin',
    email: req.session!.email,
    displayName: req.session!.displayName,
  };
}

function actor(req: Express.Request) {
  return { uid: req.session!.sub, email: req.session!.email };
}

/* ---------------------------------------------------------------- */
/* Overview / analytics                                              */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const analytics = await getAnalytics();
    res.json({ ok: true, data: analytics });
  }),
);

/* ---------------------------------------------------------------- */
/* Announcements                                                     */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/announcements',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const result = await listAnnouncements({
      includeAllStatuses: true,
      search,
      limit: 100,
    });
    const items = status ? result.announcements.filter((a) => a.status === status) : result.announcements;
    res.json({ ok: true, data: { announcements: items } });
  }),
);

communityAdminRouter.get(
  '/announcements/:id',
  asyncHandler(async (req, res) => {
    const announcement = await getAnnouncement(req.params.id ?? '');
    if (!announcement) throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.post(
  '/announcements',
  asyncHandler(async (req, res) => {
    const input = AnnouncementInputSchema.parse(req.body);
    const announcement = await createAnnouncement(admin(req), input);
    await logCommunityActivity(actor(req), 'announcement.create', announcement.id, {
      title: announcement.title,
      status: announcement.status,
    });
    // Auto-notify on publish (only once per announcement).
    if (announcement.status === 'published') {
      await maybeNotifyAnnouncement(req, announcement.id, announcement.title);
    }
    res.status(201).json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.patch(
  '/announcements/:id',
  asyncHandler(async (req, res) => {
    const patch = AnnouncementPatchSchema.parse(req.body);
    const before = await getAnnouncement(req.params.id ?? '');
    const announcement = await updateAnnouncement(admin(req), req.params.id ?? '', patch);
    await logCommunityActivity(actor(req), 'announcement.update', announcement.id, {
      fields: Object.keys(patch),
    });
    // Notify when an announcement transitions to published for the first time.
    if (patch.status === 'published' && before?.status !== 'published') {
      await maybeNotifyAnnouncement(req, announcement.id, announcement.title);
    }
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.post(
  '/announcements/:id/publish',
  asyncHandler(async (req, res) => {
    const before = await getAnnouncement(req.params.id ?? '');
    const announcement = await updateAnnouncement(admin(req), req.params.id ?? '', { status: 'published' });
    await logCommunityActivity(actor(req), 'announcement.publish', announcement.id);
    if (before?.status !== 'published') {
      await maybeNotifyAnnouncement(req, announcement.id, announcement.title);
    }
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.post(
  '/announcements/:id/unpublish',
  asyncHandler(async (req, res) => {
    const announcement = await updateAnnouncement(admin(req), req.params.id ?? '', { status: 'draft' });
    await logCommunityActivity(actor(req), 'announcement.unpublish', announcement.id);
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.post(
  '/announcements/:id/pin',
  asyncHandler(async (req, res) => {
    const pinned = (req.body as { pinned?: unknown })?.pinned !== false;
    const announcement = await updateAnnouncement(admin(req), req.params.id ?? '', { isPinned: pinned });
    await logCommunityActivity(actor(req), pinned ? 'announcement.pin' : 'announcement.unpin', announcement.id);
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.post(
  '/announcements/:id/feature',
  asyncHandler(async (req, res) => {
    const featured = (req.body as { featured?: unknown })?.featured !== false;
    const announcement = await updateAnnouncement(admin(req), req.params.id ?? '', { isFeatured: featured });
    await logCommunityActivity(actor(req), featured ? 'announcement.feature' : 'announcement.unfeature', announcement.id);
    res.json({ ok: true, data: { announcement } });
  }),
);

communityAdminRouter.delete(
  '/announcements/:id',
  asyncHandler(async (req, res) => {
    await deleteAnnouncement(admin(req), req.params.id ?? '');
    await logCommunityActivity(actor(req), 'announcement.delete', req.params.id ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/** Sends a notification for a newly published announcement (deduplicated). */
async function maybeNotifyAnnouncement(req: Express.Request, announcementId: string, title: string): Promise<void> {
  const settings = await getCommunitySettings();
  if (!settings.notificationsEnabled) return;
  try {
    const already = await firestore()
      .collection('communityNotifications')
      .where('announcementId', '==', announcementId)
      .where('status', '==', 'sent')
      .limit(1)
      .get();
    if (!already.empty) return;
    await sendCommunityNotification({
      title: 'New notice from FFx Axis',
      body: title,
      announcementId,
      target: 'all',
      createdBy: req.session!.sub,
      templateKey: 'new_announcement',
    });
  } catch (err) {
    console.warn('[community] auto notification failed', err);
  }
}

/* ---------------------------------------------------------------- */
/* Categories                                                        */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { categories: await listCategories(true) } });
  }),
);

communityAdminRouter.post(
  '/categories',
  asyncHandler(async (req, res) => {
    const input = CommunityCategoryInputSchema.parse(req.body);
    const category = await createCategory(input);
    await logCommunityActivity(actor(req), 'category.create', category.id);
    res.status(201).json({ ok: true, data: { category } });
  }),
);

communityAdminRouter.patch(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    const patch = CommunityCategoryPatchSchema.parse(req.body);
    const category = await updateCategory(req.params.id ?? '', patch);
    await logCommunityActivity(actor(req), 'category.update', category.id, { ...patch });
    res.json({ ok: true, data: { category } });
  }),
);

communityAdminRouter.delete(
  '/categories/:id',
  asyncHandler(async (req, res) => {
    await deleteCategory(req.params.id ?? '');
    await logCommunityActivity(actor(req), 'category.delete', req.params.id ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Comments & moderation                                             */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/comments',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const announcementId = typeof req.query.announcementId === 'string' ? req.query.announcementId : undefined;
    const includeHidden = req.query.includeHidden === 'true';
    const comments = await listAdminComments({ search, announcementId, includeHidden, limit: 200 });
    res.json({ ok: true, data: { comments } });
  }),
);

communityAdminRouter.post(
  '/comments/:commentId/hide',
  asyncHandler(async (req, res) => {
    const input = CommentModerationSchema.parse(req.body);
    const comment = await hideComment(admin(req), req.params.commentId ?? '', input.hidden, input.reason);
    await logCommunityActivity(
      actor(req),
      input.hidden ? 'comment.hide' : 'comment.restore',
      req.params.commentId ?? '',
      { reason: input.reason },
    );
    res.json({ ok: true, data: { comment } });
  }),
);

communityAdminRouter.delete(
  '/comments/:commentId',
  asyncHandler(async (req, res) => {
    const commentId = req.params.commentId ?? '';
    const doc = await firestore().collection('comments').doc(commentId).get();
    if (!doc.exists) throw new ApiError(404, 'comment_not_found', 'Comment not found');
    const data = doc.data() ?? {};
    const replies = await firestore().collection('comments').where('parentId', '==', commentId).limit(100).get();
    const batch = firestore().batch();
    batch.delete(doc.ref);
    for (const reply of replies.docs) batch.delete(reply.ref);
    await batch.commit();
    if (data.announcementId) {
      await firestore()
        .collection('communityMessages')
        .doc(String(data.announcementId))
        .update({ commentCount: FieldValue.increment(-(1 + replies.size)) })
        .catch(() => undefined);
    }
    await logCommunityActivity(actor(req), 'comment.delete', commentId);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

communityAdminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ ok: true, data: { reports: await listCommentReports(status) } });
  }),
);

communityAdminRouter.post(
  '/reports/:reportId/resolve',
  asyncHandler(async (req, res) => {
    const resolution = (req.body as { resolution?: unknown })?.resolution === 'dismissed' ? 'dismissed' : 'resolved';
    await resolveCommentReport(req.params.reportId ?? '', resolution, admin(req));
    await logCommunityActivity(actor(req), `report.${resolution}`, req.params.reportId ?? '');
    res.json({ ok: true, data: { resolved: true } });
  }),
);

/** Restrict or un-restrict a user's commenting ability. */
communityAdminRouter.post(
  '/users/:uid/comment-restriction',
  asyncHandler(async (req, res) => {
    const input = CommentRestrictionSchema.parse(req.body);
    await setCommentRestriction(req.params.uid ?? '', input);
    await logCommunityActivity(actor(req), `comment_restriction.${input.mode}`, req.params.uid ?? '', {
      hours: input.hours,
      reason: input.reason,
    });
    res.json({ ok: true, data: { updated: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Creators                                                          */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/creators',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { creators: await listCreators(true) } });
  }),
);

communityAdminRouter.post(
  '/creators',
  asyncHandler(async (req, res) => {
    const input = CreatorAdminInputSchema.parse(req.body);
    if (!input.displayName || !input.username) {
      throw new ApiError(400, 'validation_failed', 'displayName and username are required');
    }
    const creator = await createCreator({
      ...input,
      displayName: input.displayName,
      username: input.username,
    });
    await logCommunityActivity(actor(req), 'creator.create', creator.id, { username: creator.username });
    res.status(201).json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.patch(
  '/creators/:id',
  asyncHandler(async (req, res) => {
    const patch = CreatorPatchSchema.parse(req.body);
    const creator = await updateCreator(req.params.id ?? '', patch);
    await logCommunityActivity(actor(req), 'creator.update', creator.id, { ...patch });
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.post(
  '/creators/:id/approve',
  asyncHandler(async (req, res) => {
    const creator = await updateCreator(req.params.id ?? '', { status: 'approved', canPublish: true });
    await logCommunityActivity(actor(req), 'creator.approve', creator.id);
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.post(
  '/creators/:id/reject',
  asyncHandler(async (req, res) => {
    const creator = await updateCreator(req.params.id ?? '', { status: 'rejected', canPublish: false });
    await logCommunityActivity(actor(req), 'creator.reject', creator.id);
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.post(
  '/creators/:id/revoke',
  asyncHandler(async (req, res) => {
    const creator = await updateCreator(req.params.id ?? '', { status: 'revoked', canPublish: false });
    await logCommunityActivity(actor(req), 'creator.revoke', creator.id);
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.post(
  '/creators/:id/verify',
  asyncHandler(async (req, res) => {
    const verified = (req.body as { verified?: unknown })?.verified !== false;
    const creator = await updateCreator(req.params.id ?? '', { isVerified: verified });
    await logCommunityActivity(actor(req), verified ? 'creator.verify' : 'creator.unverify', creator.id);
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.post(
  '/creators/:id/publishing',
  asyncHandler(async (req, res) => {
    const canPublish = (req.body as { canPublish?: unknown })?.canPublish !== false;
    const creator = await updateCreator(req.params.id ?? '', { canPublish });
    await logCommunityActivity(actor(req), 'creator.publishing', creator.id, { canPublish });
    res.json({ ok: true, data: { creator } });
  }),
);

communityAdminRouter.delete(
  '/creators/:id',
  asyncHandler(async (req, res) => {
    const creator = await getCreator(req.params.id ?? '');
    await deleteCreator(req.params.id ?? '');
    await logCommunityActivity(actor(req), 'creator.delete', req.params.id ?? '', {
      username: creator?.username,
    });
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Reactions & settings                                              */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { settings: await getCommunitySettings() } });
  }),
);

communityAdminRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const patch = CommunitySettingsSchema.parse(req.body);
    const settings = await updateCommunitySettings(patch);
    await logCommunityActivity(actor(req), 'community.settings.update', 'global', { ...patch });
    res.json({ ok: true, data: { settings } });
  }),
);

communityAdminRouter.get(
  '/join-us-links',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { links: await getJoinUsLinks() } });
  }),
);

communityAdminRouter.patch(
  '/join-us-links',
  asyncHandler(async (req, res) => {
    const links = JoinUsLinksSchema.parse(req.body);
    const updated = await updateJoinUsLinks(links);
    await logCommunityActivity(actor(req), 'community.join_us_links.update', 'global');
    res.json({ ok: true, data: { links: updated } });
  }),
);

/** Reaction statistics per announcement + allowed types. */
communityAdminRouter.get(
  '/reactions',
  asyncHandler(async (_req, res) => {
    const [messages, settings] = await Promise.all([
      firestore().collection('communityMessages').limit(300).get(),
      getCommunitySettings(),
    ]);
    const rows = messages.docs
      .map((doc) => {
        const data = doc.data();
        const counts = (data.reactionCounts ?? {}) as Record<string, number>;
        const total = REACTION_TYPES.reduce((sum, t) => sum + (Number(counts[t]) || 0), 0);
        return {
          id: doc.id,
          title: String(data.title ?? ''),
          status: String(data.status ?? ''),
          views: Number(data.views ?? 0),
          comments: Number(data.commentCount ?? 0),
          counts: Object.fromEntries(REACTION_TYPES.map((t) => [t, Number(counts[t]) || 0])),
          total,
        };
      })
      .sort((a, b) => b.total - a.total);
    res.json({ ok: true, data: { settings, rows, reactionTypes: REACTION_TYPES } });
  }),
);

/* ---------------------------------------------------------------- */
/* Notifications                                                     */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/notifications',
  asyncHandler(async (_req, res) => {
    const [notifications, templates] = await Promise.all([
      listNotifications(100),
      listNotificationTemplates(),
    ]);
    res.json({ ok: true, data: { notifications, templates } });
  }),
);

communityAdminRouter.post(
  '/notifications/send',
  asyncHandler(async (req, res) => {
    const input = NotificationSendSchema.parse(req.body);
    const result = await sendCommunityNotification({
      title: input.title,
      body: input.body,
      announcementId: input.announcementId ?? null,
      target: input.target ?? input.audience ?? 'all',
      scheduledAt: input.scheduledAt ?? null,
      createdBy: req.session!.sub,
    });
    await logCommunityActivity(actor(req), 'notification.send', result.notification?.id ?? 'scheduled', {
      target: input.target,
      announcementId: input.announcementId ?? null,
    });
    res.status(201).json({ ok: true, data: result });
  }),
);

communityAdminRouter.post(
  '/notifications/deliver-due',
  asyncHandler(async (_req, res) => {
    const delivered = await deliverDueScheduledNotifications();
    res.json({ ok: true, data: { delivered } });
  }),
);

communityAdminRouter.delete(
  '/notifications/:id',
  asyncHandler(async (req, res) => {
    await deleteNotification(req.params.id ?? '');
    await logCommunityActivity(actor(req), 'notification.delete', req.params.id ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

communityAdminRouter.post(
  '/notification-templates',
  asyncHandler(async (req, res) => {
    const input = NotificationTemplateInputSchema.parse(req.body);
    const template = await saveNotificationTemplate(input);
    await logCommunityActivity(actor(req), 'notification_template.save', template.key);
    res.status(201).json({ ok: true, data: { template } });
  }),
);

communityAdminRouter.delete(
  '/notification-templates/:key',
  asyncHandler(async (req, res) => {
    await deleteNotificationTemplate(req.params.key ?? '');
    await logCommunityActivity(actor(req), 'notification_template.delete', req.params.key ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Activity log                                                      */
/* ---------------------------------------------------------------- */

communityAdminRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    res.json({ ok: true, data: { activity: await listCommunityActivity(Number.isFinite(limit) ? limit : 50) } });
  }),
);
