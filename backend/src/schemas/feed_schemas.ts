import { z } from 'zod';

const feedUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value) && z.string().url().safeParse(value).success, {
    message: 'Media URL must be a valid http(s) URL',
  });

/** Post categories — kept in sync with `FEED_CATEGORY_IDS` in the mobile app. */
export const FEED_CATEGORY_IDS = [
  'general',
  'gaming',
  'lifestyle',
  'tips_tricks',
  'showcase',
  'question',
] as const;

/** Legacy category ids that may still exist on older posts — normalised on read. */
export const LEGACY_FEED_CATEGORY_ALIASES: Record<string, string> = {
  gameplay: 'gaming',
  tips: 'tips_tricks',
  sensitivity: 'gaming',
  setup: 'gaming',
  hud: 'gaming',
  teammates: 'gaming',
  events: 'lifestyle',
};

/** Content types for a post (derived from attachments, never chosen by the user). */
export const FEED_POST_TYPES = ['text', 'image', 'video', 'mixed'] as const;

export const FeedCategorySchema = z.enum(FEED_CATEGORY_IDS);

export const FeedAttachmentSchema = z
  .object({
    type: z.enum(['image', 'video']),
    url: feedUrl,
    name: z.string().trim().min(1).max(160),
    size: z.number().int().min(0).max(25 * 1024 * 1024),
  })
  .strict();

export const FeedPostInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(3000),
    category: FeedCategorySchema.default('general'),
    isPrivate: z.boolean().default(false),
    attachments: z.array(FeedAttachmentSchema).max(4).default([]),
  })
  .strict();

/** Partial update for own posts — every field optional, validated when present. */
export const FeedPostUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(3000).optional(),
    category: FeedCategorySchema.optional(),
    isPrivate: z.boolean().optional(),
    attachments: z.array(FeedAttachmentSchema).max(4).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  });

export const FeedCommentInputSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
    /** When set, the comment is a reply to this top-level comment. */
    parentId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const pageFields = {
  cursor: z.string().trim().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export const FeedPostsQuerySchema = z
  .object({
    ...pageFields,
    /** Tab: public feed ("all") or my posts incl. private ones ("mine"). */
    scope: z.enum(['all', 'mine']).default('all'),
    category: FeedCategorySchema.optional(),
    /** Free-text search over title, description and category. */
    q: z.string().trim().max(80).optional(),
    /** 1 = skip the per-request category facet queries (cheaper reads). */
    facets: z.enum(['0', '1']).optional(),
  })
  .strict();

export const FeedCommentsQuerySchema = z.object(pageFields).strict();
export const FeedPostIdSchema = z.string().trim().min(1).max(128);

export type FeedAttachment = z.infer<typeof FeedAttachmentSchema>;
export type FeedCategory = z.infer<typeof FeedCategorySchema>;
export type FeedPostType = (typeof FEED_POST_TYPES)[number];
export type FeedPostInput = z.infer<typeof FeedPostInputSchema>;
export type FeedPostUpdate = z.infer<typeof FeedPostUpdateSchema>;
export type FeedPostsQuery = z.infer<typeof FeedPostsQuerySchema>;
