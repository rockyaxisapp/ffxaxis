import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCloudinaryConfigured } from '../lib/media.js';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { getEnv } from '../lib/env.js';
import { requireSession } from '../middleware/auth.js';
import {
  ChatNotificationPreferencesSchema,
  CreateGroupSchema,
  CreatePrivateConversationSchema,
  EditMessageSchema,
  ForwardSchema,
  GroupMemberSchema,
  MuteConversationSchema,
  PinConversationSchema,
  PrivacySettingsSchema,
  ReactionSchema,
  ReportSchema,
  SendMessageSchema,
  TransferOwnershipSchema,
  UpdateGroupSchema,
} from '../schemas/chat_schemas.js';
import {
  addGroupMembers,
  autoJoinOfficialGroups,
  createGroup,
  createReport,
  deleteGroup,
  deleteMessage,
  editMessage,
  forwardMessage,
  getChatSettings,
  getChatUser,
  getChatUsers,
  getConversationPreferences,
  getGroup,
  getMessage,
  getOrCreatePrivateConversation,
  getPresenceMap,
  getPrivacySettings,
  getReadReceipts,
  joinGroup,
  leaveGroup,
  listBlockedUsers,
  listConversationSummaries,
  listMessages,
  listOfficialGroups,
  listReportsForUser,
  markConversationRead,
  reactToMessage,
  removeGroupMember,
  searchUsers,
  sendMessage,
  setGroupMemberRole,
  transferGroupOwnership,
  updateConversationPreferences,
  updateGroupInfo,
  updatePrivacySettings,
  blockUser,
  unblockUser,
  listMembers,
  requireMember,
  autoJoinNewUsersOnRegister,
  getChatUsersSafe,
  listMyNotifications,
  markNotificationRead,
  getNotificationPreferences,
  updateNotificationPreferences,
  registerChatDeviceToken,
} from '../services/chat_service.js';
import { notifyConversation } from '../realtime/chat_gateway.js';

export const chatRouter = Router();
chatRouter.use(requireSession);

function uid(req: Express.Request): string {
  return req.session!.sub;
}
function isAdmin(req: Express.Request): boolean {
  return req.session!.role === 'admin';
}

/* ---------------------------------------------------------------- */
/* Conversations & users                                             */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const summaries = await listConversationSummaries(uid(req));
    const settings = await getChatSettings();
    const presence = await getPresenceMap(
      summaries.flatMap((s) => (s.otherUser ? [s.otherUser.uid] : [])),
      uid(req),
    );
    res.json({ ok: true, data: { conversations: summaries, presence, settings } });
  }),
);

chatRouter.post(
  '/conversations/private',
  asyncHandler(async (req, res) => {
    const input = CreatePrivateConversationSchema.parse(req.body);
    const result = await getOrCreatePrivateConversation(uid(req), input.userId);
    res.status(result.created ? 201 : 200).json({ ok: true, data: result });
  }),
);

chatRouter.post(
  '/conversations/group',
  asyncHandler(async (req, res) => {
    const input = CreateGroupSchema.parse(req.body);
    const group = await createGroup(uid(req), input);
    res.status(201).json({ ok: true, data: { group } });
  }),
);

chatRouter.get(
  '/groups/official',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { groups: await listOfficialGroups() } });
  }),
);

chatRouter.get(
  '/users/search',
  asyncHandler(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ ok: true, data: { users: await searchUsers(query, uid(req)) } });
  }),
);

/* ---------------------------------------------------------------- */
/* Messages                                                          */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 30);
    const before = typeof req.query.before === 'string' ? req.query.before : undefined;
    const after = typeof req.query.after === 'string' ? req.query.after : undefined;
    const result = await listMessages(uid(req), req.params.id ?? '', {
      limit: Number.isFinite(limit) ? limit : 30,
      before,
      after,
    });
    res.json({ ok: true, data: result });
  }),
);

chatRouter.post(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const input = SendMessageSchema.parse(req.body);
    const message = await sendMessage(uid(req), req.params.id ?? '', input, isAdmin(req));
    notifyConversation(req.params.id ?? '', { type: 'message', conversationId: req.params.id, message });
    // Background push (respects the recipient's chat notification preferences).
    void (async () => {
      try {
        const { pushChatMessageNotification } = await import('../services/notify_service.js');
        const { getGroup, getChatUser } = await import('../services/chat_service.js');
        const group = await getGroup(req.params.id ?? '').catch(() => null);
        const sender = await getChatUser(message.senderId).catch(() => null);
        if (group) {
          // Group message: mute-aware + group membership(see group_notify).
          const { notifyGroupMessage } = await import('../services/group_notify.js');
          await notifyGroupMessage({
            conversationId: req.params.id ?? '',
            messageId: message.id,
            senderId: message.senderId,
            senderName: sender?.realName || sender?.username || 'Member',
            senderAvatar: message.senderAvatar || sender?.avatar,
            type: message.type,
            text: message.text,
          });
          return;
        }
        await pushChatMessageNotification({
          conversationId: req.params.id ?? '',
          messageId: message.id,
          senderId: message.senderId,
          senderName: sender?.realName || sender?.username || 'FFx Axis user',
          senderAvatar: message.senderAvatar || sender?.avatar,
          type: message.type,
          text: message.text,
          isGroup: false,
        });
      } catch {
        // best-effort
      }
    })();
    res.status(201).json({ ok: true, data: { message } });
  }),
);

chatRouter.get(
  '/conversations/:id/messages/:messageId',
  asyncHandler(async (req, res) => {
    const message = await getMessage(req.params.id ?? '', req.params.messageId ?? '');
    if (!message) throw new ApiError(404, 'message_not_found', 'Message not found');
    res.json({ ok: true, data: { message } });
  }),
);

chatRouter.patch(
  '/conversations/:id/messages/:messageId',
  asyncHandler(async (req, res) => {
    const input = EditMessageSchema.parse(req.body);
    const message = await editMessage(uid(req), req.params.id ?? '', req.params.messageId ?? '', input.text);
    notifyConversation(req.params.id ?? '', { type: 'message:update', conversationId: req.params.id, message });
    res.json({ ok: true, data: { message } });
  }),
);

chatRouter.delete(
  '/conversations/:id/messages/:messageId',
  asyncHandler(async (req, res) => {
    const mode = req.query.mode === 'all' ? 'all' : 'me';
    await deleteMessage(uid(req), req.params.id ?? '', req.params.messageId ?? '', mode);
    notifyConversation(req.params.id ?? '', {
      type: 'message:delete',
      conversationId: req.params.id,
      messageId: req.params.messageId,
      mode,
      by: uid(req),
    });
    res.json({ ok: true, data: { deleted: true, mode } });
  }),
);

chatRouter.post(
  '/conversations/:id/messages/:messageId/reaction',
  asyncHandler(async (req, res) => {
    const input = ReactionSchema.parse(req.body);
    const result = await reactToMessage(uid(req), req.params.id ?? '', req.params.messageId ?? '', input.type);
    notifyConversation(req.params.id ?? '', {
      type: 'message:reaction',
      conversationId: req.params.id,
      messageId: req.params.messageId,
      reactions: result.reactions,
    });
    res.json({ ok: true, data: result });
  }),
);

chatRouter.post(
  '/conversations/:id/messages/:messageId/forward',
  asyncHandler(async (req, res) => {
    const input = ForwardSchema.parse(req.body);
    const messages = await forwardMessage(uid(req), req.params.id ?? '', req.params.messageId ?? '', input.conversationIds);
    for (const message of messages) {
      notifyConversation(message.conversationId, {
        type: 'message',
        conversationId: message.conversationId,
        message,
      });
    }
    res.status(201).json({ ok: true, data: { forwarded: messages.length } });
  }),
);

chatRouter.get(
  '/conversations/:id/messages/:messageId/receipts',
  asyncHandler(async (req, res) => {
    await requireMember(req.params.id ?? '', uid(req));
    const result = await getReadReceipts(req.params.id ?? '', req.params.messageId ?? '');
    res.json({ ok: true, data: result });
  }),
);

chatRouter.post(
  '/conversations/:id/read',
  asyncHandler(async (req, res) => {
    await markConversationRead(uid(req), req.params.id ?? '');
    notifyConversation(req.params.id ?? '', {
      type: 'read',
      conversationId: req.params.id,
      userId: uid(req),
      readAt: new Date().toISOString(),
    });
    res.json({ ok: true, data: { read: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Conversation preferences (pin / mute)                             */
/* ---------------------------------------------------------------- */

chatRouter.patch(
  '/conversations/:id/pin',
  asyncHandler(async (req, res) => {
    const input = PinConversationSchema.parse(req.body);
    const member = await updateConversationPreferences(uid(req), req.params.id ?? '', { pinned: input.pinned });
    res.json({ ok: true, data: { member } });
  }),
);

chatRouter.patch(
  '/conversations/:id/mute',
  asyncHandler(async (req, res) => {
    const input = MuteConversationSchema.parse(req.body);
    const member = await updateConversationPreferences(uid(req), req.params.id ?? '', {
      muted: input.muted,
      mutedUntil: input.mutedUntil ?? null,
    });
    res.json({ ok: true, data: { member } });
  }),
);

/* ---------------------------------------------------------------- */
/* Group management (member-facing)                                  */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/conversations/:id/group',
  asyncHandler(async (req, res) => {
    const conversationId = req.params.id ?? '';
    await requireMember(conversationId, uid(req));
    const group = await getGroup(conversationId);
    if (!group) throw new ApiError(404, 'group_not_found', 'Group not found');
    const members = await listMembers(conversationId);
    const users = await getChatUsers(members.map((m) => m.userId));
    res.json({
      ok: true,
      data: {
        group,
        members: members.map((m) => ({
          ...m,
          user: users[m.userId] ?? { uid: m.userId, username: 'player', realName: 'Player', avatar: '' },
        })),
        presence: await getPresenceMap(members.map((m) => m.userId), uid(req)),
      },
    });
  }),
);

chatRouter.patch(
  '/conversations/:id/group',
  asyncHandler(async (req, res) => {
    const input = UpdateGroupSchema.parse(req.body);
    const group = await updateGroupInfo(uid(req), req.params.id ?? '', input);
    res.json({ ok: true, data: { group } });
  }),
);

chatRouter.post(
  '/conversations/:id/group/members',
  asyncHandler(async (req, res) => {
    const input = GroupMemberSchema.parse(req.body);
    const result = await addGroupMembers(uid(req), req.params.id ?? '', input.userIds, input.role);
    res.status(201).json({ ok: true, data: result });
  }),
);

chatRouter.delete(
  '/conversations/:id/group/members/:memberId',
  asyncHandler(async (req, res) => {
    await removeGroupMember(uid(req), req.params.id ?? '', req.params.memberId ?? '');
    res.json({ ok: true, data: { removed: true } });
  }),
);

chatRouter.post(
  '/conversations/:id/group/members/:memberId/role',
  asyncHandler(async (req, res) => {
    const role = (req.body as { role?: unknown })?.role;
    if (role !== 'admin' && role !== 'moderator' && role !== 'member') {
      throw new ApiError(400, 'invalid_role', 'Role must be admin, moderator or member');
    }
    await setGroupMemberRole(uid(req), req.params.id ?? '', req.params.memberId ?? '', role);
    res.json({ ok: true, data: { updated: true } });
  }),
);

chatRouter.post(
  '/conversations/:id/group/transfer-ownership',
  asyncHandler(async (req, res) => {
    const input = TransferOwnershipSchema.parse(req.body);
    const group = await transferGroupOwnership(uid(req), req.params.id ?? '', input.newOwnerId);
    res.json({ ok: true, data: { group } });
  }),
);

chatRouter.post(
  '/conversations/:id/group/join',
  asyncHandler(async (req, res) => {
    const result = await joinGroup(uid(req), req.params.id ?? '');
    res.json({ ok: true, data: result });
  }),
);

chatRouter.post(
  '/conversations/:id/group/leave',
  asyncHandler(async (req, res) => {
    await leaveGroup(uid(req), req.params.id ?? '');
    res.json({ ok: true, data: { left: true } });
  }),
);

chatRouter.delete(
  '/conversations/:id/group',
  asyncHandler(async (req, res) => {
    await deleteGroup(uid(req), req.params.id ?? '');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Privacy, blocks, reports                                          */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/privacy',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { privacy: await getPrivacySettings(uid(req)) } });
  }),
);

chatRouter.patch(
  '/privacy',
  asyncHandler(async (req, res) => {
    const input = PrivacySettingsSchema.parse(req.body);
    res.json({ ok: true, data: { privacy: await updatePrivacySettings(uid(req), input) } });
  }),
);

chatRouter.get(
  '/blocks',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { users: await listBlockedUsers(uid(req)) } });
  }),
);

chatRouter.post(
  '/blocks/:targetId',
  asyncHandler(async (req, res) => {
    await blockUser(uid(req), req.params.targetId ?? '');
    res.status(201).json({ ok: true, data: { blocked: true } });
  }),
);

chatRouter.delete(
  '/blocks/:targetId',
  asyncHandler(async (req, res) => {
    await unblockUser(uid(req), req.params.targetId ?? '');
    res.json({ ok: true, data: { blocked: false } });
  }),
);

chatRouter.post(
  '/reports',
  asyncHandler(async (req, res) => {
    const input = ReportSchema.parse(req.body);
    const report = await createReport(uid(req), input);
    res.status(201).json({ ok: true, data: { report } });
  }),
);

chatRouter.get(
  '/reports/mine',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { reports: await listReportsForUser(uid(req)) } });
  }),
);

/* ---------------------------------------------------------------- */
/* Notifications & preferences                                       */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { notifications: await listMyNotifications(uid(req)) } });
  }),
);

chatRouter.post(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    await markNotificationRead(uid(req), req.params.id ?? '');
    res.json({ ok: true, data: { read: true } });
  }),
);

chatRouter.get(
  '/notification-preferences',
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { preferences: await getNotificationPreferences(uid(req)) } });
  }),
);

chatRouter.patch(
  '/notification-preferences',
  asyncHandler(async (req, res) => {
    const input = ChatNotificationPreferencesSchema.parse(req.body);
    res.json({ ok: true, data: { preferences: await updateNotificationPreferences(uid(req), input) } });
  }),
);

chatRouter.post(
  '/device-token',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token : '';
    const platform = body.platform === 'ios' || body.platform === 'web' ? body.platform : 'android';
    await registerChatDeviceToken(uid(req), token, platform);
    res.json({ ok: true, data: { saved: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Profile / presence helpers                                        */
/* ---------------------------------------------------------------- */

chatRouter.get(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    const user = await getChatUser(req.params.userId ?? '');
    const presence = await getPresenceMap([req.params.userId ?? ''], uid(req));
    res.json({ ok: true, data: { user, presence: presence[req.params.userId ?? ''] ?? null } });
  }),
);

chatRouter.post(
  '/presence',
  asyncHandler(async (req, res) => {
    // Placeholder: presence is driven by the websocket connection; explicit
    // online/away is accepted for manual "away" states.
    res.json({ ok: true, data: { ok: true } });
  }),
);

export { getConversationPreferences, getChatUsersSafe, autoJoinNewUsersOnRegister, autoJoinOfficialGroups };

/* ---------------------------------------------------------------- */
/* Chat media uploads (Cloudinary — server-authorised)               */
/* ---------------------------------------------------------------- */

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith('image/') ||
      file.mimetype.startsWith('video/') ||
      file.mimetype.startsWith('audio/') ||
      file.mimetype === 'application/pdf' ||
      file.mimetype.startsWith('text/');
    if (!ok) {
      cb(new ApiError(400, 'invalid_file_type', 'This file type is not allowed'));
      return;
    }
    cb(null, true);
  },
});

function configureCloudinary(): void {
  const env = getEnv();
  if (env.CLOUDINARY_URL) {
    cloudinary.config({ secure: true });
    return;
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

/**
 * POST /api/chats/conversations/:id/upload
 *
 * Uploads a chat attachment (image, video, voice note, file) to Cloudinary.
 * Membership is checked first; the returned URL is then sent as a message
 * attachment. The app never receives Cloudinary credentials.
 */
chatRouter.post(
  '/conversations/:id/upload',
  requireSession,
  chatUpload.single('file'),
  asyncHandler(async (req, res) => {
    const conversationId = req.params.id ?? '';
    const { getMember } = await import('../services/chat_service.js');
    const member = await getMember(conversationId, uid(req));
    if (!member) throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach a file as `file`');

    const mime = file.mimetype;

    // Development fallback: when Cloudinary is not configured, store locally
    // under backend/uploads/chat and serve via /uploads/chat/*. In production
    // (Cloudinary configured) files always go to Cloudinary.
    if (!isCloudinaryConfigured()) {
      const uploadsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads', 'chat');
      mkdirSync(uploadsRoot, { recursive: true });
      const extension = extname(file.originalname || '').slice(0, 10) || '.bin';
      const filename = `${Date.now()}_${randomUUID().slice(0, 8)}${extension}`;
      writeFileSync(join(uploadsRoot, filename), file.buffer);
      const base = `${req.protocol}://${req.get('host')}`;
      res.status(201).json({
        ok: true,
        data: {
          url: `${base}/uploads/chat/${filename}`,
          publicId: `local:${filename}`,
          mimeType: mime,
          name: file.originalname || '',
          size: file.buffer.length,
        },
      });
      return;
    }

    configureCloudinary();
    const resourceType = mime.startsWith('image/')
      ? 'image'
      : mime.startsWith('video/') || mime.startsWith('audio/')
        ? 'video'
        : 'raw';
    const folder = mime.startsWith('audio/') ? 'ffx-axis/chat/audio' : 'ffx-axis/chat';

    const uploaded = await new Promise<{ secure_url: string; public_id: string; bytes: number; width?: number; height?: number; duration?: number }>(
      (resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            resource_type: resourceType,
          },
          (error, result) => {
            if (error || !result) {
              console.warn('[chat upload] cloudinary error', error?.message ?? 'no result');
              reject(new ApiError(502, 'upload_failed', error?.message ? `Upload failed: ${error.message}` : 'Upload failed'));
              return;
            }
            resolve({
              secure_url: result.secure_url,
              public_id: result.public_id,
              bytes: result.bytes,
              width: result.width,
              height: result.height,
              duration: result.duration,
            });
          },
        );
        stream.end(file.buffer);
      },
    );

    res.status(201).json({
      ok: true,
      data: {
        url: uploaded.secure_url,
        publicId: uploaded.public_id,
        mimeType: mime,
        name: file.originalname || '',
        size: uploaded.bytes,
        width: uploaded.width,
        height: uploaded.height,
        durationMs: uploaded.duration ? Math.round(uploaded.duration * 1000) : undefined,
      },
    });
  }),
);
