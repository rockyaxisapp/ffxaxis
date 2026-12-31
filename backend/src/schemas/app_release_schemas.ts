import { z } from 'zod';

/** Internal navigation destinations allowed on a release note (no arbitrary navigation). */
export const RELEASE_NOTE_LINKS = [
  'nearby_players',
  'matches',
  'esports',
  'community',
  'teams',
  'chats',
  'home',
] as const;
export type ReleaseNoteLink = (typeof RELEASE_NOTE_LINKS)[number];

export const ReleaseNoteSchema = z
  .object({
    /** e.g. "New Features", "Bug Fixes" */
    section: z.string().trim().min(1).max(60),
    items: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
    /** Optional safe internal destination shown as an action on the note. */
    link: z.enum(RELEASE_NOTE_LINKS).optional(),
    /** Optional item id for the destination (e.g. matchId when link === 'matches'). */
    linkTargetId: z.string().trim().max(128).optional(),
  })
  .strict();

export const CreateAppReleaseSchema = z
  .object({
    versionName: z.string().trim().min(1).max(40),
    versionCode: z.number().int().min(1).max(2_147_483_647),
    minSupportedVersionCode: z.number().int().min(0).max(2_147_483_647).default(0),
    mandatory: z.boolean().default(false),
    description: z.string().trim().max(500).default(''),
    releaseNotes: z.array(ReleaseNoteSchema).max(20).default([]),
    /** Direct download URLs (filled from the uploaded APK or entered manually). */
    downloadUrl: z.string().trim().max(2000).optional(),
    fallbackDownloadUrl: z.string().trim().max(2000).optional(),
    bannerUrl: z.string().trim().max(2000).optional(),
    /** SHA-256 checksum of the APK (hex). Auto-filled from the upload when available. */
    sha256: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
    /** Publish immediately (false → saved as draft). */
    published: z.boolean().default(false),
  })
  .strict();

export const UpdateAppReleaseSchema = CreateAppReleaseSchema.partial().strict();

export const AppUpdateQuerySchema = z
  .object({
    versionCode: z.coerce.number().int().min(0).max(2_147_483_647),
    versionName: z.string().trim().max(40).optional(),
  })
  .strict();