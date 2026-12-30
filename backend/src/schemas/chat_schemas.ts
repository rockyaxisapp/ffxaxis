import { z } from 'zod';

/**
 * Validation schemas for the Chats module.
 * Nothing here authorises access: routes always resolve membership/roles from
 * the authenticated session and Firestore, never from the request body.
 */

export const MESSAGE_TYPES = [
  'text',
  'image',
  'video',
  'file',
  'audio',
  'system',
] as const;

export const REACTION_TYPES = ['like', 'love', 'laugh', 'wow', 'sad'] as const;

/** Message edit is allowed for this many minutes after sending. */
export const EDIT_LIMIT_MINUTES = 60;
/** Delete-for-everyone is allowed for this many minutes after sending. */
export const DELETE_FOR_EVERYONE_MINUTES = 30;

const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === '' || /^https?:\/\//i.test(value), {
    message: 'URL must start with http:// or https://',
  })
  .optional();

export const AttachmentSchema = z
  .object({
    url: httpUrl,
    mimeType: z.string().trim().max(120).default(''),
    name: z.string().trim().max(200).default(''),
    size: z.number().int().min(0).max(200 * 1024 * 1024).default(0),
    width: z.number().int().min(0).max(20000).optional(),
    height: z.number().int().min(0).max(20000).optional(),
    durationMs: z.number().int().min(0).max(3 * 60 * 60 * 1000).optional(),
    /** Optional waveform data (normalised 0..1 samples) for voice messages. */
    waveform: z.array(z.number().min(0).max(1)).max(128).optional(),
  })
  .strict();

export const SendMessageSchema = z
  .object({
    type: z.enum(MESSAGE_TYPES).default('text'),
    text: z.string().trim().max(4000).default(''),
    attachment: AttachmentSchema.optional(),
    replyToMessageId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const EditMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(4000),
  })
  .strict();

export const ReactionSchema = z
  .object({
    type: z.enum(REACTION_TYPES).nullable(),
  })
  .strict();

export const ForwardSchema = z
  .object({
    conversationIds: z.array(z.string().trim().min(1).max(128)).min(1).max(10),
  })
  .strict();

export const CreatePrivateConversationSchema = z
  .object({
    userId: z.string().trim().min(1).max(128),
  })
  .strict();

export const CreateGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).default(''),
    pictureUrl: z.string().trim().max(2048).default(''),
    memberIds: z.array(z.string().trim().min(1).max(128)).max(200).default([]),
    visibility: z.enum(['public', 'private']).default('private'),
    isOfficial: z.boolean().default(false),
  })
  .strict();

export const UpdateGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    pictureUrl: z.string().trim().max(2048).optional(),
    visibility: z.enum(['public', 'private']).optional(),
    whoCanAddMembers: z.enum(['everyone', 'admins']).optional(),
    whoCanEditInfo: z.enum(['everyone', 'admins']).optional(),
    whoCanSendMessages: z.enum(['everyone', 'admins', 'selected']).optional(),
    senderRoles: z.array(z.enum(['admins', 'moderators', 'members'])).max(3).optional(),
    whoCanManageMembership: z.enum(['owner', 'admins']).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const GroupMemberSchema = z
  .object({
    userIds: z.array(z.string().trim().min(1).max(128)).min(1).max(200),
    role: z.enum(['admin', 'moderator', 'member']).default('member'),
  })
  .strict();

export const TransferOwnershipSchema = z
  .object({
    newOwnerId: z.string().trim().min(1).max(128),
  })
  .strict();

export const ReportSchema = z
  .object({
    targetType: z.enum(['user', 'message', 'group']),
    targetId: z.string().trim().min(1).max(128),
    reason: z.enum(['spam', 'abuse', 'harassment', 'impersonation', 'scam', 'other']),
    details: z.string().trim().max(500).default(''),
  })
  .strict();

export const PrivacySettingsSchema = z
  .object({
    showOnlineStatus: z.boolean().optional(),
    showLastSeen: z.boolean().optional(),
    showReadReceipts: z.boolean().optional(),
    allowMessagesFrom: z.enum(['everyone', 'contacts', 'none']).optional(),
    allowCallsFrom: z.enum(['everyone', 'contacts', 'none']).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const PresenceSchema = z
  .object({
    status: z.enum(['online', 'offline', 'away']),
    lastSeenAt: z.string().datetime().optional(),
  })
  .strict();

export const StartCallSchema = z
  .object({
    kind: z.enum(['voice', 'video']),
    conversationId: z.string().trim().min(1).max(128),
    isGroup: z.boolean().default(false),
  })
  .strict();

export const CallActionSchema = z
  .object({
    action: z.enum(['accept', 'reject', 'end']),
    reason: z.string().trim().max(120).optional(),
  })
  .strict();

export const DeviceTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(4096),
    platform: z.enum(['android', 'ios', 'web']).default('android'),
  })
  .strict();

export const ChatNotificationPreferencesSchema = z
  .object({
    newMessages: z.boolean().optional(),
    groupMessages: z.boolean().optional(),
    incomingCalls: z.boolean().optional(),
    missedCalls: z.boolean().optional(),
    groupInvitations: z.boolean().optional(),
    messageReplies: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const MuteConversationSchema = z
  .object({
    muted: z.boolean(),
    mutedUntil: z.string().datetime().nullable().optional(),
  })
  .strict();

export const PinConversationSchema = z
  .object({
    pinned: z.boolean(),
  })
  .strict();

/* ------------- admin schemas ------------- */

export const AdminGroupCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).default(''),
    pictureUrl: z.string().trim().max(2048).default(''),
    visibility: z.enum(['public', 'private']).default('public'),
    whoCanAddMembers: z.enum(['everyone', 'admins']).default('admins'),
    whoCanEditInfo: z.enum(['everyone', 'admins']).default('admins'),
    whoCanSendMessages: z.enum(['everyone', 'admins', 'selected']).default('everyone'),
    isOfficial: z.boolean().default(true),
    isGloballyPinned: z.boolean().default(false),
    pinPriority: z.number().int().min(0).max(999).default(0),
    pinExpiresAt: z.string().datetime().nullable().optional(),
    isFeatured: z.boolean().default(false),
    autoJoinNewUsers: z.boolean().default(false),
    joinPolicy: z.enum(['invite_only', 'open', 'auto']).default('invite_only'),
    adminIds: z.array(z.string().trim().min(1).max(128)).max(50).default([]),
    memberIds: z.array(z.string().trim().min(1).max(128)).max(5000).default([]),
  })
  .strict();

export const AdminGroupPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    pictureUrl: z.string().trim().max(2048).optional(),
    visibility: z.enum(['public', 'private']).optional(),
    archived: z.boolean().optional(),
    isOfficial: z.boolean().optional(),
    isGloballyPinned: z.boolean().optional(),
    pinPriority: z.number().int().min(0).max(999).optional(),
    pinExpiresAt: z.string().datetime().nullable().optional(),
    isFeatured: z.boolean().optional(),
    autoJoinNewUsers: z.boolean().optional(),
    joinPolicy: z.enum(['invite_only', 'open', 'auto']).optional(),
    whoCanAddMembers: z.enum(['everyone', 'admins']).optional(),
    whoCanEditInfo: z.enum(['everyone', 'admins']).optional(),
    whoCanSendMessages: z.enum(['everyone', 'admins', 'selected']).optional(),
    senderRoles: z.array(z.enum(['admins', 'moderators', 'members'])).max(3).optional(),
    whoCanManageMembership: z.enum(['owner', 'admins']).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const AdminMembershipSchema = z
  .object({
    userIds: z.array(z.string().trim().min(1).max(128)).min(1).max(5000),
    role: z.enum(['owner', 'admin', 'moderator', 'member']).default('member'),
  })
  .strict();

export const AdminBroadcastSchema = z
  .object({
    groupIds: z.array(z.string().trim().min(1).max(128)).max(200).default([]),
    allOfficialGroups: z.boolean().default(false),
    text: z.string().trim().min(1).max(4000),
    attachmentUrl: httpUrl,
    attachmentType: z.enum(['image', 'video', 'file']).optional(),
    pinned: z.boolean().default(false),
    scheduledAt: z.string().datetime().nullable().optional(),
  })
  .strict()
  .refine((value) => value.allOfficialGroups || value.groupIds.length > 0, {
    message: 'Choose at least one group or all official groups',
  });

export const AdminChatSettingsSchema = z
  .object({
    messagingEnabled: z.boolean().optional(),
    maxUploadMb: z.number().int().min(1).max(200).optional(),
    maxMessageLength: z.number().int().min(50).max(10000).optional(),
    maxGroupMembers: z.number().int().min(2).max(10000).optional(),
    maxGroupsPerUser: z.number().int().min(1).max(500).optional(),
    allowedFileTypes: z.array(z.string().trim().min(1).max(30)).max(40).optional(),
    messagesPerMinute: z.number().int().min(1).max(120).optional(),
    callsEnabled: z.boolean().optional(),
    groupCallsEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const AdminRestrictUserSchema = z
  .object({
    mode: z.enum(['suspend', 'restrict_temp', 'restrict_permanent', 'clear']),
    hours: z.number().int().min(1).max(24 * 365).optional(),
    reason: z.string().trim().max(300).default(''),
  })
  .strict();

export const AdminModerationSchema = z
  .object({
    status: z.enum(['open', 'resolved', 'dismissed']),
    note: z.string().trim().max(500).default(''),
  })
  .strict();

export type SendMessageInput = z.infer<typeof SendMessageSchema>;
export type AttachmentInput = z.infer<typeof AttachmentSchema>;
export type ChatReactionType = (typeof REACTION_TYPES)[number];
