import { z } from 'zod';

/** Team name: 3–30 chars, trimmed, no control characters. */
export const TeamNameSchema = z
  .string()
  .trim()
  .min(3, 'Team name must be at least 3 characters')
  .max(30, 'Team name must be at most 30 characters')
  .regex(/^[\p{L}\p{N} _.\-'!]+$/u, 'Team name contains unsupported characters');

export const TeamBioSchema = z
  .string()
  .trim()
  .max(160, 'Bio must be at most 160 characters')
  .default('');

export const CreateTeamSchema = z
  .object({
    name: TeamNameSchema,
    bio: TeamBioSchema,
    playerUids: z
      .array(z.string().trim().min(1).max(128))
      .length(3, 'Select exactly three additional players'),
  })
  .strict();

export const UpdateTeamSchema = z
  .object({
    name: TeamNameSchema.optional(),
    bio: TeamBioSchema.optional(),
  })
  .strict();

export const TeamListQuerySchema = z
  .object({
    categoryId: z.string().trim().min(1).max(64).optional(),
    cursor: z.string().trim().max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

export const TeamSearchQuerySchema = z
  .object({
    q: z.string().trim().max(64).default(''),
    playerUid: z.string().trim().min(1).max(128).optional(),
    cursor: z.string().trim().max(1024).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Invitations                                                         */
/* ------------------------------------------------------------------ */

export const CreateInvitationSchema = z
  .object({
    uid: z.string().trim().min(1).max(128),
  })
  .strict();

export const InvitationIdSchema = z.string().trim().min(1).max(128);

export const INVITATION_TTL_HOURS = 72;

/* ------------------------------------------------------------------ */
/* Admin: categories                                                   */
/* ------------------------------------------------------------------ */

export const CategoryNameSchema = z
  .string()
  .trim()
  .min(2, 'Category name must be at least 2 characters')
  .max(32, 'Category name must be at most 32 characters');

export const CategoryDescriptionSchema = z.string().trim().max(240).default('');

export const CreateCategorySchema = z
  .object({
    name: CategoryNameSchema,
    description: CategoryDescriptionSchema,
    teamLimit: z.number().int().min(0).max(100000).nullable().default(null),
    rankingEnabled: z.boolean().default(false),
    rankingLimit: z.number().int().min(1).max(1000).nullable().default(null),
    order: z.number().int().min(0).max(10000).optional(),
    isActive: z.boolean().default(true),
  })
  .strict();

export const UpdateCategorySchema = z
  .object({
    name: CategoryNameSchema.optional(),
    description: CategoryDescriptionSchema.optional(),
    teamLimit: z.number().int().min(0).max(100000).nullable().optional(),
    rankingEnabled: z.boolean().optional(),
    rankingLimit: z.number().int().min(1).max(1000).nullable().optional(),
    order: z.number().int().min(0).max(10000).optional(),
    isActive: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Admin: teams                                                        */
/* ------------------------------------------------------------------ */

export const AdminTeamListQuerySchema = z
  .object({
    q: z.string().trim().max(64).optional(),
    categoryId: z.string().trim().max(64).optional(),
    status: z.enum(['active', 'suspended', 'banned', 'deleted']).optional(),
    cursor: z.string().trim().max(2048).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const AdminTeamPatchSchema = z
  .object({
    name: TeamNameSchema.optional(),
    bio: TeamBioSchema.optional(),
    status: z.enum(['active', 'suspended', 'banned']).optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strict();

export const AdminPromoteSchema = z
  .object({
    targetCategoryId: z.string().trim().min(1).max(64),
    ranking: z.number().int().min(1).max(1000).nullable().optional(),
    /** How to handle a ranking already held by another team (default: error). */
    conflict: z.enum(['error', 'swap', 'displace']).default('error'),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminSwapRankingSchema = z
  .object({
    otherTeamId: z.string().trim().min(1).max(128),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminAddMemberSchema = z
  .object({
    uid: z.string().trim().min(1).max(128),
  })
  .strict();

export const AdminRemoveMemberSchema = z
  .object({
    uid: z.string().trim().min(1).max(128),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminChangeLeaderSchema = z
  .object({
    uid: z.string().trim().min(1).max(128),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminReasonSchema = z
  .object({
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminAuditQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();
/* ------------------------------------------------------------------ */
/* Admin: team system settings                                         */
/* ------------------------------------------------------------------ */

export const TeamSettingsPatchSchema = z
  .object({
    /** Global cap on the total number of active teams (null = unlimited). */
    globalTeamLimit: z.number().int().min(0).max(100000).nullable().optional(),
    /** Max members per team (standard = 4; admin can lower/raise within sane bounds). */
    maxMembersPerTeam: z.number().int().min(2).max(10).optional(),
    /** Allow creating new teams. */
    teamCreationEnabled: z.boolean().optional(),
    /** Allow joining teams (accepting invitations). */
    teamJoiningEnabled: z.boolean().optional(),
  })
  .strict();

export const LeaveTeamSchema = z
  .object({
    /** For leaders: transfer leadership to this active member before leaving. */
    transferToUid: z.string().trim().min(1).max(128).optional(),
    /** For leaders who want to leave: delete the team when they are the last member. */
    reason: z.string().trim().max(240).default(''),
  })
  .strict();
/* ------------------------------------------------------------------ */
/* Team punishment schemas (admin)                                     */
/* ------------------------------------------------------------------ */

export const PunishmentTypeSchema = z.enum(['no_register', 'no_leave_or_modify', 'no_delete', 'team_readonly']);

export const CreateTeamPunishmentSchema = z
  .object({
    type: PunishmentTypeSchema,
    reason: z.string().trim().min(2, 'Give a short reason').max(240),
    startsAt: z.string().datetime({ offset: true }).optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    durationHours: z.coerce.number().positive().max(24 * 365).optional(),
  })
  .strict();

export const ExtendTeamPunishmentSchema = z
  .object({
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();