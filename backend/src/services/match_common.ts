import { FieldValue, Timestamp, type DocumentData } from 'firebase-admin/firestore';

import { firestore } from '../lib/firebase.js';
import { ApiError } from '../lib/errors.js';

/**
 * Shared helpers and collection names for the Match Management Engine.
 * Kept small and dependency-free so every match module can import it.
 */
export const MATCH = {
  matches: 'esportsMatches',
  categories: 'matchCategories',
  fieldDefs: 'matchFieldDefinitions',
  fieldDefVersions: 'matchFieldDefinitionVersions',
  settings: 'matchSettingsDoc',
  registrations: 'matchRegistrations',
  credentials: 'matchCredentials',
  results: 'matchResults',
  disputes: 'matchDisputes',
  reports: 'matchReports',
  audit: 'matchAuditLogs',
  notifications: 'matchNotificationState',
} as const;

export type MatchStatus = 'draft' | 'active' | 'playing' | 'expired' | 'success' | 'cancelled' | 'archived';
export type RegistrationStatus = 'confirmed' | 'waitlisted' | 'cancelled';
export type ReportStatusM = 'pending' | 'reviewing' | 'resolved' | 'rejected';
export type ResultStatusM = 'draft' | 'pending_verification' | 'verified' | 'published' | 'disputed' | 'unpublished';
export type DisputeStatusM = 'open' | 'accepted' | 'rejected';

export interface MatchActor {
  uid: string;
  email?: string;
  role?: string;
}

export function db() {
  return firestore();
}

export function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Default window (minutes) within which two matches are treated as a time conflict. */
export const DEFAULT_MATCH_CONFLICT_WINDOW_MINUTES = 60;

/**
 * Pure lifecycle decision at match start time:
 *  - if valid credentials were released BEFORE the scheduled start → match becomes
 *    Ongoing ('playing')
 *  - otherwise → Expired (ROOM_CREDENTIALS_NOT_RELEASED)
 * A release AT or AFTER start never prevents expiry.
 */
export function decideAtStart(input: {
  startMs: number;
  hasCredentials: boolean;
  released: boolean;
  releasedAtMs: number | null;
}): 'ongoing' | 'expired' {
  if (!input.hasCredentials) return 'expired';
  if (!input.released) return 'expired';
  if (input.releasedAtMs === null || !Number.isFinite(input.releasedAtMs)) return 'expired';
  return input.releasedAtMs < input.startMs ? 'ongoing' : 'expired';
}

/** Parses a local match schedule into a timestamp, or null when unparseable. */
export function matchStartsAtMs(schedule: {
  matchDate: string | null;
  startTime: string;
  timezone?: string;
}): number | null {
  const { startsAt } = scheduleState(schedule);
  return startsAt ? startsAt.getTime() : null;
}

/** Computes the next status when a match expires/completes based on its schedule. */
export function scheduleState(schedule: { matchDate: string | null; startTime: string; timezone?: string }): {
  startsAt: Date | null;
  isPastStart: boolean;
} {
  if (!schedule.matchDate || !schedule.startTime) return { startsAt: null, isPastStart: false };
  const datePart = schedule.matchDate.slice(0, 10);
  const time = /^\d{2}:\d{2}$/.test(schedule.startTime) ? schedule.startTime : `${schedule.startTime.slice(0, 5)}`;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dateMatch || !timeMatch) return { startsAt: null, isPastStart: false };
  const [year, month, day] = dateMatch.slice(1).map(Number);
  const [hour, minute] = timeMatch.slice(1).map(Number);
  const localClock = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  if (new Date(localClock).toISOString().slice(0, 10) !== datePart) return { startsAt: null, isPastStart: false };
  const timezone = schedule.timezone || 'Asia/Kathmandu';
  let candidate = localClock;
  let startsAt: Date | null = null;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value]));
      const representedClock = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute),
      );
      const correction = localClock - representedClock;
      if (correction === 0) {
        startsAt = new Date(candidate);
        break;
      }
      candidate += correction;
    }
  } catch {
    return { startsAt: null, isPastStart: false };
  }
  if (!startsAt) return { startsAt: null, isPastStart: false };
  return { startsAt, isPastStart: startsAt.getTime() < Date.now() };
}

export function assertAdmin(actor: MatchActor): void {
  if (actor.role !== 'admin') throw new ApiError(403, 'forbidden', 'Admin access required');
}

/**
 * Allows an ADMIN or the CREATOR who owns this match (creator matches only).
 * Creators manage their own creator matches — they are never allowed to manage
 * admin-created matches, and admins retain full moderation.
 */
export function assertAdminOrOwner(actor: MatchActor, matchData: { ownerUid?: unknown; createdByUid?: unknown; classification?: unknown }): void {
  if (actor.role === 'admin') return;
  const owner = typeof matchData.ownerUid === 'string' ? matchData.ownerUid : typeof matchData.createdByUid === 'string' ? matchData.createdByUid : '';
  const isCreatorMatch = matchData.classification === 'creator';
  if (isCreatorMatch && owner && owner === actor.uid) return;
  throw new ApiError(403, 'forbidden', isCreatorMatch ? 'You can only manage matches you created.' : 'Admin access required');
}

/** True when the actor is an admin or the owner of a creator match. */
export function isAdminOrOwner(actor: MatchActor, matchData: { ownerUid?: unknown; createdByUid?: unknown; classification?: unknown }): boolean {
  if (actor.role === 'admin') return true;
  const owner = typeof matchData.ownerUid === 'string' ? matchData.ownerUid : typeof matchData.createdByUid === 'string' ? matchData.createdByUid : '';
  return matchData.classification === 'creator' && Boolean(owner) && owner === actor.uid;
}

export async function writeMatchAudit(
  actor: MatchActor,
  action: string,
  entry: {
    matchId?: string | null;
    targetId?: string | null;
    previousState?: unknown;
    newState?: unknown;
    reason?: string;
  },
): Promise<void> {
  // Any admin match mutation invalidates the admin-panel caches.
  void import('../lib/cache.js').then((c) => c.invalidateAdmin()).catch(() => undefined);
  await db()
    .collection(MATCH.audit)
    .doc()
    .set({
      adminId: actor.uid,
      adminEmail: actor.email ?? '',
      action,
      matchId: entry.matchId ?? null,
      targetId: entry.targetId ?? null,
      previousState: entry.previousState ?? null,
      newState: entry.newState ?? null,
      reason: entry.reason ?? '',
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch((err) => console.warn('[match audit] write failed', err));
}

export interface AuditLogView {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  matchId: string | null;
  targetId: string | null;
  previousState: unknown;
  newState: unknown;
  reason: string;
  createdAt: string | null;
}

export function mapAudit(id: string, data: DocumentData): AuditLogView {
  return {
    id,
    adminId: str(data.adminId),
    adminEmail: str(data.adminEmail),
    action: str(data.action),
    matchId: typeof data.matchId === 'string' ? data.matchId : null,
    targetId: typeof data.targetId === 'string' ? data.targetId : null,
    previousState: data.previousState ?? null,
    newState: data.newState ?? null,
    reason: str(data.reason),
    createdAt: toIso(data.createdAt),
  };
}

export async function listMatchAudit(limit = 100): Promise<AuditLogView[]> {
  const snap = await db().collection(MATCH.audit).orderBy('createdAt', 'desc').limit(Math.min(limit, 200)).get();
  return snap.docs.map((doc) => mapAudit(doc.id, doc.data()));
}

/** Simple cursor helper: `{ v:1, after }` encoded base64url. */
export function encodeCursor(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

export function decodeCursor<T>(value: string | undefined, guard: (d: unknown) => d is T): T | null {
  if (!value) return null;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (guard(decoded)) return decoded;
  } catch {
    // ignored
  }
  throw new ApiError(400, 'invalid_cursor', 'Pagination cursor is invalid');
}