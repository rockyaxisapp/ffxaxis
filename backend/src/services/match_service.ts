import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import type { z } from 'zod';

import { ApiError } from '../lib/errors.js';
import { TTL, cached, invalidateKey, invalidateMatchCategories, invalidateMatches } from '../lib/cache.js';
import {
  MATCH,
  assertAdmin,
  assertAdminOrOwner,
  bool,
  decideAtStart,
  db,
  decodeCursor,
  encodeCursor,
  listMatchAudit,
  mapAudit,
  num,
  str,
  toIso,
  writeMatchAudit,
  type AuditLogView,
  type MatchActor,
  type MatchStatus,
} from './match_common.js';
import { validateCustomValues, MATCH_OPTION_CATALOGS } from './match_config_engine.js';
import {
  BUILT_IN_SECTIONS,
} from './match_config_engine.js';
import type {
  CreateMatchSchema,
  UpdateMatchSchema,
  MatchCategoryInputSchema,
  MatchCategoryPatchSchema,
  MatchSettingsSchema,
  SaveFieldDefinitionsSchema,
  ConditionalRule,
  FieldDependency,
} from '../schemas/match_schemas.js';
import type { MatchConfig, MatchEligibility, MatchCapacity } from '../schemas/match_schemas.js';
type CreateMatchInput = z.infer<typeof CreateMatchSchema>;
type UpdateMatchInput = z.infer<typeof UpdateMatchSchema>;
type MatchCategoryInput = z.infer<typeof MatchCategoryInputSchema>;
type MatchCategoryPatch = z.infer<typeof MatchCategoryPatchSchema>;
type MatchSettings = z.infer<typeof MatchSettingsSchema>;
type SaveFieldDefinitions = z.infer<typeof SaveFieldDefinitionsSchema>;

/* ------------------------------------------------------------------ */
/* Default match categories (editable via admin)                      */
/* ------------------------------------------------------------------ */

const DEFAULT_MATCH_CATEGORIES: {
  slug: string;
  name: string;
  kind: 'normal' | 'mtn' | 'htn' | 'true_adam' | 'nepal_best' | 'custom';
  description: string;
  order: number;
  color: string;
  icon: string;
}[] = [
  { slug: 'normal', name: 'Normal', kind: 'normal', description: 'Open eSports matches for every squad', order: 0, color: '#2FE08C', icon: 'people' },
  { slug: 'mtn', name: 'MTN', kind: 'mtn', description: 'MTN tier eSports matches', order: 1, color: '#38B6FF', icon: 'trending-up' },
  { slug: 'htn', name: 'HTN', kind: 'htn', description: 'HTN tier eSports matches', order: 2, color: '#FFB648', icon: 'flame' },
  { slug: 'true-adam', name: 'True Adam', kind: 'true_adam', description: 'True Adam elite-tier matches', order: 3, color: '#A855F7', icon: 'shield' },
  { slug: 'nepal-best', name: 'Nepal Best', kind: 'nepal_best', description: 'Nepal Best championship matches', order: 4, color: '#FF4D6A', icon: 'trophy' },
  { slug: 'custom', name: 'Custom', kind: 'custom', description: 'Organizer-defined matches', order: 5, color: '#00D1FF', icon: 'star' },
  ];

let defaultsEnsured = false;

export async function ensureDefaultMatchData(): Promise<void> {
  if (defaultsEnsured) return;
  const d = db();
  const [cats, defs] = await Promise.all([
    d.collection(MATCH.categories).get(),
    d.collection(MATCH.fieldDefs).doc('current').get(),
  ]);
  // Top up any missing default categories (idempotent — never overwrites admin edits).
  const existingIds = new Set(cats.docs.map((d) => d.id));
  const missing = DEFAULT_MATCH_CATEGORIES.filter((c) => !existingIds.has(c.slug));
  if (missing.length > 0) {
    const batch = d.batch();
    const now = FieldValue.serverTimestamp();
    for (const c of missing) {
      batch.set(d.collection(MATCH.categories).doc(c.slug), {
        name: c.name,
        slug: c.slug,
        kind: c.kind,
        description: c.description,
        order: c.order,
        color: c.color,
        icon: c.icon,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    await batch.commit();
  }
  if (!defs.exists) {
    const sections = BUILT_IN_SECTIONS.map((s) => ({ ...s, description: '', isActive: true, builtIn: true }));
    const now = FieldValue.serverTimestamp();
    await d.collection(MATCH.fieldDefs).doc('current').set({
      version: 1,
      sections,
      fields: [],
      updatedAt: now,
    });
  }
  defaultsEnsured = true;
}

/* ------------------------------------------------------------------ */
/* Match categories                                                    */
/* ------------------------------------------------------------------ */

export interface MatchCategoryView {
  id: string;
  name: string;
  slug: string;
  kind: string;
  description: string;
  order: number;
  color: string;
  icon: string;
  isActive: boolean;
  defaultEligibility: MatchEligibility | null;
  defaultCapacity: MatchCapacity | null;
  matchCount?: number;
}

function mapCategory(id: string, data: DocumentData): MatchCategoryView {
  return {
    id,
    name: str(data.name),
    slug: str(data.slug, id),
    kind: str(data.kind, 'custom'),
    description: str(data.description),
    order: num(data.order) ?? 0,
    color: str(data.color),
    icon: str(data.icon),
    isActive: data.isActive !== false,
    defaultEligibility: (data.defaultEligibility ?? null) as MatchEligibility | null,
    defaultCapacity: (data.defaultCapacity ?? null) as MatchCapacity | null,
  };
}

export async function listMatchCategories(includeInactive = false): Promise<MatchCategoryView[]> {
  return cached(`match:categories:${includeInactive ? 'all' : 'active'}`, { ttl: TTL.MATCH_CATEGORIES }, async () => {
    await ensureDefaultMatchData();
    const snap = await db().collection(MATCH.categories).get();
    const categories = snap.docs
      .map((doc) => mapCategory(doc.id, doc.data()))
      .filter((c) => (includeInactive ? true : c.isActive))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    // match counts
    const allMatches = await db().collection(MATCH.matches).get();
    const counts = new Map<string, number>();
    allMatches.docs.forEach((doc) => {
      const data = doc.data();
      if (data.status === 'draft' || data.status === 'archived' || data.status === 'cancelled') return;
      counts.set(str(data.categoryId), (counts.get(str(data.categoryId)) ?? 0) + 1);
    });
    return categories.map((c) => ({ ...c, matchCount: counts.get(c.id) ?? 0 }));
  });
}

export async function createMatchCategory(actor: MatchActor, input: MatchCategoryInput): Promise<MatchCategoryView> {
  assertAdmin(actor);
  await ensureDefaultMatchData();
  const d = db();
  const slug = (input.slug ?? input.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'category';
  const existing = await d.collection(MATCH.categories).get();
  if (existing.docs.some((doc) => str(doc.data().slug).toLowerCase() === slug)) {
    throw new ApiError(409, 'category_exists', 'A match category with this name/slug already exists');
  }
  const id = slug;
  const now = FieldValue.serverTimestamp();
  await d.collection(MATCH.categories).doc(id).set({
    name: input.name,
    slug,
    kind: input.kind,
    description: input.description,
    color: input.color,
    icon: input.icon,
    order: input.order,
    isActive: input.isActive,
    defaultEligibility: input.defaultEligibility ?? null,
    defaultCapacity: input.defaultCapacity ?? null,
    createdAt: now,
    updatedAt: now,
  });
  await writeMatchAudit(actor, 'match_category.create', { targetId: id, newState: input });
  await invalidateMatchCategories();
  return mapCategory(id, { ...input, slug });
}

export async function updateMatchCategory(
  actor: MatchActor,
  id: string,
  patch: MatchCategoryPatch,
): Promise<MatchCategoryView> {
  assertAdmin(actor);
  const ref = db().collection(MATCH.categories).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'category_not_found', 'Match category not found');
  const prev = mapCategory(id, snap.data() ?? {});
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.color !== undefined) update.color = patch.color;
  if (patch.icon !== undefined) update.icon = patch.icon;
  if (patch.order !== undefined) update.order = patch.order;
  if (patch.isActive !== undefined) update.isActive = patch.isActive;
  if (patch.kind !== undefined) update.kind = patch.kind;
  if (patch.defaultEligibility !== undefined) update.defaultEligibility = patch.defaultEligibility;
  if (patch.defaultCapacity !== undefined) update.defaultCapacity = patch.defaultCapacity;
  await ref.update(update);
  await writeMatchAudit(actor, 'match_category.update', {
    targetId: id,
    previousState: { name: prev.name, isActive: prev.isActive, order: prev.order },
    newState: { ...patch },
  });
  await invalidateMatchCategories();
  return mapCategory(id, { ...snap.data(), ...update });
}

/* ------------------------------------------------------------------ */
/* Match settings (admin)                                              */
/* ------------------------------------------------------------------ */

export interface MatchSettingsView {
  competitionTypes: { id: string; label: string }[];
  defaultCompetitionType: string;
  defaultRegistrationMode: 'squad' | 'custom';
  defaultSquadSize: number;
  defaultDisputeHours: number;
  matchAutoExpireHours: number;
  /** Max hours an Ongoing (playing) match may stay ongoing before auto-expiry (RESULT_NOT_PUBLISHED). */
  ongoingMaxHours: number;
  registrationAutoCloseAtStart: boolean;
  credentialSecretHint: string;
  reminderLeadMinutes: number;
}

const DEFAULT_SETTINGS: MatchSettingsView = {
  competitionTypes: [
    { id: 'esports', label: 'eSports Match' },
    { id: 'fun', label: 'Fun Match' },
    { id: 'tournament', label: 'Tournament' },
    { id: 'private', label: 'Private Competition' },
  ],
  defaultCompetitionType: 'esports',
  defaultRegistrationMode: 'squad',
  defaultSquadSize: 4,
  defaultDisputeHours: 48,
  matchAutoExpireHours: 12,
  ongoingMaxHours: 3,
  registrationAutoCloseAtStart: true,
  credentialSecretHint: '',
  reminderLeadMinutes: 30,
};

export async function getMatchSettings(): Promise<MatchSettingsView> {
  const doc = await db().collection(MATCH.settings).doc('current').get();
  const data = doc.data() ?? {};
  return {
    competitionTypes: Array.isArray(data.competitionTypes) && data.competitionTypes.length
      ? (data.competitionTypes as { id: string; label: string }[])
      : DEFAULT_SETTINGS.competitionTypes,
    defaultCompetitionType: str(data.defaultCompetitionType, DEFAULT_SETTINGS.defaultCompetitionType),
    defaultRegistrationMode: data.defaultRegistrationMode === 'custom' ? 'custom' : 'squad',
    defaultSquadSize: num(data.defaultSquadSize) ?? DEFAULT_SETTINGS.defaultSquadSize,
    defaultDisputeHours: num(data.defaultDisputeHours) ?? DEFAULT_SETTINGS.defaultDisputeHours,
    matchAutoExpireHours: num(data.matchAutoExpireHours) ?? DEFAULT_SETTINGS.matchAutoExpireHours,
  ongoingMaxHours: num(data.ongoingMaxHours) ?? DEFAULT_SETTINGS.ongoingMaxHours,
    registrationAutoCloseAtStart: data.registrationAutoCloseAtStart !== false,
    credentialSecretHint: str(data.credentialSecretHint),
    reminderLeadMinutes: num(data.reminderLeadMinutes) ?? DEFAULT_SETTINGS.reminderLeadMinutes,
  };
}

export async function updateMatchSettings(actor: MatchActor, patch: MatchSettings): Promise<MatchSettingsView> {
  assertAdmin(actor);
  const ref = db().collection(MATCH.settings).doc('current');
  const snap = await ref.get();
  await ref.set({ ...(snap.exists ? snap.data() : {}), ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeMatchAudit(actor, 'match_settings.update', { newState: patch });
  return getMatchSettings();
}

/* ------------------------------------------------------------------ */
/* Custom field definitions (versioned)                                */
/* ------------------------------------------------------------------ */

export interface FieldDefinitionView {
  id: string;
  sectionId: string;
  label: string;
  description: string;
  type: import('../schemas/match_schemas.js').CustomFieldType;
  options: string[];
  defaultValue: unknown;
  required: boolean;
  visible: boolean;
  audience: ('admin' | 'creator')[];
  order: number;
}

export interface SectionView {
  id: string;
  title: string;
  description: string;
  order: number;
  isActive: boolean;
  builtIn: boolean;
}

export interface FieldDefinitionsView {
  version: number;
  sections: SectionView[];
  fields: FieldDefinitionView[];
  conditionalRules: ConditionalRule[];
  dependencies: FieldDependency[];
  preserveHiddenValues: boolean;
  updatedAt: string | null;
}

function slugFieldId(label: string, taken: Set<string>): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field';
  let id = base;
  let i = 2;
  while (taken.has(id)) {
    id = `${base}_${i}`;
    i += 1;
  }
  taken.add(id);
  return id;
}

function mapFieldDefinitions(data: DocumentData): FieldDefinitionsView {
  const sections = Array.isArray(data.sections) ? (data.sections as SectionView[]) : BUILT_IN_SECTIONS.map((s) => ({ ...s, description: '', isActive: true, builtIn: true }));
  const fields = Array.isArray(data.fields)
    ? (data.fields as FieldDefinitionView[]).map((f) => {
      const audience: ('admin' | 'creator')[] = Array.isArray(f.audience)
        ? f.audience.filter((value): value is 'admin' | 'creator' => value === 'admin' || value === 'creator')
        : [];
      return {
        ...f,
        options: Array.isArray(f.options) ? f.options : [],
        audience: audience.length > 0 ? audience : (['admin'] as ('admin' | 'creator')[]),
        order: num(f.order) ?? 0,
      };
    })
    : [];
  return {
    version: num(data.version) ?? 1,
    sections: sections.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    fields: fields.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    conditionalRules: Array.isArray(data.conditionalRules) ? (data.conditionalRules as ConditionalRule[]) : [],
    dependencies: Array.isArray(data.dependencies) ? (data.dependencies as FieldDependency[]) : [],
    preserveHiddenValues: Boolean(data.preserveHiddenValues ?? true),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function getFieldDefinitions(): Promise<FieldDefinitionsView> {
  await ensureDefaultMatchData();
  const doc = await db().collection(MATCH.fieldDefs).doc('current').get();
  return mapFieldDefinitions(doc.data() ?? {});
}

/** Admin saves a new versioned definitions set. Existing match values remain untouched. */
export async function saveFieldDefinitions(actor: MatchActor, input: SaveFieldDefinitions): Promise<FieldDefinitionsView> {
  assertAdmin(actor);
  await ensureDefaultMatchData();
  const d = db();
  const ref = d.collection(MATCH.fieldDefs).doc('current');
  const current = await ref.get();
  const version = input.version ?? ((num(current.data()?.version) ?? 1) + 1);

  // Ensure ids exist for new sections and fields, and are unique.
  const sectionIds = new Set<string>();
  const sections: SectionView[] = [];
  for (const s of input.sections) {
    let id = s.id;
    if (!id) {
      const base = s.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'section';
      id = base;
      let i = 2;
      while (sectionIds.has(id) || BUILT_IN_SECTIONS.some((b) => b.id === id)) {
        id = `${base}_${i}`;
        i += 1;
      }
    }
    if (sectionIds.has(id)) id = `${id}_${Date.now().toString(36)}`;
    sectionIds.add(id);
    sections.push({
      id,
      title: s.title,
      description: s.description ?? '',
      order: s.order,
      isActive: s.isActive,
      builtIn: Boolean(s.builtIn || BUILT_IN_SECTIONS.some((b) => b.id === id)),
    });
  }

  const fieldIds = new Set<string>();
  const fields: FieldDefinitionView[] = [];
  // Stable ordering: assign ids for new fields (no id) based on their label.
  const taken = new Set<string>();
  for (const f of input.fields) {
    let id = f.id;
    if (!id) id = slugFieldId(f.label, taken);
    else if (fieldIds.has(id)) {
      // Duplicate id → make unique.
      let suffix = 2;
      let candidate = `${id}_${suffix}`;
      while (fieldIds.has(candidate)) {
        suffix += 1;
        candidate = `${id}_${suffix}`;
      }
      id = candidate;
    }
    fieldIds.add(id);
    taken.add(id);
    if (!sectionIds.has(f.sectionId)) {
      throw new ApiError(400, 'invalid_section', `Field "${f.label}" references an unknown section`);
    }
    fields.push({
      id,
      sectionId: f.sectionId,
      label: f.label,
      description: f.description ?? '',
      type: f.type,
      options: f.options ?? [],
      defaultValue: f.defaultValue ?? null,
      required: Boolean(f.required),
      visible: f.visible !== false,
      audience: f.audience ?? ['admin'],
      order: f.order,
    });
  }

  // ---- conditional rules / dependencies / hidden-value policy ----
  const knownFieldIds = new Set(fields.map((f) => f.id));
  const rawRules = Array.isArray(input.conditionalRules) ? input.conditionalRules : [];
  const conditionalRules: ConditionalRule[] = [];
  const ruleIds = new Set<string>();
  for (const r of rawRules) {
    let id = r.id;
    if (!id || ruleIds.has(id)) {
      let i = conditionalRules.length + 1;
      while (ruleIds.has(`rule_${i}`)) i += 1;
      id = `rule_${i}`;
    }
    ruleIds.add(id);
    const referencedFields = new Set<string>();
    const collect = (node: ConditionalRule['when']): void => {
      for (const condition of node.conditions) {
        if ('field' in condition) referencedFields.add(condition.field);
        else collect(condition);
      }
    };
    collect(r.when);
    for (const fieldId of referencedFields) {
      if (!knownFieldIds.has(fieldId)) {
        throw new ApiError(400, 'invalid_rule_field', `Rule "${r.name}" references unknown field "${fieldId}".`);
      }
    }
    for (const action of r.actions) {
      for (const fieldId of action.targets) {
        if (!knownFieldIds.has(fieldId)) {
          throw new ApiError(400, 'invalid_rule_target', `Rule "${r.name}" targets unknown field "${fieldId}".`);
        }
      }
    }
    conditionalRules.push({ ...r, id });
  }
  const rawDeps = Array.isArray(input.dependencies) ? input.dependencies : [];
  const dependencies: FieldDependency[] = [];
  for (const dependency of rawDeps) {
    if (!knownFieldIds.has(dependency.sourceField) || !knownFieldIds.has(dependency.targetField)) {
      throw new ApiError(400, 'invalid_dependency_field', 'A field dependency references an unknown field.');
    }
    if (dependency.sourceField === dependency.targetField) {
      throw new ApiError(400, 'invalid_dependency_field', 'A field cannot depend on itself.');
    }
    dependencies.push(dependency);
  }
  const preserveHiddenValues = Boolean(input.preserveHiddenValues);

  await d.collection(MATCH.fieldDefVersions).doc().set({
    version,
    sections,
    fields,
    conditionalRules,
    dependencies,
    preserveHiddenValues,
    savedBy: actor.uid,
    savedAt: FieldValue.serverTimestamp(),
  });
  await ref.set({ version, sections, fields, conditionalRules, dependencies, preserveHiddenValues, updatedAt: FieldValue.serverTimestamp() });
  await invalidateKey('creator-matches:form-config:v2');

  // Re-validate values of existing matches against the new definitions only for
  // *newly required* fields? No: existing matches keep their stored values and never break.
  await writeMatchAudit(actor, 'match_field_definitions.save', {
    targetId: 'current',
    newState: { version, sections: sections.length, fields: fields.length },
  });
  return getFieldDefinitions();
}

/** Returns catalog of option choices for the admin config builder. */
export function getConfigCatalogs() {
  return { catalogs: MATCH_OPTION_CATALOGS, sections: BUILT_IN_SECTIONS };
}

/* ------------------------------------------------------------------ */
/* Matches: mapping & views                                            */
/* ------------------------------------------------------------------ */

export interface MatchView {
  id: string;
  title: string;
  description: string;
  coverImageUrl: string;
  galleryUrls: string[];
  videoUrl: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  competitionType: string;
  classification: 'esports' | 'competitive' | 'creator';
  ownerUid?: string;
  creatorName?: string;
  visibility: 'public' | 'private' | 'hidden' | 'invite_only';
  logoUrl: string;
  registrationType: 'team' | 'individual';
  approvalMode: 'auto' | 'manual';
  maxPlayers: number | null;
  featured: boolean;
  featuredOrder: number;
  announcements: { id: string; title: string; body: string; pinned: boolean; createdAt: string }[];
  organizer: Record<string, unknown>;
  buttons: Record<string, unknown>[];
  socialLinks: Record<string, unknown>[];
  schedule: { matchDate: string | null; startTime: string; endTime: string; timezone: string };
  config: MatchConfig;
  rulesText: string;
  customValues: Record<string, unknown>;
  creatorFormSnapshot?: Record<string, unknown>;
  eligibility: MatchEligibility;
  capacity: MatchCapacity;
  status: MatchStatus;
  registrationEnabled: boolean;
  /** Registration availability derived from status/capacity/schedule. */
  registrationOpen: boolean;
  registeredTeams: number;
  registeredPlayers: number;
  waitlistedTeams: number;
  roomCapacity: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  /** Present only when published. */
  winner?: WinnerView | null;
}

export interface WinnerView {
  teamId: string;
  teamIdCode: string;
  title: string;
  teamName: string;
  teamImage: string;
  leaderName: string;
  leaderImage: string;
  description: string;
  verified: true;
  publishedAt: string | null;
  hasResultMedia: boolean;
}

function mapMatch(id: string, data: DocumentData, category: { name: string; color: string } | null): MatchView {
  const capacity = (data.capacity ?? {}) as MatchCapacity;
  const status = (['draft', 'active', 'playing', 'expired', 'success', 'cancelled', 'archived'].includes(str(data.status))
    ? str(data.status)
    : 'active') as MatchStatus;
  const registeredTeams = num(data.registeredTeams) ?? 0;
  const registeredPlayers = num(data.registeredPlayers) ?? 0;
  const startedAt = toIso(data.startedAt);
  const endedAt = toIso(data.endedAt);
  return {
    id,
    title: str(data.title),
    description: str(data.description),
    coverImageUrl: str(data.coverImageUrl),
    galleryUrls: Array.isArray(data.galleryUrls) ? (data.galleryUrls as string[]) : [],
    videoUrl: str(data.videoUrl),
    categoryId: str(data.categoryId),
    categoryName: str(data.categoryName, category?.name ?? ''),
    categoryColor: category?.color ?? '',
    competitionType: str(data.competitionType, 'esports'),
    classification:
      data.classification === 'competitive' || data.classification === 'esports' || data.classification === 'creator'
        ? (data.classification as 'esports' | 'competitive' | 'creator')
        : str(data.competitionType, 'esports') === 'esports'
          ? 'esports'
          : 'competitive',
    ownerUid: str(data.ownerUid) || str(data.createdBy) || undefined,
    creatorName: str(data.creatorName) || undefined,
    visibility: ['public', 'private', 'hidden', 'invite_only'].includes(str(data.visibility))
      ? (str(data.visibility) as MatchView['visibility'])
      : 'public',
    logoUrl: str(data.logoUrl),
    registrationType: data.registrationType === 'individual' ? 'individual' : 'team',
    approvalMode: data.approvalMode === 'manual' ? 'manual' : 'auto',
    maxPlayers: num(data.maxPlayers),
    featured: data.featured === true,
    featuredOrder: num(data.featuredOrder) ?? 0,
    announcements: Array.isArray(data.announcements)
      ? (data.announcements as { id: string; title: string; body: string; pinned: boolean; createdAt: string }[])
      : [],
    organizer: (data.organizer ?? {}) as Record<string, unknown>,
    buttons: Array.isArray(data.buttons) ? (data.buttons as Record<string, unknown>[]) : [],
    socialLinks: Array.isArray(data.socialLinks) ? (data.socialLinks as Record<string, unknown>[]) : [],
    schedule: {
      matchDate: toIso(data.schedule?.matchDate),
      startTime: str(data.schedule?.startTime),
      endTime: str(data.schedule?.endTime),
      timezone: str(data.schedule?.timezone, 'Asia/Kathmandu'),
    },
    config: (data.config ?? {}) as MatchConfig,
    rulesText: str(data.rulesText),
    customValues: (data.customValues ?? {}) as Record<string, unknown>,
    creatorFormSnapshot: data.creatorFormSnapshot && typeof data.creatorFormSnapshot === 'object'
      ? data.creatorFormSnapshot as Record<string, unknown>
      : undefined,
    eligibility: (data.eligibility ?? {}) as MatchEligibility,
    capacity,
    status,
    registrationEnabled: data.registrationEnabled !== false,
    registrationOpen: false, // computed below
    registeredTeams,
    registeredPlayers,
    waitlistedTeams: num(data.waitlistedTeams) ?? 0,
    roomCapacity: capacity.roomCapacity ?? null,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    publishedAt: toIso(data.publishedAt),
    startedAt,
    endedAt,
    winner: data.publishedWinner ? (data.publishedWinner as WinnerView) : null,
  };
}

function computeRegistrationOpen(match: {
  status: MatchStatus;
  registrationEnabled: boolean;
  capacity: MatchCapacity;
  registeredTeams: number;
  schedule: { matchDate: string | null; startTime: string };
}): boolean {
  if (match.status !== 'active' || !match.registrationEnabled) return false;
  const now = Date.now();
  if (match.capacity.registrationOpensAt && Date.parse(match.capacity.registrationOpensAt) > now) return false;
  if (match.capacity.registrationClosesAt && Date.parse(match.capacity.registrationClosesAt) < now) return false;
  if (!match.capacity.unlimitedRegistrations && match.capacity.maxRegisteredTeams !== null) {
    if (match.registeredTeams >= match.capacity.maxRegisteredTeams) return false;
  }
  return true;
}

function withDerived(match: MatchView): MatchView {
  return { ...match, registrationOpen: computeRegistrationOpen(match) };
}

export function publicMatch(match: MatchView): MatchView {
  // Credentials are never part of the match doc/view. Winner only if published.
  return match;
}

/* ------------------------------------------------------------------ */
/* Matches: CRUD                                                       */
/* ------------------------------------------------------------------ */

async function categoryLookup(categoryId: string, categoryName: string): Promise<{ name: string; color: string }> {
  const doc = await db().collection(MATCH.categories).doc(categoryId).get();
  if (doc.exists) return { name: str(doc.data()?.name, categoryName), color: str(doc.data()?.color) };
  if (categoryId === 'custom' && categoryName) return { name: categoryName, color: '' };
  return { name: categoryName || categoryId, color: '' };
}

export async function getMatchView(id: string): Promise<MatchView | null> {
  // Cache-aside: match details are read constantly (cards, eligibility, registration).
  return cached(`match:detail:${id}`, { ttl: TTL.MATCH_DETAIL }, async () => {
    const doc = await db().collection(MATCH.matches).doc(id).get();
    if (!doc.exists) return null;
    const data = doc.data() ?? {};
    const category = await categoryLookup(str(data.categoryId), str(data.categoryName));
    return withDerived(mapMatch(id, data, category));
  });
}

export async function adminGetMatch(id: string): Promise<MatchView> {
  const match = await getMatchView(id);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  return match;
}

export async function createMatch(
  actor: MatchActor,
  input: CreateMatchInput,
  creatorContext?: CreatorMatchCreationContext,
): Promise<MatchView> {
  return createMatchWithContext(actor, input, creatorContext);
}

export interface CreatorMatchCreationContext {
  creatorName: string;
  creatorFormSnapshot: Record<string, unknown>;
  customValues: Record<string, unknown>;
  maxMatchesPerCreator: number;
}

export function assertMatchCreationPermission(
  actor: MatchActor,
  classification: CreateMatchInput['classification'],
  hasCreatorPolicyContext: boolean,
): void {
  if (actor.role === 'admin') return;
  if (classification !== 'creator') {
    throw new ApiError(403, 'forbidden', 'Admin access required');
  }
  if (!hasCreatorPolicyContext || actor.uid.length === 0) {
    throw new ApiError(403, 'forbidden', 'Creator matches must be created through the creator policy.');
  }
}

export function creatorMatchQuotaReached(limit: number, createdCount: number): boolean {
  return limit > 0 && createdCount >= limit;
}

export function mergeCustomValuesPreservingExisting(
  previous: Record<string, unknown>,
  cleaned: Record<string, unknown>,
): Record<string, unknown> {
  return { ...previous, ...cleaned };
}

async function createMatchWithContext(
  actor: MatchActor,
  input: CreateMatchInput,
  creatorContext?: CreatorMatchCreationContext,
): Promise<MatchView> {
  const isCreatorFlow = input.classification === 'creator';
  assertMatchCreationPermission(actor, input.classification, creatorContext !== undefined);
  if (creatorContext && (!isCreatorFlow || actor.role === 'admin')) {
    throw new ApiError(400, 'invalid_creator_context', 'Creator metadata is only valid for creator-owned match creation.');
  }
  if (isCreatorFlow && actor.role !== 'admin') {
    // Creator matches must be forced into the Creators section (never eSports/competitive).
    input = { ...input, classification: 'creator', categoryId: 'creator', categoryName: 'Creators Matches' } as CreateMatchInput;
  }
  await ensureDefaultMatchData();
  const d = db();
  const ref = d.collection(MATCH.matches).doc();
  const categories = await d.collection(MATCH.categories).doc(input.categoryId).get();
  const categoryName = input.categoryId === 'custom' ? input.categoryName.trim() || 'Custom' : str(categories.data()?.name, input.categoryId);
  const categoryColor = str(categories.data()?.color);

  // Validate custom values against current field definitions (only provided keys).
  const defsDoc = await d.collection(MATCH.fieldDefs).doc('current').get();
  const defs = mapFieldDefinitions(defsDoc.data() ?? {});
  const { errors, cleaned } = creatorContext
    ? { errors: [], cleaned: {} as Record<string, unknown> }
    : validateCustomValues(
        defs.fields.filter((f) => f.visible && f.audience.includes('admin')),
        input.customValues,
      );
  if (errors.length > 0) throw new ApiError(400, 'invalid_custom_fields', 'Some custom fields are invalid', errors);

  const now = FieldValue.serverTimestamp();
  const doc = {
    title: input.title,
    description: input.description,
    coverImageUrl: input.coverImageUrl,
    galleryUrls: input.galleryUrls,
    videoUrl: input.videoUrl,
    categoryId: input.categoryId,
    categoryName,
    categoryColor,
    competitionType: input.competitionType,
    classification: input.classification ?? (input.competitionType === 'esports' ? 'esports' : 'competitive'),
    visibility: input.visibility,
    logoUrl: input.logoUrl,
    registrationType: input.registrationType,
    approvalMode: input.approvalMode,
    maxPlayers: input.maxPlayers,
    featured: input.featured,
    featuredOrder: input.featuredOrder,
    announcements: input.announcements ?? [],
    organizer: input.organizer,
    buttons: input.buttons,
    socialLinks: input.socialLinks,
    schedule: input.schedule,
    config: input.config,
    rulesText: input.rulesText,
    customValues: cleaned,
    configVersion: num(defsDoc.data()?.version) ?? 1,
    eligibility: input.eligibility,
    capacity: input.capacity,
    status: input.status,
    registrationEnabled: input.registrationEnabled,
    registeredTeams: 0,
    registeredPlayers: 0,
    waitlistedTeams: 0,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    ownerUid: actor.uid,
    ...(creatorContext ? {
      createdByUid: actor.uid,
      creatorName: creatorContext.creatorName,
      creatorFormSnapshot: creatorContext.creatorFormSnapshot,
      customValues: creatorContext.customValues,
    } : {}),
  };
  if (creatorContext && creatorContext.maxMatchesPerCreator > 0) {
    const quotaRef = d.collection('creatorMatchQuotas').doc(actor.uid);
    const quotaSnapshot = await quotaRef.get();
    const initialCount = quotaSnapshot.exists
      ? num(quotaSnapshot.data()?.createdCount) ?? 0
      : (await d.collection(MATCH.matches)
          .where('ownerUid', '==', actor.uid)
          .count()
          .get()).data().count;
    await d.runTransaction(async (tx) => {
      const quota = await tx.get(quotaRef);
      const createdCount = quota.exists
        ? num(quota.data()?.createdCount) ?? initialCount
        : initialCount;
      if (creatorMatchQuotaReached(creatorContext.maxMatchesPerCreator, createdCount)) {
        throw new ApiError(403, 'creator_match_quota_reached', 'You have reached the match creation limit set by an administrator.');
      }
      tx.set(quotaRef, {
        createdCount: createdCount + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.create(ref, doc);
    });
  } else {
    await ref.set(doc);
  }
  await writeMatchAudit(actor, 'match.create', {
    matchId: ref.id,
    newState: { title: input.title, categoryId: input.categoryId, status: input.status },
  });
  await invalidateMatches(ref.id);
  await invalidateMatchCategories();
  return (await getMatchView(ref.id))!;
}

export async function updateMatch(actor: MatchActor, id: string, patch: UpdateMatchInput): Promise<MatchView> {
  const ref = db().collection(MATCH.matches).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
  assertAdminOrOwner(actor, snap.data() ?? {});
  const isCreatorFlow = snap.data()?.classification === 'creator';
  const before = mapMatch(id, snap.data() ?? {}, null);

  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  const copyKeys = [
    'title', 'description', 'coverImageUrl', 'galleryUrls', 'videoUrl', 'competitionType',
    'organizer', 'buttons', 'socialLinks', 'schedule', 'config', 'rulesText', 'eligibility',
    'capacity', 'registrationEnabled', 'classification', 'visibility', 'logoUrl', 'registrationType',
    'approvalMode', 'maxPlayers', 'featured', 'featuredOrder', 'announcements',
  ] as const;
  // A creator (non-admin) must NOT change admin-only fields on their creator match:
  // classification, category, eligibility, featured flags.
  const creatorLocked = isCreatorFlow && actor.role !== 'admin';
  const creatorBlocked = ['classification', 'eligibility', 'featured', 'featuredOrder'];
  for (const key of copyKeys) {
    if (patch[key] === undefined) continue;
    if (creatorLocked && (creatorBlocked as readonly string[]).includes(key)) continue;
    update[key] = patch[key];
  }
  if (patch.categoryId !== undefined && !creatorLocked) {
    update.categoryId = patch.categoryId;
    const cat = await categoryLookup(patch.categoryId, patch.categoryName ?? '');
    update.categoryName = patch.categoryId === 'custom' ? (patch.categoryName ?? cat.name) : cat.name;
    update.categoryColor = cat.color;
  }
  if (patch.customValues !== undefined) {
    const defsDoc = await db().collection(MATCH.fieldDefs).doc('current').get();
    const defs = mapFieldDefinitions(defsDoc.data() ?? {});
    if (isCreatorFlow && actor.role !== 'admin') {
      update.customValues = patch.customValues;
    } else {
      const activeFields = defs.fields.filter((f) => f.visible && f.audience.includes('admin'));
      const { errors, cleaned } = validateCustomValues(
        activeFields,
        patch.customValues,
      );
      if (errors.length > 0) throw new ApiError(400, 'invalid_custom_fields', 'Some custom fields are invalid', errors);
      update.customValues = mergeCustomValuesPreservingExisting(
        ((snap.data()?.customValues ?? {}) as Record<string, unknown>),
        cleaned,
      );
    }
    update.configVersion = num(defsDoc.data()?.version) ?? 1;
  }

  await ref.update(update);
  await writeMatchAudit(actor, 'match.update', {
    matchId: id,
    previousState: { title: before.title, status: before.status },
    newState: { ...patch },
  });

  // Notify registered team members if the schedule or title changed.
  if (patch.schedule !== undefined || patch.title !== undefined || patch.description !== undefined) {
    const scheduleChanged =
      patch.schedule !== undefined &&
      (patch.schedule.matchDate !== before.schedule.matchDate ||
        patch.schedule.startTime !== before.schedule.startTime ||
        patch.schedule.endTime !== before.schedule.endTime);
    try {
      const reg = await import('./match_registration_service.js');
      const regs = await reg.listMatchRegistrations(id);
      const uids = new Set<string>();
      for (const r of regs.confirmed) {
        if (r.leaderUid) uids.add(r.leaderUid);
        r.roster.forEach((p) => uids.add(p.uid));
      }
      if (scheduleChanged) {
        await reg.notifyMatchUsers(id, 'schedule_change', 'Match schedule changed', `“${patch.title ?? before.title}” has a new match time.`, Array.from(uids));
      } else if (patch.title !== undefined || patch.description !== undefined) {
        await reg.notifyMatchUsers(id, 'match_update', 'Match updated', `“${patch.title ?? before.title}” details were updated.`, Array.from(uids));
      }
    } catch {
      // notification best effort
    }
  }
  await invalidateMatches(id);
  await invalidateMatchCategories();
  return adminGetMatch(id);
}

/** Lifecycle transitions: publish/unpublish/cancel/archive/status overrides. */
export async function setMatchStatus(
  actor: MatchActor,
  id: string,
  status: MatchStatus,
  reason = '',
): Promise<MatchView> {
  const ref = db().collection(MATCH.matches).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
  // Admin can change any match; a creator can only manage their OWN creator match.
  assertAdminOrOwner(actor, snap.data() ?? {});
  const before = mapMatch(id, snap.data() ?? {}, null);
  if (before.status === status) return adminGetMatch(id);
  const now = FieldValue.serverTimestamp();
  const update: Record<string, unknown> = { status, updatedAt: now };
  if (status === 'active' && !before.publishedAt) update.publishedAt = now;
  if (status === 'playing' && !before.startedAt) update.startedAt = now;
  if ((status === 'success' || status === 'expired') && !before.endedAt) update.endedAt = now;
  if (status === 'cancelled') update.cancelledAt = now;
  if (status === 'archived') update.archivedAt = now;
  await ref.update(update);
  await writeMatchAudit(actor, status === 'cancelled' ? 'match.cancel' : `match.status.${status}`, {
    matchId: id,
    previousState: { status: before.status },
    newState: { status },
    reason,
  });

  // Notifications for lifecycle transitions.
  try {
    const reg = await import('./match_registration_service.js');
    if (status === 'active') {
      // New match publication → notify eligible team leaders.
      await reg.notifyMatchPublished(id, before.title);
    } else if (status === 'cancelled') {
      const regs = await reg.listMatchRegistrations(id);
      await reg.notifyMatchUsers(id, 'cancelled', 'Match cancelled', `“${before.title}” has been cancelled by the organizer.`, reg.registrationNotifyUids(regs));
    } else if (status === 'playing' || status === 'success' || status === 'expired') {
      const regs = await reg.listMatchRegistrations(id);
      const title = status === 'playing' ? 'Match started' : status === 'expired' ? 'Match expired' : 'Match completed';
      await reg.notifyMatchUsers(id, `status_${status}`, title, `“${before.title}” is now ${status}.`, reg.registrationNotifyUids(regs));
    }
  } catch {
    // notification best effort
  }
  await invalidateMatches(id);
  await invalidateMatchCategories();
  return adminGetMatch(id);
}

export async function deleteMatch(actor: MatchActor, id: string, reason = ''): Promise<void> {
  assertAdmin(actor);
  const ref = db().collection(MATCH.matches).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
  await ref.update({
    status: 'archived',
    archivedAt: FieldValue.serverTimestamp(),
    deletedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await writeMatchAudit(actor, 'match.delete', { matchId: id, previousState: { status: str(snap.data()?.status) }, newState: { status: 'archived' }, reason });
  await invalidateMatches(id);
  await invalidateMatchCategories();
}

/**
 * Automatically transitions scheduled matches: `active` matches whose start time
 * has passed become `expired` only if the admin hasn't marked them playing/success.
 * Very conservative: only touches `active` → `expired` when `matchAutoExpireHours` passed.
 */
export async function processScheduledMatchTransitions(): Promise<number> {
  const d = db();
  const settings = await getMatchSettings();
  const matchSnap = await d.collection(MATCH.matches).where('status', 'in', ['active', 'playing']).get();
  let changed = 0;
  const now = Date.now();
  const ongoingMaxMs = settings.ongoingMaxHours * 3_600_000;

  for (const doc of matchSnap.docs) {
    const data = doc.data();
    const schedule = data.schedule ?? {};
    const matchDate = toIso(schedule.matchDate);
    const startTime = str(schedule.startTime);
    const status = str(data.status);
    const matchId = doc.id;

    // --- Ongoing → auto-expire if the result was never finalized within the max duration.
    if (status === 'playing') {
      const startedMs = data.startedAt instanceof Timestamp
        ? data.startedAt.toMillis()
        : data.startedAt ? Date.parse(toIso(data.startedAt) ?? '') : NaN;
      if (Number.isFinite(startedMs) && startedMs + ongoingMaxMs < now) {
        const ok = await expireMatchAtomically(matchId, 'RESULT_NOT_PUBLISHED');
        if (ok) changed += 1;
      }
      continue;
    }

    if (!matchDate || !startTime) continue;
    const datePart = matchDate.slice(0, 10);
    const timePart = /^\d{2}:\d{2}$/.test(startTime) ? startTime : startTime.slice(0, 5);
    const startsAt = new Date(`${datePart}T${timePart}:00+05:45`);
    if (Number.isNaN(startsAt.getTime())) continue;
    const startMs = startsAt.getTime();

    // Not yet at start time.
    if (startMs > now) continue;

    // --- Start time reached: atomic credential-release-vs-expiry decision.
    // Read the credentials doc inside the transaction to decide Ongoing vs Expired.
    const credentials = await d.collection(MATCH.credentials).doc(matchId).get();
    const c = credentials.data() ?? {};
    const hasCreds = Boolean(c.roomIdEnc || c.passwordEnc);
    // A release only counts if it happened BEFORE the scheduled start.
    const releasedAtMs = c.releasedAt instanceof Timestamp ? c.releasedAt.toMillis() : c.releasedAt ? Date.parse(toIso(c.releasedAt) ?? '') : NaN;
    const decision = decideAtStart({
      startMs,
      hasCredentials: hasCreds,
      released: c.visible === true,
      releasedAtMs: Number.isFinite(releasedAtMs) ? releasedAtMs : null,
    });

    if (decision === 'ongoing') {
      // Released in time → Ongoing.
      await doc.ref.update({
        status: 'playing',
        startedAt: data.startedAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        autoStarted: true,
      });
      changed += 1;
    } else {
      const ok = await expireMatchAtomically(matchId, 'ROOM_CREDENTIALS_NOT_RELEASED');
      if (ok) changed += 1;
    }
  }
  if (changed > 0) {
    await invalidateMatches().catch(() => undefined);
    await invalidateMatchCategories().catch(() => undefined);
  }
  return changed;
}

/**
 * Atomically expires an Upcoming/Ongoing match with a recorded expiry reason.
 * Transactional: it re-reads the status and only expires if still active/playing,
 * so concurrent creator actions (finalize/cancel) or a concurrent credential release
 * are handled safely and never double-expired.
 */
export async function expireMatchAtomically(matchId: string, reason: 'ROOM_CREDENTIALS_NOT_RELEASED' | 'RESULT_NOT_PUBLISHED'): Promise<boolean> {
  const d = db();
  const ref = d.collection(MATCH.matches).doc(matchId);
  try {
    return await d.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return false;
      const status = str(snap.data()?.status);
      if (status !== 'active' && status !== 'playing') return false;
      const now = FieldValue.serverTimestamp();
      tx.update(ref, {
        status: 'expired',
        expiryReason: reason,
        expiredAt: now,
        endedAt: snap.data()?.endedAt ?? now,
        autoExpired: true,
        updatedAt: now,
      });
      return true;
    });
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Public listings with filters & pagination                           */
/* ------------------------------------------------------------------ */

export interface MatchPage {
  matches: MatchView[];
  nextCursor: string | null;
}

export async function listPublicMatches(filter: {
  status?: MatchStatus;
  categoryId?: string;
  competitionType?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}): Promise<MatchPage> {
  // Pagination-aware cache key (one entry per filter + cursor + page size).
  const key = `match:list:${filter.status ?? 'all'}:${filter.categoryId ?? 'all'}:${filter.competitionType ?? 'all'}:${filter.q ?? ''}:${filter.cursor ?? 'first'}:${filter.limit ?? 15}`;
  return cached(key, { ttl: TTL.MATCH_LIST }, async () => {
    await ensureDefaultMatchData();
    const d = db();
    const pageSize = Math.min(Math.max(filter.limit ?? 15, 1), 50);
    const allowedStatuses: MatchStatus[] = filter.status ? [filter.status] : ['active', 'playing', 'expired', 'success'];
    const all = await d.collection(MATCH.matches).get();
    const cats = await listMatchCategories(true);
    const catMap = new Map(cats.map((c) => [c.id, c]));
    let matches = all.docs
      .map((doc) => withDerived(mapMatch(doc.id, doc.data(), catMap.get(str(doc.data().categoryId)) ?? null)))
      .filter((m) => allowedStatuses.includes(m.status))
      .filter((m) => !filter.categoryId || m.categoryId === filter.categoryId)
      .filter((m) => !filter.competitionType || m.competitionType === filter.competitionType)
      .filter((m) => {
        if (!filter.q) return true;
        const needle = filter.q.toLowerCase();
        return m.title.toLowerCase().includes(needle) || m.categoryName.toLowerCase().includes(needle);
      });
    matches.sort((a, b) => (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? ''));
    const decoded = decodeCursor(filter.cursor, (x): x is { v: 1; after: string } => typeof x === 'object' && x !== null && (x as { v?: number }).v === 1 && typeof (x as { after?: string }).after === 'string');
    let start = 0;
    if (decoded) {
      const idx = matches.findIndex((m) => m.id === decoded.after);
      start = idx >= 0 ? idx + 1 : 0;
    }
    const page = matches.slice(start, start + pageSize);
    const last = page[page.length - 1];
    return {
      matches: page,
      nextCursor: start + pageSize < matches.length && last ? encodeCursor({ v: 1, after: last.id }) : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Admin listings                                                       */
/* ------------------------------------------------------------------ */

export interface AdminMatchPage extends MatchPage {
  total: number;
}

export async function adminListMatches(filter: {
  status?: MatchStatus;
  classification?: 'esports' | 'competitive' | 'creator';
  categoryId?: string;
  q?: string;
  competitionType?: string;
  cursor?: string;
  limit?: number;
}): Promise<AdminMatchPage> {
  // Reads ALL matches + categories → short admin cache keyed by filter.
  const { TTL, cached } = await import('../lib/cache.js');
  const key = `admin:matches:${filter.status ?? ''}:${filter.classification ?? ''}:${filter.categoryId ?? ''}:${filter.q ?? ''}:${filter.competitionType ?? ''}:${filter.cursor ?? ''}:${filter.limit ?? 25}`;
  return cached(key, { ttl: TTL.ADMIN_LIST }, () => loadAdminListMatches(filter));
}

async function loadAdminListMatches(filter: {
  status?: MatchStatus;
  classification?: 'esports' | 'competitive' | 'creator';
  categoryId?: string;
  q?: string;
  competitionType?: string;
  cursor?: string;
  limit?: number;
}): Promise<AdminMatchPage> {
  await ensureDefaultMatchData();
  const d = db();
  const pageSize = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  const all = await d.collection(MATCH.matches).get();
  const cats = await listMatchCategories(true);
  const catMap = new Map(cats.map((c) => [c.id, c]));
  let matches = all.docs
    .map((doc) => withDerived(mapMatch(doc.id, doc.data(), catMap.get(str(doc.data().categoryId)) ?? null)))
    .filter((m) => {
      if (filter.status) return m.status === filter.status;
      return m.status !== 'archived';
    })
    .filter((m) => !filter.classification || m.classification === filter.classification)
    .filter((m) => !filter.categoryId || m.categoryId === filter.categoryId)
    .filter((m) => !filter.competitionType || m.competitionType === filter.competitionType)
    .filter((m) => {
      if (!filter.q) return true;
      const needle = filter.q.toLowerCase();
      return (
        m.title.toLowerCase().includes(needle) ||
        m.categoryName.toLowerCase().includes(needle) ||
        str(m.organizer?.name).toLowerCase().includes(needle) ||
        str(m.creatorName).toLowerCase().includes(needle) ||
        str(m.ownerUid).toLowerCase().includes(needle)
      );
    });
  matches.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const decoded = decodeCursor(filter.cursor, (x): x is { v: 1; after: string } => typeof x === 'object' && x !== null && (x as { v?: number }).v === 1 && typeof (x as { after?: string }).after === 'string');
  let start = 0;
  if (decoded) {
    const idx = matches.findIndex((m) => m.id === decoded.after);
    start = idx >= 0 ? idx + 1 : 0;
  }
  const page = matches.slice(start, start + pageSize);
  const last = page[page.length - 1];
  return {
    matches: page,
    total: matches.length,
    nextCursor: start + pageSize < matches.length && last ? encodeCursor({ v: 1, after: last.id }) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Admin dashboard                                                      */
/* ------------------------------------------------------------------ */

export async function getMatchDashboard(): Promise<{
  totalMatches: number;
  active: number;
  playing: number;
  expired: number;
  success: number;
  draft: number;
  cancelled: number;
  totalRegistrations: number;
  totalRegisteredPlayers: number;
  pendingReports: number;
  pendingDisputes: number;
  publishedResults: number;
  pendingResults: number;
}> {
  // Reads all matches + registrations + reports + disputes + results → cache.
  const { TTL, cached } = await import('../lib/cache.js');
  return cached('admin:matches:dashboard', { ttl: TTL.ADMIN_DASHBOARD }, () => loadMatchDashboard());
}

async function loadMatchDashboard(): Promise<{
  totalMatches: number;
  active: number;
  playing: number;
  expired: number;
  success: number;
  draft: number;
  cancelled: number;
  totalRegistrations: number;
  totalRegisteredPlayers: number;
  pendingReports: number;
  pendingDisputes: number;
  publishedResults: number;
  pendingResults: number;
}> {
  await ensureDefaultMatchData();
  const d = db();
  const [matches, regs, reports, disputes, results] = await Promise.all([
    d.collection(MATCH.matches).get(),
    d.collection(MATCH.registrations).where('status', 'in', ['confirmed', 'waitlisted']).count().get().catch(() => ({ data: () => ({ count: 0 }) })),
    d.collection(MATCH.reports).where('status', 'in', ['pending', 'reviewing']).count().get().catch(() => ({ data: () => ({ count: 0 }) })),
    d.collection(MATCH.disputes).where('status', '==', 'open').count().get().catch(() => ({ data: () => ({ count: 0 }) })),
    d.collection(MATCH.results).get(),
  ]);
  const by: Record<string, number> = {};
  let totalRegisteredPlayers = 0;
  for (const doc of matches.docs) {
    const data = doc.data();
    if (data.deletedAt) continue;
    const s = str(data.status);
    by[s] = (by[s] ?? 0) + 1;
    totalRegisteredPlayers += num(data.registeredPlayers) ?? 0;
  }
  const resultsPublished = results.docs.filter((doc) => str(doc.data().status) === 'published').length;
  const resultsPending = results.docs.filter((doc) => ['draft', 'pending_verification', 'verified', 'disputed'].includes(str(doc.data().status))).length;
  return {
    totalMatches: Object.values(by).reduce((a, b) => a + b, 0),
    active: by.active ?? 0,
    playing: by.playing ?? 0,
    expired: by.expired ?? 0,
    success: by.success ?? 0,
    draft: by.draft ?? 0,
    cancelled: by.cancelled ?? 0,
    totalRegistrations: regs.data().count,
    totalRegisteredPlayers,
    pendingReports: reports.data().count,
    pendingDisputes: disputes.data().count,
    publishedResults: resultsPublished,
    pendingResults: resultsPending,
  };
}

/* ------------------------------------------------------------------ */
/* Audit logs                                                           */
/* ------------------------------------------------------------------ */

export { listMatchAudit, mapAudit };
export type { AuditLogView };