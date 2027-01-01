import { z } from 'zod';

export const TEAMMATE_SLOTS = ['duo', 'squad'] as const;
export const TEAMMATE_PLAYER_TYPES = ['custom', 'full_map', 'cs_rank', 'all'] as const;
export const TEAMMATE_PLAY_STYLES = ['casual', 'dynamic_duo', 'friendship', 'team'] as const;

export const TEAMMATE_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;

export const CreateTeammateRequestSchema = z.object({
  slot: z.enum(TEAMMATE_SLOTS),
  playerType: z.enum(TEAMMATE_PLAYER_TYPES),
  playStyle: z.enum(TEAMMATE_PLAY_STYLES),
  aboutMe: z.string().trim().max(500).default(''),
  requirements: z.string().trim().max(500).default(''),
  /** The author's own gender (optional; the profile gender is used when omitted). */
  gender: z.enum(TEAMMATE_GENDERS).optional(),
  /** Preferred gender of teammates the author wants to find (optional). */
  preferredGender: z.enum([...TEAMMATE_GENDERS, 'any']).optional(),
  /** When true, the post is hidden from the public feed (visible only in "My posts"). */
  isPrivate: z.boolean().optional(),
}).strict();

export const TeammateFeedQuerySchema = z.object({
  search: z.string().trim().min(2).max(100).optional(),
  cursor: z.string().trim().max(1024).optional(),
  /** Optional gender preference for the teammates the user wants to find. */
  gender: z.enum(TEAMMATE_GENDERS).optional(),
}).strict();

export const TeammateMineQuerySchema = z.object({
  cursor: z.string().trim().max(1024).optional(),
}).strict();

export const TeammateRequestIdSchema = z.string().trim().min(1).max(128);
