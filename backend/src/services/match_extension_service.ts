import { randomBytes } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import type { z } from 'zod';

import { ApiError } from '../lib/errors.js';
import { notifyUser } from '../realtime/chat_gateway.js';
import { sendCommunityNotification } from './community_notifications.js';
import {
  MATCH,
  assertAdmin,
  db,
  decodeCursor,
  encodeCursor,
  num,
  str,
  toIso,
  writeMatchAudit,
  type MatchActor,
} from './match_common.js';
import { getMatchView, listPublicMatches, type MatchView } from './match_service.js';
import { listMatchRegistrations, type RegistrationView } from './match_registration_service.js';
import type {
  CompetitionTypeInputSchema,
  CompetitionTypePatchSchema,
  MatchAnnouncementInputSchema,
  MatchInviteInputSchema,
  MatchTemplateInputSchema,
} from '../schemas/match_extension_schemas.js';
import type { MatchFilterQuerySchema } from '../schemas/match_extension_schemas.js';

type CompetitionTypeInput = z.infer<typeof CompetitionTypeInputSchema>;
type CompetitionTypePatch = z.infer<typeof CompetitionTypePatchSchema>;
type MatchTemplateInput = z.infer<typeof MatchTemplateInputSchema>;
type MatchAnnouncementInput = z.infer<typeof MatchAnnouncementInputSchema>;
type MatchInviteInput = z.infer<typeof MatchInviteInputSchema>;
type MatchFilterQuery = z.infer<typeof MatchFilterQuerySchema>;

export const EXT = {
  competitionTypes: 'matchCompetitionTypes',
  templates: 'matchTemplates',
  invitations: 'matchInvitations',
  saved: 'matchSaved',
  featured: 'matchFeaturedMeta',
} as const;

/* ------------------------------------------------------------------ */
/* Competition types (admin-configurable, eSports categories separate) */
/* ------------------------------------------------------------------ */

export interface CompetitionTypeView {
  id: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  order: number;
  active: boolean;
  defaultRegistrationType: 'team' | 'individual';
  template: Record<string, unknown>;
  fields: unknown[];
  /** true for admin-added types (cannot be deleted, only disabled) */
  isDefault: boolean;
  matchCount?: number;
}

const DEFAULT_COMPETITION_TYPES: Omit<CompetitionTypeView, 'isDefault'>[] = [
  { id: 'fun', label: 'Fun Matches', description: 'Casual community fun matches', icon: 'happy-outline', color: '#2FE08C', order: 1, active: true, defaultRegistrationType: 'individual', template: {}, fields: [] },
  { id: 'tournament', label: 'Tournaments', description: 'Bracketed competitive tournaments', icon: 'git-network-outline', color: '#FFB648', order: 2, active: true, defaultRegistrationType: 'team', template: {}, fields: [] },
  { id: 'giveaway', label: 'Giveaways', description: 'Community giveaways and drops', icon: 'gift-outline', color: '#A855F7', order: 3, active: true, defaultRegistrationType: 'individual', template: {}, fields: [] },
  { id: 'private', label: 'Private Matches', description: 'Invitation / private competition matches', icon: 'lock-closed-outline', color: '#FF4D6A', order: 4, active: true, defaultRegistrationType: 'team', template: {}, fields: [] },
];

let ensuredCompTypes = false;

export async function ensureCompetitionTypes(): Promise<void> {
  if (ensuredCompTypes) return;
  const d = db();
  const snap = await d.collection(EXT.competitionTypes).get();
  const ids = new Set(snap.docs.map((doc) => doc.id));
  const missing = DEFAULT_COMPETITION_TYPES.filter((t) => !ids.has(t.id));
  if (missing.length > 0) {
    const batch = d.batch();
    const now = FieldValue.serverTimestamp();
    for (const t of missing) {
      batch.set(d.collection(EXT.competitionTypes).doc(t.id), { ...t, isDefault: true, createdAt: now, updatedAt: now });
    }
    await batch.commit();
  }
  ensuredCompTypes = true;
}

function mapCompType(id: string, data: FirebaseFirestore.DocumentData): CompetitionTypeView {
  return {
    id,
    label: str(data.label, id),
    description: str(data.description),
    icon: str(data.icon, 'trophy-outline'),
    color: str(data.color, '#38B6FF'),
    order: num(data.order) ?? 100,
    active: data.active !== false,
    defaultRegistrationType: data.defaultRegistrationType === 'individual' ? 'individual' : 'team',
    template: (data.template ?? {}) as Record<string, unknown>,
    fields: Array.isArray(data.fields) ? (data.fields as unknown[]) : [],
    isDefault: data.isDefault === true,
  };
}

export async function listCompetitionTypes(includeInactive = false): Promise<CompetitionTypeView[]> {
  await ensureCompetitionTypes();
  const snap = await db().collection(EXT.competitionTypes).get();
  const list = snap.docs
    .map((doc) => mapCompType(doc.id, doc.data()))
    .filter((t) => (includeInactive ? true : t.active))
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  return list;
}

export async function createCompetitionType(actor: MatchActor, input: CompetitionTypeInput): Promise<CompetitionTypeView> {
  assertAdmin(actor);
  await ensureCompetitionTypes();
  const d = db();
  const id = (input.id ?? input.label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `type-${Date.now()}`;
  const existing = await d.collection(EXT.competitionTypes).doc(id).get();
  if (existing.exists) throw new ApiError(409, 'competition_type_exists', 'A competition type with this id already exists');
  const now = FieldValue.serverTimestamp();
  await d.collection(EXT.competitionTypes).doc(id).set({
    label: input.label,
    description: input.description,
    icon: input.icon,
    color: input.color,
    order: input.order,
    active: input.active,
    defaultRegistrationType: input.defaultRegistrationType,
    template: input.template,
    fields: input.fields,
    isDefault: false,
    createdAt: now,
    updatedAt: now,
  });
  await writeMatchAudit(actor, 'competition_type.create', { targetId: id, newState: input });
  return mapCompType(id, { ...input, isDefault: false });
}

export async function updateCompetitionType(actor: MatchActor, id: string, patch: CompetitionTypePatch): Promise<CompetitionTypeView> {
  assertAdmin(actor);
  await ensureCompetitionTypes();
  const ref = db().collection(EXT.competitionTypes).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'competition_type_not_found', 'Competition type not found');
  const prev = mapCompType(id, snap.data() ?? {});
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.label !== undefined) update.label = patch.label;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.icon !== undefined) update.icon = patch.icon;
  if (patch.color !== undefined) update.color = patch.color;
  if (patch.order !== undefined) update.order = patch.order;
  if (patch.active !== undefined) update.active = patch.active;
  if (patch.defaultRegistrationType !== undefined) update.defaultRegistrationType = patch.defaultRegistrationType;
  if (patch.template !== undefined) update.template = patch.template;
  if (patch.fields !== undefined) update.fields = patch.fields;
  await ref.update(update);
  await writeMatchAudit(actor, 'competition_type.update', { targetId: id, previousState: { label: prev.label, active: prev.active }, newState: { ...patch } });
  return mapCompType(id, { ...snap.data(), ...update });
}

export async function deleteCompetitionType(actor: MatchActor, id: string): Promise<void> {
  assertAdmin(actor);
  const ref = db().collection(EXT.competitionTypes).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'competition_type_not_found', 'Competition type not found');
  if (snap.data()?.isDefault) throw new ApiError(400, 'default_competition_type', 'Default competition types can only be disabled, not deleted');
  await ref.delete();
  await writeMatchAudit(actor, 'competition_type.delete', { targetId: id });
}

/* ------------------------------------------------------------------ */
/* Match templates                                                     */
/* ------------------------------------------------------------------ */

export interface MatchTemplateView {
  id: string;
  name: string;
  description: string;
  categoryId?: string;
  competitionType?: string;
  template: Record<string, unknown>;
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

function mapTemplate(id: string, data: FirebaseFirestore.DocumentData): MatchTemplateView {
  return {
    id,
    name: str(data.name),
    description: str(data.description),
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : undefined,
    competitionType: typeof data.competitionType === 'string' ? data.competitionType : undefined,
    template: (data.template ?? {}) as Record<string, unknown>,
    createdBy: str(data.createdBy),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listMatchTemplates(): Promise<MatchTemplateView[]> {
  const snap = await db().collection(EXT.templates).get();
  return snap.docs.map((doc) => mapTemplate(doc.id, doc.data())).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createMatchTemplate(actor: MatchActor, input: MatchTemplateInput): Promise<MatchTemplateView> {
  assertAdmin(actor);
  const ref = db().collection(EXT.templates).doc();
  const now = FieldValue.serverTimestamp();
  const { name, description, categoryId, competitionType, ...templateFields } = input;
  // Strip undefined values (Firestore rejects undefined).
  const cleanTemplate = Object.fromEntries(Object.entries(templateFields).filter(([, v]) => v !== undefined));
  await ref.set({
    name,
    description,
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(competitionType !== undefined ? { competitionType } : {}),
    template: cleanTemplate,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  await writeMatchAudit(actor, 'match_template.create', { targetId: ref.id, newState: { name } });
  return mapTemplate(ref.id, (await ref.get()).data() ?? {});
}

export async function deleteMatchTemplate(actor: MatchActor, id: string): Promise<void> {
  assertAdmin(actor);
  await db().collection(EXT.templates).doc(id).delete();
  await writeMatchAudit(actor, 'match_template.delete', { targetId: id });
}

/** Duplicate a match as a new draft (fresh registrations, no result, no credentials). */
export async function duplicateMatch(actor: MatchActor, id: string): Promise<MatchView> {
  assertAdmin(actor);
  const src = await getMatchView(id);
  if (!src) throw new ApiError(404, 'match_not_found', 'Match not found');
  const d = db();
  const ref = d.collection(MATCH.matches).doc();
  const now = FieldValue.serverTimestamp();
  await ref.set({
    title: `${src.title} (copy)`,
    description: src.description,
    coverImageUrl: src.coverImageUrl,
    galleryUrls: src.galleryUrls,
    videoUrl: src.videoUrl,
    logoUrl: src.logoUrl,
    categoryId: src.categoryId,
    categoryName: src.categoryName,
    categoryColor: src.categoryColor,
    competitionType: src.competitionType,
    classification: src.classification,
    visibility: src.visibility,
    registrationType: src.registrationType,
    approvalMode: src.approvalMode,
    maxPlayers: src.maxPlayers,
    featured: false,
    featuredOrder: 0,
    announcements: [],
    organizer: src.organizer,
    buttons: src.buttons,
    socialLinks: src.socialLinks,
    schedule: src.schedule,
    config: src.config,
    rulesText: src.rulesText,
    customValues: src.customValues,
    eligibility: src.eligibility,
    capacity: src.capacity,
    status: 'draft',
    registrationEnabled: src.registrationEnabled,
    registeredTeams: 0,
    registeredPlayers: 0,
    waitlistedTeams: 0,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    duplicatedFrom: id,
  });
  await writeMatchAudit(actor, 'match.duplicate', { matchId: ref.id, targetId: id });
  return (await getMatchView(ref.id))!;
}

/* ------------------------------------------------------------------ */
/* Announcements (admin → match page)                                  */
/* ------------------------------------------------------------------ */

export async function addMatchAnnouncement(actor: MatchActor, matchId: string, input: MatchAnnouncementInput): Promise<MatchView> {
  assertAdmin(actor);
  const ref = db().collection(MATCH.matches).doc(matchId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
  const entry = { id: randomBytes(6).toString('hex'), title: input.title, body: input.body, pinned: input.pinned, createdAt: new Date().toISOString() };
  await ref.update({ announcements: FieldValue.arrayUnion(entry), updatedAt: FieldValue.serverTimestamp() });
  await writeMatchAudit(actor, 'match.announcement', { matchId, newState: { title: input.title } });
  // Notify registered participants (deduped per announcement id).
  const reg = await import('./match_registration_service.js');
  const regs = await listMatchRegistrations(matchId);
  const uids = regs.confirmed.flatMap((r) => [r.leaderUid, ...r.roster.map((p) => p.uid)].filter(Boolean));
  await reg.notifyMatchUsers(matchId, `announcement_${entry.id}`, `Update: ${input.title}`, input.body.slice(0, 180), Array.from(new Set(uids)));
  return (await getMatchView(matchId))!;
}

export async function removeMatchAnnouncement(actor: MatchActor, matchId: string, announcementId: string): Promise<MatchView> {
  assertAdmin(actor);
  const ref = db().collection(MATCH.matches).doc(matchId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
  const list = (Array.isArray(snap.data()?.announcements) ? snap.data()!.announcements : []) as { id: string }[];
  await ref.update({ announcements: list.filter((a) => a.id !== announcementId), updatedAt: FieldValue.serverTimestamp() });
  await writeMatchAudit(actor, 'match.announcement.remove', { matchId, targetId: announcementId });
  return (await getMatchView(matchId))!;
}

/* ------------------------------------------------------------------ */
/* Saved matches (bookmarks)                                            */
/* ------------------------------------------------------------------ */

export async function toggleSavedMatch(uid: string, matchId: string): Promise<{ saved: boolean }> {
  const d = db();
  const ref = d.collection(EXT.saved).doc(`${uid}__${matchId}`);
  const snap = await ref.get();
  if (snap.exists) {
    await ref.delete();
    return { saved: false };
  }
  await ref.set({ uid, matchId, createdAt: FieldValue.serverTimestamp() });
  return { saved: true };
}

export async function listSavedMatchIds(uid: string): Promise<string[]> {
  const snap = await db().collection(EXT.saved).where('uid', '==', uid).limit(500).get().catch(() => null);
  return snap ? snap.docs.map((doc) => str(doc.data().matchId)) : [];
}

/* ------------------------------------------------------------------ */
/* Private match invitations (in-app, backend verified)                 */
/* ------------------------------------------------------------------ */

export interface MatchInviteView {
  id: string;
  matchId: string;
  matchTitle: string;
  token: string;
  uid: string;
  teamId: string;
  email: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedBy: string;
  createdAt: string | null;
  expiresAt: string | null;
}

function mapInvite(id: string, data: FirebaseFirestore.DocumentData): MatchInviteView {
  return {
    id,
    matchId: str(data.matchId),
    matchTitle: str(data.matchTitle),
    token: str(data.token),
    uid: str(data.uid),
    teamId: str(data.teamId),
    email: str(data.email),
    status: (['pending', 'accepted', 'revoked', 'expired'].includes(str(data.status)) ? str(data.status) : 'pending') as MatchInviteView['status'],
    invitedBy: str(data.invitedBy),
    createdAt: toIso(data.createdAt),
    expiresAt: toIso(data.expiresAt),
  };
}

export async function createMatchInvite(actor: MatchActor, matchId: string, input: MatchInviteInput): Promise<MatchInviteView> {
  assertAdmin(actor);
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const d = db();
  const ref = d.collection(EXT.invitations).doc();
  const token = randomBytes(18).toString('hex');
  const expiresAt = new Date(Date.now() + input.expiresInHours * 3_600_000);
  await ref.set({
    matchId,
    matchTitle: match.title,
    token,
    uid: input.uid ?? '',
    teamId: input.teamId ?? '',
    email: input.email ?? '',
    status: 'pending',
    invitedBy: actor.uid,
    createdAt: FieldValue.serverTimestamp(),
    expiresAt: new Date(expiresAt),
  });
  await writeMatchAudit(actor, 'match.invite.create', { matchId, targetId: input.uid || input.teamId || input.email });
  // Notify the invited user in-app (if uid provided) — deduped per invite.
  if (input.uid) {
    const reg = await import('./match_registration_service.js');
    await reg.notifyMatchUsers(matchId, `invite_${ref.id}`, 'Match invitation', `You were invited to “${match.title}”.`, [input.uid]);
  }
  return mapInvite(ref.id, (await ref.get()).data() ?? {});
}

export async function listMatchInvites(matchId: string): Promise<MatchInviteView[]> {
  const snap = await db().collection(EXT.invitations).where('matchId', '==', matchId).get();
  return snap.docs.map((doc) => mapInvite(doc.id, doc.data())).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function revokeMatchInvite(actor: MatchActor, inviteId: string): Promise<MatchInviteView> {
  assertAdmin(actor);
  const ref = db().collection(EXT.invitations).doc(inviteId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'invite_not_found', 'Invitation not found');
  await ref.update({ status: 'revoked', revokedAt: FieldValue.serverTimestamp() });
  await writeMatchAudit(actor, 'match.invite.revoke', { matchId: str(snap.data()?.matchId), targetId: inviteId });
  return mapInvite(inviteId, (await ref.get()).data() ?? {});
}

/** Validates an invitation for the signed-in user (by uid or token). */
export async function findValidInviteForMatch(matchId: string, uid: string, token?: string): Promise<boolean> {
  const d = db();
  let snap: FirebaseFirestore.QuerySnapshot;
  if (token) snap = await d.collection(EXT.invitations).where('matchId', '==', matchId).where('token', '==', token).limit(1).get();
  else snap = await d.collection(EXT.invitations).where('matchId', '==', matchId).where('uid', '==', uid).limit(10).get();
  const now = Date.now();
  return snap.docs.some((doc) => {
    const dd = doc.data();
    if (dd.status !== 'pending') return false;
    if (token) return true;
    const exp = toIso(dd.expiresAt);
    return !exp || Date.parse(exp) > now;
  });
}

export async function acceptMatchInvite(uid: string, token: string): Promise<MatchInviteView> {
  const d = db();
  const snap = await d.collection(EXT.invitations).where('token', '==', token).limit(1).get();
  if (snap.empty) throw new ApiError(404, 'invite_not_found', 'Invitation not found');
  const doc = snap.docs[0]!;
  const data = doc.data();
  if (data.status !== 'pending') throw new ApiError(409, 'invite_resolved', 'This invitation is no longer pending');
  const exp = toIso(data.expiresAt);
  if (exp && Date.parse(exp) <= Date.now()) {
    await doc.ref.update({ status: 'expired' });
    throw new ApiError(409, 'invite_expired', 'This invitation has expired');
  }
  if (data.uid && data.uid !== uid) {
    await doc.ref.update({ uid, acceptedBy: uid, acceptedAt: FieldValue.serverTimestamp() });
  } else {
    await doc.ref.update({ status: 'accepted', uid, acceptedBy: uid, acceptedAt: FieldValue.serverTimestamp() });
  }
  return mapInvite(doc.id, (await doc.ref.get()).data() ?? {});
}

/* ------------------------------------------------------------------ */
/* Advanced public filtering + sorting (real backend filtering)        */
/* ------------------------------------------------------------------ */

export interface MatchFiltersApplied {
  classification?: string;
  competitionType?: string;
  status?: string;
  categoryId?: string;
  gameMode?: string;
  map?: string;
  teamMode?: string;
  date?: string;
  when?: string;
  registration?: string;
  availableSlots?: string;
  unlimited?: string;
  visibility?: string;
  q?: string;
  sort?: string;
}

function matchStartsAt(match: MatchView): number {
  const { matchDate, startTime } = match.schedule;
  if (!matchDate || !startTime) return Number.MAX_SAFE_INTEGER;
  const t = /^\d{2}:\d{2}$/.test(startTime) ? startTime : startTime.slice(0, 5);
  const d = new Date(`${matchDate.slice(0, 10)}T${t}:00+05:45`);
  return Number.isNaN(d.getTime()) ? Number.MAX_SAFE_INTEGER : d.getTime();
}

/**
 * Public match search using the existing reusable engine, with real filters.
 * Visibility rules:
 *  - public matches are visible to everyone
 *  - private/hidden/invite_only matches are only visible to users who are
 *    registered, invited or admins (handled by `isVisibleToUser`)
 */
export async function searchMatchesForUser(
  uid: string,
  filter: MatchFilterQuery,
): Promise<{ matches: MatchView[]; nextCursor: string | null; total: number; applied: MatchFiltersApplied }> {
  const d = db();
  const pageSize = Math.min(Math.max(filter.limit ?? 15, 1), 50);
  // Reuse the existing public listing for the base set (all non-draft, non-archived).
  const base = await listPublicMatches({ status: filter.status, categoryId: filter.categoryId, q: filter.q, limit: 5000 });
  let list = base.matches;

  // Classification: eSports feed is ONLY esports matches; competitive feed excludes them.
  if (filter.classification === 'esports') list = list.filter((m) => m.classification === 'esports');
  if (filter.classification === 'competitive') list = list.filter((m) => m.classification === 'competitive');

  // eSports rank eligibility (one team per user — no teamId override).
  // A team is shown/eligible for a match when the match either accepts its category
  // (multi-rank `categoryIds`) or its tier is at/below the team's tier; admin overrides
  // (overrideTeamIds / allowlist) always win. This is enforced server-side and cannot
  // be bypassed by manual filters.
  if (filter.classification === 'esports') {
    const { loadCallerTeam, evaluateEligibility, ESPORTS_TIER_ORDER } = await import('./match_registration_service.js');
    const team = await loadCallerTeam(uid);
    if (!team) {
      // Users without a team may browse every eSports match; only REGISTRATION
      // requires a qualifying team (enforced by registerTeamForMatch).
    } else {
      list = list.filter((m) => {
        if (evaluateEligibility(m, team).eligible) return true;
        // Admin override always allows visibility/registration.
        if (m.eligibility?.overrideTeamIds?.includes(team.teamId)) return true;
        // Multi-category match: allowed categories include the team's category.
        if (!m.eligibility?.allTeams && m.eligibility?.categoryIds?.includes(team.categoryId)) return true;
        // Tier rule: the team's own tier and lower are visible.
        const matchTier = ESPORTS_TIER_ORDER[m.categoryId] ?? 0;
        const teamTier = ESPORTS_TIER_ORDER[team.categoryId] ?? 0;
        return matchTier <= teamTier;
      });
    }
  }

  // Visibility (private/hidden/invite-only require an invitation or registration or admin).
  const visible = await filterVisibleToUser(uid, list, filter.visibility);
  list = visible;

  if (filter.competitionType) list = list.filter((m) => m.competitionType === filter.competitionType);
  if (filter.gameMode) list = list.filter((m) => (m.config?.gameMode?.value ?? '') === filter.gameMode);
  if (filter.map) list = list.filter((m) => (m.config?.maps ?? []).some((mp) => mp.value === filter.map));
  if (filter.teamMode) list = list.filter((m) => (m.config?.team?.mode ?? '') === filter.teamMode);
  if (filter.registrationType) list = list.filter((m) => m.registrationType === filter.registrationType);

  const now = Date.now();
  if (filter.date) {
    const day = filter.date.slice(0, 10);
    list = list.filter((m) => (m.schedule.matchDate ?? '').slice(0, 10) === day);
  }
  if (filter.dateFrom) list = list.filter((m) => (m.schedule.matchDate ?? '') >= filter.dateFrom!);
  if (filter.dateTo) list = list.filter((m) => (m.schedule.matchDate ?? '') <= filter.dateTo!);
  if (filter.timeFrom) list = list.filter((m) => (m.schedule.startTime ?? '') >= filter.timeFrom!);
  if (filter.timeTo) list = list.filter((m) => (m.schedule.startTime ?? '') <= filter.timeTo!);
  if (filter.when === 'upcoming') list = list.filter((m) => m.status === 'active' && matchStartsAt(m) >= now);
  if (filter.when === 'playing') list = list.filter((m) => m.status === 'playing');
  if (filter.when === 'past') list = list.filter((m) => m.status === 'success' || m.status === 'expired');
  if (filter.registration === 'open') list = list.filter((m) => m.registrationOpen);
  if (filter.registration === 'closed') list = list.filter((m) => !m.registrationOpen);
  if (filter.availableSlots === 'true') {
    list = list.filter((m) => {
      const cap = m.roomCapacity;
      return cap === null || m.registeredTeams < cap;
    });
  }
  if (filter.unlimited === 'true') list = list.filter((m) => m.capacity?.unlimitedRegistrations !== false);
  if (filter.unlimited === 'false') list = list.filter((m) => m.capacity?.unlimitedRegistrations === false);
  if (filter.featured === 'true') list = list.filter((m) => m.featured);
  if (filter.q) {
    const needle = filter.q.toLowerCase();
    list = list.filter((m) => m.title.toLowerCase().includes(needle) || m.competitionType.toLowerCase().includes(needle) || str((m.organizer as Record<string, unknown>)?.name).toLowerCase().includes(needle));
  }

  // Sort
  const sort = filter.sort ?? 'recent';
  const joined = (m: MatchView) => m.registeredTeams + m.registeredPlayers;
  list = list.slice().sort((a, b) => {
    // Featured always pinned first.
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.featured && b.featured && a.featuredOrder !== b.featuredOrder) return a.featuredOrder - b.featuredOrder;
    if (sort === 'soon') return matchStartsAt(a) - matchStartsAt(b);
    if (sort === 'updated') return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    if (sort === 'most_joined') return joined(b) - joined(a);
    return (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? '');
  });

  const total = list.length;
  const cursor = decodeCursor(filter.cursor, (x): x is { v: 1; after: string } => typeof x === 'object' && x !== null && (x as { v?: number }).v === 1 && typeof (x as { after?: string }).after === 'string');
  let start = 0;
  if (cursor) {
    const idx = list.findIndex((m) => m.id === cursor.after);
    start = idx >= 0 ? idx + 1 : 0;
  }
  const page = list.slice(start, start + pageSize);
  const last = page[page.length - 1];
  return {
    matches: page,
    nextCursor: start + pageSize < list.length && last ? encodeCursor({ v: 1, after: last.id }) : null,
    total,
    applied: {
      classification: filter.classification,
      competitionType: filter.competitionType,
      status: filter.status,
      gameMode: filter.gameMode,
      map: filter.map,
      teamMode: filter.teamMode,
      when: filter.when,
      registration: filter.registration,
      q: filter.q,
      sort,
    },
  };
}

async function filterVisibleToUser(uid: string, list: MatchView[], visibilityFilter?: string): Promise<MatchView[]> {
  const restricted = list.filter((m) => m.visibility !== 'public');
  const publicMatches = list.filter((m) => m.visibility === 'public');
  if (restricted.length === 0) {
    if (visibilityFilter === 'private') return [];
    return publicMatches;
  }
  // Determine which restricted matches the user may see.
  const d = db();
  const allowedIds = new Set<string>();
  const userSnap = await d.collection('users').doc(uid).get();
  const role = str(userSnap.data()?.role);
  if (role === 'admin') {
    restricted.forEach((m) => allowedIds.add(m.id));
  } else {
    const regs = await d.collection(MATCH.registrations).where('leaderUid', '==', uid).get().catch(() => null);
    regs?.docs.forEach((doc) => allowedIds.add(str(doc.data().matchId)));
    const regsAll = await d.collection(MATCH.registrations).where('uid', '==', uid).get().catch(() => null);
    regsAll?.docs.forEach((doc) => allowedIds.add(str(doc.data().matchId)));
    const invites = await d.collection(EXT.invitations).where('uid', '==', uid).get().catch(() => null);
    invites?.docs.forEach((doc) => allowedIds.add(str(doc.data().matchId)));
    // Hidden private matches are only visible if invited or registered.
  }
  const visibleRestricted = restricted.filter((m) => {
    if (m.visibility === 'private') return allowedIds.has(m.id);
    if (m.visibility === 'hidden' || m.visibility === 'invite_only') return allowedIds.has(m.id);
    return false;
  });
  if (visibilityFilter === 'private') return visibleRestricted;
  return [...publicMatches, ...visibleRestricted];
}

/* ------------------------------------------------------------------ */
/* My Matches (all matches the authenticated user has joined)          */
/* ------------------------------------------------------------------ */

export interface MyMatchEntry {
  match: MatchView;
  registration: RegistrationView | null;
  /** Whether the user can see credentials for this match (leader or confirmed member). */
  canViewCredentials: boolean;
  /** Released room credentials for authorized users only (null when not released / not authorized). */
  roomId: string | null;
  roomPassword: string | null;
  /** True when credentials exist and are released (even if not authorized to see values). */
  credentialsReleased: boolean;
}

export async function listMyMatchesForUser(uid: string, query: { tab?: string; classification?: string; competitionType?: string; categoryId?: string; status?: string; q?: string; limit?: number }): Promise<{ entries: MyMatchEntry[]; total: number }> {
  const d = db();
  // Find every registration that belongs to this user (team leader, member snapshot, or individual).
  const [byLeader, byUid, memberDocs] = await Promise.all([
    d.collection(MATCH.registrations).where('leaderUid', '==', uid).get().catch(() => null),
    d.collection(MATCH.registrations).where('uid', '==', uid).get().catch(() => null),
    d.collection(MATCH.registrations).where('rosterUids', 'array-contains', uid).get().catch(() => null),
  ]);
  const regMap = new Map<string, RegistrationView>();
  const toReg = (doc: FirebaseFirestore.QueryDocumentSnapshot): RegistrationView => ({
    id: doc.id,
    matchId: str(doc.data().matchId),
    teamId: str(doc.data().teamId),
    teamIdCode: str(doc.data().teamIdCode),
    teamName: str(doc.data().teamName),
    leaderUid: str(doc.data().leaderUid),
    leaderName: str(doc.data().leaderName),
    status: (['confirmed', 'waitlisted', 'cancelled', 'pending', 'rejected', 'disqualified'].includes(str(doc.data().status)) ? str(doc.data().status) : 'confirmed') as RegistrationView['status'],
    teamSize: num(doc.data().teamSize) ?? 0,
    playerCount: num(doc.data().playerCount) ?? 0,
    roster: Array.isArray(doc.data().roster) ? doc.data().roster : [],
    createdAt: toIso(doc.data().createdAt),
    cancelledAt: toIso(doc.data().cancelledAt),
    cancelledBy: str(doc.data().cancelledBy) || null,
    notes: str(doc.data().notes),
    registrationType: doc.data().registrationType === 'individual' ? 'individual' : 'team',
    uid: str(doc.data().uid),
  });
  for (const snap of [byLeader, byUid, memberDocs]) {
    snap?.docs.forEach((doc) => regMap.set(doc.id, toReg(doc)));
  }
  // Also include any registration whose roster contains the user (fallback for older docs without rosterUids).
  const allRegs = regMap.size === 0 ? await d.collection(MATCH.registrations).get().catch(() => null) : null;
  if (allRegs) {
    allRegs.docs.forEach((doc) => {
      const roster = Array.isArray(doc.data().roster) ? (doc.data().roster as { uid: string }[]) : [];
      if (roster.some((p) => p.uid === uid) || str(doc.data().leaderUid) === uid || str(doc.data().uid) === uid) {
        regMap.set(doc.id, toReg(doc));
      }
    });
  }

  const entries: MyMatchEntry[] = [];
  const matchCache = new Map<string, MatchView | null>();
  const now = Date.now();
  for (const reg of Array.from(regMap.values())) {
    // Include cancelled/disqualified registrations too (history preserved) — only dedupe per match.
    if (matchCache.has(reg.matchId)) continue;
    const match = await getMatchView(reg.matchId);
    matchCache.set(reg.matchId, match);
    if (!match) continue; // deleted match — skip
    const team = match.classification;
    if (query.classification && team !== query.classification) continue;
    if (query.competitionType && match.competitionType !== query.competitionType) continue;
    if (query.categoryId && match.categoryId !== query.categoryId) continue;
    if (query.status && match.status !== query.status) continue;
    if (query.q && !match.title.toLowerCase().includes(query.q.toLowerCase())) continue;

    // Tab filter
    const tab = query.tab ?? 'all';
    const regStatus = reg.status;
    const isCancelled = regStatus === 'cancelled' || regStatus === 'rejected' || regStatus === 'disqualified';
    if (tab === 'all') {
      // Leaving a match removes it from My Matches (cancelled entries show only in the 'cancelled' tab).
      if (isCancelled) continue;
    } else if (tab === 'upcoming') {
      if (regStatus !== 'confirmed') continue;
      if (!(match.status === 'active' && matchStartsAt(match) >= now)) continue;
    } else if (tab === 'live') {
      if (match.status !== 'playing') continue;
    } else if (tab === 'waitlist') {
      if (regStatus !== 'waitlisted') continue;
    } else if (tab === 'pending') {
      if (regStatus !== 'pending') continue;
    } else if (tab === 'completed') {
      if (match.status !== 'success') continue;
    } else if (tab === 'cancelled') {
      if (!(regStatus === 'cancelled' || match.status === 'cancelled' || regStatus === 'disqualified' || regStatus === 'rejected')) continue;
    }

    const canViewCredentials = regStatus === 'confirmed' && (reg.leaderUid === uid || reg.uid === uid || reg.roster.some((p) => p.uid === uid));
    // Attach released room credentials for the card (only when authorized + released).
    let roomId: string | null = null;
    let roomPassword: string | null = null;
    let credentialsReleased = false;
    try {
      const { getMatchCredentialsForUser } = await import('./match_registration_service.js');
      const creds = await getMatchCredentialsForUser(uid, reg.matchId);
      credentialsReleased = creds.released === true;
      if (canViewCredentials && creds.released && creds.roomId) {
        roomId = creds.roomId;
        roomPassword = creds.roomPassword ?? null;
      }
    } catch {
      // Credentials are optional; never fail the My Matches listing because of them.
    }
    entries.push({ match, registration: reg, canViewCredentials, roomId, roomPassword, credentialsReleased });
  }

  entries.sort((a, b) => matchStartsAt(a.match) - matchStartsAt(b.match));
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 100);
  return { entries: entries.slice(0, limit), total: entries.length };
}

/* ------------------------------------------------------------------ */
/* Admin bulk notifications                                             */
/* ------------------------------------------------------------------ */

export async function adminBulkNotify(actor: MatchActor, matchId: string, input: { title: string; body: string; target: 'all_registered' | 'confirmed' | 'waitlisted' | 'teams' }): Promise<{ notified: number }> {
  assertAdmin(actor);
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const regs = await listMatchRegistrations(matchId);
  const set = new Set<string>();
  const collect = (rows: RegistrationView[]) => rows.forEach((r) => { if (r.leaderUid) set.add(r.leaderUid); if (r.uid) set.add(r.uid); r.roster.forEach((p) => set.add(p.uid)); });
  if (input.target === 'all_registered') collect([...regs.confirmed, ...regs.waitlisted]);
  if (input.target === 'confirmed') collect(regs.confirmed);
  if (input.target === 'waitlisted') collect(regs.waitlisted);
  if (input.target === 'teams') regs.confirmed.forEach((r) => { if (r.leaderUid) set.add(r.leaderUid); });
  const reg = await import('./match_registration_service.js');
  const key = `bulk_${Date.now()}`;
  await reg.notifyMatchUsers(matchId, key, input.title, input.body, Array.from(set));
  await writeMatchAudit(actor, 'match.bulk_notify', { matchId, newState: { title: input.title, target: input.target, count: set.size } });
  return { notified: set.size };
}

/* ------------------------------------------------------------------ */
/* Registration export (CSV data)                                       */
/* ------------------------------------------------------------------ */

export async function exportMatchRegistrations(matchId: string): Promise<{ rows: Record<string, string>[]; csv: string }> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const regs = await listMatchRegistrations(matchId);
  const rows: Record<string, string>[] = [];
  for (const r of [...regs.confirmed, ...regs.waitlisted, ...regs.cancelled]) {
    for (const p of r.roster) {
      rows.push({
        match: match.title,
        registrationStatus: r.status,
        registrationType: r.registrationType ?? 'team',
        teamName: r.teamName || '',
        teamIdCode: r.teamIdCode || '',
        leader: r.leaderName || '',
        username: p.username || '',
        ign: p.ign || '',
        gameUid: p.gameUid || '',
        role: p.role || '',
        joinedAt: r.createdAt || '',
      });
    }
  }
  if (rows.length === 0) {
    // Individual registrations without roster
    for (const r of [...regs.confirmed, ...regs.waitlisted, ...regs.cancelled]) {
      rows.push({ match: match.title, registrationStatus: r.status, registrationType: r.registrationType ?? 'team', teamName: r.teamName || '', teamIdCode: r.teamIdCode || '', leader: r.leaderName || '', username: r.uid || '', ign: '', gameUid: '', role: '', joinedAt: r.createdAt || '' });
    }
  }
  const headers = rows.length > 0 ? Object.keys(rows[0]!) : [];
  const escape = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h] ?? '')).join(','))].join('\n');
  return { rows, csv };
}

export { notifyUser, sendCommunityNotification };