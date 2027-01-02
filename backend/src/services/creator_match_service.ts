import { FieldValue } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import {
  MATCH,
  db,
  matchStartsAtMs,
  type MatchActor,
} from './match_common.js';
import type { CreateMatchInput, MatchResultInput } from '../schemas/match_schemas.js';
import { adminSaveResult, adminSetResultStatus, adminGetResult } from './match_result_report_service.js';
import { getMatchView, setMatchStatus, updateMatch, type MatchView } from './match_service.js';
import { listMatchRegistrations } from './match_registration_service.js';

/**
 * Creators Matches — any registered FFx Axis user can host their own match.
 *
 * Implemented as a thin ownership layer on top of the EXISTING match engine:
 *  - Every creator match is forced to `classification: 'creator'`, `createdByUid`
 *    and `ownerUid` = creator. It can never be placed in eSports / competitive.
 *  - Creators may only submit the admin-configured fields (see creator config).
 *  - Edit / status / result operations are owner-gated on the backend.
 *  - Registration, team locks, the 60-minute leave rule and results all reuse the
 *    existing match services unchanged.
 */

const CREATOR_CONFIG_DOC = 'creatorMatchConfig';

export interface CreatorMatchConfig {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, { enabled: boolean; required: boolean; label?: string }>;
  requireApproval: boolean;
}

export const DEFAULT_CREATOR_FIELDS: Record<string, { enabled: boolean; required: boolean; label?: string }> = {
  title: { enabled: true, required: true, label: 'Match title' },
  description: { enabled: true, required: true, label: 'Description' },
  coverImageUrl: { enabled: true, required: false, label: 'Banner / cover image' },
  competitionType: { enabled: true, required: true, label: 'Match type' },
  gameMode: { enabled: true, required: false, label: 'Match format' },
  map: { enabled: true, required: false, label: 'Map' },
  teamMode: { enabled: true, required: false, label: 'Team mode' },
  registrationType: { enabled: true, required: true, label: 'Registration (Solo / Duo / Squad)' },
  maxPlayers: { enabled: true, required: false, label: 'Max participants' },
  maxTeams: { enabled: true, required: false, label: 'Max teams' },
  matchDate: { enabled: true, required: true, label: 'Match date' },
  startTime: { enabled: true, required: true, label: 'Start time' },
  registrationClosesAt: { enabled: true, required: false, label: 'Registration deadline' },
  rulesText: { enabled: true, required: false, label: 'Rules & instructions' },
  announcement: { enabled: true, required: false, label: 'Announcement' },
};

/**
 * Pure validation of a creator's match input against the admin config.
 * Returns an error-code+message if invalid, or null if OK.
 */
export function validateCreatorInput(
  config: CreatorMatchConfig,
  input: Record<string, unknown>,
): { code: string; message: string } | null {
  for (const key of Object.keys(config.fields)) {
    const f = config.fields[key];
    if (!f) continue;
    const value = input[key];
    const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    if (f.enabled === false && value !== undefined && !empty) {
      return { code: 'field_disabled', message: `The field "${key}" is not available for creator matches.` };
    }
    if (f.required && empty) {
      return { code: 'field_required', message: `"${f.label ?? key}" is required.` };
    }
  }
  const type = String(input.competitionType ?? '').trim();
  if (!config.allowedTypes.includes(type)) {
    return { code: 'invalid_type', message: `Match type "${type}" is not allowed for creator matches.` };
  }
  return null;
}

export async function getCreatorMatchConfig(): Promise<CreatorMatchConfig> {
  const snap = await db().collection('matchSettings').doc(CREATOR_CONFIG_DOC).get().catch(() => null);
  const d = (snap?.exists ? snap.data() : {}) ?? {};
  return {
    enabled: d.enabled !== false,
    allowedTypes: Array.isArray(d.allowedTypes) && d.allowedTypes.length > 0 ? d.allowedTypes : ['fun', 'giveaway'],
    fields: { ...DEFAULT_CREATOR_FIELDS, ...(d.fields ?? {}) },
    requireApproval: d.requireApproval === true,
  };
}

export async function setCreatorMatchConfig(patch: Partial<CreatorMatchConfig>): Promise<CreatorMatchConfig> {
  const ref = db().collection('matchSettings').doc(CREATOR_CONFIG_DOC);
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.enabled !== undefined) update.enabled = patch.enabled;
  if (patch.allowedTypes !== undefined) update.allowedTypes = patch.allowedTypes;
  if (patch.fields !== undefined) update.fields = { ...DEFAULT_CREATOR_FIELDS, ...patch.fields };
  if (patch.requireApproval !== undefined) update.requireApproval = patch.requireApproval;
  await ref.set(update, { merge: true });
  return getCreatorMatchConfig();
}

/** Per-user creation permission (admin can disable a user). */
export async function isCreatorAllowed(uid: string): Promise<boolean> {
  const doc = await db().collection('users').doc(uid).get().catch(() => null);
  if (!doc?.exists) return false;
  const d = doc.data() ?? {};
  if (d.isActive === false || d.banned === true) return false;
  if (d.creatorMatchesDisabled === true) return false;
  return true;
}

export async function setCreatorPermission(uid: string, allowed: boolean): Promise<void> {
  const ref = db().collection('users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'user_not_found', 'User not found');
  await ref.update({ creatorMatchesDisabled: !allowed, updatedAt: FieldValue.serverTimestamp() });
}

/** Asserts the actor owns the creator match (or is an admin). */
export async function assertCreatorOwnsMatch(actor: { uid: string; role?: string }, matchId: string): Promise<MatchView> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const raw = (match as unknown as { createdByUid?: string; ownerUid?: string; classification?: string });
  const isCreatorMatch = raw.classification === 'creator';
  if (!isCreatorMatch) {
    if (actor.role === 'admin') return match;
    throw new ApiError(403, 'forbidden', 'Only the match creator or an admin can manage this match.');
  }
  const owner = raw.ownerUid || raw.createdByUid || '';
  if (actor.uid !== owner && actor.role !== 'admin') {
    throw new ApiError(403, 'not_match_owner', 'You can only manage matches you created.');
  }
  return match;
}

/**
 * Creates a creator-owned match. The backend FORCES classification='creator'
 * and ignores any attempt by the creator to pick eSports/competitive categories.
 */
export async function createCreatorMatch(
  creatorUid: string,
  input: Record<string, unknown>,
): Promise<MatchView> {
  const config = await getCreatorMatchConfig();
  if (!config.enabled) {
    throw new ApiError(403, 'creator_matches_disabled', 'Creator match creation is currently disabled.');
  }
  if (!(await isCreatorAllowed(creatorUid))) {
    throw new ApiError(403, 'creator_matches_disabled', 'You are not allowed to create matches.');
  }

  // Enforce admin-configured fields: drop fields admin disabled; require required ones.
  const vErr = validateCreatorInput(config, input);
  if (vErr) throw new ApiError(400, vErr.code, vErr.message);
  const competitionType = String(input.competitionType ?? '').trim();

  const registrationType = input.registrationType === 'individual' ? 'individual' : 'team';
  const teamMode = String(input.teamMode ?? '').trim().toLowerCase() || (registrationType === 'team' ? 'squad' : 'solo');
  const teamPlayers = teamMode === 'duo' ? 2 : teamMode === 'squad' ? 4 : 1;

  const schedule = {
    matchDate: input.matchDate ? String(input.matchDate) : null,
    startTime: String(input.startTime ?? ''),
    endTime: '',
    timezone: 'Asia/Kathmandu',
  };

  const status = config.requireApproval ? 'draft' : 'active';

  const createInput = {
    title: String(input.title ?? 'Creator Match').trim(),
    description: String(input.description ?? ''),
    coverImageUrl: String(input.coverImageUrl ?? ''),
    galleryUrls: [],
    videoUrl: '',
    categoryId: 'creator',
    categoryName: 'Creators Matches',
    competitionType,
    classification: 'creator',
    schedule,
    registrationType,
    maxPlayers: input.maxPlayers != null ? Number(input.maxPlayers) : null,
    approvalMode: 'auto',
    capacity: {
      unlimitedRegistrations: input.maxTeams == null,
      maxRegisteredTeams: input.maxTeams != null ? Number(input.maxTeams) : null,
      roomCapacity: null,
      waitlist: false,
      registrationOpensAt: null,
      registrationClosesAt: input.registrationClosesAt ? String(input.registrationClosesAt) : null,
      allowCancel: true,
    },
    eligibility: { allTeams: true, categoryIds: [], minTeamMembers: null, maxTeamMembers: null, requireFreeFireProfile: false, customRequirements: '' },
    rulesText: String(input.rulesText ?? ''),
    status,
    visibility: 'public',
    logoUrl: '',
    featured: false,
    featuredOrder: 0,
    announcements: input.announcement ? [{ id: 'creator', title: 'Announcement', body: String(input.announcement), pinned: true }] : [],
    registrationEnabled: true,
    config: { team: { players: teamPlayers }, gameMode: String(input.gameMode ?? ''), map: String(input.map ?? ''), teamMode },
  };

  // Reuse the existing match creation path with an elevated actor for the write,
  // then stamp ownership. (createMatch asserts admin; we bypass via internal flag.)
  const match = await createMatchAsSystem(creatorUid, createInput);
  // Persist creator ownership + forced creator classification.
  await db().collection(MATCH.matches).doc(match.id).update({
    classification: 'creator',
    ownerUid: creatorUid,
    createdByUid: creatorUid,
    creatorName: await displayName(creatorUid),
    categoryId: 'creator',
    categoryName: 'Creators Matches',
    updatedAt: FieldValue.serverTimestamp(),
  });
  return (await getMatchView(match.id))!;
}

async function displayName(uid: string): Promise<string> {
  const doc = await db().collection('users').doc(uid).get().catch(() => null);
  const d = doc?.data() ?? {};
  return String(d.username || d.realName || 'Player');
}

/** Internal: call createMatch as the REAL creator (non-admin) — createMatch now allows a creator
 *  to create ONLY creator matches (classification forced to 'creator'). */
async function createMatchAsSystem(creatorUid: string, input: Record<string, unknown>): Promise<MatchView> {
  const mod = await import('./match_service.js');
  const creatorActor: MatchActor = { uid: creatorUid, email: '', role: 'user' };
  const created = await mod.createMatch(creatorActor, { ...input, classification: 'creator' } as unknown as CreateMatchInput);
  return created;
}

/** Update a creator-owned match (owner-only, admin-allowed fields only). */
export async function updateCreatorMatch(creatorUid: string, matchId: string, input: Record<string, unknown>): Promise<MatchView> {
  await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const config = await getCreatorMatchConfig();
  const patch: Record<string, unknown> = {};
  const setIf = (key: string, target: string, transform?: (v: unknown) => unknown) => {
    if (input[key] === undefined) return;
    if (config.fields[key]?.enabled === false) {
      throw new ApiError(400, 'field_disabled', `The field "${key}" is not available for creator matches.`);
    }
    patch[target] = transform ? transform(input[key]) : input[key];
  };
  setIf('title', 'title');
  setIf('description', 'description');
  setIf('coverImageUrl', 'coverImageUrl');
  setIf('rulesText', 'rulesText');
  if (input.competitionType !== undefined) {
    if (!config.allowedTypes.includes(String(input.competitionType))) {
      throw new ApiError(400, 'invalid_type', 'That match type is not allowed for creator matches.');
    }
    patch.competitionType = input.competitionType;
  }
  if (input.matchDate !== undefined || input.startTime !== undefined) {
    const m = await getMatchView(matchId);
    patch.schedule = {
      ...(m as unknown as { schedule?: Record<string, unknown> }).schedule,
      ...(input.matchDate !== undefined ? { matchDate: input.matchDate } : {}),
      ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
    };
  }
  if (Object.keys(patch).length === 0) {
    return (await getMatchView(matchId))!;
  }
  const match = await updateMatch({ uid: creatorUid, role: 'user' }, matchId, patch as never);
  return match;
}

/** Creator sets their match status (cancel / complete / archive) — owner only, with
 *  strict transition rules: can cancel only BEFORE start; an Expired match can never
 *  be cancelled/reactivated but can be finalised Successful. */
export async function setCreatorMatchStatus(creatorUid: string, matchId: string, status: 'cancelled' | 'success' | 'archived', reason = ''): Promise<MatchView> {
  const match = await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const current = String((match as unknown as { status?: string }).status ?? '');
  if (!['cancelled', 'success', 'archived'].includes(status)) {
    throw new ApiError(400, 'invalid_status', 'Creators can only cancel, complete or archive their match.');
  }
  if (status === 'cancelled') {
    if (current === 'expired') throw new ApiError(409, 'expired_cannot_cancel', 'An expired match cannot be cancelled.');
    if (current === 'success' || current === 'cancelled') throw new ApiError(409, 'final_status', 'This match is already finalised.');
    // Cancel only BEFORE the scheduled start time (server-authoritative).
    const sch = (match as unknown as { schedule?: { matchDate?: string | null; startTime?: string } }).schedule ?? {};
    const startsAt = matchStartsAtMs({ matchDate: sch.matchDate ?? null, startTime: sch.startTime ?? '' });
    if (startsAt !== null && Date.now() >= startsAt) {
      throw new ApiError(409, 'start_passed', 'The match has started — it can no longer be cancelled.');
    }
    return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'cancelled', reason);
  }
  if (status === 'success') {
    if (current === 'cancelled') throw new ApiError(409, 'cancelled_final', 'A cancelled match cannot be completed.');
    // Both Ongoing (playing) and Expired can be finalised Successful.
    return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'success', reason);
  }
  // archive
  return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'archived', reason);
}

/** Creator publishes a result (winner team or custom title/description/image). */
export async function publishCreatorResult(
  creatorUid: string,
  matchId: string,
  input: MatchResultInput,
): Promise<unknown> {
  await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const actor: MatchActor = { uid: creatorUid, role: 'user' };
  await adminSaveResult(actor, matchId, input);
  return adminSetResultStatus(actor, matchId, 'publish', 'Published by creator');
}

export async function getCreatorResult(matchId: string) {
  return adminGetResult(matchId);
}

/** Creators' own matches (any status), newest first. */
export async function listCreatorMatches(creatorUid: string): Promise<MatchView[]> {
  const snap = await db()
    .collection(MATCH.matches)
    .where('ownerUid', '==', creatorUid)
    .get()
    .catch(() => null);
  const docs = snap?.docs ?? [];
  const ids = docs.map((d) => d.id);
  const views = await Promise.all(ids.map((id) => getMatchView(id).catch(() => null)));
  return views
    .filter((m): m is MatchView => Boolean(m))
    .sort((a, b) => String((b as unknown as { createdAt?: string }).createdAt ?? '').localeCompare(String((a as unknown as { createdAt?: string }).createdAt ?? '')));
}

export async function getCreatorMatchRegistrations(matchId: string) {
  return listMatchRegistrations(matchId);
}

/** Public Creator Matches listing for the dedicated section. */
export async function listPublicCreatorMatches(limit = 30): Promise<MatchView[]> {
  const { listPublicMatches } = await import('./match_service.js');
  // creator classification list (public feed).
  const page = await listPublicMatches({ status: 'active', limit } as never).catch(() => ({ matches: [] as MatchView[] }));
  const all = [...(page.matches ?? [])];
  // Also pull recently completed creator matches so results are visible.
  const done = await listPublicMatches({ status: 'success', limit } as never).catch(() => ({ matches: [] as MatchView[] }));
  all.push(...(done.matches ?? []));
  return all
    .filter((m) => String((m as unknown as { classification?: string }).classification) === 'creator')
    .sort((a, b) => String((b as unknown as { publishedAt?: string; createdAt?: string }).publishedAt ?? (b as unknown as { createdAt?: string }).createdAt ?? '').localeCompare(String((a as unknown as { publishedAt?: string; createdAt?: string }).publishedAt ?? (a as unknown as { createdAt?: string }).createdAt ?? '')));
}
