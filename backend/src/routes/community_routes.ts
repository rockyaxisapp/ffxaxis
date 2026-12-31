import { Router } from 'express';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import {
  AnnouncementInputSchema,
  AnnouncementListQuerySchema,
  AnnouncementPatchSchema,
  CommentInputSchema,
  CommentPatchSchema,
  CreatorApplicationSchema,
  NotificationPreferencesSchema,
  ReactionInputSchema,
  ReportInputSchema,
} from '../schemas/community_schemas.js';
import {
  addComment,
  applyForCreator,
  createAnnouncement,
  deleteAnnouncement,
  deleteComment,
  editComment,
  getAnnouncement,
  getCommunitySettings,
  getJoinUsLinks,
  getCreator,
  getMyReactions,
  getNotificationPreferences,
  getMyReaction,
  listAnnouncements,
  listCategories,
  listComments,
  listCreators,
  listReplies,
  publishDueScheduled,
  recordAnnouncementView,
  registerDeviceToken,
  reportComment,
  setReaction,
  toggleCommentLike,
  unregisterDeviceToken,
  updateAnnouncement,
  updateNotificationPreferences,
  type ActingUser,
} from '../services/community_service.js';

export const communityRouter = Router();

function actingUser(req: Express.Request): ActingUser {
  const session = req.session!;
  return {
    uid: session.sub,
    role: (session.role === 'admin' || session.role === 'moderator' ? session.role : 'user'),
    email: session.email,
    displayName: session.displayName,
    photoUrl: session.photoUrl,
  };
}

/* ---------------------------------------------------------------- */
/* Public (authenticated) browsing                                   */
/* ---------------------------------------------------------------- */

communityRouter.get(
  '/join-us-links',
  requireSession,
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { links: await getJoinUsLinks() } });
  }),
);

communityRouter.get(
  '/announcements',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    // Publish any due scheduled announcements before listing.
    await publishDueScheduled().catch(() => 0);
    const query = AnnouncementListQuerySchema.parse(req.query);
    const result = await listAnnouncements({
      category: query.category,
      search: query.search,
      limit: query.limit,
      cursor: query.cursor,
      featured: query.featured === undefined ? undefined : query.featured === 'true',
    });
    const [categories, settings, reactionByAnnouncement] = await Promise.all([
      listCategories(false),
      getCommunitySettings(),
      getMyReactions(result.announcements.map((announcement) => announcement.id), user.uid),
    ]);
    const announcements = result.announcements.map((announcement) => ({
      ...announcement,
      myReaction: reactionByAnnouncement[announcement.id] ?? null,
    }));
    res.json({ ok: true, data: { ...result, announcements, categories, settings } });
  }),
);

communityRouter.get(
  '/announcements/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const announcement = await getAnnouncement(req.params.id ?? '');
    if (!announcement || (announcement.status !== 'published' && user.role !== 'admin')) {
      throw new ApiError(404, 'announcement_not_found', 'Announcement not found');
    }
    void recordAnnouncementView(announcement.id);
    const [myReaction, comments, categories, settings] = await Promise.all([
      getMyReaction(announcement.id, user.uid),
      listComments(announcement.id, user.uid, { limit: 15 }),
      listCategories(false),
      getCommunitySettings(),
    ]);
    res.json({
      ok: true,
      data: { announcement, myReaction, comments: comments.comments, nextCursor: comments.nextCursor, categories, settings },
    });
  }),
);

/** Announcement creation: only admins and approved creators can publish. */
communityRouter.post(
  '/announcements',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    delete body.authorId;
    delete body.authorRole;
    const parsed = AnnouncementInputSchema.parse(body);
    const announcement = await createAnnouncement(user, parsed);
    const { invalidateAnnouncements } = await import('../lib/cache.js');
    await invalidateAnnouncements(announcement.id);
    res.status(201).json({ ok: true, data: { announcement } });
  }),
);

communityRouter.patch(
  '/announcements/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    delete body.authorId;
    delete body.authorRole;
    const parsed = AnnouncementPatchSchema.parse(body);
    const announcement = await updateAnnouncement(user, req.params.id ?? '', parsed);
    const { invalidateAnnouncements } = await import('../lib/cache.js');
    await invalidateAnnouncements(announcement.id);
    res.json({ ok: true, data: { announcement } });
  }),
);

communityRouter.delete(
  '/announcements/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    await deleteAnnouncement(actingUser(req), req.params.id ?? '');
    const { invalidateAnnouncements } = await import('../lib/cache.js');
    await invalidateAnnouncements(req.params.id ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Categories & creators                                             */
/* ---------------------------------------------------------------- */

communityRouter.get(
  '/categories',
  requireSession,
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { categories: await listCategories(false) } });
  }),
);

communityRouter.get(
  '/creators',
  requireSession,
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { creators: await listCreators(false) } });
  }),
);

communityRouter.get(
  '/creators/:id',
  requireSession,
  asyncHandler(async (req, res) => {
    const creator = await getCreator(req.params.id ?? '');
    if (!creator || creator.status !== 'approved') {
      throw new ApiError(404, 'creator_not_found', 'Creator not found');
    }
    const announcements = await listAnnouncements({ limit: 20 });
    const authored = announcements.announcements.filter((a) => a.authorId === creator.uid);
    res.json({ ok: true, data: { creator, announcements: authored } });
  }),
);

/** A signed-in user can apply to become a creator (admin approval required). */
communityRouter.post(
  '/creators/apply',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const input = CreatorApplicationSchema.parse(req.body);
    const creator = await applyForCreator(user.uid, user.email ?? '', input);
    res.status(201).json({ ok: true, data: { creator } });
  }),
);

/* ---------------------------------------------------------------- */
/* Comments                                                          */
/* ---------------------------------------------------------------- */

communityRouter.get(
  '/announcements/:id/comments',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const limit = Number(req.query.limit ?? 15);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const result = await listComments(req.params.id ?? '', user.uid, {
      limit: Number.isFinite(limit) ? limit : 15,
      cursor,
    });
    res.json({ ok: true, data: result });
  }),
);

communityRouter.get(
  '/comments/:commentId/replies',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const replies = await listReplies(req.params.commentId ?? '', user.uid);
    res.json({ ok: true, data: { replies } });
  }),
);

communityRouter.post(
  '/announcements/:id/comments',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const input = CommentInputSchema.parse(req.body);
    const comment = await addComment(user, req.params.id ?? '', input.body, input.parentId ?? null);
    res.status(201).json({ ok: true, data: { comment } });
  }),
);

communityRouter.patch(
  '/comments/:commentId',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const input = CommentPatchSchema.parse(req.body);
    const comment = await editComment(user, req.params.commentId ?? '', input.body);
    res.json({ ok: true, data: { comment } });
  }),
);

communityRouter.delete(
  '/comments/:commentId',
  requireSession,
  asyncHandler(async (req, res) => {
    await deleteComment(actingUser(req), req.params.commentId ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

communityRouter.post(
  '/comments/:commentId/like',
  requireSession,
  asyncHandler(async (req, res) => {
    const result = await toggleCommentLike(actingUser(req), req.params.commentId ?? '');
    res.json({ ok: true, data: result });
  }),
);

communityRouter.post(
  '/comments/:commentId/report',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const input = ReportInputSchema.parse(req.body);
    await reportComment(user, req.params.commentId ?? '', input.reason, input.details);
    res.status(201).json({ ok: true, data: { reported: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Reactions                                                         */
/* ---------------------------------------------------------------- */

communityRouter.post(
  '/announcements/:id/reaction',
  requireSession,
  asyncHandler(async (req, res) => {
    const user = actingUser(req);
    const input = ReactionInputSchema.parse(req.body);
    const result = await setReaction(user, req.params.id ?? '', input.type);
    res.json({ ok: true, data: result });
  }),
);

/* ---------------------------------------------------------------- */
/* Notifications & preferences                                       */
/* ---------------------------------------------------------------- */

communityRouter.get(
  '/notification-preferences',
  requireSession,
  asyncHandler(async (req, res) => {
    const preferences = await getNotificationPreferences(actingUser(req).uid);
    res.json({ ok: true, data: { preferences } });
  }),
);

communityRouter.patch(
  '/notification-preferences',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = NotificationPreferencesSchema.parse(req.body);
    const preferences = await updateNotificationPreferences(actingUser(req).uid, input);
    res.json({ ok: true, data: { preferences } });
  }),
);

/** Registers the device's FCM token for community notifications. */
communityRouter.post(
  '/device-token',
  requireSession,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token : '';
    const platform = body.platform === 'ios' || body.platform === 'web' ? body.platform : 'android';
    await registerDeviceToken(actingUser(req).uid, token, platform);
    res.json({ ok: true, data: { saved: true } });
  }),
);

communityRouter.delete(
  '/device-token',
  requireSession,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token : '';
    await unregisterDeviceToken(actingUser(req).uid, token);
    res.json({ ok: true, data: { removed: true } });
  }),
);
