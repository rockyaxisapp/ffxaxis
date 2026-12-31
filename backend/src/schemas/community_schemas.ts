import { z } from 'zod';

/**
 * Validation schemas for the Community (Notice & Announcements) module.
 * Every value is validated on the backend; clients never supply privileged
 * fields such as `authorId`, `status`, or permissions.
 */

export const ANNOUNCEMENT_STATUSES = ['draft', 'scheduled', 'published', 'archived'] as const;

export const REACTION_TYPES = ['like', 'love', 'fire', 'interesting', 'support'] as const;

export const DEFAULT_CATEGORIES = [
  'Official News',
  'Game Updates',
  'App Updates',
  'Events',
  'Tournaments',
  'Store Updates',
  'Maintenance',
  'Important Notices',
  'General Announcements',
] as const;

const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === '' || /^https?:\/\//i.test(value), {
    message: 'URL must start with http:// or https://',
  });

/**
 * Button / link URLs may be web links OR in-app deep links (`ffxaxis://…`).
 * Media (images/videos) still require http(s) via `httpUrl`.
 */
const linkUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === '' || /^(https?:\/\/|ffxaxis:\/\/)/i.test(value), {
    message: 'URL must start with http://, https:// or ffxaxis://',
  });

const mediaItem = z
  .object({
    type: z.enum(['image', 'video']),
    url: httpUrl.refine((v) => v.length > 0, { message: 'Media URL is required' }),
    caption: z.string().trim().max(200).default(''),
  })
  .strict();

/** Safe internal navigation destinations allowed on announcement buttons. */
export const ANNOUNCEMENT_BUTTON_DESTINATIONS = [
  'home',
  'sensi_store',
  'community',
  'teams',
  'matches',
  'esports',
  'nearby_players',
  'find_teammates',
  'chats',
  'profile',
  'match_detail',
  'product_detail',
  'announcement',
] as const;

export type AnnouncementButtonDestination = (typeof ANNOUNCEMENT_BUTTON_DESTINATIONS)[number];

const actionButton = z
  .object({
    label: z.string().trim().min(1).max(40),
    url: linkUrl.refine((v) => v.length > 0, { message: 'Button URL is required' }),
    style: z.enum(['primary', 'secondary', 'download', 'product']).default('primary'),
    /** Optional safe internal destination (takes precedence over `url` in the app). */
    destination: z.enum(ANNOUNCEMENT_BUTTON_DESTINATIONS).optional(),
    /** Optional item id for a detail destination (e.g. matchId / productId / announcementId). */
    targetId: z.string().trim().max(128).optional(),
    /** Visible to users (default true). */
    visible: z.boolean().default(true),
    /** Display order (ascending). */
    order: z.number().int().min(0).max(999).default(0),
  })
  .strict();

export const AnnouncementInputSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().min(1).max(20000),
    categoryId: z.string().trim().min(1).max(60),
    coverImage: httpUrl.default(''),
    media: z.array(mediaItem).max(12).default([]),
    externalLinks: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(80),
            url: linkUrl.refine((v) => v.length > 0),
          })
          .strict(),
      )
      .max(8)
      .default([]),
    actionButtons: z.array(actionButton).max(6).default([]),
    downloadButtons: z.array(actionButton).max(6).default([]),
    productLinks: z.array(actionButton).max(6).default([]),
    status: z.enum(ANNOUNCEMENT_STATUSES).default('draft'),
    scheduledAt: z.string().datetime().nullable().optional(),
    isPinned: z.boolean().default(false),
    isFeatured: z.boolean().default(false),
    /** Reliable relationship: id of a feed post that already represents this notice. */
    linkedFeaturePostId: z.string().trim().max(128).default(''),
    commentsEnabled: z.boolean().default(true),
    reactionsEnabled: z.boolean().default(true),
  })
  .strict();

export const AnnouncementPatchSchema = AnnouncementInputSchema.partial()
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const AnnouncementListQuerySchema = z.object({
  category: z.string().trim().max(60).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().max(200).optional(),
  featured: z.enum(['true', 'false']).optional(),
});

export const CommunityCategoryInputSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes'),
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(200).default(''),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9A-Fa-f]{6}$/, 'Use a #RRGGBB colour')
      .default('#1E90FF'),
    icon: z.string().trim().max(40).default('megaphone-outline'),
    order: z.number().int().min(0).max(999).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

export const CommunityCategoryPatchSchema = CommunityCategoryInputSchema.omit({ id: true })
  .partial()
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const CommentInputSchema = z
  .object({
    body: z.string().trim().min(1, 'Comment cannot be empty').max(1000),
    parentId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const CommentPatchSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
  })
  .strict();

export const ReactionInputSchema = z
  .object({
    type: z.enum(REACTION_TYPES).nullable(),
  })
  .strict();

export const ReportInputSchema = z
  .object({
    reason: z.enum(['spam', 'abuse', 'harassment', 'misinformation', 'other']),
    details: z.string().trim().max(500).default(''),
  })
  .strict();

export const CreatorApplicationSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80),
    username: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores'),
    bio: z.string().trim().max(500).default(''),
    avatarUrl: httpUrl.default(''),
    socials: z
      .object({
        tiktok: httpUrl.default(''),
        youtube: httpUrl.default(''),
        instagram: httpUrl.default(''),
        other: httpUrl.default(''),
      })
      .strict()
      .default({ tiktok: '', youtube: '', instagram: '', other: '' }),
    media: z.array(mediaItem).max(10).default([]),
    actionButtons: z.array(actionButton).max(4).default([]),
  })
  .strict();

export const CreatorAdminInputSchema = CreatorApplicationSchema.extend({
  uid: z.string().trim().min(1).max(128).optional(),
  email: z.string().trim().email().max(254).optional(),
  isVerified: z.boolean().default(false),
  canPublish: z.boolean().default(false),
  status: z.enum(['pending', 'approved', 'rejected', 'revoked']).default('pending'),
  featured: z.boolean().default(false),
})
  .partial({
    uid: true,
    email: true,
    isVerified: true,
    canPublish: true,
    status: true,
    featured: true,
    bio: true,
    avatarUrl: true,
    socials: true,
    media: true,
    actionButtons: true,
  })
  .strict();

export const CreatorPatchSchema = CreatorAdminInputSchema.partial()
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const CommentModerationSchema = z
  .object({
    hidden: z.boolean(),
    reason: z.string().trim().max(300).default(''),
  })
  .strict();

export const CommentRestrictionSchema = z
  .object({
    mode: z.enum(['block', 'restrict_temp', 'restrict_permanent', 'clear']),
    hours: z.number().int().min(1).max(24 * 365).optional(),
    reason: z.string().trim().max(300).default(''),
  })
  .strict();

export const CommunitySettingsSchema = z
  .object({
    commentsGloballyEnabled: z.boolean().optional(),
    reactionsGloballyEnabled: z.boolean().optional(),
    notificationsEnabled: z.boolean().optional(),
    allowedReactionTypes: z.array(z.enum(REACTION_TYPES)).min(1).max(5).optional(),
    commentRateLimitPerMinute: z.number().int().min(1).max(60).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

const socialUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value) && z.string().url().safeParse(value).success, {
    message: 'URL must be a valid http(s) URL',
  });

export const JoinUsLinksSchema = z
  .array(
    z
      .object({
        id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/),
        label: z.string().trim().min(1).max(50),
        handle: z.string().trim().max(80).default(''),
        url: socialUrl,
      })
      .strict(),
  )
  .max(20)
  .refine((links) => new Set(links.map((link) => link.id)).size === links.length, {
    message: 'Social link IDs must be unique',
  });

export type JoinUsLinks = z.infer<typeof JoinUsLinksSchema>;

export const NotificationSendSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(1).max(500),
    announcementId: z.string().trim().max(128).nullable().optional(),
    target: z.enum(['all', 'creators', 'admins']).default('all'),
    audience: z.enum(['all', 'creators', 'admins']).optional(),
    scheduledAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const NotificationTemplateInputSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters and underscores'),
    name: z.string().trim().min(2).max(80),
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(1).max(500),
  })
  .strict();

export const NotificationPreferencesSchema = z
  .object({
    newAnnouncements: z.boolean().optional(),
    importantNotices: z.boolean().optional(),
    commentReplies: z.boolean().optional(),
    commentReactions: z.boolean().optional(),
    adminMessages: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export type AnnouncementInput = z.infer<typeof AnnouncementInputSchema>;
export type AnnouncementPatch = z.infer<typeof AnnouncementPatchSchema>;
export type CommunityCategoryInput = z.infer<typeof CommunityCategoryInputSchema>;
export type CreatorAdminInput = z.infer<typeof CreatorAdminInputSchema>;
export type NotificationSendInput = z.infer<typeof NotificationSendSchema>;
export type ReactionType = (typeof REACTION_TYPES)[number];
