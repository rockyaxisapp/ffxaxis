import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Shared primitives                                                   */
/* ------------------------------------------------------------------ */

export const MatchStatusSchema = z.enum(['draft', 'active', 'playing', 'expired', 'success', 'cancelled', 'archived']);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const MatchCategoryKindSchema = z.enum(['normal', 'mtn', 'htn', 'true_adam', 'nepal_best', 'custom']);
export type MatchCategoryKind = z.infer<typeof MatchCategoryKindSchema>;

const IsoDateString = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a valid date/time');

const UrlString = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === '' || /^(https?:\/\/|mailto:|tel:)/i.test(v), 'Must be a valid http(s) URL');

export const CustomFieldTypeSchema = z.enum([
  'short_text',
  'long_text',
  'number',
  'yes_no',
  'dropdown',
  'multi_select',
  'date',
  'time',
  'datetime',
  'url',
  'image',
  'video',
]);
export type CustomFieldType = z.infer<typeof CustomFieldTypeSchema>;

/* ------------------------------------------------------------------ */
/* Shared Conditional Logic (used by Creator + Admin match forms)      */
/* ------------------------------------------------------------------ */

export const CONDITION_OPERATORS = [
  'equals', 'not_equals', 'contains', 'not_contains', 'is_empty', 'is_not_empty',
  'includes_any', 'includes_all',
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

/** One leaf condition: field <operator> value. `value` may be a string, number, bool or string[]. */
export const ConditionSchema = z
  .object({
    field: z.string().trim().min(1).max(64),
    operator: z.enum(CONDITION_OPERATORS),
    value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  })
  .strict();

/** Recursive AND/OR expression tree (supports nested groups). */
export type ConditionExpr =
  | { op: 'AND' | 'OR'; conditions: (ConditionExpr | { field: string; operator: ConditionOperator; value?: string | number | boolean | string[] })[] };

export const ConditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z
    .object({
      op: z.enum(['AND', 'OR']),
      conditions: z
        .array(z.union([ConditionExprSchema, ConditionSchema]))
        .min(1)
        .max(50),
    })
    .strict(),
) as z.ZodType<ConditionExpr>;

export const RULE_ACTIONS = ['show', 'hide', 'require', 'optional', 'enable', 'disable'] as const;
export type RuleActionType = (typeof RULE_ACTIONS)[number];

export const RuleActionSchema = z
  .object({
    type: z.enum(RULE_ACTIONS),
    /** Target field keys this action applies to. */
    targets: z.array(z.string().trim().min(1).max(64)).min(1).max(60),
  })
  .strict();

/** A conditional rule: WHEN <expr> THEN <actions>. */
export const ConditionalRuleSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().max(80).default(''),
    enabled: z.boolean().default(true),
    /** The condition tree (nested AND/OR). */
    when: ConditionExprSchema,
    actions: z.array(RuleActionSchema).min(1).max(30),
  })
  .strict();
export type ConditionalRule = z.infer<typeof ConditionalRuleSchema>;

/** Dependent-field option filter: selecting value(s) in `sourceField` filters `targetField` options to `allowed`. */
export const FieldDependencySchema = z
  .object({
    sourceField: z.string().trim().min(1).max(64),
    /** Conditions on the source value that enable this mapping. */
    whenValue: z.union([z.string(), z.array(z.string())]),
    targetField: z.string().trim().min(1).max(64),
    /** Allowed option values for the target when the condition matches. */
    allowed: z.array(z.string()).max(60),
  })
  .strict();
export type FieldDependency = z.infer<typeof FieldDependencySchema>;

/* ------------------------------------------------------------------ */
/* Custom field definitions (stored separately from match values)      */
/* ------------------------------------------------------------------ */

export const CustomFieldDefinitionSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    sectionId: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).default(''),
    type: CustomFieldTypeSchema,
    options: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
    defaultValue: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).nullable().default(null),
    required: z.boolean().default(false),
    visible: z.boolean().default(true),
    audience: z.array(z.enum(['admin', 'creator'])).min(1).default(['admin']),
    order: z.number().int().min(0).max(9999).default(0),
  })
  .strict();

export const CustomSectionSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    title: z.string().trim().min(1).max(80),
    description: z.string().trim().max(240).default(''),
    order: z.number().int().min(0).max(9999).default(0),
    isActive: z.boolean().default(true),
    builtIn: z.boolean().default(false),
  })
  .strict();
export type CustomSection = z.infer<typeof CustomSectionSchema>;

/* ------------------------------------------------------------------ */
/* Social links & custom buttons                                       */
/* ------------------------------------------------------------------ */

export const MatchLinkSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    platform: z.string().trim().min(1).max(40).default('custom'),
    title: z.string().trim().min(1).max(60),
    url: UrlString,
    icon: z.string().trim().max(60).default(''),
    visible: z.boolean().default(true),
    order: z.number().int().min(0).max(999).default(0),
  })
  .strict();

export const MatchButtonSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    title: z.string().trim().min(1).max(60),
    url: UrlString,
    icon: z.string().trim().max(60).default(''),
    visible: z.boolean().default(true),
    order: z.number().int().min(0).max(999).default(0),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Organizer                                                           */
/* ------------------------------------------------------------------ */

export const OrganizerSchema = z
  .object({
    kind: z.enum(['default', 'custom']).default('default'),
    name: z.string().trim().max(80).default(''),
    description: z.string().trim().max(400).default(''),
    profileImageUrl: z.string().trim().max(1000).default(''),
    website: UrlString,
    socialLinks: z.array(MatchLinkSchema).max(20).default([]),
    buttons: z.array(MatchButtonSchema).max(10).default([]),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Match configuration (the configurable match settings builder)       */
/* ------------------------------------------------------------------ */

export const MatchConfigChoiceSchema = z.union([
  z.object({ kind: z.literal('preset'), value: z.string().trim().max(80) }),
  z.object({ kind: z.literal('custom'), value: z.string().trim().max(200) }),
]);
export type ConfigChoice = z.infer<typeof MatchConfigChoiceSchema>;

export const MatchConfigSchema = z
  .object({
    gameMode: z
      .object({
        value: z.enum(['battle_royale', 'clash_squad', 'lone_wolf', 'craftland', 'custom']).default('battle_royale'),
        custom: z.string().trim().max(80).default(''),
      })
      .strict()
      .default({ value: 'battle_royale', custom: '' }),
    maps: z
      .array(
        z.object({
          value: z.enum(['bermuda', 'nexterra', 'purgatory', 'kalahari', 'solara', 'custom']),
          custom: z.string().trim().max(80).default(''),
        }),
      )
      .max(20)
      .default([]),
    team: z
      .object({
        mode: z.enum(['solo', 'duo', 'squad', 'custom']).default('squad'),
        customMode: z.string().trim().max(60).default(''),
        players: z.number().int().min(1).max(60).default(4),
        minLevel: z.number().int().min(0).max(100).nullable().default(null),
        spectators: z.number().int().min(0).max(200).nullable().default(null),
        presetMode: z.enum(['classic', 'custom']).default('classic'),
      })
      .strict()
      .default({ mode: 'squad', customMode: '', players: 4, minLevel: null, spectators: null, presetMode: 'classic' }),
    gameplay: z
      .object({
        movementSpeed: MatchConfigChoiceSchema.nullable().default(null),
        hp: MatchConfigChoiceSchema.nullable().default(null),
        jumpHeight: MatchConfigChoiceSchema.nullable().default(null),
        ep: MatchConfigChoiceSchema.nullable().default(null),
        revival: MatchConfigChoiceSchema.nullable().default(null),
        supplyGadget: MatchConfigChoiceSchema.nullable().default(null),
        ammoLimit: MatchConfigChoiceSchema.nullable().default(null),
      })
      .strict()
      .default({ movementSpeed: null, hp: null, jumpHeight: null, ep: null, revival: null, supplyGadget: null, ammoLimit: null }),
    rules: z
      .object({
        warChest: MatchConfigChoiceSchema.nullable().default(null),
        loadout: MatchConfigChoiceSchema.nullable().default(null),
        friendlyFire: MatchConfigChoiceSchema.nullable().default(null),
        headshot: MatchConfigChoiceSchema.nullable().default(null),
        gunAttributes: MatchConfigChoiceSchema.nullable().default(null),
        genericEnemyOutfit: MatchConfigChoiceSchema.nullable().default(null),
        inGameMission: MatchConfigChoiceSchema.nullable().default(null),
        preciseAim: MatchConfigChoiceSchema.nullable().default(null),
        inMatchQuests: MatchConfigChoiceSchema.nullable().default(null),
      })
      .strict()
      .default({
        warChest: null,
        loadout: null,
        friendlyFire: null,
        headshot: null,
        gunAttributes: null,
        genericEnemyOutfit: null,
        inGameMission: null,
        preciseAim: null,
        inMatchQuests: null,
      }),
    characterSkills: MatchConfigChoiceSchema.nullable().default(null),
    voice: MatchConfigChoiceSchema.nullable().default(null),
    environment: MatchConfigChoiceSchema.nullable().default(null),
    event: z
      .object({
        eventGameplay: MatchConfigChoiceSchema.nullable().default(null),
        airdrop: MatchConfigChoiceSchema.nullable().default(null),
        quitOutPenalty: MatchConfigChoiceSchema.nullable().default(null),
        zoneShrinkSpeed: MatchConfigChoiceSchema.nullable().default(null),
        vehicles: MatchConfigChoiceSchema.nullable().default(null),
        outOfZoneDamage: MatchConfigChoiceSchema.nullable().default(null),
        highTierLootZone: MatchConfigChoiceSchema.nullable().default(null),
        movingSafeZone: MatchConfigChoiceSchema.nullable().default(null),
        deathSpectate: MatchConfigChoiceSchema.nullable().default(null),
        switchPositions: MatchConfigChoiceSchema.nullable().default(null),
        blockEmulators: MatchConfigChoiceSchema.nullable().default(null),
      })
      .strict()
      .default({
        eventGameplay: null,
        airdrop: null,
        quitOutPenalty: null,
        zoneShrinkSpeed: null,
        vehicles: null,
        outOfZoneDamage: null,
        highTierLootZone: null,
        movingSafeZone: null,
        deathSpectate: null,
        switchPositions: null,
        blockEmulators: null,
      }),
  })
  .strict();
export type MatchConfig = z.infer<typeof MatchConfigSchema>;

/* ------------------------------------------------------------------ */
/* Eligibility                                                         */
/* ------------------------------------------------------------------ */

export const MatchEligibilitySchema = z
  .object({
    /** Category IDs (esportsTeamCategories ids) allowed to register. Empty = all. */
    categoryIds: z.array(z.string().trim().min(1).max(64)).max(30).default([]),
    /** If true, any active team may join regardless of category. */
    allTeams: z.boolean().default(false),
    /** Explicit allowlist / blocklist of internal team ids (esportsTeams doc ids). */
    allowlistTeamIds: z.array(z.string().trim().min(1).max(128)).max(200).default([]),
    blocklistTeamIds: z.array(z.string().trim().min(1).max(128)).max(200).default([]),
    /** Teams explicitly overridden by admin to be eligible (even if they fail a rule). */
    overrideTeamIds: z.array(z.string().trim().min(1).max(128)).max(200).default([]),
    /** Tier 1-5 uses the team category's ranking; those two are numeric guards. */
    minTeamRanking: z.number().int().min(1).max(1000).nullable().default(null),
    maxTeamRanking: z.number().int().min(1).max(1000).nullable().default(null),
    /** Hourly-level style team level field is not present; use custom requirements text. */
    minTeamMembers: z.number().int().min(1).max(20).nullable().default(null),
    maxTeamMembers: z.number().int().min(1).max(20).nullable().default(null),
    requireFreeFireProfile: z.boolean().default(true),
    customRequirements: z.string().trim().max(500).default(''),
  })
  .strict();
export type MatchEligibility = z.infer<typeof MatchEligibilitySchema>;

export const MatchCapacitySchema = z
  .object({
    unlimitedRegistrations: z.boolean().default(true),
    maxRegisteredTeams: z.number().int().min(1).max(10000).nullable().default(null),
    roomCapacity: z.number().int().min(1).max(1000).nullable().default(null),
    waitlist: z.boolean().default(false),
    registrationOpensAt: IsoDateString.nullable().default(null),
    registrationClosesAt: IsoDateString.nullable().default(null),
    allowCancel: z.boolean().default(true),
  })
  .strict();
export type MatchCapacity = z.infer<typeof MatchCapacitySchema>;

export const MatchScheduleSchema = z
  .object({
    matchDate: IsoDateString.nullable().default(null),
    startTime: z.string().trim().max(20).default(''),
    endTime: z.string().trim().max(20).default(''),
    timezone: z.string().trim().max(60).default('Asia/Kathmandu'),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Match input (admin create/edit)                                     */
/* ------------------------------------------------------------------ */

export const CreateMatchSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(4000).default(''),
    coverImageUrl: z.string().trim().max(1000).default(''),
    galleryUrls: z.array(z.string().trim().max(1000)).max(12).default([]),
    videoUrl: z.string().trim().max(1000).default(''),
    categoryId: z.string().trim().min(1).max(64).default('normal'),
    categoryName: z.string().trim().max(60).default(''),
    organizer: OrganizerSchema.default({ kind: 'default', name: '', description: '', profileImageUrl: '', website: '', socialLinks: [], buttons: [] }),
    buttons: z.array(MatchButtonSchema).max(20).default([]),
    socialLinks: z.array(MatchLinkSchema).max(30).default([]),
    schedule: MatchScheduleSchema.default({ matchDate: null, startTime: '', endTime: '', timezone: 'Asia/Kathmandu' }),
    config: MatchConfigSchema.default({
      gameMode: { value: 'battle_royale', custom: '' },
      maps: [],
      team: { mode: 'squad', customMode: '', players: 4, minLevel: null, spectators: null, presetMode: 'classic' },
      gameplay: { movementSpeed: null, hp: null, jumpHeight: null, ep: null, revival: null, supplyGadget: null, ammoLimit: null },
      rules: { warChest: null, loadout: null, friendlyFire: null, headshot: null, gunAttributes: null, genericEnemyOutfit: null, inGameMission: null, preciseAim: null, inMatchQuests: null },
      characterSkills: null,
      voice: null,
      environment: null,
      event: { eventGameplay: null, airdrop: null, quitOutPenalty: null, zoneShrinkSpeed: null, vehicles: null, outOfZoneDamage: null, highTierLootZone: null, movingSafeZone: null, deathSpectate: null, switchPositions: null, blockEmulators: null },
    }),
    customValues: z.record(z.string().max(64), z.unknown()).default({}),
    eligibility: MatchEligibilitySchema.default({
      categoryIds: [],
      allTeams: true,
      allowlistTeamIds: [],
      blocklistTeamIds: [],
      minTeamRanking: null,
      maxTeamRanking: null,
      minTeamMembers: null,
      maxTeamMembers: null,
      requireFreeFireProfile: true,
      customRequirements: '',
    }),
    capacity: MatchCapacitySchema.default({
      unlimitedRegistrations: true,
      maxRegisteredTeams: null,
      roomCapacity: null,
      waitlist: false,
      registrationOpensAt: null,
      registrationClosesAt: null,
      allowCancel: true,
    }),
    rulesText: z.string().trim().max(4000).default(''),
    status: MatchStatusSchema.default('draft'),
    /** Competition type for future sections (fun / tournament / private / giveaways / esports). */
    competitionType: z.string().trim().min(2).max(40).default('esports'),
    /** Classification: eSports feed ('esports'), competitive feed ('competitive') or creator-created ('creator'). */
    classification: z.enum(['esports', 'competitive', 'creator']).optional(),
    visibility: z.enum(['public', 'private', 'hidden', 'invite_only']).default('public'),
    logoUrl: z.string().trim().max(1000).default(''),
    /** Registration mode: team (existing Team System) or individual (user profile). */
    registrationType: z.enum(['team', 'individual']).default('team'),
    approvalMode: z.enum(['auto', 'manual']).default('auto'),
    /** Individual-registration player cap. */
    maxPlayers: z.number().int().min(1).max(10000).nullable().default(null),
    /** Pinned at top of the Competitive Matches feed by admin. */
    featured: z.boolean().default(false),
    featuredOrder: z.number().int().min(0).max(999).default(0),
    /** Announcements shown on the match details page. */
    announcements: z
      .array(z.object({ id: z.string().trim().min(1).max(64), title: z.string().trim().min(2).max(80), body: z.string().trim().min(2).max(2000), pinned: z.boolean().default(false), createdAt: z.string().trim().max(40).optional() }).strict())
      .max(30)
      .default([]),
    registrationEnabled: z.boolean().default(true),
  })
  .strict();
export type CreateMatchInput = z.infer<typeof CreateMatchSchema>;

export const UpdateMatchSchema = CreateMatchSchema.partial().strict();
export type UpdateMatchInput = z.infer<typeof UpdateMatchSchema>;

export const MatchListQuerySchema = z
  .object({
    status: MatchStatusSchema.optional(),
    categoryId: z.string().trim().max(64).optional(),
    competitionType: z.string().trim().max(40).optional(),
    q: z.string().trim().max(80).optional(),
    cursor: z.string().trim().max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Credentials                                                         */
/* ------------------------------------------------------------------ */

export const CredentialsSchema = z
  .object({
    roomId: z.string().trim().max(120).default(''),
    roomPassword: z.string().trim().max(120).default(''),
    releaseMode: z.enum(['immediate', 'scheduled', 'manual']).default('manual'),
    releaseAt: IsoDateString.nullable().default(null),
    visible: z.boolean().default(false),
    note: z.string().trim().max(240).default(''),
  })
  .strict();
export type CredentialsInput = z.infer<typeof CredentialsSchema>;

/* ------------------------------------------------------------------ */
/* Results / winners                                                   */
/* ------------------------------------------------------------------ */

export const ResultStatusSchema = z.enum(['draft', 'pending_verification', 'verified', 'published', 'disputed', 'unpublished']);
export type ResultStatus = z.infer<typeof ResultStatusSchema>;

export const WinnerInputSchema = z
  .object({
    teamId: z.string().trim().max(128).default(''),
    /** Solo match winner: the winning individual's uid + display name. */
    winnerUid: z.string().trim().max(128).optional(),
    winnerName: z.string().trim().max(80).optional(),
    title: z.string().trim().max(60).default('Champion'),
    customTeamName: z.string().trim().max(60).default(''),
    customLeaderName: z.string().trim().max(60).default(''),
    customTeamImage: z.string().trim().max(1000).default(''),
    description: z.string().trim().max(2000).default(''),
  })
  .strict();

export const MatchResultInputSchema = z
  .object({
    winner: WinnerInputSchema.nullable().default(null),
    runnerUpTeamId: z.string().trim().max(128).default(''),
    thirdPlaceTeamId: z.string().trim().max(128).default(''),
    notes: z.string().trim().max(2000).default(''),
    media: z
      .array(
        z.object({
          url: z.string().trim().max(1000),
          kind: z.enum(['image', 'video']).default('image'),
          caption: z.string().trim().max(140).default(''),
        }),
      )
      .max(20)
      .default([]),
    disputeWindowHours: z.number().int().min(0).max(720).nullable().default(48),
  })
  .strict();
export type MatchResultInput = z.infer<typeof MatchResultInputSchema>;

export const ResultStatusPatchSchema = z
  .object({
    action: z.enum(['verify', 'publish', 'unpublish', 'correct', 'dispute']).default('verify'),
    reason: z.string().trim().max(240).default(''),
  })
  .strict();

export const DisputeInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(3).max(3000),
    evidence: z.array(z.object({ url: z.string().trim().max(1000), kind: z.enum(['image', 'audio', 'video']).default('image') })).max(10).default([]),
  })
  .strict();

export const DisputeDecisionSchema = z
  .object({
    decision: z.enum(['accepted', 'rejected']),
    reason: z.string().trim().max(500).default(''),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

export const ReportTypeSchema = z.enum(['player', 'team', 'match', 'other']);
export type ReportType = z.infer<typeof ReportTypeSchema>;

export const ReportStatusSchema = z.enum(['pending', 'reviewing', 'resolved', 'rejected']);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

export const CreateReportSchema = z
  .object({
    type: ReportTypeSchema,
    matchId: z.string().trim().max(128).default(''),
    targetPlayerUid: z.string().trim().max(128).default(''),
    targetTeamId: z.string().trim().max(128).default(''),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(3).max(3000),
    evidence: z
      .array(z.object({ url: z.string().trim().max(1000), kind: z.enum(['image', 'audio', 'video']).default('image'), name: z.string().trim().max(120).default('') }))
      .max(8)
      .default([]),
  })
  .strict();
export type CreateReportInput = z.infer<typeof CreateReportSchema>;

export const ReportAdminPatchSchema = z
  .object({
    status: ReportStatusSchema.optional(),
    adminNote: z.string().trim().max(2000).optional(),
    resolution: z.string().trim().max(1000).optional(),
    action: z.enum(['none', 'warn', 'suspend_team', 'ban_team', 'suspend_player']).default('none'),
    reason: z.string().trim().max(300).default(''),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Categories & settings (admin)                                       */
/* ------------------------------------------------------------------ */

export const MatchCategoryInputSchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    slug: z.string().trim().min(2).max(40).optional(),
    kind: MatchCategoryKindSchema.default('custom'),
    description: z.string().trim().max(240).default(''),
    color: z.string().trim().max(20).default(''),
    icon: z.string().trim().max(40).default(''),
    order: z.number().int().min(0).max(999).default(0),
    isActive: z.boolean().default(true),
    defaultEligibility: MatchEligibilitySchema.optional(),
    defaultCapacity: MatchCapacitySchema.optional(),
  })
  .strict();

export const MatchCategoryPatchSchema = MatchCategoryInputSchema.partial().strict();

export const MatchSettingsSchema = z
  .object({
    competitionTypes: z.array(z.object({ id: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(60) }).strict()).max(20).optional(),
    defaultCompetitionType: z.string().trim().min(1).max(40).optional(),
    defaultRegistrationMode: z.enum(['squad', 'custom']).optional(),
    defaultSquadSize: z.number().int().min(1).max(20).optional(),
    defaultDisputeHours: z.number().int().min(0).max(720).optional(),
    credentialSecretHint: z.string().trim().max(120).optional(),
    matchAutoExpireHours: z.number().int().min(1).max(720).optional(),
    ongoingMaxHours: z.number().int().min(1).max(720).optional(),
    registrationAutoCloseAtStart: z.boolean().optional(),
    reminderLeadMinutes: z.number().int().min(0).max(1440).optional(),
  })
  .partial()
  .strict();

/* ------------------------------------------------------------------ */
/* Custom field definitions (admin)                                    */
/* ------------------------------------------------------------------ */

export const SaveFieldDefinitionsSchema = z
  .object({
    sections: z.array(CustomSectionSchema).max(40),
    fields: z.array(CustomFieldDefinitionSchema).max(120),
    version: z.number().int().min(1).optional(),
    /** Shared conditional logic rules (admin matches). */
    conditionalRules: z.array(ConditionalRuleSchema).max(120).optional(),
    dependencies: z.array(FieldDependencySchema).max(60).optional(),
    preserveHiddenValues: z.boolean().default(false),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Admin query schemas                                                 */
/* ------------------------------------------------------------------ */

export const AdminMatchListQuerySchema = z
  .object({
    status: MatchStatusSchema.optional(),
    classification: z.enum(['esports', 'competitive', 'creator']).optional(),
    categoryId: z.string().trim().max(64).optional(),
    q: z.string().trim().max(80).optional(),
    competitionType: z.string().trim().max(40).optional(),
    cursor: z.string().trim().max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const AdminReportListQuerySchema = z
  .object({
    status: ReportStatusSchema.optional(),
    type: ReportTypeSchema.optional(),
    matchId: z.string().trim().max(128).optional(),
    targetTeamId: z.string().trim().max(128).optional(),
    targetPlayerUid: z.string().trim().max(128).optional(),
    q: z.string().trim().max(80).optional(),
    cursor: z.string().trim().max(1024).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const ReportEvidenceUploadSchema = z
  .object({
    url: z.string().trim().max(1000),
    kind: z.enum(['image', 'audio', 'video']).default('image'),
    name: z.string().trim().max(120).default(''),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Creators Matches (any registered user can host)                      */
/* ------------------------------------------------------------------ */

/** Creator-controlled fields admin can enable/disable/label in the creation form. */
export const CREATOR_FORM_FIELDS = [
  'title',
  'description',
  'coverImageUrl',
  'competitionType',
  'matchType',
  'gameMode',
  'map',
  'endTime',
  'timezone',
  'teamMode',
  'registrationType',
  'maxPlayers',
  'maxTeams',
  'matchDate',
  'startTime',
  'registrationClosesAt',
  'rulesText',
  'announcement',
] as const;
export type CreatorFormField = (typeof CREATOR_FORM_FIELDS)[number];

/** Supported dynamic creator-form field types. */
export const CREATOR_FIELD_TYPES = [
  'text', 'number', 'textarea', 'select', 'single_choice', 'multi_choice',
  'date', 'time', 'datetime', 'url', 'image_upload', 'video_upload', 'image_url', 'video_url', 'toggle',
] as const;
export type CreatorFieldType = (typeof CREATOR_FIELD_TYPES)[number];

/** One option of a selection-type field. */
export const CreatorFieldOptionSchema = z
  .object({
    value: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(80),
    order: z.number().int().min(0).max(999).default(0),
  })
  .strict();

/**
 * A dynamic creator-form field defined by an admin (fully DB-driven, no code
 * changes needed to add/rename/enable/reorder a field).
 */
export const CreatorFieldDefSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    /** Stable key used to store the creator's value (e.g. entryType). */
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(80),
    group: z.string().trim().max(80).optional(),
    description: z.string().trim().max(240).default(''),
    placeholder: z.string().trim().max(120).default(''),
    type: z.enum(CREATOR_FIELD_TYPES),
    required: z.boolean().default(false),
    enabled: z.boolean().default(true),
    order: z.number().int().min(0).max(999).default(0),
    options: z.array(CreatorFieldOptionSchema).max(60).default([]),
    defaultValue: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
    /** Optional numeric bounds for `number` (e.g. max participants). */
    min: z.number().optional(),
    max: z.number().optional(),
    minLength: z.number().int().min(0).max(4000).optional(),
    maxLength: z.number().int().min(1).max(4000).optional(),
    preventPast: z.boolean().default(false),
    /** Maps this custom field to a built-in match property (e.g. 'maxPlayers'). */
    mapTo: z.string().trim().max(40).optional(),
  })
  .strict();
export type CreatorFieldDef = z.infer<typeof CreatorFieldDefSchema>;

/** Simple list item used for game-config lists (matchTypes / maps / gameModes). */
export const CreatorOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(60),
    enabled: z.boolean().default(true),
    order: z.number().int().min(0).max(999).default(0),
    registrationType: z.enum(['individual', 'team']).optional(),
    players: z.number().int().min(1).max(20).optional(),
  })
  .strict();

/** Admin configuration for the Creators Matches creation form (dynamic). */
export const CreatorFieldConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    required: z.boolean().default(false),
    label: z.string().trim().max(60).optional(),
    description: z.string().trim().max(240).optional(),
    placeholder: z.string().trim().max(120).optional(),
    defaultValue: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  })
  .strict();

export const CreatorMatchConfigSchema = z
  .object({
    /** Whether creators can create matches at all (global toggle). */
    enabled: z.boolean().default(true),
    /** Competition types creators may pick (e.g. fun, giveaway, custom). */
    allowedTypes: z.array(z.string().trim().min(2).max(40)).max(20).default(['fun', 'giveaway']),
    /** Per-built-in-field config: enabled / required / custom label. */
    fields: z.record(z.string(), CreatorFieldConfigSchema).default({}),
    /** Admin-controlled Admin Match settings creators may configure. */
    matchSettings: z.array(z.string().trim().min(1).max(64)).max(80).optional(),
    /** Dynamic admin-defined custom fields (the form builder). */
    formFields: z.array(CreatorFieldDefSchema).max(80).optional(),
    /** Shared match-definition field IDs available to this creator form. */
    sharedFieldKeys: z.array(z.string().trim().min(1).max(64)).max(120).optional(),
    /** Game config lists (admin-editable, not hardcoded). */
    matchTypes: z.array(CreatorOptionSchema).max(30).optional(),
    maps: z.array(CreatorOptionSchema).max(40).optional(),
    gameModes: z.array(CreatorOptionSchema).max(30).optional(),
    teamModes: z.array(CreatorOptionSchema).max(20).optional(),
    maxPlayerOptions: z.array(z.number().int().min(1).max(10000)).min(1).max(30).optional(),
    allowedBannerMediaTypes: z.array(z.enum(['image', 'video'])).min(1).max(2).optional(),
    maxMediaSizeMb: z.number().int().min(1).max(25).optional(),
    /** Whether creator matches need admin approval before going live. */
    requireApproval: z.boolean().default(false),
    /** Lifetime creator-owned match limit; zero means unlimited. */
    maxMatchesPerCreator: z.number().int().min(0).max(10000).default(0),
    /** Conditional logic rules (WHEN ... THEN show/hide/require/...). */
    conditionalRules: z.array(ConditionalRuleSchema).max(120).optional(),
    /** Dependent option filters (one field controls another's options). */
    dependencies: z.array(FieldDependencySchema).max(60).optional(),
    /** When a field is hidden by rules, keep its value as draft (true) or clear it (false). */
    preserveHiddenValues: z.boolean().default(false),
  })
  .partial()
  .strict()
  .superRefine((config, ctx) => {
    const fields = config.formFields ?? [];
    const ids = new Set<string>();
    const keys = new Set<string>([...CREATOR_FORM_FIELDS, ...(config.sharedFieldKeys ?? [])]);
    keys.add('videoUrl');
    const categories = config.allowedTypes ?? [];
    if (config.allowedTypes !== undefined && config.enabled !== false && config.fields?.competitionType?.enabled !== false && categories.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['allowedTypes'], message: 'At least one match category is required while creator matches are enabled.' });
    }
    if (new Set(categories).size !== categories.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['allowedTypes'], message: 'Match categories must be unique.' });
    }
    if (config.matchSettings && new Set(config.matchSettings).size !== config.matchSettings.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['matchSettings'], message: 'Match settings must be unique.' });
    }
    if (config.maxPlayerOptions && new Set(config.maxPlayerOptions).size !== config.maxPlayerOptions.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxPlayerOptions'], message: 'Max player options must be unique.' });
    }
    if (config.teamModes !== undefined && config.enabled !== false && config.fields?.teamMode?.enabled !== false && config.teamModes.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['teamModes'], message: 'At least one participation mode is required while the field is visible.' });
    }
    for (const [index, field] of fields.entries()) {
      if (ids.has(field.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'id'], message: 'Field IDs must be unique.' });
      }
      ids.add(field.id);
      if (keys.has(field.key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'key'], message: 'Field keys must be unique and cannot shadow built-in fields.' });
      }
      keys.add(field.key);
      const optionValues = new Set<string>();
      for (const [optionIndex, option] of field.options.entries()) {
        if (optionValues.has(option.value)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'options', optionIndex, 'value'], message: 'Option values must be unique within a field.' });
        }
        optionValues.add(option.value);
      }
      if (field.enabled && ['select', 'single_choice', 'multi_choice'].includes(field.type) && optionValues.size === 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'options'], message: 'Selection fields need at least one option.' });
      }
      if (field.type === 'number' && typeof field.defaultValue === 'number' &&
          ((field.min !== undefined && field.defaultValue < field.min) || (field.max !== undefined && field.defaultValue > field.max))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'defaultValue'], message: 'Number default must be within its configured range.' });
      }
      if ((field.type === 'select' || field.type === 'single_choice') && typeof field.defaultValue === 'string' &&
          field.defaultValue !== '' && !optionValues.has(field.defaultValue)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'defaultValue'], message: 'Default must be one of the configured options.' });
      }
      if (field.type === 'multi_choice' && Array.isArray(field.defaultValue) &&
          field.defaultValue.some((value) => !optionValues.has(value))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'defaultValue'], message: 'Every default selection must be one of the configured options.' });
      }
      if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'max'], message: 'Maximum must be greater than or equal to minimum.' });
      }
      if (field.minLength !== undefined && field.maxLength !== undefined && field.minLength > field.maxLength) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['formFields', index, 'maxLength'], message: 'Maximum length must be greater than or equal to minimum length.' });
      }
    }
    for (const key of ['matchTypes', 'maps', 'gameModes', 'teamModes'] as const) {
      const seen = new Set<string>();
      for (const [index, option] of (config[key] ?? []).entries()) {
        if (seen.has(option.id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key, index, 'id'], message: 'Option IDs must be unique.' });
        }
        seen.add(option.id);
      }
    }
    const collectConditionFields = (expr: ConditionExpr): void => {
      for (const condition of expr.conditions) {
        if ('field' in condition) {
          if (!keys.has(condition.field)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['conditionalRules'], message: `Rule condition references unknown field "${condition.field}".` });
          }
        } else {
          collectConditionFields(condition);
        }
      }
    };
    for (const rule of config.conditionalRules ?? []) {
      collectConditionFields(rule.when);
      for (const action of rule.actions) {
        for (const target of action.targets) {
          if (!keys.has(target)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['conditionalRules'], message: `Rule action targets unknown field "${target}".` });
          }
        }
      }
    }
    for (const dependency of config.dependencies ?? []) {
      if (!keys.has(dependency.sourceField) || !keys.has(dependency.targetField) || dependency.sourceField === dependency.targetField) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dependencies'], message: 'Field dependencies must reference two different configured fields.' });
      }
    }
  });

/**
 * What a creator may send when creating/updating their own match.
 * NOTE: classification, categoryId, eligibility (team-rank) etc. are NOT accepted
 * here — the backend forces classification='creator' and ignores admin-only
 * sections so creators can never create eSports / official matches.
 */
export const CreatorMatchInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(4000).optional(),
    coverImageUrl: z.string().trim().max(1000).optional(),
    /** Banner media type: image or video. */
    bannerMediaType: z.enum(['image', 'video']).optional(),
    /** Banner video URL (when bannerMediaType === 'video'). */
    videoUrl: z.string().trim().max(1000).optional(),
    competitionType: z.string().trim().min(2).max(40).optional(),
    /** Game-specific type (BR, CS, Lone Wolf, Craftland, custom). */
    matchType: z.string().trim().max(40).optional(),
    gameMode: z.string().trim().max(40).optional(),
    customGameMode: z.string().trim().max(80).optional(),
    map: z.string().trim().max(40).optional(),
    maps: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    customMapName: z.string().trim().max(80).optional(),
    teamMode: z.string().trim().max(40).optional(),
    /** Solo = individual registration; Duo/Squad = team registration. */
    registrationType: z.enum(['individual', 'team']).optional(),
    /** Individual cap (solo). */
    maxPlayers: z.number().int().min(1).max(10000).nullable().optional(),
    /** Team cap. */
    maxTeams: z.number().int().min(1).max(10000).nullable().optional(),
    matchDate: z.string().trim().max(40).optional(),
    startTime: z.string().trim().max(20).optional(),
    endTime: z.string().trim().max(20).optional(),
    timezone: z.string().trim().max(60).optional(),
    registrationClosesAt: z.string().trim().max(40).optional(),
    gameSettings: z.object({
      team: z.object({
        players: z.number().int().min(1).max(60).optional(),
        minLevel: z.number().int().min(0).max(100).nullable().optional(),
        spectators: z.number().int().min(0).max(200).nullable().optional(),
        presetMode: z.enum(['classic', 'custom']).optional(),
      }).strict().optional(),
      gameplay: z.object({
        movementSpeed: MatchConfigChoiceSchema.nullable().optional(),
        hp: MatchConfigChoiceSchema.nullable().optional(),
        jumpHeight: MatchConfigChoiceSchema.nullable().optional(),
        ep: MatchConfigChoiceSchema.nullable().optional(),
        revival: MatchConfigChoiceSchema.nullable().optional(),
        supplyGadget: MatchConfigChoiceSchema.nullable().optional(),
        ammoLimit: MatchConfigChoiceSchema.nullable().optional(),
      }).strict().optional(),
      rules: z.object({
        warChest: MatchConfigChoiceSchema.nullable().optional(),
        loadout: MatchConfigChoiceSchema.nullable().optional(),
        friendlyFire: MatchConfigChoiceSchema.nullable().optional(),
        headshot: MatchConfigChoiceSchema.nullable().optional(),
        gunAttributes: MatchConfigChoiceSchema.nullable().optional(),
        genericEnemyOutfit: MatchConfigChoiceSchema.nullable().optional(),
        inGameMission: MatchConfigChoiceSchema.nullable().optional(),
        preciseAim: MatchConfigChoiceSchema.nullable().optional(),
        inMatchQuests: MatchConfigChoiceSchema.nullable().optional(),
      }).strict().optional(),
      characterSkills: MatchConfigChoiceSchema.nullable().optional(),
      voice: MatchConfigChoiceSchema.nullable().optional(),
      environment: MatchConfigChoiceSchema.nullable().optional(),
      event: z.object({
        eventGameplay: MatchConfigChoiceSchema.nullable().optional(),
        airdrop: MatchConfigChoiceSchema.nullable().optional(),
        quitOutPenalty: MatchConfigChoiceSchema.nullable().optional(),
        zoneShrinkSpeed: MatchConfigChoiceSchema.nullable().optional(),
        vehicles: MatchConfigChoiceSchema.nullable().optional(),
        outOfZoneDamage: MatchConfigChoiceSchema.nullable().optional(),
        highTierLootZone: MatchConfigChoiceSchema.nullable().optional(),
        movingSafeZone: MatchConfigChoiceSchema.nullable().optional(),
        deathSpectate: MatchConfigChoiceSchema.nullable().optional(),
        switchPositions: MatchConfigChoiceSchema.nullable().optional(),
        blockEmulators: MatchConfigChoiceSchema.nullable().optional(),
      }).strict().optional(),
    }).strict().optional(),
    rulesText: z.string().trim().max(4000).optional(),
    announcement: z.string().trim().max(500).optional(),
    /** Values for the admin-defined dynamic fields, keyed by field `key`. */
    customValues: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const validateMediaUrl = (value: string | undefined, field: string) => {
      if (!value) return;
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('invalid protocol');
      } catch {
        if (!/^\/uploads\/[a-z0-9/_-]+\.[a-z0-9]{2,8}$/i.test(value)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Enter a valid HTTP(S) media URL.' });
        }
      }
    };
    validateMediaUrl(input.coverImageUrl, 'coverImageUrl');
    validateMediaUrl(input.videoUrl, 'videoUrl');
    if (input.maps && new Set(input.maps).size !== input.maps.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maps'], message: 'Map selections must be unique.' });
    }
    const selectedMaps = input.maps?.length ? input.maps : input.map ? [input.map] : [];
    if (selectedMaps.includes('custom') && !input.customMapName?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['customMapName'], message: 'Enter the custom map name.' });
    }
    if (input.customMapName && !selectedMaps.includes('custom')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['customMapName'], message: 'Custom map name is only allowed when Custom Map is selected.' });
    }
    if (input.bannerMediaType === 'video' && input.coverImageUrl) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['coverImageUrl'], message: 'An image URL cannot be used with a video banner.' });
    }
    if (input.bannerMediaType === 'image' && input.videoUrl) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['videoUrl'], message: 'A video URL cannot be used with an image banner.' });
    }
    for (const field of ['startTime', 'endTime'] as const) {
      if (input[field] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input[field]!)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `${field === 'startTime' ? 'Start' : 'End'} time must be in HH:MM format.` });
      }
    }
  });

export const CreatorMatchPatchSchema = CreatorMatchInputSchema;

/** Register for a match with an optional SELECTED team roster (Duo=2, Squad=4). */
export const RegisterMatchWithRosterSchema = z
  .object({
    inviteToken: z.string().trim().max(300).optional(),
    teamId: z.string().trim().max(128).optional(),
    /** Player uids selected by the team leader (must belong to the team). */
    playerUids: z.array(z.string().trim().min(1).max(128)).max(8).optional(),
  })
  .strict();
