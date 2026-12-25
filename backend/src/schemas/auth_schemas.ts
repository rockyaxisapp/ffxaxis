import { z } from 'zod';

export const RegisterSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  displayName: z.string().trim().min(1).max(80),
});

export const RefreshSchema = z.object({
  idToken: z.string().min(20),
});

const GAME_REGIONS = [
  'India',
  'Bangladesh',
  'Pakistan',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'Thailand',
  'Brazil',
  'Middle East',
  'Europe',
  'North America',
  'South America',
] as const;

export const CreateUserProfileSchema = z
  .object({
    realName: z.string().trim().min(2).max(60),
    username: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/),
    ign: z.string().trim().min(2).max(20),
    gameUid: z.string().trim().regex(/^\d{6,15}$/),
    gameRegion: z.enum(GAME_REGIONS),
    profileImageUrl: z.string().trim().max(2048).default(''),
  })
  .strict();

export const UsernameSchema = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/);

export const DeviceTokenSchema = z.object({
  token: z.string().trim().min(1).max(4096),
});

export const UpdateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    ign: z.string().trim().min(2).max(20).optional(),
    gameUid: z.string().trim().regex(/^\d{6,15}$/).optional(),
    bio: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined));

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type RefreshInput = z.infer<typeof RefreshSchema>;
export type CreateUserProfileInput = z.infer<typeof CreateUserProfileSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
