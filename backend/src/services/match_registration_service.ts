import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { decryptSecret, encryptSecret, type EncryptedValue } from '../lib/match_crypto.js';
import { notifyUser } from '../realtime/chat_gateway.js';
import { sendCommunityNotification } from './community_notifications.js';
import { getPublicPlayerProfile } from './player_search.js';
import {
  MATCH,
  DEFAULT_MATCH_CONFLICT_WINDOW_MINUTES,
  db,
  matchStartsAtMs,
  num,
  nowIso,
  str,
  toIso,
  writeMatchAudit,
  type MatchActor,
} from './match_common.js';
import { describeEligibility } from './match_eligibility_text.js';
import { getMatchView, listMatchCategories, type MatchView } from './match_service.js';
import type { CredentialsInput } from '../schemas/match_schemas.js';

/* ------------------------------------------------------------------ */
/* Time conflict window (configurable via env, default 60 minutes)    */
/* ------------------------------------------------------------------ */

export function matchConflictWindowMs(): number {
  const raw = process.env.MATCH_CONFLICT_WINDOW_MINUTES;
  const minutes = raw ? Number(raw) : NaN;
  const effective = Number.isFinite(minutes) && minutes >= 0 ? minutes : DEFAULT_MATCH_CONFLICT_WINDOW_MINUTES;
  return effective * 60 * 1000;
}

/** Returns the conflicting registration, or null when there is no time conflict. */
export function hasTimeConflict(
  targetStartsAt: number | null,
  others: { matchId: string; startsAt: number | null }[],
): { matchId: string } | null {
  if (targetStartsAt === null) return null;
  const windowMs = matchConflictWindowMs();
  for (const other of others) {
    if (other.startsAt === null) continue;
    if (Math.abs(other.startsAt - targetStartsAt) <= windowMs) return { matchId: other.matchId };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Team helpers (reuse the existing Team System)                       */
/* ------------------------------------------------------------------ */

export interface RegisteredTeamSnapshotPlayer {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  avatar: string;
  role: 'leader' | 'member';
}

export interface TeamContext {
  teamId: string;
  teamIdCode: string;
  teamName: string;
  teamBio: string;
  teamStatus: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  leaderUid: string;
  memberCount: number;
  leaderUidMatchesCaller: boolean;
  roster: RegisteredTeamSnapshotPlayer[];
}

/** Loads the caller's active team (existing team system) for registration.
 *  When `teamId` is provided, loads that specific team only if the caller is an active member. */
export async function loadCallerTeam(uid: string, teamId?: string): Promise<TeamContext | null> {
  const d = db();
  let resolvedTeamId = '';
  if (teamId) {
    // Verify active membership for the selected team (multi-team selector).
    const memberSnap = await d.collection('esportsTeamMembers').doc(`${teamId}__${uid}`).get().catch(() => null);
    let memberData = memberSnap?.exists ? memberSnap.data() : null;
    if (!memberData) {
      const alt = await d.collection('esportsTeamMembers').where('teamId', '==', teamId).where('uid', '==', uid).get().catch(() => null);
      memberData = alt?.docs[0]?.data() ?? null;
    }
    if (!memberData || memberData.status !== 'active') return null;
    resolvedTeamId = teamId;
  } else {
    const pointer = await d.collection('esportsUserTeam').doc(uid).get();
    const pointerTeamId = pointer.exists ? str(pointer.data()?.teamId) : '';
    resolvedTeamId = pointerTeamId;
    if (!resolvedTeamId) {
      const memberships = await d.collection('esportsTeamMembers').where('uid', '==', uid).where('status', '==', 'active').limit(1).get();
      if (memberships.empty) return null;
      resolvedTeamId = str(memberships.docs[0]!.data().teamId);
    }
  }
  const teamDoc = await d.collection('esportsTeams').doc(resolvedTeamId).get();
  if (!teamDoc.exists) return null;
  const team = teamDoc.data() ?? {};
  if (team.status === 'deleted') return null;

  const membersSnap = await d.collection('esportsTeamMembers').where('teamId', '==', resolvedTeamId).get();
  const active = membersSnap.docs
    .map((doc) => doc.data())
    .filter((data) => data.status === 'active')
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'leader' ? -1 : 1));

  const players = await Promise.all(
    active.map(async (m) => {
      const uidM = str(m.uid);
      const p = await getPublicPlayerProfile(uidM).catch(() => null);
      return {
        uid: uidM,
        username: p?.username ?? '',
        realName: p?.realName ?? '',
        ign: p?.ign ?? '',
        gameUid: p?.gameUid ?? '',
        avatar: p?.avatar ?? '',
        role: m.role === 'leader' ? ('leader' as const) : ('member' as const),
      };
    }),
  );

  // Leader derived from team leaderUid or membership role.
  const leaderUid = str(team.leaderUid) || players.find((p) => p.role === 'leader')?.uid || '';
  return {
    teamId: resolvedTeamId,
    teamIdCode: str(team.teamIdCode),
    teamName: str(team.name),
    teamBio: str(team.bio),
    teamStatus: str(team.status, 'active'),
    categoryId: str(team.categoryId),
    categoryName: str(team.categoryName),
    ranking: num(team.ranking),
    leaderUid,
    memberCount: active.length,
    leaderUidMatchesCaller: leaderUid === uid,
    roster: players,
  };
}

/* ------------------------------------------------------------------ */
/* Eligibility engine                                                  */
/* ------------------------------------------------------------------ */

export interface EligibilityResult {
  eligible: boolean;
  reason: string | null;
}

/** Cached map of the Team System category id → category name. */
const categoryNames = new Map<string, string>();
let categoryNamesLoadedAt = 0;
const categoryOrders = new Map<string, number>();

/** Tier order for eSports categories (Normal=0 ... Nepal Best=4), from esportsTeamCategories. */
export const ESPORTS_TIER_ORDER: Record<string, number> = { normal: 0, mtn: 1, htn: 2, 'true-adam': 3, 'nepal-best': 4 };

export function esportsTierOf(categoryId: string): number {
  if (categoryId in ESPORTS_TIER_ORDER) return ESPORTS_TIER_ORDER[categoryId]!;
  if (categoryOrders.has(categoryId)) return categoryOrders.get(categoryId)!;
  return 0;
}

async function loadCategoryNames(): Promise<Map<string, string>> {
  if (categoryNames.size > 0 && Date.now() - categoryNamesLoadedAt < 60_000) return categoryNames;
  try {
    const snap = await db().collection('esportsTeamCategories').get();
    snap.docs.forEach((doc) => {
      categoryNames.set(doc.id, str(doc.data().name, doc.id));
      const order = num(doc.data().order);
      if (order !== null) categoryOrders.set(doc.id, order);
    });
    // Also make sure the match category ids resolve to tier order (matchCategories).
    const matchCats = await db().collection('matchCategories').get();
    matchCats.docs.forEach((doc) => {
      if (!categoryNames.has(doc.id)) categoryNames.set(doc.id, str(doc.data().name, doc.id));
    });
    categoryNamesLoadedAt = Date.now();
  } catch {
    // best effort
  }
  return categoryNames;
}

function matchCategoryName(id: string): string {
  return categoryNames.get(id) ?? id;
}

/** Pure function so it can be unit-tested and reused by any competition type. */
export function evaluateEligibility(
  match: MatchView,
  team: TeamContext | null,
): EligibilityResult {
  if (!team) return { eligible: false, reason: 'You need an active team in the Normal section to register.' };
  if (team.teamStatus !== 'active') return { eligible: false, reason: `Your team is currently ${team.teamStatus} and cannot register.` };

  const el = match.eligibility;
  // Admin override: an explicitly allowed team skips the other eligibility rules
  // (still requires an active team and a valid leader—checked by the caller).
  if (el.overrideTeamIds?.includes(team.teamId)) {
    return { eligible: true, reason: null };
  }
  // eSports tier rule: a team can only join matches at or below its own tier
  // (Normal team cannot join MTN/HTN etc.). Skipped for competitive matches.
  // For multi-category matches (explicit categoryIds), the allowed categories are
  // authoritative: membership in them wins over the single-category tier check.
  if (match.classification === 'esports') {
    const multiCategory = !el.allTeams && el.categoryIds.length > 0;
    if (multiCategory && el.categoryIds.includes(team.categoryId)) {
      // eligible by category allowlist
    } else {
      const matchTier = esportsTierOf(match.categoryId);
      const teamTier = esportsTierOf(team.categoryId);
      if (matchTier > teamTier) {
        const matchCatName = match.categoryName || matchCategoryName(match.categoryId);
        return {
          eligible: false,
          reason: `Your team is in ${team.categoryName || 'Normal'}. Only teams in ${matchCatName} or higher can join this ${matchCatName} match.`,
        };
      }
    }
  }
  if (!el.allTeams) {
    if (el.categoryIds.length === 0) {
      // no category restriction configured but not allTeams → treat as all
    } else if (!el.categoryIds.includes(team.categoryId)) {
      const allowed = el.categoryIds.map((id) => matchCategoryName(id)).join(', ');
      return {
        eligible: false,
        reason: `Only teams from ${allowed || 'eligible categories'} can enter this match.`,
      };
    }
  }
  if (el.blocklistTeamIds?.includes(team.teamId)) {
    return { eligible: false, reason: 'Your team is not permitted to register for this match.' };
  }
  if (el.allowlistTeamIds?.length > 0 && !el.allowlistTeamIds.includes(team.teamId)) {
    return { eligible: false, reason: 'This match is invitation-only for selected teams.' };
  }
  if (el.minTeamRanking !== null && el.minTeamRanking > 0) {
    if (team.ranking === null || team.ranking < el.minTeamRanking) {
      return { eligible: false, reason: `Your team must be ranked #${el.minTeamRanking} or better to enter.` };
    }
  }
  if (el.maxTeamRanking !== null && team.ranking !== null && team.ranking > el.maxTeamRanking) {
    return { eligible: false, reason: `Only teams ranked up to #${el.maxTeamRanking} can enter.` };
  }
  if (el.minTeamMembers !== null && team.memberCount < el.minTeamMembers) {
    return { eligible: false, reason: `Your team needs at least ${el.minTeamMembers} active members.` };
  }
  if (el.maxTeamMembers !== null && team.memberCount > el.maxTeamMembers) {
    return { eligible: false, reason: `Your team has too many members (max ${el.maxTeamMembers}).` };
  }
  if (el.requireFreeFireProfile) {
    const missing = team.roster.find((p) => !p.ign || !p.gameUid || !p.username);
    if (missing) return { eligible: false, reason: 'All team members must have a complete FFx Axis gaming profile (IGN + UID).' };
  }
  // Team size must satisfy the match's configured squad size.
  const requiredSize = match.config?.team?.players ?? 4;
  if (team.memberCount < requiredSize) {
    return { eligible: false, reason: `Your team needs ${requiredSize} active players to register for this match.` };
  }
  return { eligible: true, reason: null };
}

/** Public registration view for the caller (does the caller's team qualify?). */
export async function getRegistrationEligibility(uid: string, matchId: string, teamId?: string): Promise<{
  matchId: string;
  eligible: boolean;
  reason: string | null;
  registered: boolean;
  requirements: string[];
  registrationType?: 'team' | 'individual';
  team: { teamId: string; teamIdCode: string; teamName: string; memberCount: number; categoryName?: string; ranking?: number | null } | null;
}> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const names = await loadCategoryNames();
  const requirements = describeEligibility(match.eligibility, names, match.config?.team?.players ?? 4);
  // Individual matches: eligibility comes from the user's own profile.
  if (match.registrationType === 'individual') {
    const indiv = await getIndividualEligibility(uid, matchId);
    const team = await loadCallerTeam(uid);
    return {
      matchId,
      eligible: indiv.eligible,
      reason: indiv.reason,
      registered: indiv.registered,
      requirements,
      team: team ? { teamId: team.teamId, teamIdCode: team.teamIdCode, teamName: team.teamName, memberCount: team.memberCount, categoryName: team.categoryName, ranking: team.ranking } : null,
      registrationType: 'individual',
    };
  }
  const team = await loadCallerTeam(uid, teamId);
  if (!team) return { matchId, eligible: false, reason: teamId ? 'You are not an active member of that team.' : 'You need an active team to register for a match.', registered: false, requirements, team: null, registrationType: 'team' };
  if (!team.leaderUidMatchesCaller) {
    return { matchId, eligible: false, reason: 'Only the team leader can register this team.', registered: false, requirements, team: { teamId: team.teamId, teamIdCode: team.teamIdCode, teamName: team.teamName, memberCount: team.memberCount }, registrationType: 'team' };
  }
  const el = evaluateEligibility(match, team);
  const regDoc = await db().collection(MATCH.registrations).doc(registrationDocId(matchId, team.teamId)).get();
  const registered = regDoc.exists && ['confirmed', 'waitlisted', 'pending'].includes(str(regDoc.data()?.status));
  let reason = el.reason;
  if (match.visibility === 'hidden' || match.visibility === 'invite_only') {
    const ext = await import('./match_extension_service.js');
    const invited = await ext.findValidInviteForMatch(matchId, uid) || match.eligibility.allowlistTeamIds?.includes(team.teamId) === true;
    if (!invited && !registered) {
      return { matchId, eligible: false, reason: 'This is a private match. A valid invitation is required.', registered, requirements, team: { teamId: team.teamId, teamIdCode: team.teamIdCode, teamName: team.teamName, memberCount: team.memberCount, categoryName: team.categoryName, ranking: team.ranking }, registrationType: 'team' };
    }
  }
  if (el.eligible && !match.registrationOpen && !registered) {
    reason = match.status !== 'active' ? 'Registration is closed for this match.' : 'Registration is not open right now.';
  }
  return {
    matchId,
    eligible: el.eligible && (match.registrationOpen || registered),
    reason,
    registered,
    requirements,
    team: { teamId: team.teamId, teamIdCode: team.teamIdCode, teamName: team.teamName, memberCount: team.memberCount, categoryName: team.categoryName, ranking: team.ranking },
    registrationType: 'team',
  };
}

/* ------------------------------------------------------------------ */
/* Leave / cancellation window                                          */
/* ------------------------------------------------------------------ */

/** Parses a match's start time (Nepal +05:45). Returns ms or null. */
export function matchStartMs(match: { schedule: { matchDate: string | null; startTime: string } }): number | null {
  const { matchDate, startTime } = match.schedule;
  if (!matchDate || !startTime) return null;
  const time = /^\d{2}:\d{2}$/.test(startTime) ? startTime : startTime.slice(0, 5);
  const d = new Date(`${matchDate.slice(0, 10)}T${time}:00+05:45`);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** Leave/registration-cancel is only allowed before 60 minutes of match start. */
export const LEAVE_WINDOW_MS = 60 * 60 * 1000;

/** True when leaving is still allowed (before the 60-minute cutoff and before start). */
export function canLeaveMatch(match: { status: string; schedule: { matchDate: string | null; startTime: string } }): { allowed: boolean; reason: string | null } {
  if (match.status === 'playing' || match.status === 'success' || match.status === 'expired' || match.status === 'cancelled') {
    return { allowed: false, reason: 'This match has already started or ended — you can no longer leave.' };
  }
  const start = matchStartMs(match);
  if (start !== null && Date.now() >= start - LEAVE_WINDOW_MS) {
    return { allowed: false, reason: 'You can only leave before 60 minutes of the match start time.' };
  }
  return { allowed: true, reason: null };
}

function assertLeaveAllowed(match: { status: string; schedule: { matchDate: string | null; startTime: string } }): void {
  const res = canLeaveMatch(match);
  if (!res.allowed) throw new ApiError(409, 'leave_window_closed', res.reason ?? 'You can no longer leave this match.');
}

/* ------------------------------------------------------------------ */
/* Registration (atomic, captain-only, roster snapshot)                */
/* ------------------------------------------------------------------ */

function registrationDocId(matchId: string, teamId: string): string {
  return `${matchId}__${teamId}`;
}

export interface RegistrationView {
  id: string;
  matchId: string;
  teamId: string;
  teamIdCode: string;
  teamName: string;
  leaderUid: string;
  leaderName: string;
  status: 'confirmed' | 'waitlisted' | 'cancelled' | 'pending' | 'rejected' | 'disqualified';
  /** 'team' (Team System) or 'individual' (user profile). */
  registrationType: 'team' | 'individual';
  /** User id for individual registrations. */
  uid: string;
  /** Squad size at the time of registration. */
  teamSize: number;
  playerCount: number;
  roster: RegisteredTeamSnapshotPlayer[];
  createdAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  notes: string;
}

function mapRegistration(id: string, data: FirebaseFirestore.DocumentData): RegistrationView {
  const status = ['confirmed', 'waitlisted', 'cancelled', 'pending', 'rejected', 'disqualified'].includes(str(data.status))
    ? (str(data.status) as RegistrationView['status'])
    : 'confirmed';
  return {
    id,
    matchId: str(data.matchId),
    teamId: str(data.teamId),
    teamIdCode: str(data.teamIdCode),
    teamName: str(data.teamName),
    leaderUid: str(data.leaderUid),
    leaderName: str(data.leaderName),
    status,
    registrationType: data.registrationType === 'individual' ? 'individual' : 'team',
    uid: str(data.uid),
    teamSize: num(data.teamSize) ?? (Array.isArray(data.roster) ? data.roster.length : 0),
    playerCount: num(data.playerCount) ?? 0,
    roster: Array.isArray(data.roster) ? (data.roster as RegisteredTeamSnapshotPlayer[]) : [],
    createdAt: toIso(data.createdAt),
    cancelledAt: toIso(data.cancelledAt),
    cancelledBy: str(data.cancelledBy) || null,
    notes: str(data.notes),
  };
}

async function notifyMatch(uid: string, title: string, body: string, matchId: string, key = '', classification = 'esports'): Promise<void> {
  // Live in-app event via the existing realtime gateway.
  notifyUser(uid, { type: 'match', event: 'notification', title, body, matchId });
  // FCM push — respects the user's notification preferences (category from the key/title).
  const prefs = await import('./notification_prefs.js');
  const category = prefs.matchNotificationCategory(key, title, classification);
  void prefs
    .sendPushToUser(uid, {
      title,
      body,
      category,
      channel: 'matches',
      data: { type: 'match', matchId, event: 'notification' },
    })
    .catch(() => undefined);
  // Also push a realtime counters event to all connected clients.
  notifyUser(uid, { type: 'match:counters', matchId });
}

export interface RegisterTeamResult {
  registration: RegistrationView;
  match: {
    id: string;
    registeredTeams: number;
    registeredPlayers: number;
    waitlistedTeams: number;
    roomCapacity: number | null;
    registrationOpen: boolean;
    status: string;
  };
}

export async function registerTeamForMatch(uid: string, matchId: string, inviteToken?: string, teamId?: string, selectedPlayerUids?: string[]): Promise<RegisterTeamResult> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  // Registration type: individual matches are registered via registerIndividualForMatch.
  if (match.registrationType === 'individual') {
    return registerIndividualForMatch(uid, matchId, inviteToken);
  }
  // Private/invite-only matches require a valid invitation (or an allowlisted team).
  if (match.visibility === 'hidden' || match.visibility === 'invite_only') {
    const ext = await import('./match_extension_service.js');
    const invited = await ext.findValidInviteForMatch(matchId, uid, inviteToken);
    const team = await loadCallerTeam(uid, teamId);
    const allowlisted = team ? match.eligibility.allowlistTeamIds?.includes(team.teamId) === true : false;
    if (!invited && !allowlisted) {
      throw new ApiError(403, 'invite_required', 'This is a private match. A valid invitation is required to register.');
    }
  }
  const team = await loadCallerTeam(uid, teamId);
  if (!team) {
    throw new ApiError(403, 'no_team', teamId ? 'You are not an active member of that team.' : 'You need an active team to register for a match.');
  }
  if (!team.leaderUidMatchesCaller) {
    throw new ApiError(403, 'not_captain', 'Only the team leader can register this team.');
  }
  const el = evaluateEligibility(match, team);
  if (!el.eligible) throw new ApiError(403, 'not_eligible', el.reason ?? 'Your team is not eligible for this match.');
  // Admin team punishments: block registration while an active restriction exists.
  {
    const { assertTeamNotPunished } = await import('./team_restrictions.js');
    await assertTeamNotPunished(team.teamId, 'no_register', 'register for matches');
    await assertTeamNotPunished(team.teamId, 'no_leave_or_modify', 'register for matches');
    await assertTeamNotPunished(team.teamId, 'team_readonly', 'register for matches');
  }
  if (!match.registrationOpen) {
    throw new ApiError(409, 'registration_closed', match.status !== 'active' ? 'Registration is closed for this match.' : 'Registration is not open right now.');
  }

  const d = db();
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  const regRef = d.collection(MATCH.registrations).doc(registrationDocId(matchId, team.teamId));
  const teamSize = match.config?.team?.players ?? 4;
  // Selected roster: the leader may pick exactly `teamSize` players from the team
  // (Duo=2, Squad=4). If none are supplied we fall back to the first N roster
  // players (backward compatible). Selected uids must all belong to the team.
  let snapshot: RegisteredTeamSnapshotPlayer[];
  if (Array.isArray(selectedPlayerUids) && selectedPlayerUids.length > 0) {
    const wanted = Array.from(new Set(selectedPlayerUids));
    if (wanted.length !== teamSize) {
      throw new ApiError(400, 'invalid_roster_size', `Select exactly ${teamSize} player(s) for this match.`);
    }
    const picked: RegisteredTeamSnapshotPlayer[] = [];
    for (const puid of wanted) {
      const member = team.roster.find((p) => p.uid === puid);
      if (!member) {
        throw new ApiError(400, 'invalid_roster_player', 'A selected player is not part of your team.');
      }
      picked.push(member);
    }
    snapshot = picked;
  } else {
    snapshot = team.roster.slice(0, teamSize);
  }

  let resultStatus: RegistrationView['status'] = match.approvalMode === 'manual' ? 'pending' : 'confirmed';
  let updatedCounters = { registeredTeams: 0, registeredPlayers: 0, waitlistedTeams: 0 };

  await d.runTransaction(async (tx) => {
    // All reads before writes.
    const [matchSnap, regSnap, confirmedRegs, teamLockSnap, teamRegsSnap] = await Promise.all([
      tx.get(matchRef),
      tx.get(regRef),
      tx.get(d.collection(MATCH.registrations).where('matchId', '==', matchId).where('status', '==', 'confirmed')),
      // Per-team conflict lock: serializes concurrent registrations so two
      // simultaneous requests cannot both pass the time-conflict check.
      tx.get(d.collection('matchTeamRegistrationLocks').doc(team.teamId)),
      tx.get(d.collection(MATCH.registrations).where('teamId', '==', team.teamId)),
    ]);
    if (!matchSnap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
    const data = matchSnap.data() ?? {};
    if (str(data.status) !== 'active') throw new ApiError(409, 'registration_closed', 'This match is not accepting registrations.');
    if (str(data.registrationType, 'team') === 'individual') {
      throw new ApiError(409, 'registration_type_mismatch', 'This match uses individual registration.');
    }
    // Time-conflict check: the team cannot join two matches with (nearly) the
    // same start time. Existing active registrations are read transactionally
    // and validated against this match's schedule.
    {
      const thisStartsAt = matchStartsAtMs({
        matchDate: toIso(data.schedule?.matchDate),
        startTime: str(data.schedule?.startTime),
        timezone: str(data.schedule?.timezone, 'Asia/Kathmandu'),
      });
      const others = teamRegsSnap.docs
        .filter((doc) => doc.id !== regRef.id)
        .map((doc) => ({ matchId: str(doc.data().matchId), status: str(doc.data().status) }))
        .filter((r) => r.matchId && r.matchId !== matchId && !['cancelled', 'rejected', 'disqualified'].includes(r.status));
      if (others.length > 0 && thisStartsAt !== null) {
        const otherMatches = await tx.getAll(...others.map((r) => d.collection(MATCH.matches).doc(r.matchId)));
        const conflictCandidates = otherMatches
          .filter((m) => m.exists)
          .map((m) => ({
            matchId: m.id,
            startsAt: matchStartsAtMs({
              matchDate: toIso(m.data()?.schedule?.matchDate),
              startTime: str(m.data()?.schedule?.startTime),
              timezone: str(m.data()?.schedule?.timezone, 'Asia/Kathmandu'),
            }),
            title: str(m.data()?.title),
          }));
        const conflict = hasTimeConflict(thisStartsAt, conflictCandidates);
        if (conflict) {
          const other = conflictCandidates.find((c) => c.matchId === conflict.matchId);
          throw new ApiError(
            409,
            'match_time_conflict',
            `Your team is already registered for “${other?.title || 'another match'}” at a similar time. Leave that match before joining this one.`,
            { conflictMatchId: conflict.matchId },
          );
        }
      }
      // Touch the per-team lock doc so concurrent registrations serialize on it.
      tx.set(d.collection('matchTeamRegistrationLocks').doc(team.teamId), {
        teamId: team.teamId,
        lastMatchId: matchId,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    const closesAt = toIso(data.capacity?.registrationClosesAt);
    if (closesAt && Date.parse(closesAt) <= Date.now()) {
      throw new ApiError(409, 'registration_closed', 'Registration has closed for this match.');
    }
    if (regSnap.exists && !['cancelled', 'rejected', 'disqualified'].includes(str(regSnap.data()?.status))) {
      throw new ApiError(409, 'already_registered', 'Your team is already registered for this match.');
    }
    // A player can only participate in ONE registration in this match (prevents a
    // player being picked by two different team registrations).
    if (confirmedRegs.docs.length >= 0) {
      const myUids = new Set(snapshot.map((p) => p.uid));
      const clash = confirmedRegs.docs.find((doc) => {
        if (doc.id === regRef.id) return false;
        if (['cancelled', 'rejected', 'disqualified'].includes(str(doc.data().status))) return false;
        const roster = Array.isArray(doc.data().roster) ? (doc.data().roster as { uid?: string }[]) : [];
        return roster.some((p) => p.uid && myUids.has(p.uid));
      });
      if (clash) {
        throw new ApiError(409, 'player_already_registered', 'One of the selected players is already registered in this match with another team.');
      }
    }
    const capacity = data.capacity ?? {};
    const confirmedCount = confirmedRegs.size;
    const maxTeams = capacity.unlimitedRegistrations === false ? num(capacity.maxRegisteredTeams) : null;
    const roomCap = num(capacity.roomCapacity);
    const full = (maxTeams !== null && confirmedCount >= maxTeams) || (roomCap !== null && confirmedCount >= roomCap);
    if (resultStatus === 'confirmed' && full) {
      if (capacity.waitlist) {
        resultStatus = 'waitlisted';
      } else {
        throw new ApiError(409, 'registration_full', 'Registration is full for this match.');
      }
    }
    const now = FieldValue.serverTimestamp();
    tx.set(regRef, {
      matchId,
      teamId: team.teamId,
      teamIdCode: team.teamIdCode,
      teamName: team.teamName,
      leaderUid: team.leaderUid,
      leaderName: snapshot.find((p) => p.role === 'leader')?.username ?? team.roster[0]?.username ?? '',
      captainUid: uid,
      uid,
      registrationType: 'team',
      status: resultStatus,
      teamSize: snapshot.length,
      playerCount: snapshot.length,
      roster: snapshot,
      rosterUids: snapshot.map((p) => p.uid),
      createdAt: now,
      cancelledAt: null,
      cancelledBy: null,
      notes: '',
    });
    const confirmedAfter = confirmedCount + (resultStatus === 'confirmed' ? 1 : 0);
    const playersAfter = snapshot.length * confirmedAfter;
    const waitlistedBefore = num(data.waitlistedTeams) ?? 0;
    const waitlistedAfter = resultStatus === 'waitlisted' ? waitlistedBefore + 1 : waitlistedBefore;
    tx.update(matchRef, {
      registeredTeams: resultStatus === 'confirmed' ? confirmedAfter : confirmedCount,
      registeredPlayers: resultStatus === 'confirmed' ? playersAfter : (num(data.registeredPlayers) ?? 0),
      waitlistedTeams: waitlistedAfter,
      updatedAt: now,
    });
    updatedCounters = {
      registeredTeams: resultStatus === 'confirmed' ? confirmedAfter : confirmedCount,
      registeredPlayers: resultStatus === 'confirmed' ? playersAfter : (num(data.registeredPlayers) ?? 0),
      waitlistedTeams: waitlistedAfter,
    };
  });

  const saved = await regRef.get();
  const registration = mapRegistration(saved.id, saved.data() ?? {});
  const refreshed = await getMatchView(matchId);

  // Notify the captain + all registered members.
  const targets = new Set(team.roster.map((p) => p.uid));
  targets.add(uid);
  for (const target of targets) {
    notifyMatch(
      target,
      resultStatus === 'confirmed' ? 'Registration confirmed' : resultStatus === 'pending' ? 'Registration pending approval' : 'Added to waitlist',
      resultStatus === 'pending'
        ? `Your team ${team.teamName} requested to join “${match.title}”. Waiting for admin approval.`
        : resultStatus === 'confirmed'
          ? `Your team ${team.teamName} registered for “${match.title}”.`
          : `Your team ${team.teamName} was added to the waitlist for “${match.title}”.`,
      matchId,
    );
  }
  // Fire-and-forget broadcast of counter refresh to anyone subscribed.
  void refreshed;

  return {
    registration,
    match: {
      id: matchId,
      registeredTeams: updatedCounters.registeredTeams,
      registeredPlayers: updatedCounters.registeredPlayers,
      waitlistedTeams: updatedCounters.waitlistedTeams,
      roomCapacity: match.roomCapacity,
      registrationOpen: refreshed?.registrationOpen ?? false,
      status: refreshed?.status ?? match.status,
    },
  };
}

export async function cancelRegistration(uid: string, matchId: string, teamId?: string): Promise<RegisterTeamResult> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const team = await loadCallerTeam(uid);
  if (!team) throw new ApiError(403, 'no_team', 'You need an active team.');
  if (!team.leaderUidMatchesCaller) throw new ApiError(403, 'not_captain', 'Only the team leader can cancel this registration.');
  assertLeaveAllowed(match);
  if (!match.capacity.allowCancel) throw new ApiError(409, 'cancel_disabled', 'Registration cancellation is not allowed for this match.');
  if (teamId && teamId !== team.teamId) throw new ApiError(403, 'not_captain', 'You can only cancel your own team registration.');

  const d = db();
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  const regRef = d.collection(MATCH.registrations).doc(registrationDocId(matchId, team.teamId));
  let counters = { registeredTeams: 0, registeredPlayers: 0, waitlistedTeams: 0 };

  await d.runTransaction(async (tx) => {
    const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
    if (!regSnap.exists || regSnap.data()?.status === 'cancelled') {
      throw new ApiError(404, 'registration_not_found', 'Your team is not registered for this match.');
    }
    const prevStatus = str(regSnap.data()?.status);
    const data = matchSnap.data() ?? {};
    const prevTeams = num(data.registeredTeams) ?? 0;
    const prevPlayers = num(data.registeredPlayers) ?? 0;
    const prevWait = num(data.waitlistedTeams) ?? 0;
    const playerCount = num(regSnap.data()?.playerCount) ?? 0;
    const now = FieldValue.serverTimestamp();
    tx.update(regRef, { status: 'cancelled', cancelledAt: now, cancelledBy: uid });
    const nextTeams = prevStatus === 'confirmed' ? Math.max(0, prevTeams - 1) : prevTeams;
    const nextPlayers = prevStatus === 'confirmed' ? Math.max(0, prevPlayers - playerCount) : prevPlayers;
    const nextWait = prevStatus === 'waitlisted' ? Math.max(0, prevWait - 1) : prevWait;
    tx.update(matchRef, { registeredTeams: nextTeams, registeredPlayers: nextPlayers, waitlistedTeams: nextWait, updatedAt: now });
    counters = { registeredTeams: nextTeams, registeredPlayers: nextPlayers, waitlistedTeams: nextWait };
  });

  for (const target of new Set([...team.roster.map((p) => p.uid), uid])) {
    notifyMatch(target, 'Registration cancelled', `Your team ${team.teamName} cancelled its registration for “${match.title}”.`, matchId);
  }
  // A slot may have opened — promote the next waitlisted registration automatically.
  void autoPromoteWaitlist(matchId).catch(() => undefined);
  const saved = await regRef.get();
  const refreshed = await getMatchView(matchId);
  return {
    registration: mapRegistration(saved.id, saved.data() ?? {}),
    match: {
      id: matchId,
      registeredTeams: counters.registeredTeams,
      registeredPlayers: counters.registeredPlayers,
      waitlistedTeams: counters.waitlistedTeams,
      roomCapacity: match.roomCapacity,
      registrationOpen: refreshed?.registrationOpen ?? false,
      status: refreshed?.status ?? match.status,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Listing registrations                                               */
/* ------------------------------------------------------------------ */

export async function listMatchRegistrations(matchId: string): Promise<{ confirmed: RegistrationView[]; waitlisted: RegistrationView[]; cancelled: RegistrationView[]; pending: RegistrationView[]; disqualified: RegistrationView[]; rejected: RegistrationView[] }> {
  const snap = await db().collection(MATCH.registrations).where('matchId', '==', matchId).get();
  const all = snap.docs.map((doc) => mapRegistration(doc.id, doc.data()));
  const byTime = (a: RegistrationView, b: RegistrationView) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  return {
    confirmed: all.filter((r) => r.status === 'confirmed').sort(byTime),
    waitlisted: all.filter((r) => r.status === 'waitlisted').sort(byTime),
    cancelled: all.filter((r) => r.status === 'cancelled').sort((a, b) => (b.cancelledAt ?? '').localeCompare(a.cancelledAt ?? '')),
    pending: all.filter((r) => r.status === 'pending').sort(byTime),
    disqualified: all.filter((r) => r.status === 'disqualified').sort(byTime),
    rejected: all.filter((r) => r.status === 'rejected').sort(byTime),
  };
}

export async function getMyRegistrationForMatch(uid: string, matchId: string): Promise<RegistrationView | null> {
  // Individual registration takes precedence.
  const indiv = await db().collection(MATCH.registrations).doc(individualDocId(matchId, uid)).get();
  if (indiv.exists) return mapRegistration(indiv.id, indiv.data() ?? {});
  const team = await loadCallerTeam(uid);
  if (!team) return null;
  const doc = await db().collection(MATCH.registrations).doc(registrationDocId(matchId, team.teamId)).get();
  if (!doc.exists) return null;
  return mapRegistration(doc.id, doc.data() ?? {});
}

/* ------------------------------------------------------------------ */
/* Individual-player registration (uses existing user profile)        */
/* ------------------------------------------------------------------ */

function individualDocId(matchId: string, uid: string): string {
  return `${matchId}__individual__${uid}`;
}

/** Minimal player-eligibility check for individual registrations (user profile). */
interface IndividualProfile {
  username: string;
  ign: string;
  gameUid: string;
  isActive: boolean;
  banned: boolean;
  restricted: boolean;
}

function mapIndividualProfile(uid: string, data: FirebaseFirestore.DocumentData): IndividualProfile {
  return {
    username: str(data.username),
    ign: str(data.ign).trim(),
    gameUid: str(data.gameUid).trim(),
    isActive: data.isActive !== false,
    banned: data.banned === true || data.isBanned === true || data.accountStatus === 'banned',
    restricted: data.restricted === true || data.accountStatus === 'restricted' || data.accountStatus === 'suspended',
  };
}

function individualEligibilityProblem(user: IndividualProfile | null): string | null {
  if (!user) return 'FFx Axis profile not found';
  if (user.banned) return 'Account is banned';
  if (user.restricted) return 'Account is restricted';
  if (!user.isActive) return 'Account is disabled';
  if (!user.username) return 'Missing FFx Axis username';
  if (!user.ign || !user.gameUid) return 'Free Fire game name (IGN) or UID is missing — complete your gaming profile.';
  return null;
}

/** Registration eligibility for an individual (user-profile) match. */
export async function getIndividualEligibility(uid: string, matchId: string): Promise<{ eligible: boolean; reason: string | null; registered: boolean; requirements: string[] }> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const names = await loadCategoryNames();
  const requirements = describeEligibility(match.eligibility, names, match.config?.team?.players ?? 4);
  const profile = await db().collection('users').doc(uid).get();
  const user = profile.exists ? mapIndividualProfile(uid, profile.data() ?? {}) : null;
  const problem = individualEligibilityProblem(user);
  if (problem) return { eligible: false, reason: problem, registered: false, requirements };
  const regDoc = await db().collection(MATCH.registrations).doc(individualDocId(matchId, uid)).get();
  const registered = regDoc.exists && !['cancelled', 'rejected', 'disqualified'].includes(str(regDoc.data()?.status));
  let reason: string | null = null;
  if (!match.registrationOpen && !registered) {
    reason = match.status !== 'active' ? 'Registration is closed for this match.' : 'Registration is not open right now.';
  }
  return { eligible: match.registrationOpen || registered, reason, registered, requirements };
}

export async function registerIndividualForMatch(uid: string, matchId: string, inviteToken?: string): Promise<RegisterTeamResult> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  if (match.registrationType !== 'individual') {
    throw new ApiError(409, 'registration_type_mismatch', 'This match uses team registration. Ask your team leader to register.');
  }
  if (!match.registrationOpen) {
    throw new ApiError(409, 'registration_closed', match.status !== 'active' ? 'Registration is closed for this match.' : 'Registration is not open right now.');
  }
  if (match.visibility === 'hidden' || match.visibility === 'invite_only') {
    const ext = await import('./match_extension_service.js');
    const invited = await ext.findValidInviteForMatch(matchId, uid, inviteToken);
    if (!invited) throw new ApiError(403, 'invite_required', 'This is a private match. A valid invitation is required to register.');
  }
  const d = db();
  const profileSnap = await d.collection('users').doc(uid).get();
  const user = profileSnap.exists ? mapIndividualProfile(uid, profileSnap.data() ?? {}) : null;
  const problem = individualEligibilityProblem(user);
  if (problem) throw new ApiError(403, 'not_eligible', `You cannot register: ${problem}`);
  // Blocklisted teams can't take part.
  const team = await loadCallerTeam(uid);
  if (team && match.eligibility.blocklistTeamIds?.includes(team.teamId)) throw new ApiError(403, 'not_eligible', 'Your team is not permitted in this match.');
  // Team-category eligibility only applies when the match is team-restricted (categoryIds set, allTeams=false).
  if (!match.eligibility.allTeams && match.eligibility.categoryIds.length > 0 && team && !match.eligibility.overrideTeamIds?.includes(team.teamId)) {
    if (!match.eligibility.categoryIds.includes(team.categoryId)) {
      const allowed = match.eligibility.categoryIds.map((id) => matchCategoryName(id)).join(', ');
      throw new ApiError(403, 'not_eligible', `Only teams from ${allowed || 'eligible categories'} can enter this match.`);
    }
  }

  const matchRef = d.collection(MATCH.matches).doc(matchId);
  const regRef = d.collection(MATCH.registrations).doc(individualDocId(matchId, uid));
  let status: RegistrationView['status'] = match.approvalMode === 'manual' ? 'pending' : 'confirmed';
  let counters = { registeredTeams: 0, registeredPlayers: 0, waitlistedTeams: 0 };

  await d.runTransaction(async (tx) => {
    const [matchSnap, regSnap, confirmedRegs] = await Promise.all([
      tx.get(matchRef),
      tx.get(regRef),
      tx.get(d.collection(MATCH.registrations).where('matchId', '==', matchId).where('status', '==', 'confirmed')),
    ]);
    if (!matchSnap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
    const data = matchSnap.data() ?? {};
    if (str(data.status) !== 'active') throw new ApiError(409, 'registration_closed', 'This match is not accepting registrations.');
    const closesAt = toIso(data.capacity?.registrationClosesAt);
    if (closesAt && Date.parse(closesAt) <= Date.now()) throw new ApiError(409, 'registration_closed', 'Registration has closed for this match.');
    if (regSnap.exists && !['cancelled', 'rejected', 'disqualified'].includes(str(regSnap.data()?.status))) {
      throw new ApiError(409, 'already_registered', 'You are already registered for this match.');
    }
    // Player capacity: individual confirmed registrations count as 1 player each.
    const confirmedCount = confirmedRegs.size;
    const capacity = data.capacity ?? {};
    const maxPlayers = num(data.maxPlayers);
    const maxTeams = capacity.unlimitedRegistrations === false ? num(capacity.maxRegisteredTeams) : null;
    const roomCap = num(capacity.roomCapacity);
    const cap = maxPlayers ?? roomCap;
    const full = (cap !== null && confirmedCount >= cap);
    if (status === 'confirmed' && full) {
      if (capacity.waitlist) status = 'waitlisted';
      else throw new ApiError(409, 'registration_full', 'Registration is full for this match.');
    }
    const now = FieldValue.serverTimestamp();
    tx.set(regRef, {
      matchId,
      teamId: team?.teamId ?? '',
      teamIdCode: team?.teamIdCode ?? '',
      teamName: team?.teamName ?? '',
      leaderUid: team?.leaderUid ?? '',
      leaderName: user?.username ?? '',
      captainUid: uid,
      uid,
      registrationType: 'individual',
      status,
      teamSize: 1,
      playerCount: 1,
      roster: [{ uid, username: user!.username, realName: '', ign: user!.ign, gameUid: user!.gameUid, avatar: '', role: 'leader' }],
      rosterUids: [uid],
      createdAt: now,
      cancelledAt: null,
      cancelledBy: null,
      notes: '',
    });
    const confirmedAfter = confirmedCount + (status === 'confirmed' ? 1 : 0);
    const waitBefore = num(data.waitlistedTeams) ?? 0;
    tx.update(matchRef, {
      registeredTeams: num(data.registeredTeams) ?? 0,
      registeredPlayers: status === 'confirmed' ? confirmedAfter : (num(data.registeredPlayers) ?? 0),
      waitlistedTeams: status === 'waitlisted' ? waitBefore + 1 : waitBefore,
      updatedAt: now,
    });
    counters = {
      registeredTeams: num(data.registeredTeams) ?? 0,
      registeredPlayers: status === 'confirmed' ? confirmedAfter : (num(data.registeredPlayers) ?? 0),
      waitlistedTeams: status === 'waitlisted' ? waitBefore + 1 : waitBefore,
    };
  });
  const saved = await regRef.get();
  notifyMatch(
    uid,
    status === 'confirmed' ? 'Registration confirmed' : status === 'pending' ? 'Registration pending approval' : 'Added to waitlist',
    status === 'confirmed'
      ? `You registered for “${match.title}”.`
      : status === 'pending'
        ? `Your registration for “${match.title}” is waiting for admin approval.`
        : `You were added to the waitlist for “${match.title}”.`,
    matchId,
  );
  const refreshed = await getMatchView(matchId);
  return {
    registration: mapRegistration(saved.id, saved.data() ?? {}),
    match: {
      id: matchId,
      registeredTeams: counters.registeredTeams,
      registeredPlayers: counters.registeredPlayers,
      waitlistedTeams: counters.waitlistedTeams,
      roomCapacity: match.roomCapacity,
      registrationOpen: refreshed?.registrationOpen ?? false,
      status: refreshed?.status ?? match.status,
    },
  };
}

/** Cancel an individual registration or team registration for the caller. */
export async function cancelMyRegistrationAny(uid: string, matchId: string): Promise<RegisterTeamResult> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  assertLeaveAllowed(match);
  if (match.registrationType === 'individual') {
    const d = db();
    const regRef = d.collection(MATCH.registrations).doc(individualDocId(matchId, uid));
    const matchRef = d.collection(MATCH.matches).doc(matchId);
    await d.runTransaction(async (tx) => {
      const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
      if (!regSnap.exists || regSnap.data()?.status === 'cancelled') throw new ApiError(404, 'registration_not_found', 'You are not registered for this match.');
      const prev = str(regSnap.data()?.status);
      const data = matchSnap.data() ?? {};
      const now = FieldValue.serverTimestamp();
      tx.update(regRef, { status: 'cancelled', cancelledAt: now, cancelledBy: uid });
      const wasConfirmed = prev === 'confirmed';
      const nextPlayers = wasConfirmed ? Math.max(0, (num(data.registeredPlayers) ?? 0) - 1) : (num(data.registeredPlayers) ?? 0);
      const nextWait = prev === 'waitlisted' ? Math.max(0, (num(data.waitlistedTeams) ?? 0) - 1) : (num(data.waitlistedTeams) ?? 0);
      tx.update(matchRef, { registeredPlayers: nextPlayers, waitlistedTeams: nextWait, updatedAt: now });
    });
    const saved = await regRef.get();
    const refreshed = await getMatchView(matchId);
    return {
      registration: mapRegistration(saved.id, saved.data() ?? {}),
      match: {
        id: matchId,
        registeredTeams: refreshed?.registeredTeams ?? 0,
        registeredPlayers: refreshed?.registeredPlayers ?? 0,
        waitlistedTeams: refreshed?.waitlistedTeams ?? 0,
        roomCapacity: match.roomCapacity,
        registrationOpen: refreshed?.registrationOpen ?? false,
        status: refreshed?.status ?? match.status,
      },
    };
  }
  return cancelRegistration(uid, matchId);
}

/* ------------------------------------------------------------------ */
/* Admin registration management                                       */
/* ------------------------------------------------------------------ */

export async function adminCancelRegistration(actor: MatchActor, matchId: string, teamId: string, reason = ''): Promise<void> {
  const d = db();
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  const regRef = d.collection(MATCH.registrations).doc(registrationDocId(matchId, teamId));
  await d.runTransaction(async (tx) => {
    const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
    if (!regSnap.exists) throw new ApiError(404, 'registration_not_found', 'Registration not found');
    if (regSnap.data()?.status === 'cancelled') return;
    const prevStatus = str(regSnap.data()?.status);
    const data = matchSnap.data() ?? {};
    const prevTeams = num(data.registeredTeams) ?? 0;
    const prevPlayers = num(data.registeredPlayers) ?? 0;
    const prevWait = num(data.waitlistedTeams) ?? 0;
    const playerCount = num(regSnap.data()?.playerCount) ?? 0;
    const now = FieldValue.serverTimestamp();
    tx.update(regRef, { status: 'cancelled', cancelledAt: now, cancelledBy: actor.uid, adminNote: reason });
    tx.update(matchRef, {
      registeredTeams: prevStatus === 'confirmed' ? Math.max(0, prevTeams - 1) : prevTeams,
      registeredPlayers: prevStatus === 'confirmed' ? Math.max(0, prevPlayers - playerCount) : prevPlayers,
      waitlistedTeams: prevStatus === 'waitlisted' ? Math.max(0, prevWait - 1) : prevWait,
      updatedAt: now,
    });
  });
  await writeMatchAudit(actor, 'match.registration.cancel', { matchId, targetId: teamId, reason });
  const regSnap = await regRef.get();
  const leaderUid = str(regSnap.data()?.leaderUid);
  if (leaderUid) {
    notifyMatch(leaderUid, 'Registration removed', `An administrator removed your team’s registration. ${reason ? `Reason: ${reason}` : ''}`.trim(), matchId);
  }
}

export async function adminPromoteWaitlist(actor: MatchActor, matchId: string, teamId: string, reason = ''): Promise<void> {
  const d = db();
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  const regRef = d.collection(MATCH.registrations).doc(registrationDocId(matchId, teamId));
  await d.runTransaction(async (tx) => {
    const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
    if (!regSnap.exists) throw new ApiError(404, 'registration_not_found', 'Registration not found');
    if (regSnap.data()?.status !== 'waitlisted') throw new ApiError(400, 'not_waitlisted', 'Registration is not on the waitlist');
    const data = matchSnap.data() ?? {};
    const now = FieldValue.serverTimestamp();
    const playerCount = num(regSnap.data()?.playerCount) ?? 0;
    tx.update(regRef, { status: 'confirmed', confirmedAt: now });
    tx.update(matchRef, {
      registeredTeams: (num(data.registeredTeams) ?? 0) + 1,
      registeredPlayers: (num(data.registeredPlayers) ?? 0) + playerCount,
      waitlistedTeams: Math.max(0, (num(data.waitlistedTeams) ?? 0) - 1),
      updatedAt: now,
    });
  });
  await writeMatchAudit(actor, 'match.registration.promote', { matchId, targetId: teamId, reason });
  const regSnap = await regRef.get();
  const leaderUid = str(regSnap.data()?.leaderUid);
  if (leaderUid) notifyMatch(leaderUid, 'Waitlist promoted', 'Your team has been moved from the waitlist into the confirmed teams.', matchId);
}

/** Auto-promote the oldest waitlisted registration into a freed slot (when waitlist is enabled). */
export async function autoPromoteWaitlist(matchId: string): Promise<boolean> {
  const d = db();
  const match = await getMatchView(matchId);
  if (!match) return false;
  const waitSnap = await d.collection(MATCH.registrations).where('matchId', '==', matchId).where('status', '==', 'waitlisted').get();
  if (waitSnap.empty) return false;
  const oldest = waitSnap.docs
    .slice()
    .sort((a, b) => (toIso(a.data().createdAt) ?? '').localeCompare(toIso(b.data().createdAt) ?? ''))[0]!;
  const regRef = d.collection(MATCH.registrations).doc(oldest.id);
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  let promoted = false;
  await d.runTransaction(async (tx) => {
    const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
    if (!regSnap.exists || regSnap.data()?.status !== 'waitlisted') return;
    const data = matchSnap.data() ?? {};
    const capacity = data.capacity ?? {};
    const maxTeams = capacity.unlimitedRegistrations === false ? num(capacity.maxRegisteredTeams) : null;
    const roomCap = num(capacity.roomCapacity);
    const confirmed = num(data.registeredTeams) ?? 0;
    const full = (maxTeams !== null && confirmed >= maxTeams) || (roomCap !== null && confirmed >= roomCap);
    if (full) return;
    const now = FieldValue.serverTimestamp();
    const playerCount = num(regSnap.data()?.playerCount) ?? 0;
    tx.update(regRef, { status: 'confirmed', confirmedAt: now });
    tx.update(matchRef, {
      registeredTeams: confirmed + 1,
      registeredPlayers: (num(data.registeredPlayers) ?? 0) + playerCount,
      waitlistedTeams: Math.max(0, (num(data.waitlistedTeams) ?? 0) - 1),
      updatedAt: now,
    });
    promoted = true;
  });
  if (promoted) {
    const regSnap = await regRef.get();
    const uid = str(regSnap.data()?.leaderUid) || str(regSnap.data()?.uid);
    if (uid) notifyMatch(uid, 'Waitlist promoted', 'A slot opened — your registration is now confirmed!', matchId);
  }
  return promoted;
}

/**
 * Admin registration management: approve / reject / remove / disqualify /
 * reinstate / move_to_waitlist / promote. Works for both team and individual
 * registrations (registration doc id).
 */
export async function adminUpdateRegistration(
  actor: MatchActor,
  matchId: string,
  registrationId: string,
  action: 'approve' | 'reject' | 'remove' | 'disqualify' | 'reinstate' | 'move_to_waitlist' | 'promote',
  reason = '',
): Promise<RegistrationView> {
  const d = db();
  const regRef = d.collection(MATCH.registrations).doc(registrationId);
  const matchRef = d.collection(MATCH.matches).doc(matchId);
  let result = '';
  await d.runTransaction(async (tx) => {
    const [regSnap, matchSnap] = await Promise.all([tx.get(regRef), tx.get(matchRef)]);
    if (!regSnap.exists) throw new ApiError(404, 'registration_not_found', 'Registration not found');
    if (!matchSnap.exists) throw new ApiError(404, 'match_not_found', 'Match not found');
    if (str(regSnap.data()?.matchId) !== matchId) throw new ApiError(400, 'invalid_match', 'Registration does not belong to this match');
    const prev = str(regSnap.data()?.status);
    const data = matchSnap.data() ?? {};
    const playerCount = num(regSnap.data()?.playerCount) ?? 0;
    const now = FieldValue.serverTimestamp();
    let next = prev;
    let dTeams = 0;
    let dPlayers = 0;
    let dWait = 0;
    if (action === 'approve') {
      next = 'confirmed';
      dTeams = prev === 'confirmed' || prev === 'waitlisted' ? 0 : 1;
      dPlayers = prev === 'confirmed' ? 0 : playerCount;
      dWait = prev === 'waitlisted' ? -1 : 0;
    } else if (action === 'reject') {
      next = 'rejected';
    } else if (action === 'remove') {
      next = 'cancelled';
      if (prev === 'confirmed') { dTeams = -1; dPlayers = -playerCount; }
      if (prev === 'waitlisted') dWait = -1;
    } else if (action === 'disqualify') {
      next = 'disqualified';
      if (prev === 'confirmed') { dTeams = -1; dPlayers = -playerCount; }
      if (prev === 'waitlisted') dWait = -1;
    } else if (action === 'reinstate') {
      next = 'confirmed';
      if (prev === 'confirmed') { dTeams = 0; dPlayers = 0; } else { dTeams = 1; dPlayers = playerCount; dWait = prev === 'waitlisted' ? -1 : 0; }
    } else if (action === 'move_to_waitlist') {
      next = 'waitlisted';
      if (prev === 'confirmed') { dTeams = -1; dPlayers = -playerCount; }
      dWait = prev === 'waitlisted' ? 0 : 1;
    } else if (action === 'promote') {
      next = 'confirmed';
      if (prev === 'waitlisted') { dTeams = 1; dPlayers = playerCount; dWait = -1; }
    }
    tx.update(regRef, {
      status: next,
      adminNote: reason,
      ...(action === 'remove' ? { cancelledAt: now, cancelledBy: actor.uid } : {}),
      ...(action === 'approve' || action === 'promote' ? { confirmedAt: now, approvedBy: actor.uid } : {}),
    });
    tx.update(matchRef, {
      registeredTeams: Math.max(0, (num(data.registeredTeams) ?? 0) + dTeams),
      registeredPlayers: Math.max(0, (num(data.registeredPlayers) ?? 0) + dPlayers),
      waitlistedTeams: Math.max(0, (num(data.waitlistedTeams) ?? 0) + dWait),
      updatedAt: now,
    });
    result = next;
  });
  await writeMatchAudit(actor, `match.registration.${action}`, { matchId, targetId: registrationId, newState: { status: result }, reason });
  const saved = await regRef.get();
  const reg = mapRegistration(saved.id, saved.data() ?? {});
  const notifyUid = reg.leaderUid || reg.uid;
  const labels: Record<string, string> = {
    approve: 'Registration approved',
    reject: 'Registration rejected',
    remove: 'Registration removed',
    disqualify: 'You were disqualified',
    reinstate: 'Registration reinstated',
    move_to_waitlist: 'Moved to waitlist',
    promote: 'Waitlist promoted',
  };
  if (notifyUid && labels[action]) {
    notifyMatch(notifyUid, labels[action]!, `${reason || `Your registration status is now ${result}.`}`, matchId);
  }
  // Auto-promote a waitlisted registration when a slot was freed.
  if ((action === 'remove' || action === 'disqualify') && (action === 'remove' ? true : true)) {
    void autoPromoteWaitlist(matchId).catch(() => undefined);
  }
  return reg;
}

/** List registrations by doc id map for admin (all statuses, individual + team). */
export async function listMatchRegistrationsFull(matchId: string): Promise<RegistrationView[]> {
  const snap = await db().collection(MATCH.registrations).where('matchId', '==', matchId).get();
  return snap.docs.map((doc) => mapRegistration(doc.id, doc.data())).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

/* ------------------------------------------------------------------ */
/* Room credentials (encrypted, secure release)                        */
/* ------------------------------------------------------------------ */

export interface CredentialsStatus {
  hasCredentials: boolean;
  visible: boolean;
  released: boolean;
  releaseMode: 'immediate' | 'scheduled' | 'manual';
  releaseAt: string | null;
  note: string;
  updatedAt: string | null;
  /** Only for eligible registered users. */
  roomId?: string;
  roomPassword?: string;
}

interface CredentialsDoc {
  roomIdEnc?: EncryptedValue | null;
  passwordEnc?: EncryptedValue | null;
  releaseMode: 'immediate' | 'scheduled' | 'manual';
  releaseAt: string | null;
  visible: boolean;
  note: string;
  updatedAt: string | null;
  releasedAt?: string | null;
  releasedTo?: string[];
}

function mapCredentials(data: FirebaseFirestore.DocumentData): CredentialsDoc {
  return {
    roomIdEnc: (data.roomIdEnc ?? null) as EncryptedValue | null,
    passwordEnc: (data.passwordEnc ?? null) as EncryptedValue | null,
    releaseMode: ['immediate', 'scheduled', 'manual'].includes(str(data.releaseMode)) ? (str(data.releaseMode) as CredentialsDoc['releaseMode']) : 'manual',
    releaseAt: toIso(data.releaseAt),
    visible: data.visible === true,
    note: str(data.note),
    updatedAt: toIso(data.updatedAt),
    releasedAt: toIso(data.releasedAt),
    releasedTo: Array.isArray(data.releasedTo) ? (data.releasedTo as string[]) : [],
  };
}

function isReleased(creds: CredentialsDoc): boolean {
  if (!creds.roomIdEnc && !creds.passwordEnc) return false;
  if (creds.releaseMode === 'immediate') return true;
  if (creds.releaseMode === 'scheduled') return Boolean(creds.releaseAt && Date.parse(creds.releaseAt) <= Date.now());
  return creds.visible;
}

/** Admin: save/replace credentials (optionally with scheduled release). */
export async function adminSetCredentials(
  actor: MatchActor,
  matchId: string,
  input: CredentialsInput,
): Promise<CredentialsStatus> {
  const d = db();
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const ref = d.collection(MATCH.credentials).doc(matchId);
  const prev = (await ref.get()).data() ?? {};
  const prevCreds = mapCredentials(prev);
  const now = FieldValue.serverTimestamp();

  const roomIdEnc = input.roomId ? encryptSecret(input.roomId) : prevCreds.roomIdEnc ?? null;
  const passwordEnc = input.roomPassword ? encryptSecret(input.roomPassword) : prevCreds.passwordEnc ?? null;
  const releaseAt = input.releaseMode === 'scheduled' && input.releaseAt ? Timestamp.fromDate(new Date(input.releaseAt)) : null;
  const visible = input.releaseMode === 'immediate' ? true : input.releaseMode === 'scheduled' ? false : input.visible;

  await ref.set({
    roomIdEnc,
    passwordEnc,
    releaseMode: input.releaseMode,
    releaseAt,
    visible,
    note: input.note,
    updatedAt: now,
    releasedAt: releaseAt ? null : visible ? now : prev.releasedAt ?? null,
  });

  const action = !prevCreds.roomIdEnc && !prevCreds.passwordEnc ? 'match.credentials.create' : 'match.credentials.update';
  await writeMatchAudit(actor, action, {
    matchId,
    newState: { releaseMode: input.releaseMode, releaseAt: input.releaseAt, visible, hasRoomId: Boolean(roomIdEnc), hasPassword: Boolean(passwordEnc) },
  });

  if (input.releaseMode === 'immediate' || (input.releaseMode === 'scheduled' && input.releaseAt && Date.parse(input.releaseAt) <= Date.now())) {
    await notifyCredentialsReleased(matchId, match.title);
  }
  return adminGetCredentialsStatus(matchId);
}

/** Admin: reveal credentials (for editing/verification). Returns plaintext only to admins. */
export async function adminRevealCredentials(matchId: string): Promise<{ roomId: string; roomPassword: string; releaseMode: string; releaseAt: string | null; visible: boolean; released: boolean }> {
  const doc = await db().collection(MATCH.credentials).doc(matchId).get();
  const creds = mapCredentials(doc.data() ?? {});
  return {
    roomId: decryptSecret(creds.roomIdEnc),
    roomPassword: decryptSecret(creds.passwordEnc),
    releaseMode: creds.releaseMode,
    releaseAt: creds.releaseAt,
    visible: creds.visible,
    released: isReleased(creds),
  };
}

export async function adminGetCredentialsStatus(matchId: string): Promise<CredentialsStatus> {
  const doc = await db().collection(MATCH.credentials).doc(matchId).get();
  const creds = mapCredentials(doc.data() ?? {});
  return {
    hasCredentials: Boolean(creds.roomIdEnc || creds.passwordEnc),
    visible: creds.visible,
    released: isReleased(creds),
    releaseMode: creds.releaseMode,
    releaseAt: creds.releaseAt,
    note: creds.note,
    updatedAt: creds.updatedAt,
  };
}

/** Admin: revoke/hide credentials immediately (stops new releases). */
export async function adminRevokeCredentials(actor: MatchActor, matchId: string, reason = ''): Promise<void> {
  const ref = db().collection(MATCH.credentials).doc(matchId);
  await ref.set({ visible: false, releaseMode: 'manual', releaseAt: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeMatchAudit(actor, 'match.credentials.revoke', { matchId, reason });
}

/** Admin: release now. Rejects releasing into an expired/finalised match (does not restore it). */
export async function adminReleaseCredentials(actor: MatchActor, matchId: string, reason = ''): Promise<CredentialsStatus> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const status = String((match as unknown as { status?: string }).status ?? '');
  if (status === 'expired') {
    throw new ApiError(409, 'match_expired', 'This match is expired — releasing credentials cannot restore it.');
  }
  if (status === 'cancelled' || status === 'success' || status === 'archived') {
    throw new ApiError(409, 'match_finalised', 'This match is already finalised.');
  }
  const ref = db().collection(MATCH.credentials).doc(matchId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'credentials_not_found', 'No credentials have been set for this match yet');
  const prev = snap.data() ?? {};
  if (!prev.roomIdEnc && !prev.passwordEnc) throw new ApiError(400, 'credentials_empty', 'Save a Room ID and Password before releasing.');
  const alreadyReleased = prev.visible === true;
  await ref.set({ releaseMode: 'immediate', visible: true, releaseAt: null, releasedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeMatchAudit(actor, 'match.credentials.release', { matchId, reason });
  await notifyCredentialsReleased(matchId, match.title, alreadyReleased);
  return adminGetCredentialsStatus(matchId);
}

/** Schedules / processes due credential releases; returns number released. */
export async function processDueCredentialReleases(): Promise<number> {
  const d = db();
  const snap = await d.collection(MATCH.credentials).where('releaseMode', '==', 'scheduled').get();
  let released = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    const at = toIso(data.releaseAt);
    if (at && Date.parse(at) <= Date.now() && data.visible !== true) {
      await doc.ref.set({ visible: true, releasedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      const match = await getMatchView(doc.id);
      if (match) await notifyCredentialsReleased(doc.id, match.title);
      released += 1;
    }
  }
  void released;
  return released;
}

export async function notifyCredentialsReleased(matchId: string, matchTitle: string, reRelease = false): Promise<void> {
  const regs = await listMatchRegistrations(matchId);
  const uids = new Set<string>();
  for (const r of regs.confirmed) {
    // Only the SELECTED participants get credentials — for Duo/Squad the leader only
    // if they selected themselves; for individual registrations the registered uid.
    if (r.roster.length > 0) r.roster.forEach((p) => p.uid && uids.add(p.uid));
    else if (r.uid) uids.add(r.uid);
  }
  const targets = Array.from(uids);
  // Deduplicate: only notify users who have not yet received a 'credentials_released' for this match.
  // On a re-release (credentials updated after release) use a distinct key so a fresh notice is sent.
  const fresh = reRelease ? targets : await filterUnnotified(matchId, 'credentials_released', targets);
  for (const uid of fresh) {
    await notifyMatchUsers(
      matchId,
      reRelease ? 'credentials_updated' : 'credentials_released',
      reRelease ? 'Room credentials updated' : 'Room credentials released',
      reRelease ? `Room ID and password for “${matchTitle}” were updated.` : `Room ID and password are now available for “${matchTitle}”.`,
      [uid],
    );
  }
  const ref = db().collection(MATCH.credentials).doc(matchId);
  await ref.set({ releasedTo: targets }, { merge: true }).catch(() => undefined);
}

/**
 * Dedupe helper: marks (matchId,key,uid) as notified and returns only the users
 * who had not received this notification before. Keeps notifications non-duplicate.
 */
async function filterUnnotified(matchId: string, key: string, uids: string[]): Promise<string[]> {
  if (uids.length === 0) return [];
  const d = db();
  const doc = d.collection(MATCH.notifications).doc(matchId);
  const snap = await doc.get();
  const sent = (snap.data()?.[key] as string[] | undefined) ?? [];
  const sentSet = new Set(sent);
  const fresh = uids.filter((uid) => !sentSet.has(uid));
  if (fresh.length > 0) {
    await doc.set({ [key]: FieldValue.arrayUnion(...fresh), updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => undefined);
  }
  return fresh;
}

/** Sends a single deduplicated notification to a set of users for a match (respecting notification prefs). */
export async function notifyMatchUsers(matchId: string, key: string, title: string, body: string, uids: string[]): Promise<void> {
  const prefs = await import('./notification_prefs.js').catch(() => null);
  let classification = 'esports';
  if (prefs) {
    const m = await getMatchView(matchId).catch(() => null);
    classification = m?.classification ?? 'esports';
  }
  const fresh = await filterUnnotified(matchId, key, uids);
  if (!prefs) {
    for (const uid of fresh) await notifyMatch(uid, title, body, matchId, key, classification);
    return;
  }
  const category = prefs.matchNotificationCategory(key, title, classification);
  for (const uid of fresh) {
    const allowed = await prefs.shouldNotify(uid, category).catch(() => true);
    if (allowed) await notifyMatch(uid, title, body, matchId, key, classification);
  }
}

/**
 * Reminder before match start (default 30 min). Notifies confirmed registered team
 * members once per match via the dedupe key `reminder_30m`.
 * Returns number of matches reminded.
 */
export async function processUpcomingMatchReminders(): Promise<number> {
  const d = db();
  const settings = await d.collection(MATCH.settings).doc('current').get().catch(() => null);
  const leadMinutes = num(settings?.data()?.reminderLeadMinutes) ?? 30;
  if (leadMinutes <= 0) return 0;
  const matches = await d.collection(MATCH.matches).where('status', 'in', ['active', 'playing']).get().catch(() => null);
  if (!matches) return 0;
  let reminded = 0;
  const now = Date.now();
  for (const doc of matches.docs) {
    const data = doc.data();
    const schedule = data.schedule ?? {};
    const datePart = toIso(schedule.matchDate);
    const startTime = str(schedule.startTime);
    if (!datePart || !startTime) continue;
    const t = /^\d{2}:\d{2}$/.test(startTime) ? startTime : startTime.slice(0, 5);
    const startsAt = new Date(`${datePart.slice(0, 10)}T${t}:00+05:45`);
    if (Number.isNaN(startsAt.getTime())) continue;
    const delta = startsAt.getTime() - now;
    if (delta <= 0 || delta > leadMinutes * 60_000) continue;
    const regs = await listMatchRegistrations(doc.id);
    const uids = new Set<string>();
    for (const r of regs.confirmed) {
      if (r.leaderUid) uids.add(r.leaderUid);
      r.roster.forEach((p) => uids.add(p.uid));
    }
    await notifyMatchUsers(doc.id, 'reminder_30m', 'Match starts soon', `“${str(data.title)}” starts in about ${leadMinutes} minutes.`, Array.from(uids));
    reminded += 1;
  }
  return reminded;
}

/** Admin: list every match that has credentials, for the Room Credentials section. */
export async function adminListCredentialsOverview(): Promise<
  { matchId: string; title: string; status: string; schedule: { matchDate: string | null; startTime: string }; registeredTeams: number; credentials: CredentialsStatus }[]
> {
  const d = db();
  const [creds, matches] = await Promise.all([d.collection(MATCH.credentials).get(), d.collection(MATCH.matches).get()]);
  const matchById = new Map(matches.docs.map((m) => [m.id, m.data()]));
  const out: { matchId: string; title: string; status: string; schedule: { matchDate: string | null; startTime: string }; registeredTeams: number; credentials: CredentialsStatus }[] = [];
  for (const doc of creds.docs) {
    const m = matchById.get(doc.id);
    if (!m) continue;
    const c = mapCredentials(doc.data() ?? {});
    out.push({
      matchId: doc.id,
      title: str(m.title),
      status: str(m.status, 'active'),
      schedule: { matchDate: toIso(m.schedule?.matchDate), startTime: str(m.schedule?.startTime) },
      registeredTeams: num(m.registeredTeams) ?? 0,
      credentials: {
        hasCredentials: Boolean(c.roomIdEnc || c.passwordEnc),
        visible: c.visible,
        released: isReleased(c),
        releaseMode: c.releaseMode,
        releaseAt: c.releaseAt,
        note: c.note,
        updatedAt: c.updatedAt,
      },
    });
  }
  // Include matches without credentials yet (so admin can add them from one place).
  for (const m of matches.docs) {
    if (out.some((o) => o.matchId === m.id)) continue;
    const data = m.data();
    if (data.status === 'archived' || data.status === 'cancelled') continue;
    out.push({
      matchId: m.id,
      title: str(data.title),
      status: str(data.status, 'active'),
      schedule: { matchDate: toIso(data.schedule?.matchDate), startTime: str(data.schedule?.startTime) },
      registeredTeams: num(data.registeredTeams) ?? 0,
      credentials: { hasCredentials: false, visible: false, released: false, releaseMode: 'manual', releaseAt: null, note: '', updatedAt: null },
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Public credential access for the signed-in user. Only released credentials are
 * returned, and only to the leader/registered members of a confirmed team.
 */
export async function getMatchCredentialsForUser(uid: string, matchId: string): Promise<CredentialsStatus> {
  const doc = await db().collection(MATCH.credentials).doc(matchId).get();
  const creds = mapCredentials(doc.data() ?? {});
  const released = isReleased(creds);
  const base = {
    hasCredentials: Boolean(creds.roomIdEnc || creds.passwordEnc),
    visible: creds.visible,
    released,
    releaseMode: creds.releaseMode,
    releaseAt: creds.releaseAt,
    note: creds.note,
    updatedAt: creds.updatedAt,
  };
  if (!released) return base;
  // Eligibility check on every request: user must be a member of a confirmed registration.
  const d = db();
  // Individual registration.
  const indiv = await d.collection(MATCH.registrations).doc(individualDocId(matchId, uid)).get();
  if (indiv.exists) {
    if (str(indiv.data()?.status) === 'confirmed') {
      return { ...base, roomId: decryptSecret(creds.roomIdEnc), roomPassword: decryptSecret(creds.passwordEnc) };
    }
    // Fall through to team check only if not individual.
  }
  const team = await loadCallerTeam(uid);
  if (!team) return base;
  const regSnap = await d.collection(MATCH.registrations).doc(registrationDocId(matchId, team.teamId)).get();
  if (!regSnap.exists || regSnap.data()?.status !== 'confirmed') return base;
  const roster = Array.isArray(regSnap.data()?.roster) ? (regSnap.data()!.roster as RegisteredTeamSnapshotPlayer[]) : [];
  // Only the SELECTED participants (roster snapshot) may view credentials — for
  // Duo/Squad the leader only has access if they selected themselves.
  if (!roster.some((p) => p.uid === uid)) return base;
  return {
    ...base,
    roomId: decryptSecret(creds.roomIdEnc),
    roomPassword: decryptSecret(creds.passwordEnc),
  };
}

/** Used by app to show "credentials available" status even when not eligible to view values. */
export async function getPublicCredentialStatus(matchId: string): Promise<{ hasCredentials: boolean; released: boolean; releaseAt: string | null; releaseMode: string }> {
  const doc = await db().collection(MATCH.credentials).doc(matchId).get();
  const creds = mapCredentials(doc.data() ?? {});
  return { hasCredentials: Boolean(creds.roomIdEnc || creds.passwordEnc), released: isReleased(creds), releaseAt: creds.releaseAt, releaseMode: creds.releaseMode };
}

/* ------------------------------------------------------------------ */
/* Match notifications (publish / update / time change)                 */
/* ------------------------------------------------------------------ */

export async function notifyMatchPublished(matchId: string, matchTitle: string): Promise<number> {
  const d = db();
  // Notify eligible team leaders: users with a team leadership role.
  const pointers = await d.collection('esportsUserTeam').where('role', '==', 'leader').limit(2000).get().catch(() => null);
  const leaders: string[] = [];
  if (pointers) {
    for (const doc of pointers.docs) {
      if (doc.data()?.role !== 'leader') continue;
      leaders.push(doc.id);
    }
  }
  const fresh = await filterUnnotified(matchId, 'published', leaders);
  let sent = 0;
  for (const uid of fresh) {
    const category = await matchNotificationCategoryFor(matchId, 'published', 'New eSports match');
    const allowed = await shouldNotifyPref(uid, category);
    if (!allowed) continue;
    await notifyMatch(uid, 'New eSports match', `“${matchTitle}” is now open for team registration.`, matchId, 'published');
    sent += 1;
  }
  return sent;
}

async function matchNotificationCategoryFor(matchId: string, key: string, title: string) {
  const prefs = await import('./notification_prefs.js');
  const m = await getMatchView(matchId).catch(() => null);
  return prefs.matchNotificationCategory(key, title, m?.classification ?? 'esports');
}

async function shouldNotifyPref(uid: string, category: Awaited<ReturnType<typeof matchNotificationCategoryFor>>): Promise<boolean> {
  const prefs = await import('./notification_prefs.js');
  return prefs.shouldNotify(uid, category).catch(() => true);
}

export async function notifyMatchUpdated(matchId: string, matchTitle: string, changed: string, registrationUids: string[]): Promise<void> {
  await notifyMatchUsers(matchId, 'updated', 'Match updated', `“${matchTitle}” was updated: ${changed}.`, registrationUids);
}

export async function notifyMatchStatusChange(matchId: string, matchTitle: string, status: string): Promise<void> {
  const regs = await listMatchRegistrations(matchId);
  const uids = new Set<string>();
  for (const r of regs.confirmed) {
    if (r.leaderUid) uids.add(r.leaderUid);
    r.roster.forEach((p) => uids.add(p.uid));
  }
  const titles: Record<string, string> = {
    playing: 'Match started',
    cancelled: 'Match cancelled',
    expired: 'Match expired',
    success: 'Match completed',
    active: 'Match published',
  };
  const title = titles[status] ?? 'Match status changed';
  const key = status === 'cancelled' ? 'cancelled' : status === 'success' ? 'result' : status === 'active' ? 'published' : `status_${status}`;
  await notifyMatchUsers(matchId, key, title, `“${matchTitle}” is now ${status}.`, Array.from(uids));
}

export function registrationNotifyUids(regs: { confirmed: RegistrationView[] }): string[] {
  const uids = new Set<string>();
  for (const r of regs.confirmed) {
    if (r.leaderUid) uids.add(r.leaderUid);
    r.roster.forEach((p) => uids.add(p.uid));
  }
  return Array.from(uids);
}

export { nowIso };