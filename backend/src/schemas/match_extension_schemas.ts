import { z } from 'zod';

import {
  CustomFieldDefinitionSchema,
  MatchCapacitySchema,
  MatchConfigSchema,
  MatchEligibilitySchema,
  MatchLinkSchema,
  MatchButtonSchema,
  MatchStatusSchema,
  OrganizerSchema,
} from './match_schemas.js';

/* ------------------------------------------------------------------ */
/* Classification, competition types, registration modes, visibility   */
/* ------------------------------------------------------------------ */

export const MatchClassificationSchema = z.enum(['esports', 'competitive', 'creator']);
export type MatchClassification = z.infer<typeof MatchClassificationSchema>;

export const RegistrationTypeSchema = z.enum(['team', 'individual']);
export type RegistrationType = z.infer<typeof RegistrationTypeSchema>;

export const MatchVisibilitySchema = z.enum(['public', 'private', 'hidden', 'invite_only']);
export type MatchVisibility = z.infer<typeof MatchVisibilitySchema>;

export const ApprovalModeSchema = z.enum(['auto', 'manual']);
export type ApprovalMode = z.infer<typeof ApprovalModeSchema>;

/** Registration configuration for a match (independent per match). */
export const MatchRegistrationConfigSchema = z
  .object({
    registrationType: RegistrationTypeSchema.default('team'),
    approvalMode: ApprovalModeSchema.default('auto'),
    /** Individual registration capacity (when registrationType = individual). */
    maxPlayers: z.number().int().min(1).max(10000).nullable().default(null),
    /** Require a team for team registration; auto => all eligible teams. */
    requireTeamEligible: z.boolean().default(true),
  })
  .strict();

/** Competition type (admin-configurable). eSports category stays separate. */
export const CompetitionTypeInputSchema = z
  .object({
    id: z.string().trim().min(2).max(40).optional(),
    label: z.string().trim().min(2).max(60),
    description: z.string().trim().max(240).default(''),
    icon: z.string().trim().max(40).default('trophy-outline'),
    color: z.string().trim().max(20).default('#38B6FF'),
    order: z.number().int().min(0).max(999).default(100),
    active: z.boolean().default(true),
    /** Default registration type for new matches of this type. */
    defaultRegistrationType: RegistrationTypeSchema.default('team'),
    /** Optional default configuration template. */
    template: z.record(z.string().max(64), z.unknown()).default({}),
    /** Optional custom field definitions for this competition type. */
    fields: z.array(CustomFieldDefinitionSchema).max(40).default([]),
  })
  .strict();

export const CompetitionTypePatchSchema = CompetitionTypeInputSchema.partial().strict();

/* ------------------------------------------------------------------ */
/* Match templates, duplication, featured, announcements               */
/* ------------------------------------------------------------------ */

export const MatchTemplateInputSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    description: z.string().trim().max(240).default(''),
    categoryId: z.string().trim().max(64).optional(),
    competitionType: z.string().trim().min(2).max(40).optional(),
    config: MatchConfigSchema.optional(),
    eligibility: MatchEligibilitySchema.optional(),
    capacity: MatchCapacitySchema.optional(),
    registrationConfig: MatchRegistrationConfigSchema.optional(),
    rulesText: z.string().trim().max(4000).optional(),
    organizer: OrganizerSchema.optional(),
    socialLinks: z.array(MatchLinkSchema).max(30).optional(),
    buttons: z.array(MatchButtonSchema).max(20).optional(),
    coverImageUrl: z.string().trim().max(1000).optional(),
    logoUrl: z.string().trim().max(1000).optional(),
  })
  .strict();

export const MatchAnnouncementInputSchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    body: z.string().trim().min(2).max(2000),
    pinned: z.boolean().default(false),
  })
  .strict();

export const AdminMatchFeaturePatchSchema = z
  .object({
    featured: z.boolean(),
    featuredOrder: z.number().int().min(0).max(999).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Match invitations (private / invite-only)                           */
/* ------------------------------------------------------------------ */

export const MatchInviteInputSchema = z
  .object({
    uid: z.string().trim().min(1).max(128).optional(),
    teamId: z.string().trim().min(1).max(128).optional(),
    email: z.string().trim().email().max(254).optional(),
    expiresInHours: z.number().int().min(1).max(24 * 30).default(24 * 7),
  })
  .strict()
  .refine((v) => Boolean(v.uid || v.teamId || v.email), { message: 'Provide a user, team or email to invite' });

export const MatchInviteAcceptSchema = z
  .object({
    token: z.string().trim().min(8).max(200).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Public filters                                                      */
/* ------------------------------------------------------------------ */

export const MatchFilterQuerySchema = z
  .object({
    /** Classification: 'esports' for eSports feed, 'competitive' for competitive feed, omitted = all public */
    classification: MatchClassificationSchema.optional(),
    competitionType: z.string().trim().max(40).optional(),
    status: MatchStatusSchema.optional(),
    categoryId: z.string().trim().max(64).optional(),
    gameMode: z.string().trim().max(40).optional(),
    map: z.string().trim().max(40).optional(),
    teamMode: z.string().trim().max(40).optional(),
    /** date=YYYY-MM-DD exact or from/to */
    date: z.string().trim().max(20).optional(),
    dateFrom: z.string().trim().max(20).optional(),
    dateTo: z.string().trim().max(20).optional(),
    /** Time-of-day range filter (HH:MM). */
    timeFrom: z.string().trim().max(5).optional(),
    timeTo: z.string().trim().max(5).optional(),
    when: z.enum(['upcoming', 'playing', 'past']).optional(),
    registration: z.enum(['open', 'closed']).optional(),
    /** Only matches with available slots */
    availableSlots: z.enum(['true', 'false']).optional(),
    /** Unlimited registration filter */
    unlimited: z.enum(['true', 'false']).optional(),
    visibility: z.enum(['public', 'private', 'any']).optional(),
    registrationType: RegistrationTypeSchema.optional(),
    featured: z.enum(['true', 'false']).optional(),
    q: z.string().trim().max(80).optional(),
    sort: z.enum(['recent', 'soon', 'updated', 'most_joined']).optional(),
    cursor: z.string().trim().max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

export const MyMatchesQuerySchema = z
  .object({
    /** Subsection filter */
    tab: z.enum(['all', 'upcoming', 'live', 'waitlist', 'pending', 'completed', 'cancelled']).optional(),
    classification: MatchClassificationSchema.optional(),
    competitionType: z.string().trim().max(40).optional(),
    categoryId: z.string().trim().max(64).optional(),
    status: z.string().trim().max(20).optional(),
    q: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Admin registration management                                       */
/* ------------------------------------------------------------------ */

export const AdminRegistrationPatchSchema = z
  .object({
    action: z.enum(['approve', 'reject', 'remove', 'disqualify', 'reinstate', 'move_to_waitlist', 'promote']),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const AdminMatchCreateCompetitiveSchema = z.object({}).strict();

export const AdminBulkNotifySchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    body: z.string().trim().min(2).max(500),
    target: z.enum(['all_registered', 'confirmed', 'waitlisted', 'teams']).default('all_registered'),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Saved matches                                                       */
/* ------------------------------------------------------------------ */

export const SavedMatchSchema = z.object({ matchId: z.string().trim().min(1).max(128) }).strict();