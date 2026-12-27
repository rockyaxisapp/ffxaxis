import { z } from 'zod';

const feedUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value) && z.string().url().safeParse(value).success, {
    message: 'Media URL must be a valid http(s) URL',
  });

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
    attachments: z.array(FeedAttachmentSchema).max(4).default([]),
  })
  .strict();

export const FeedCommentInputSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
  })
  .strict();

const pageFields = {
  cursor: z.string().trim().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export const FeedPostsQuerySchema = z.object(pageFields).strict();
export const FeedCommentsQuerySchema = z.object(pageFields).strict();
export const FeedPostIdSchema = z.string().trim().min(1).max(128);

export type FeedAttachment = z.infer<typeof FeedAttachmentSchema>;
export type FeedPostInput = z.infer<typeof FeedPostInputSchema>;
