import { z } from 'zod';

export const SUPPORT_CATEGORIES = [
  'account_access',
  'technical_issue',
  'payment',
  'player_report',
  'feature_request',
  'match_problem',
  'team_problem',
  'player_problem',
  'registration_problem',
  'match_result_dispute',
  'room_issue',
  'chat_problem',
  'account_profile',
  'store_payment',
  'app_bug',
  'other',
] as const;

export const SUPPORT_STATUSES = ['pending', 'in_progress', 'resolved', 'closed'] as const;

const supportUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value) && z.string().url().safeParse(value).success, {
    message: 'Attachment URL must be a valid http(s) URL',
  });

export const SupportAttachmentSchema = z
  .object({
    type: z.enum(['image', 'audio', 'video']),
    url: supportUrl,
    name: z.string().trim().min(1).max(160),
    size: z.number().int().min(0).max(25 * 1024 * 1024),
  })
  .strict();

export const SupportTicketInputSchema = z
  .object({
    category: z.enum(SUPPORT_CATEGORIES),
    title: z.string().trim().min(4).max(120),
    description: z.string().trim().min(10).max(5000),
    attachments: z.array(SupportAttachmentSchema).max(4).default([]),
  })
  .strict();

export const SupportReplyInputSchema = z
  .object({
    body: z.string().trim().min(1).max(4000),
  })
  .strict();

export const SupportStatusInputSchema = z
  .object({
    status: z.enum(SUPPORT_STATUSES),
  })
  .strict();

const pageFields = {
  cursor: z.string().trim().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

export const SupportTicketsQuerySchema = z.object(pageFields).strict();

export const AdminSupportTicketsQuerySchema = z
  .object({
    ...pageFields,
    status: z.enum(SUPPORT_STATUSES).optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
  })
  .strict();

export const SupportRepliesQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
}).strict();

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export type SupportAttachment = z.infer<typeof SupportAttachmentSchema>;
export type SupportTicketInput = z.infer<typeof SupportTicketInputSchema>;
