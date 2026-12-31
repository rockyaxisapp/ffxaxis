import { z } from 'zod';

export const RefreshSchema = z.object({
  idToken: z.string().min(20),
});

export const LoginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const ForgotPasswordSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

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

export const PROFILE_GENDERS = [
  'Female',
  'Male',
  'Non-binary',
  'Other',
  'Prefer not to say',
] as const;

export const CreateUserProfileSchema = z
  .object({
    realName: z.string().trim().min(2).max(60),
    username: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/),
    ign: z.string().trim().min(2).max(20),
    gameUid: z.string().trim().regex(/^\d{6,15}$/),
    gameRegion: z.enum(GAME_REGIONS),
    gameLevel: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/)
      .refine((v) => Number(v) >= 1 && Number(v) <= 100, { message: 'Game level must be 1–100' })
      .optional(),
    profileImageUrl: z.string().trim().max(2048).default(''),
  })
  .strict();

export const UsernameSchema = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/);

/** Full registration payload: Firebase Auth credentials + player profile. */
export const RegisterWithProfileSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128)
      .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
        message: 'Use at least one letter and one number',
      }),
    realName: z.string().trim().min(2).max(60),
    username: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/),
    ign: z.string().trim().min(2).max(20),
    gameUid: z.string().trim().regex(/^\d{6,15}$/),
    gameRegion: z.enum(GAME_REGIONS),
    profileImageUrl: z.string().trim().max(2048).default(''),
  })
  .strict();

export const DeviceTokenSchema = z.object({
  token: z.string().trim().min(1).max(4096),
});

export const PreciseLocationSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracyMeters: z.number().finite().min(0).max(100_000),
    /** Whether the user opts into appearing in Nearby Players results. Default true when saving a location. */
    discoverable: z.boolean().optional(),
  })
  .strict();

export const COUNTRIES = [
  'India',
  'Bangladesh',
  'Pakistan',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'Thailand',
  'Philippines',
  'Vietnam',
  'Brazil',
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Saudi Arabia',
  'Other',
] as const;

export const LANGUAGES = [
  'English',
  'Hindi',
  'Bengali',
  'Urdu',
  'Indonesian',
  'Malay',
  'Thai',
  'Arabic',
  'Portuguese',
  'Spanish',
  'Other',
] as const;

const socialLink = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), {
    message: 'Social URL must start with http:// or https://',
  });

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const UpdateProfileSchema = z
  .object({
    // Basic identity
    displayName: optionalText(80),
    realName: optionalText(80),
    username: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9_]{3,19}$/, 'Username must be 4–20 characters, start with a letter')
      .optional(),
    email: z.string().trim().email().max(254).optional(),
    // Gaming
    ign: optionalText(20),
    gameUid: z
      .string()
      .trim()
      .regex(/^\d{6,15}$/, 'Game UID must be 6–15 digits')
      .optional(),
    gameRegion: z.enum(GAME_REGIONS).optional(),
    /** Free Fire account level (1–100). */
    gameLevel: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/, 'Game level must be a number')
      .refine((v) => Number(v) >= 1 && Number(v) <= 100, { message: 'Game level must be 1–100' })
      .optional(),
    // Demographics
    gender: z.enum(PROFILE_GENDERS).optional(),
    country: z.enum(COUNTRIES).optional(),
    language: z.enum(LANGUAGES).optional(),
    // Profile
    bio: optionalText(500),
    profileImageUrl: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => v === '' || /^https?:\/\//i.test(v), {
        message: 'Profile image must be an http(s) URL',
      })
      .optional(),
    address: optionalText(200),
    // Contact info
    contactPhone: z
      .string()
      .trim()
      .max(20)
      .regex(/^[0-9+()\- ]*$/, 'Enter a valid phone number')
      .optional(),
    contactEmail: z
      .string()
      .trim()
      .max(254)
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), {
        message: 'Enter a valid email',
      })
      .optional(),
    // Socials
    socials: z
      .object({
        youtube: socialLink.optional(),
        youtubeHandle: z.string().trim().max(60).optional(),
        tiktok: socialLink.optional(),
        tiktokHandle: z.string().trim().max(60).optional(),
        facebook: socialLink.optional(),
        facebookHandle: z.string().trim().max(60).optional(),
        instagram: socialLink.optional(),
        instagramHandle: z.string().trim().max(60).optional(),
        twitter: socialLink.optional(),
        discord: z.string().trim().max(60).optional(),
      })
      .strict()
      .optional(),
    /** Device name auto-filled from the app (read-only in the UI). */
    deviceName: z.string().trim().max(120).optional(),
    /** Free Fire custom HUD code shown on the profile (optional). */
    customHud: z.string().trim().max(120).optional(),
  })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: 'At least one field must be provided',
  });

export type RegisterWithProfileInput = z.infer<typeof RegisterWithProfileSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;
export type RefreshInput = z.infer<typeof RefreshSchema>;
export type CreateUserProfileInput = z.infer<typeof CreateUserProfileSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
export type PreciseLocationInput = z.infer<typeof PreciseLocationSchema>;
