import { z } from 'zod';

const publicImageUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Image URL must use HTTP or HTTPS');

export const CustomHudInputSchema = z
  .object({
    youtuberName: z.string().trim().min(2).max(80),
    profileImageUrl: publicImageUrl,
    server: z.string().trim().min(2).max(60),
    hudCode: z.string().trim().min(1).max(500),
    description: z.string().trim().max(500).default(''),
    note: z.string().trim().max(500).default(''),
    isPublished: z.boolean().optional(),
  })
  .strict();

export const CustomHudPatchSchema = CustomHudInputSchema.partial()
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one field must be provided',
  });

export type CustomHudInput = z.infer<typeof CustomHudInputSchema>;
export type CustomHudPatch = z.infer<typeof CustomHudPatchSchema>;
