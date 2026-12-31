import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';

/**
 * Team restriction helpers shared by the Team System and the Match Engine.
 *
 * Two kinds of restrictions:
 *  1. Match registration lock — a team that is registered for a match whose
 *     status is `active` or `playing` is locked (roster/details/delete are
 *     frozen) until every registered match leaves those statuses.
 *  2. Admin punishments — time-limited restrictions stored in
 *     `esportsTeamPunishments` (e.g. cannot register, cannot leave/modify,
 *     cannot delete).
 */

const TEAMS = 'esportsTeams';
const MATCHES = 'esportsMatches';
const REGISTRATIONS = 'matchRegistrations';
export const TEAM_PUNISHMENTS = 'esportsTeamPunishments';

/** Match statuses that lock a registered team. */
export const ACTIVE_MATCH_STATUSES = ['active', 'playing'] as const;

/** Registration statuses that do not count as an active registration. */
const INACTIVE_REGISTRATION_STATUSES = ['cancelled', 'rejected', 'disqualified'];

export type PunishmentType = 'no_register' | 'no_leave_or_modify' | 'no_delete' | 'team_readonly';

export interface TeamPunishmentView {
  id: string;
  teamId: string;
  teamName: string;
  type: PunishmentType;
  reason: string;
  startsAt: string | null;
  expiresAt: string | null;
  active: boolean;
  expired: boolean;
  createdAt: string | null;
  createdBy: string;
  createdByEmail: string;
  revokedAt: string | null;
  revokedBy: string | null;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Match registration lock                                             */
/* ------------------------------------------------------------------ */

export interface ActiveMatchLock {
  matchId: string;
  title: string;
  status: string;
}

/**
 * Returns the active/playing matches this team is registered for.
 * A team is "locked" while this list is non-empty.
 */
export async function getTeamActiveMatchLocks(teamId: string): Promise<ActiveMatchLock[]> {
  const db = firestore();
  const regs = await db
    .collection(REGISTRATIONS)
    .where('teamId', '==', teamId)
    .get()
    .catch(() => null);
  if (!regs || regs.empty) return [];

  const active = regs.docs
    .map((doc) => ({
      matchId: str(doc.data().matchId),
      status: str(doc.data().status),
    }))
    .filter((r) => r.matchId && !INACTIVE_REGISTRATION_STATUSES.includes(r.status));
  if (active.length === 0) return [];

  const matchIds = Array.from(new Set(active.map((r) => r.matchId)));
  const matchDocs = await db.getAll(...matchIds.map((id) => db.collection(MATCHES).doc(id))).catch(() => []);
  const byId = new Map(matchDocs.filter((d) => d.exists).map((d) => [d.id, d.data() ?? {}]));

  const locks: ActiveMatchLock[] = [];
  for (const r of active) {
    const data = byId.get(r.matchId);
    if (!data) continue;
    const status = str(data.status);
    if ((ACTIVE_MATCH_STATUSES as readonly string[]).includes(status)) {
      locks.push({ matchId: r.matchId, title: str(data.title, r.matchId), status });
    }
  }
  return locks;
}

/** True when the team is registered for any match whose status is active/playing. */
export async function isTeamLockedByMatch(teamId: string): Promise<boolean> {
  return (await getTeamActiveMatchLocks(teamId)).length > 0;
}

/**
 * Throws 409 `team_locked` if the team has a registered match that is active or playing.
 * `action` describes what was blocked for a clearer message.
 */
export async function assertTeamNotLockedByMatch(teamId: string, action: string): Promise<void> {
  const locks = await getTeamActiveMatchLocks(teamId);
  if (locks.length === 0) return;
  const names = locks.map((l) => `“${l.title}”`).join(', ');
  throw new ApiError(
    409,
    'team_locked',
    `Your team is registered for ${names}. You cannot ${action} while the team is in an active match.`,
    { matches: locks.map((l) => ({ matchId: l.matchId, title: l.title, status: l.status })) },
  );
}

/* ------------------------------------------------------------------ */
/* Admin punishments                                                   */
/* ------------------------------------------------------------------ */

function mapPunishment(id: string, data: DocumentData): TeamPunishmentView {
  const now = Date.now();
  const startsAt = toIso(data.startsAt);
  const expiresAt = toIso(data.expiresAt);
  const revokedAt = toIso(data.revokedAt);
  const notStarted = startsAt ? Date.parse(startsAt) > now : false;
  const expired = expiresAt ? Date.parse(expiresAt) <= now : false;
  return {
    id,
    teamId: str(data.teamId),
    teamName: str(data.teamName),
    type: (str(data.type) as PunishmentType) || 'no_register',
    reason: str(data.reason),
    startsAt,
    expiresAt,
    active: !revokedAt && !expired && !notStarted,
    expired,
    createdAt: toIso(data.createdAt),
    createdBy: str(data.createdBy),
    createdByEmail: str(data.createdByEmail),
    revokedAt,
    revokedBy: revokedAt ? str(data.revokedBy) : null,
  };
}

export async function listTeamPunishments(teamId: string): Promise<TeamPunishmentView[]> {
  const snap = await firestore()
    .collection(TEAM_PUNISHMENTS)
    .where('teamId', '==', teamId)
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs
    .map((doc) => mapPunishment(doc.id, doc.data()))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** Returns active punishments for a team (optionally filtered to one type). */
export async function getActiveTeamPunishments(teamId: string, type?: PunishmentType): Promise<TeamPunishmentView[]> {
  const all = await listTeamPunishments(teamId);
  const active = all.filter((p) => p.active);
  return type ? active.filter((p) => p.type === type) : active;
}

/** Throws 403 `team_punished` when the team has an active punishment of the given type. */
export async function assertTeamNotPunished(teamId: string, type: PunishmentType, action: string): Promise<void> {
  const active = await getActiveTeamPunishments(teamId, type);
  if (active.length === 0) return;
  const p = active[0]!;
  const until = p.expiresAt ? ` until ${new Date(p.expiresAt).toUTCString()}` : '';
  throw new ApiError(
    403,
    'team_punished',
    `Your team is restricted (${p.reason || type})${until}. You cannot ${action}.`,
    { punishmentId: p.id, type: p.type, reason: p.reason, expiresAt: p.expiresAt },
  );
}

/**
 * Combined guard: a team must not be locked by an active match nor punished
 * for the given restriction type.
 */
export async function assertTeamCanPerform(
  teamId: string,
  type: PunishmentType,
  action: string,
): Promise<void> {
  await assertTeamNotLockedByMatch(teamId, action);
  await assertTeamNotPunished(teamId, type, action);
  // no_leave_or_modify / team_readonly also block registering.
  if (type !== 'no_register') {
    await assertTeamNotPunished(teamId, 'no_register', action);
  }
}

/* ------------------------------------------------------------------ */
/* Admin mutation                                                      */
/* ------------------------------------------------------------------ */

export interface CreatePunishmentInput {
  teamId: string;
  type: PunishmentType;
  reason: string;
  startsAt?: Date;
  expiresAt?: Date;
}

export async function createTeamPunishment(
  admin: { uid: string; email?: string },
  input: CreatePunishmentInput,
  teamName: string,
): Promise<TeamPunishmentView> {
  const now = Date.now();
  const startsAt = input.startsAt ?? new Date(now);
  const expiresAt = input.expiresAt ?? null;
  if (expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
    throw new ApiError(400, 'invalid_punishment_window', 'The expiry time must be after the start time.');
  }
  const ref = firestore().collection(TEAM_PUNISHMENTS).doc();
  const data = {
    teamId: input.teamId,
    teamName,
    type: input.type,
    reason: input.reason,
    startsAt: Timestamp.fromDate(startsAt),
    expiresAt: expiresAt ? Timestamp.fromDate(expiresAt) : null,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: admin.uid,
    createdByEmail: admin.email ?? '',
    revokedAt: null,
    revokedBy: null,
  };
  await ref.set(data);
  const saved = await ref.get();
  return mapPunishment(saved.id, saved.data() ?? {});
}

export async function revokeTeamPunishment(
  admin: { uid: string; email?: string },
  punishmentId: string,
): Promise<TeamPunishmentView> {
  const ref = firestore().collection(TEAM_PUNISHMENTS).doc(punishmentId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'punishment_not_found', 'Punishment not found');
  if (snap.data()?.revokedAt) throw new ApiError(409, 'punishment_revoked', 'This punishment was already revoked');
  await ref.update({ revokedAt: FieldValue.serverTimestamp(), revokedBy: admin.uid });
  const saved = await ref.get();
  return mapPunishment(saved.id, saved.data() ?? {});
}

export async function extendTeamPunishment(
  admin: { uid: string; email?: string },
  punishmentId: string,
  expiresAt: Date,
): Promise<TeamPunishmentView> {
  const ref = firestore().collection(TEAM_PUNISHMENTS).doc(punishmentId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'punishment_not_found', 'Punishment not found');
  if (snap.data()?.revokedAt) throw new ApiError(409, 'punishment_revoked', 'Cannot extend a revoked punishment');
  if (expiresAt.getTime() <= Date.now()) {
    throw new ApiError(400, 'invalid_expiry', 'The new expiry time must be in the future.');
  }
  await ref.update({ expiresAt: Timestamp.fromDate(expiresAt), extendedAt: FieldValue.serverTimestamp(), extendedBy: admin.uid });
  const saved = await ref.get();
  return mapPunishment(saved.id, saved.data() ?? {});
}

export async function listAllTeamPunishments(limit = 100): Promise<TeamPunishmentView[]> {
  const snap = await firestore()
    .collection(TEAM_PUNISHMENTS)
    .orderBy('createdAt', 'desc')
    .limit(Math.min(limit, 200))
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((doc) => mapPunishment(doc.id, doc.data()));
}

/** Resolves a team's display name for a punishment record. */
export async function getTeamName(teamId: string): Promise<string> {
  const doc = await firestore().collection(TEAMS).doc(teamId).get().catch(() => null);
  return str(doc?.data()?.name, teamId);
}