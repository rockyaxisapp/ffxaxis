import { randomInt } from 'node:crypto';
import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentData,
  type Firestore,
  type Query,
  type Transaction,
} from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { TTL, cached, invalidateProfile, invalidateTeamCategories, invalidateTeams } from '../lib/cache.js';
import { firestore } from '../lib/firebase.js';
import type {
  AdminPromoteSchema,
  AdminTeamPatchSchema,
  CreateCategorySchema,
  UpdateCategorySchema,
  UpdateTeamSchema,
} from '../schemas/esports_schemas.js';
import { INVITATION_TTL_HOURS } from '../schemas/esports_schemas.js';
import { getPublicPlayerProfile, type PublicPlayerProfile } from './player_search.js';
import {
  assertTeamNotLockedByMatch,
  assertTeamNotPunished,
  createTeamPunishment,
  extendTeamPunishment,
  getActiveTeamPunishments,
  getTeamActiveMatchLocks,
  getTeamName,
  listAllTeamPunishments,
  listTeamPunishments,
  revokeTeamPunishment,
  type PunishmentType,
  type TeamPunishmentView,
} from './team_restrictions.js';
import type { z } from 'zod';

export const ESPORTS = {
  teams: 'esportsTeams',
  members: 'esportsTeamMembers',
  categories: 'esportsTeamCategories',
  invitations: 'esportsTeamInvitations',
  history: 'esportsTeamQualificationHistory',
  audit: 'esportsTeamAuditLogs',
  teamIds: 'esportsTeamIds',
  userTeam: 'esportsUserTeam',
} as const;

export const TEAM_SIZE = 4;

export type TeamStatus = 'active' | 'suspended' | 'banned' | 'deleted';
export type MemberStatus = 'active' | 'removed';
export type MemberRole = 'leader' | 'member';
export type InvitationStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';

export interface Actor {
  uid: string;
  email?: string;
  role?: string;
}

/* ------------------------------------------------------------------ */
/* Default category configuration                                      */
/* ------------------------------------------------------------------ */

export const DEFAULT_CATEGORIES: {
  slug: string;
  name: string;
  description: string;
  order: number;
  teamLimit: number | null;
  rankingEnabled: boolean;
  rankingLimit: number | null;
  createEligible: boolean;
}[] = [
    {
      slug: 'normal',
      name: 'Normal',
      description: 'Open entry level for every FFx Axis squad. Create your team here.',
      order: 0,
      teamLimit: null,
      rankingEnabled: false,
      rankingLimit: null,
      createEligible: true,
    },
    {
      slug: 'mtn',
      name: 'MTN',
      description: 'Rising Nepalese squads climbing the competitive ladder.',
      order: 1,
      teamLimit: 99,
      rankingEnabled: true,
      rankingLimit: 99,
      createEligible: false,
    },
    {
      slug: 'htn',
      name: 'HTN',
      description: 'High-tier teams fighting for national recognition.',
      order: 2,
      teamLimit: 99,
      rankingEnabled: true,
      rankingLimit: 99,
      createEligible: false,
    },
    {
      slug: 'true-adam',
      name: 'True Adam',
      description: 'Elite squads ranked among the top 12.',
      order: 3,
      teamLimit: 12,
      rankingEnabled: true,
      rankingLimit: 12,
      createEligible: false,
    },
    {
      slug: 'nepal-best',
      name: 'Nepal Best',
      description: 'The top 5 teams in Nepal.',
      order: 4,
      teamLimit: 5,
      rankingEnabled: true,
      rankingLimit: 5,
      createEligible: false,
    },
  ];

let defaultsEnsured = false;

/** Ensures the initial category documents exist (idempotent, runs once per process). */
export async function ensureDefaultCategories(): Promise<void> {
  if (defaultsEnsured) return;
  const db = firestore();
  const snap = await db.collection(ESPORTS.categories).get();
  if (snap.size === 0) {
    const batch = db.batch();
    const now = FieldValue.serverTimestamp();
    for (const def of DEFAULT_CATEGORIES) {
      batch.set(db.collection(ESPORTS.categories).doc(def.slug), {
        name: def.name,
        description: def.description,
        order: def.order,
        teamLimit: def.teamLimit,
        rankingEnabled: def.rankingEnabled,
        rankingLimit: def.rankingLimit,
        createEligible: def.createEligible,
        isActive: true,
        archived: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    await batch.commit();
  }
  defaultsEnsured = true;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

export interface PublicPlayerView {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  avatar: string;
}

export interface CategoryView {
  id: string;
  name: string;
  description: string;
  order: number;
  teamLimit: number | null;
  rankingEnabled: boolean;
  rankingLimit: number | null;
  createEligible: boolean;
  isActive: boolean;
  archived: boolean;
  teamCount?: number;
}

export interface TeamCardView {
  id: string;
  name: string;
  bio: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  status: TeamStatus;
  createdAt: string | null;
  updatedAt: string | null;
  leader: PublicPlayerView | null;
  members: (PublicPlayerView & { role: MemberRole; joinedAt: string | null })[];
  memberCount: number;
}

export interface MyTeamView extends Omit<TeamCardView, 'members'> {
  teamIdCode?: string;
  members: (PublicPlayerView & { role: MemberRole; joinedAt: string | null })[];
  myRole: MemberRole;
}

export interface InvitationView {
  id: string;
  teamId: string;
  teamName: string;
  team: { id: string; name: string; categoryName: string } | null;
  invitedUser: PublicPlayerView | null;
  invitedBy: PublicPlayerView | null;
  status: InvitationStatus;
  createdAt: string | null;
  expiresAt: string | null;
}

export interface QualificationView {
  id: string;
  teamId: string;
  previousCategoryId: string;
  previousCategoryName: string;
  newCategoryId: string;
  newCategoryName: string;
  previousRanking: number | null;
  newRanking: number | null;
  adminId: string;
  adminEmail: string;
  reason: string;
  createdAt: string | null;
}

export interface AuditLogView {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  teamId: string | null;
  targetId: string | null;
  previousState: unknown;
  newState: unknown;
  reason: string;
  createdAt: string | null;
}

/* ------------------------------------------------------------------ */
/* Player views (live profile data — never stored on cards)            */
/* ------------------------------------------------------------------ */

const PLAYER_CACHE_TTL_MS = 30_000;

async function loadPlayerViews(uids: string[]): Promise<Map<string, PublicPlayerView | null>> {
  const unique = Array.from(new Set(uids.filter(Boolean)));
  const result = new Map<string, PublicPlayerView | null>();
  const missing: string[] = [];

  for (const uid of unique) {
    const cached = playerCache.get(uid);
    if (cached && cached.expiresAt > Date.now()) {
      result.set(uid, cached.value);
    } else {
      missing.push(uid);
    }
  }

  if (missing.length > 0) {
    const profiles = await Promise.all(
      missing.map((uid) => getPublicPlayerProfile(uid).catch(() => null)),
    );
    profiles.forEach((profile, index) => {
      const uid = missing[index]!;
      const view = profile ? toPublicPlayer(profile) : null;
      result.set(uid, view);
      playerCache.set(uid, { value: view, expiresAt: Date.now() + PLAYER_CACHE_TTL_MS });
    });
  }
  return result;
}

const playerCache = new Map<string, { value: PublicPlayerView | null; expiresAt: number }>();

export function invalidatePlayerViewCache(uid?: string): void {
  if (uid) playerCache.delete(uid);
  else playerCache.clear();
}

function toPublicPlayer(profile: PublicPlayerProfile): PublicPlayerView {
  return {
    uid: profile.uid,
    username: profile.username,
    realName: profile.realName,
    ign: profile.ign,
    gameUid: profile.gameUid,
    avatar: profile.avatar,
  };
}

function emptyPlayer(uid: string): PublicPlayerView {
  return { uid, username: '', realName: '', ign: '', gameUid: '', avatar: '' };
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

function mapCategory(id: string, data: DocumentData): CategoryView {
  return {
    id,
    name: str(data.name),
    description: str(data.description),
    order: num(data.order) ?? 0,
    teamLimit: num(data.teamLimit),
    rankingEnabled: bool(data.rankingEnabled),
    rankingLimit: num(data.rankingLimit),
    createEligible: bool(data.createEligible),
    isActive: data.isActive !== false,
    archived: data.archived === true,
  };
}

export async function listCategories(includeInactive = false): Promise<CategoryView[]> {
  await ensureDefaultCategories();
  const snap = await firestore().collection(ESPORTS.categories).get();
  const categories = snap.docs
    .map((doc) => mapCategory(doc.id, doc.data()))
    .filter((c) => (includeInactive ? true : c.isActive))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  const db = firestore();
  const counts = await Promise.all(
    categories.map(async (c) => {
      const count = await db
        .collection(ESPORTS.teams)
        .where('categoryId', '==', c.id)
        .where('status', '==', 'active')
        .count()
        .get()
        .catch(() => ({ data: () => ({ count: 0 }) }));
      return { id: c.id, count: count.data().count };
    }),
  );
  const byId = new Map(counts.map((c) => [c.id, c.count]));
  return categories.map((c) => ({ ...c, teamCount: byId.get(c.id) ?? 0 }));
}

async function getCategoryView(categoryId: string): Promise<CategoryView | null> {
  const doc = await firestore().collection(ESPORTS.categories).doc(categoryId).get();
  if (!doc.exists) return null;
  return mapCategory(doc.id, doc.data() ?? {});
}

export async function createCategory(
  admin: Actor,
  input: z.infer<typeof CreateCategorySchema>,
): Promise<CategoryView> {
  await ensureDefaultCategories();
  const db = firestore();
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
  const id = `${slug}-${randomInt(1000, 9999)}`;
  const now = FieldValue.serverTimestamp();
  await db.collection(ESPORTS.categories).doc(id).set({
    name: input.name,
    description: input.description,
    order: input.order ?? 999,
    teamLimit: input.teamLimit,
    rankingEnabled: input.rankingEnabled,
    rankingLimit: input.rankingLimit,
    createEligible: false,
    isActive: input.isActive,
    archived: false,
    createdAt: now,
    updatedAt: now,
  });
  await writeAudit(admin, 'category.create', { targetId: id, newState: { ...input } });
  const created = await getCategoryView(id);
  if (!created) throw new ApiError(500, 'category_create_failed', 'Could not create category');
  return { ...created, teamCount: 0 };
}

export async function updateCategory(
  admin: Actor,
  categoryId: string,
  patch: z.infer<typeof UpdateCategorySchema>,
): Promise<CategoryView> {
  const ref = firestore().collection(ESPORTS.categories).doc(categoryId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'category_not_found', 'Category not found');
  const previous = mapCategory(categoryId, snap.data() ?? {});
  const next = { ...previous, ...patch };
  if (next.rankingEnabled && next.rankingLimit === null) {
    throw new ApiError(400, 'ranking_limit_required', 'Set a ranking limit before enabling ranking');
  }
  if (next.rankingLimit !== null && next.rankingLimit < 1) {
    throw new ApiError(400, 'invalid_ranking_limit', 'Ranking limit must be at least 1');
  }
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.teamLimit !== undefined) update.teamLimit = patch.teamLimit;
  if (patch.rankingEnabled !== undefined) update.rankingEnabled = patch.rankingEnabled;
  if (patch.rankingLimit !== undefined) update.rankingLimit = patch.rankingLimit;
  if (patch.order !== undefined) update.order = patch.order;
  if (patch.isActive !== undefined) update.isActive = patch.isActive;
  if (patch.archived !== undefined) {
    update.archived = patch.archived;
    if (patch.archived) update.isActive = false;
  }
  await ref.update(update);
  await writeAudit(admin, 'category.update', {
    targetId: categoryId,
    previousState: { name: previous.name, teamLimit: previous.teamLimit, rankingEnabled: previous.rankingEnabled, rankingLimit: previous.rankingLimit, order: previous.order, isActive: previous.isActive, archived: previous.archived },
    newState: { ...patch },
  });
  const updated = await getCategoryView(categoryId);
  return updated!;
}

/* ------------------------------------------------------------------ */
/* Team ID generation                                                  */
/* ------------------------------------------------------------------ */

const TEAM_ID_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // no 0/1/I/L/O/U — unambiguous
const TEAM_ID_PREFIX_WORDS = [
  'PHANTOM', 'LEGENDS', 'NEPAL', 'DRAGON', 'TITANS', 'FALCON', 'BLAZE', 'VIPER', 'SHADOW', 'APEX',
  'STORM', 'LYNX', 'HAWK', 'WOLF', 'COBRA', 'RONIN', 'ECHO', 'NOVA', 'KRAKEN', 'SPARTAN',
];

function cleanTeamWord(name: string): string | null {
  const letters = name.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (letters.length < 3) return null;
  return letters.slice(0, 8);
}

function randomTeamIdSegment(): string {
  let out = '';
  for (let i = 0; i < 3; i += 1) out += TEAM_ID_ALPHABET[randomInt(0, TEAM_ID_ALPHABET.length)];
  return out;
}

export function buildTeamIdCandidate(name: string): string {
  const word = cleanTeamWord(name) ?? TEAM_ID_PREFIX_WORDS[randomInt(0, TEAM_ID_PREFIX_WORDS.length)]!;
  return `FFX-${word}-${randomTeamIdSegment()}`;
}

/** Normalizes a Team ID for case-insensitive lookup. */
export function normalizeTeamId(input: string): string {
  return input.trim().toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Eligibility                                                         */
/* ------------------------------------------------------------------ */

/* eslint-disable @typescript-eslint/no-explicit-any */
type TxOrDb = { get: (ref: any) => Promise<any> };

interface RawUser {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  avatar: string;
  isActive: boolean;
  profileCompleted: boolean;
  banned?: boolean;
  restricted?: boolean;
}

function mapRawUser(uid: string, data: DocumentData): RawUser {
  return {
    uid,
    username: str(data.username),
    realName: str(data.realName ?? data.displayName),
    ign: str(data.ign).trim(),
    gameUid: str(data.gameUid).trim(),
    avatar: str(data.profileImageUrl ?? data.photoUrl),
    isActive: data.isActive !== false,
    profileCompleted: data.profileCompleted === true,
    banned: data.banned === true || data.isBanned === true || data.accountStatus === 'banned',
    restricted: data.restricted === true || data.accountStatus === 'restricted' || data.accountStatus === 'suspended',
  };
}

/** Returns a human-readable reason the user cannot be part of a team, or null if eligible. */
function eligibilityProblem(user: RawUser | null, forCreate: boolean): string | null {
  if (!user) return 'FFx Axis profile not found';
  if (user.banned) return 'Account is banned';
  if (user.restricted) return 'Account is restricted';
  if (!user.isActive) return 'Account is disabled';
  if (forCreate && !user.profileCompleted) return 'FFx Axis gaming profile is not complete';
  if (!user.username) return 'Missing FFx Axis username';
  if (!user.ign || !user.gameUid) return 'Free Fire game name (IGN) or UID is missing';
  return null;
}

async function readUser(store: TxOrDb, uid: string): Promise<RawUser | null> {
  const snap = await store.get(firestore().collection('users').doc(uid));
  if (!snap.exists) return null;
  return mapRawUser(uid, snap.data() ?? {});
}

/* ------------------------------------------------------------------ */
/* Members                                                             */
/* ------------------------------------------------------------------ */

function memberDocId(teamId: string, uid: string): string {
  return `${teamId}__${uid}`;
}

function mapMember(id: string, data: DocumentData) {
  return {
    id,
    teamId: str(data.teamId),
    uid: str(data.uid),
    role: (data.role === 'leader' ? 'leader' : 'member') as MemberRole,
    status: (data.status === 'removed' ? 'removed' : 'active') as MemberStatus,
    joinedAt: toIso(data.joinedAt),
    removedAt: toIso(data.removedAt),
  };
}

async function readActiveMembers(teamId: string): Promise<ReturnType<typeof mapMember>[]> {
  const snap = await firestore()
    .collection(ESPORTS.members)
    .where('teamId', '==', teamId)
    .where('status', '==', 'active')
    .get();
  return snap.docs
    .map((doc) => mapMember(doc.id, doc.data()))
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'leader' ? -1 : 1));
}

/** Reads active members transactionally (no index required on the hot path). */
async function readActiveMembersTx(tx: Transaction, teamId: string) {
  const snap = await tx.get(
    firestore().collection(ESPORTS.members).where('teamId', '==', teamId),
  );
  return snap.docs
    .map((doc) => mapMember(doc.id, doc.data()))
    .filter((m) => m.status === 'active')
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'leader' ? -1 : 1));
}

/* ------------------------------------------------------------------ */
/* Team mapping                                                        */
/* ------------------------------------------------------------------ */

function mapTeam(id: string, data: DocumentData): TeamCardView {
  return {
    id,
    name: str(data.name),
    bio: str(data.bio),
    categoryId: str(data.categoryId),
    categoryName: str(data.categoryName),
    ranking: num(data.ranking),
    status: (['active', 'suspended', 'banned', 'deleted'].includes(str(data.status)) ? str(data.status) : 'active') as TeamStatus,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    leader: null,
    members: [],
    memberCount: 0,
  };
}

const TEAM_NAME_CACHE_MS = 15_000;
const teamNameCache = new Map<string, { value: string; expiresAt: number }>();

async function resolveCategoryNames(categoryIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const id of new Set(categoryIds)) {
    if (!id) continue;
    const cached = teamNameCache.get(id);
    if (cached && cached.expiresAt > Date.now()) out.set(id, cached.value);
    else missing.push(id);
  }
  if (missing.length > 0) {
    const docs = await firestore().getAll(...missing.map((id) => firestore().collection(ESPORTS.categories).doc(id)));
    docs.forEach((doc, index) => {
      const name = doc.exists ? str(doc.data()?.name, doc.id) : missing[index]!;
      out.set(missing[index]!, name);
      teamNameCache.set(missing[index]!, { value: name, expiresAt: Date.now() + TEAM_NAME_CACHE_MS });
    });
  }
  return out;
}

export function invalidateCategoryCache(categoryId?: string): void {
  if (categoryId) teamNameCache.delete(categoryId);
  else teamNameCache.clear();
}

/** Hydrates public team cards with live member profiles. */
async function hydrateTeams(teams: TeamCardView[]): Promise<TeamCardView[]> {
  if (teams.length === 0) return teams;
  const db = firestore();
  const memberSnaps = await Promise.all(
    teams.map((team) =>
      db.collection(ESPORTS.members).where('teamId', '==', team.id).get(),
    ),
  );

  const allUids: string[] = [];
  const memberLists = memberSnaps.map((snap) =>
    snap.docs
      .map((doc) => mapMember(doc.id, doc.data()))
      .filter((m) => m.status === 'active')
      .sort((a, b) => (a.role === b.role ? 0 : a.role === 'leader' ? -1 : 1)),
  );
  memberLists.forEach((list) => list.forEach((m) => allUids.push(m.uid)));

  const players = await loadPlayerViews(allUids);

  return teams.map((team, index) => {
    const members = memberLists[index]!.map((m) => {
      const player = players.get(m.uid) ?? emptyPlayer(m.uid);
      return { ...player, role: m.role, joinedAt: m.joinedAt };
    });
    const leaderMember = members.find((m) => m.role === 'leader') ?? null;
    return {
      ...team,
      members,
      memberCount: members.length,
      leader: leaderMember ? { uid: leaderMember.uid, username: leaderMember.username, realName: leaderMember.realName, ign: leaderMember.ign, gameUid: leaderMember.gameUid, avatar: leaderMember.avatar } : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Public listings                                                     */
/* ------------------------------------------------------------------ */

const TEAM_PAGE_SIZE = 10;

function encodeCursor(data: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

function decodeCursor<T>(value: string | undefined, guard: (d: unknown) => d is T): T | null {
  if (!value) return null;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (guard(decoded)) return decoded;
  } catch {
    // fall through
  }
  throw new ApiError(400, 'invalid_cursor', 'Pagination cursor is invalid');
}

interface TeamCursor {
  v: 1;
  ranking?: number | null;
  order?: string;
  id: string;
}

function isTeamCursor(d: unknown): d is TeamCursor {
  return typeof d === 'object' && d !== null && (d as TeamCursor).v === 1 && typeof (d as TeamCursor).id === 'string';
}

export async function listTeamsInCategory(
  categoryId: string,
  cursorValue?: string,
  limit = TEAM_PAGE_SIZE,
): Promise<{ teams: TeamCardView[]; nextCursor: string | null; category: CategoryView }> {
  // Pagination-aware cache: one entry per category + cursor + page size.
  const key = `team:list:${categoryId}:${cursorValue ?? 'first'}:${limit}`;
  return cached(key, { ttl: TTL.TEAM_LIST }, async () => {
    await ensureDefaultCategories();
    const category = await getCategoryView(categoryId);
    if (!category || !category.isActive) {
      throw new ApiError(404, 'category_not_found', 'This team section is not available');
    }
    const db = firestore();
    const base = db
      .collection(ESPORTS.teams)
      .where('categoryId', '==', categoryId)
      .where('status', '==', 'active');

  const cursor = decodeCursor(cursorValue, isTeamCursor);
  const pageSize = Math.min(Math.max(limit, 1), 50);
  let query: Query;
  if (category.rankingEnabled) {
    query = base.orderBy('ranking', 'asc').orderBy(FieldPath.documentId()).limit(pageSize + 1);
  } else {
    query = base.orderBy(FieldPath.documentId()).limit(pageSize + 1);
  }
  if (cursor) {
    query = category.rankingEnabled
      ? query.startAfter(cursor.ranking ?? 0, cursor.id)
      : query.startAfter(cursor.id);
  }

  let snap;
  try {
    snap = await query.get();
  } catch (err) {
    // Composite index may not be deployed yet — fall back to an in-memory sort.
    console.warn('[esports] listTeams fallback', err);
    const all = await base.get();
    const sorted = all.docs
      .map((doc) => mapTeam(doc.id, doc.data()))
      .sort((a, b) =>
        category.rankingEnabled
          ? (a.ranking ?? Number.MAX_SAFE_INTEGER) - (b.ranking ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id)
          : a.id.localeCompare(b.id),
      );
    const startIndex = cursor ? sorted.findIndex((t) => t.id === cursor.id) + 1 : 0;
    const page = sorted.slice(startIndex, startIndex + pageSize);
    const last = page[page.length - 1];
    return {
      teams: await hydrateTeams(page),
      nextCursor:
        startIndex + pageSize < sorted.length && last
          ? encodeCursor({ v: 1, ranking: last.ranking, order: last.id, id: last.id } satisfies TeamCursor)
          : null,
      category,
    };
  }

  const docs = snap.docs.slice(0, pageSize);
  const teams = docs.map((doc) => mapTeam(doc.id, doc.data()));
  const last = teams[teams.length - 1];
  const nextCursor =
    snap.docs.length > pageSize && last
      ? encodeCursor({ v: 1, ranking: last.ranking, order: last.id, id: last.id } satisfies TeamCursor)
      : null;

  return { teams: await hydrateTeams(teams), nextCursor, category };
  });
}

/* ------------------------------------------------------------------ */
/* My team                                                             */
/* ------------------------------------------------------------------ */

async function findActiveMembership(uid: string): Promise<{ teamId: string; role: MemberRole } | null> {
  const db = firestore();
  const pointer = await db.collection(ESPORTS.userTeam).doc(uid).get();
  const pointerTeamId = pointer.exists ? str(pointer.data()?.teamId) : '';
  if (pointerTeamId) {
    const member = await db.collection(ESPORTS.members).doc(memberDocId(pointerTeamId, uid)).get();
    if (member.exists && member.data()?.status === 'active') {
      return { teamId: pointerTeamId, role: member.data()?.role === 'leader' ? 'leader' : 'member' };
    }
  }
  // Fallback: query memberships directly (handles a stale pointer).
  const memberships = await db
    .collection(ESPORTS.members)
    .where('uid', '==', uid)
    .where('status', '==', 'active')
    .get();
  if (memberships.empty) {
    if (pointer.exists) await db.collection(ESPORTS.userTeam).doc(uid).delete().catch(() => undefined);
    return null;
  }
  const doc = memberships.docs[0]!;
  const data = doc.data();
  return { teamId: str(data.teamId), role: data.role === 'leader' ? 'leader' : 'member' };
}

export async function getMyTeam(uid: string): Promise<{ team: MyTeamView | null; invitationsPending: number }> {
  // Short per-user cache (called on Home/Esports/Team every focus). `invalidateTeams()`
  // clears `team:my:*` on any membership/team mutation.
  const { TTL, cached } = await import('../lib/cache.js');
  return cached(`team:my:${uid}`, { ttl: TTL.SHORT }, () => loadMyTeam(uid));
}

async function loadMyTeam(uid: string): Promise<{ team: MyTeamView | null; invitationsPending: number }> {
  const membership = await findActiveMembership(uid);
  let invitationsPending = 0;
  try {
    const pendingSnap = await firestore()
      .collection(ESPORTS.invitations)
      .where('invitedUid', '==', uid)
      .where('status', '==', 'pending')
      .get();
    const now = Date.now();
    invitationsPending = pendingSnap.docs.filter((doc) => {
      const exp = toIso(doc.data().expiresAt);
      return !exp || Date.parse(exp) > now;
    }).length;
  } catch (err) {
    console.warn('[esports] pending invitation count failed', err);
  }

  if (!membership) return { team: null, invitationsPending };

  const db = firestore();
  const teamDoc = await db.collection(ESPORTS.teams).doc(membership.teamId).get();
  if (!teamDoc.exists || teamDoc.data()?.status === 'deleted') return { team: null, invitationsPending };
  const team = mapTeam(teamDoc.id, teamDoc.data() ?? {});
  const hydrated = (await hydrateTeams([team]))[0]!;
  const view: MyTeamView = {
    ...hydrated,
    myRole: membership.role,
  };
  if (membership.role === 'leader') {
    view.teamIdCode = str(teamDoc.data()?.teamIdCode) || undefined;
  }
  return { team: view, invitationsPending };
}

/** All active teams the signed-in user belongs to (for the eSports multi-team selector). */
export async function getMyTeams(uid: string): Promise<{ teams: MyTeamView[] }> {
  const { TTL, cached } = await import('../lib/cache.js');
  return cached(`team:my:${uid}:all`, { ttl: TTL.SHORT }, () => loadMyTeams(uid));
}

async function loadMyTeams(uid: string): Promise<{ teams: MyTeamView[] }> {
  const db = firestore();
  const snap = await db
    .collection(ESPORTS.members)
    .where('uid', '==', uid)
    .where('status', '==', 'active')
    .get();
  const memberships = snap.docs
    .map((doc) => ({
      teamId: str(doc.data().teamId),
      role: (doc.data().role === 'leader' ? 'leader' : 'member') as MemberRole,
    }))
    .filter((m) => m.teamId);
  if (memberships.length === 0) return { teams: [] };
  const teamDocs = await db.getAll(...memberships.map((m) => db.collection(ESPORTS.teams).doc(m.teamId))).catch(() => []);
  const byId = new Map(teamDocs.filter((d) => d.exists && d.data()?.status !== 'deleted').map((d) => [d.id, d]));
  const teams = memberships
    .filter((m) => byId.has(m.teamId))
    .map((m) => mapTeam(m.teamId, byId.get(m.teamId)!.data() ?? {}));
  if (teams.length === 0) return { teams: [] };
  const hydrated = await hydrateTeams(teams);
  const views: MyTeamView[] = hydrated.map((t) => {
    const membership = memberships.find((m) => m.teamId === t.id)!;
    const view: MyTeamView = { ...t, myRole: membership.role };
    if (membership.role === 'leader') {
      view.teamIdCode = str(byId.get(t.id)?.data()?.teamIdCode) || undefined;
    }
    return view;
  });
  return { teams: views };
}

export async function getMyTeamId(uid: string): Promise<{ teamIdCode: string }> {
  const membership = await findActiveMembership(uid);
  if (!membership) throw new ApiError(404, 'not_in_team', 'You are not part of an active team');
  if (membership.role !== 'leader') {
    throw new ApiError(403, 'forbidden', 'Only the team leader can view the Team ID');
  }
  const teamDoc = await firestore().collection(ESPORTS.teams).doc(membership.teamId).get();
  if (!teamDoc.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
  return { teamIdCode: str(teamDoc.data()?.teamIdCode) };
}

/* ------------------------------------------------------------------ */
/* Team creation                                                       */
/* ------------------------------------------------------------------ */

async function generateUniqueTeamId(tx: Transaction, name: string): Promise<string> {
  const db = firestore();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = buildTeamIdCandidate(name);
    const key = normalizeTeamId(candidate);
    const idRef = db.collection(ESPORTS.teamIds).doc(key);
    const existing = await tx.get(idRef);
    if (!existing.exists) {
      return candidate;
    }
  }
  throw new ApiError(503, 'team_id_generation_failed', 'Could not generate a unique Team ID. Try again.');
}

async function validatePlayersForTeam(
  tx: Transaction,
  uids: string[],
  forCreate: boolean,
): Promise<Map<string, RawUser>> {
  const db = firestore();
  const [users, memberships] = await Promise.all([
    Promise.all(uids.map((uid) => tx.get(db.collection('users').doc(uid)))),
    Promise.all(uids.map((uid) => tx.get(db.collection(ESPORTS.userTeam).doc(uid)))),
  ]);

  const result = new Map<string, RawUser>();
  uids.forEach((uid, index) => {
    const user = users[index]!.exists ? mapRawUser(uid, users[index]!.data() ?? {}) : null;
    const problem = eligibilityProblem(user, forCreate);
    if (problem) {
      const who = user?.username ? `@${user.username}` : uid;
      throw new ApiError(422, 'player_ineligible', `Player ${who} cannot be added: ${problem}`, {
        uid,
        username: user?.username ?? '',
        reason: problem,
      });
    }
    result.set(uid, user!);
    const memberSnap = memberships[index]!;
    if (memberSnap.exists) {
      const existingTeam = str(memberSnap.data()?.teamId);
      if (existingTeam) {
        const who = user!.username ? `@${user!.username}` : uid;
        throw new ApiError(409, 'player_already_in_team', `Player ${who} already belongs to another active team`, {
          uid,
          username: user!.username,
        });
      }
    }
  });
  return result;
}

export async function createTeam(
  leaderUid: string,
  input: { name: string; bio: string; playerUids: string[] },
): Promise<MyTeamView> {
  await ensureDefaultCategories();
  const db = firestore();

  const playerUids = input.playerUids.map((u) => u.trim()).filter(Boolean);
  const uids = [leaderUid, ...playerUids];
  if (uids.length !== TEAM_SIZE) {
    throw new ApiError(400, 'team_size', 'A team must have exactly four players');
  }
  if (new Set(uids).size !== TEAM_SIZE) {
    throw new ApiError(400, 'duplicate_player', 'Each player can only be selected once');
  }

  const categories = await listCategories(false);
  const normal = categories.find((c) => c.createEligible) ?? categories[0];
  if (!normal) throw new ApiError(503, 'no_category', 'No team category is available');
  const settings = await getTeamSettings();
  if (!settings.teamCreationEnabled) {
    throw new ApiError(409, 'team_creation_disabled', 'Team creation is currently disabled by FFx Axis admins');
  }
  if (settings.globalTeamLimit !== null) {
    const activeTeams = await countActiveTeams();
    if (activeTeams >= settings.globalTeamLimit) {
      throw new ApiError(409, 'global_team_limit', 'The global team limit has been reached');
    }
  }
  if (settings.maxMembersPerTeam !== TEAM_SIZE) {
    // Team size is fixed at four for standard squad play; settings keep a sane max.
  }
  if (!normal.isActive || normal.archived) {
    throw new ApiError(409, 'category_unavailable', 'Team creation is currently unavailable');
  }
  if (normal.teamLimit !== null && (normal.teamCount ?? 0) >= normal.teamLimit) {
    throw new ApiError(409, 'category_full', `${normal.name} has reached its team limit`);
  }

  const teamRef = db.collection(ESPORTS.teams).doc();
  let teamIdCode = '';

  await db.runTransaction(async (transaction) => {
    // Validate players first so a failed eligibility check throws before any writes.
    const players = await validatePlayersForTeam(transaction, uids, true);
    void players;
    teamIdCode = await generateUniqueTeamId(transaction, input.name);
    const now = FieldValue.serverTimestamp();

    transaction.create(teamRef, {
      name: input.name,
      bio: input.bio ?? '',
      teamIdCode,
      teamIdKey: normalizeTeamId(teamIdCode),
      creatorUid: leaderUid,
      leaderUid,
      categoryId: normal.id,
      categoryName: normal.name,
      ranking: null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    // Reserve the readable Team ID atomically (unique doc id = case-insensitive key).
    transaction.create(db.collection(ESPORTS.teamIds).doc(normalizeTeamId(teamIdCode)), {
      teamId: teamRef.id,
      teamName: input.name,
      reservedAt: now,
    });

    uids.forEach((uid) => {
      const isLeader = uid === leaderUid;
      transaction.create(db.collection(ESPORTS.members).doc(memberDocId(teamRef.id, uid)), {
        teamId: teamRef.id,
        uid,
        role: isLeader ? 'leader' : 'member',
        status: 'active',
        joinedAt: now,
      });
      transaction.set(db.collection(ESPORTS.userTeam).doc(uid), {
        teamId: teamRef.id,
        role: isLeader ? 'leader' : 'member',
        joinedAt: now,
      });
    });

    transaction.set(db.collection(ESPORTS.history).doc(), {
      teamId: teamRef.id,
      previousCategoryId: '',
      previousCategoryName: '',
      newCategoryId: normal.id,
      newCategoryName: normal.name,
      previousRanking: null,
      newRanking: null,
      adminId: 'system',
      adminEmail: '',
      reason: 'Team created',
      createdAt: now,
    });

    // The creator's profile is guaranteed by validation; keep the map reference used.
    void players;
  });

  invalidatePlayerViewCache();

  const membership = await findActiveMembership(leaderUid);
  const { team } = await getMyTeam(leaderUid);
  if (!team || !membership) throw new ApiError(500, 'team_create_failed', 'Team was created but could not be loaded');
  return team;
}

/* ------------------------------------------------------------------ */
/* Team editing (leader)                                               */
/* ------------------------------------------------------------------ */

async function requireLeaderTeam(uid: string): Promise<{ teamId: string; teamDoc: DocumentData }> {
  const membership = await findActiveMembership(uid);
  if (!membership) throw new ApiError(403, 'forbidden', 'You are not part of an active team');
  if (membership.role !== 'leader') throw new ApiError(403, 'forbidden', 'Only the team leader can perform this action');
  const doc = await firestore().collection(ESPORTS.teams).doc(membership.teamId).get();
  if (!doc.exists || doc.data()?.status === 'deleted') throw new ApiError(404, 'team_not_found', 'Team not found');
  if (doc.data()?.status !== 'active') throw new ApiError(409, 'team_inactive', 'This team is currently suspended');
  return { teamId: membership.teamId, teamDoc: doc.data() ?? {} };
}

export async function updateMyTeam(
  uid: string,
  patch: z.infer<typeof UpdateTeamSchema>,
): Promise<MyTeamView> {
  const { teamId } = await requireLeaderTeam(uid);
  // Team locked by an active/playing registered match — details that affect the
  // registered team cannot be changed until the match leaves active/playing.
  await assertTeamNotLockedByMatch(teamId, 'change team details');
  await assertTeamNotPunished(teamId, 'no_leave_or_modify', 'change team details');
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.bio !== undefined) update.bio = patch.bio;
  await firestore().collection(ESPORTS.teams).doc(teamId).update(update);
  if (patch.name !== undefined) {
    const doc = await firestore().collection(ESPORTS.teams).doc(teamId).get();
    const key = normalizeTeamId(str(doc.data()?.teamIdCode));
    if (key) await firestore().collection(ESPORTS.teamIds).doc(key).update({ teamName: patch.name }).catch(() => undefined);
  }
  const { team } = await getMyTeam(uid);
  if (!team) throw new ApiError(404, 'team_not_found', 'Team not found');
  await invalidateTeams(teamId);
  await invalidateTeamCategories();
  return team;
}

export async function deleteMyTeam(uid: string, reason = ''): Promise<void> {
  const { teamId, teamDoc } = await requireLeaderTeam(uid);
  // Registered for an active/playing match → the team cannot be deleted.
  await assertTeamNotLockedByMatch(teamId, 'delete the team');
  await assertTeamNotPunished(teamId, 'no_delete', 'delete the team');
  await assertTeamNotPunished(teamId, 'no_leave_or_modify', 'delete the team');
  const db = firestore();
  const now = FieldValue.serverTimestamp();

  await db.runTransaction(async (tx) => {
    const teamRef = db.collection(ESPORTS.teams).doc(teamId);
    const teamSnap = await tx.get(teamRef);
    if (!teamSnap.exists || teamSnap.data()?.status === 'deleted') throw new ApiError(404, 'team_not_found', 'Team not found');
    const members = await readActiveMembersTx(tx, teamId);
    const pendingInvites = await tx.get(
      db.collection(ESPORTS.invitations).where('teamId', '==', teamId).where('status', '==', 'pending'),
    );

    tx.update(teamRef, {
      status: 'deleted',
      deletedAt: now,
      deletedBy: uid,
      ranking: null,
      updatedAt: now,
    });
    members.forEach((m) => {
      tx.update(db.collection(ESPORTS.members).doc(m.id), {
        status: 'removed',
        removedAt: now,
        removalReason: reason || 'Team deleted',
      });
      tx.delete(db.collection(ESPORTS.userTeam).doc(m.uid));
    });
    pendingInvites.docs.forEach((doc) => {
      tx.update(doc.ref, { status: 'cancelled', resolvedAt: now });
    });
    const key = normalizeTeamId(str(teamDoc.teamIdCode));
    tx.set(db.collection(ESPORTS.audit).doc(), {
      adminId: uid,
      adminEmail: '',
      action: 'team.delete',
      teamId,
      targetId: teamId,
      previousState: { status: teamDoc.status, categoryId: teamDoc.categoryId, ranking: teamDoc.ranking ?? null, memberCount: members.length },
      newState: { status: 'deleted' },
      reason: reason || 'Deleted by team leader',
      createdAt: now,
    });
    void key;
  });
}

/* ------------------------------------------------------------------ */
/* Invitations                                                         */
/* ------------------------------------------------------------------ */

function mapInvitation(id: string, data: DocumentData): InvitationView {
  return {
    id,
    teamId: str(data.teamId),
    teamName: str(data.teamName),
    team: null,
    invitedUser: null,
    invitedBy: null,
    status: (['pending', 'accepted', 'rejected', 'cancelled', 'expired'].includes(str(data.status)) ? str(data.status) : 'pending') as InvitationStatus,
    createdAt: toIso(data.createdAt),
    expiresAt: toIso(data.expiresAt),
  };
}

function isExpired(data: DocumentData): boolean {
  const exp = toIso(data.expiresAt);
  return Boolean(exp && Date.parse(exp) <= Date.now());
}

async function hydrateInvitations(invites: InvitationView[], raw: DocumentData[]): Promise<InvitationView[]> {
  const uids: string[] = [];
  raw.forEach((d) => {
    uids.push(str(d.invitedUid), str(d.invitedByUid));
  });
  const players = await loadPlayerViews(uids);
  const categoryIds = raw.map((d) => str(d.categoryId));
  const categoryNames = await resolveCategoryNames(categoryIds);
  return invites.map((inv, index) => {
    const d = raw[index]!;
    const invitedUid = str(d.invitedUid);
    const byUid = str(d.invitedByUid);
    return {
      ...inv,
      team: { id: inv.teamId, name: str(d.teamName), categoryName: categoryNames.get(str(d.categoryId)) ?? str(d.categoryName) },
      invitedUser: players.get(invitedUid) ?? emptyPlayer(invitedUid),
      invitedBy: players.get(byUid) ?? emptyPlayer(byUid),
      status: inv.status === 'pending' && isExpired(d) ? 'expired' : inv.status,
    };
  });
}

export async function sendInvitation(
  leaderUid: string,
  invitedUid: string,
): Promise<InvitationView> {
  if (!invitedUid) throw new ApiError(400, 'invalid_player', 'Select a player to invite');
  if (invitedUid === leaderUid) throw new ApiError(400, 'self_invite', 'You cannot invite yourself');
  const { teamId, teamDoc } = await requireLeaderTeam(leaderUid);
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  const inviteRef = db.collection(ESPORTS.invitations).doc();
  const nowMs = Date.now();
  const expiresAt = Timestamp.fromMillis(nowMs + INVITATION_TTL_HOURS * 60 * 60 * 1000);

  await db.runTransaction(async (tx) => {
    const teamSnap = await tx.get(teamRef);
    if (!teamSnap.exists || teamSnap.data()?.status !== 'active') {
      throw new ApiError(409, 'team_inactive', 'This team is not active');
    }
    const userSnap = await tx.get(db.collection('users').doc(invitedUid));
    const user = userSnap.exists ? mapRawUser(invitedUid, userSnap.data() ?? {}) : null;
    const problem = eligibilityProblem(user, false);
    if (problem) {
      throw new ApiError(422, 'player_ineligible', `${user?.username ? `@${user.username}` : 'This player'} cannot be invited: ${problem}`);
    }

    const membersSnap = await tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId));
    const activeMembers = membersSnap.docs.map((d) => mapMember(d.id, d.data())).filter((m) => m.status === 'active');
    if (activeMembers.some((m) => m.uid === invitedUid)) {
      throw new ApiError(409, 'already_member', 'This player is already in your team');
    }
    // An active roster of four must be reduced by a replacement before a new invite is sent.
    if (activeMembers.length >= TEAM_SIZE) {
      throw new ApiError(409, 'team_full', 'Your team already has four players. Remove a player before inviting a replacement.');
    }

    const memberPointer = await tx.get(db.collection(ESPORTS.userTeam).doc(invitedUid));
    if (memberPointer.exists && str(memberPointer.data()?.teamId) && str(memberPointer.data()?.teamId) !== teamId) {
      throw new ApiError(409, 'player_already_in_team', 'This player already belongs to another active team');
    }

    const existingInvites = await tx.get(
      db.collection(ESPORTS.invitations).where('invitedUid', '==', invitedUid).where('status', '==', 'pending'),
    );
    const conflicting = existingInvites.docs.find((d) => {
      const exp = toIso(d.data().expiresAt);
      return (!exp || Date.parse(exp) > nowMs) && str(d.data().teamId) !== teamId;
    });
    if (conflicting) {
      throw new ApiError(409, 'invite_conflict', 'This player already has a pending invitation from another team');
    }
    const duplicateForTeam = existingInvites.docs.find((d) => {
      const exp = toIso(d.data().expiresAt);
      return str(d.data().teamId) === teamId && (!exp || Date.parse(exp) > nowMs);
    });
    if (duplicateForTeam) {
      throw new ApiError(409, 'invite_exists', 'An active invitation is already pending for this player');
    }

    tx.create(inviteRef, {
      teamId,
      teamName: str(teamDoc.name),
      categoryId: str(teamDoc.categoryId),
      categoryName: str(teamDoc.categoryName),
      invitedUid,
      invitedByUid: leaderUid,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
    });
  });

  const doc = await inviteRef.get();
  const mapped = mapInvitation(doc.id, doc.data() ?? {});
  const [view] = await hydrateInvitations([mapped], [{ ...(doc.data() ?? {}), invitedUid, invitedByUid: leaderUid, categoryId: str(teamDoc.categoryId) }]);
  return view!;
}

/**
 * Resends an invitation that is expired, rejected or cancelled by resetting it
 * back to `pending` with a fresh expiry (same invitation document is reused).
 * Prevents duplicate active invitations — a still-pending invite cannot be
 * resent (use the send flow instead after it expires or is resolved).
 */
export async function resendInvitation(
  leaderUid: string,
  invitationId: string,
): Promise<InvitationView> {
  const { teamId } = await requireLeaderTeam(leaderUid);
  const db = firestore();
  const ref = db.collection(ESPORTS.invitations).doc(invitationId);
  const nowMs = Date.now();
  const expiresAt = Timestamp.fromMillis(nowMs + INVITATION_TTL_HOURS * 60 * 60 * 1000);
  const data = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(404, 'invitation_not_found', 'Invitation not found');
    const d = snap.data() ?? {};
    if (str(d.teamId) !== teamId) throw new ApiError(403, 'forbidden', 'You can only resend invitations for your team');
    const status = str(d.status);
    if (status === 'pending' && !isExpired(d)) {
      throw new ApiError(409, 'invite_exists', 'This invitation is already pending');
    }
    if (status === 'accepted') {
      throw new ApiError(409, 'invitation_resolved', 'This invitation was already accepted');
    }
    const invitedUid = str(d.invitedUid);
    // Re-check eligibility + team capacity before reactivating the invitation.
    const [userSnap, membersSnap, pendingForUser] = await Promise.all([
      tx.get(db.collection('users').doc(invitedUid)),
      tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId)),
      tx.get(db.collection(ESPORTS.invitations).where('invitedUid', '==', invitedUid).where('status', '==', 'pending')),
    ]);
    const user = userSnap.exists ? mapRawUser(invitedUid, userSnap.data() ?? {}) : null;
    const problem = eligibilityProblem(user, false);
    if (problem) throw new ApiError(422, 'player_ineligible', `This player cannot be invited: ${problem}`);
    const activeMembers = membersSnap.docs.map((doc) => mapMember(doc.id, doc.data())).filter((m) => m.status === 'active');
    if (activeMembers.some((m) => m.uid === invitedUid)) throw new ApiError(409, 'already_member', 'This player is already in your team');
    if (activeMembers.length >= TEAM_SIZE) throw new ApiError(409, 'team_full', 'Your team already has four players.');
    const otherPending = pendingForUser.docs.find((doc) => {
      if (doc.id === invitationId) return false;
      const exp = toIso(doc.data().expiresAt);
      return !exp || Date.parse(exp) > nowMs;
    });
    if (otherPending) {
      throw new ApiError(409, 'invite_exists', 'This player already has another pending invitation');
    }
    tx.update(ref, {
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
      resolvedAt: null,
      resendCount: (num(d.resendCount) ?? 0) + 1,
    });
    return { ...d, status: 'pending', createdAt: new Date().toISOString(), expiresAt: expiresAt.toDate().toISOString(), resolvedAt: null };
  });
  const [view] = await hydrateInvitations([mapInvitation(invitationId, data)], [data]);
  return view!;
}

export async function listTeamInvitations(leaderUid: string): Promise<InvitationView[]> {
  const membership = await findActiveMembership(leaderUid);
  if (!membership) throw new ApiError(403, 'forbidden', 'You are not part of an active team');
  if (membership.role !== 'leader') throw new ApiError(403, 'forbidden', 'Only the team leader can manage invitations');
  const snap = await firestore()
    .collection(ESPORTS.invitations)
    .where('teamId', '==', membership.teamId)
    .get();
  const docs = snap.docs
    .map((doc) => ({ view: mapInvitation(doc.id, doc.data()), raw: doc.data(), ref: doc.ref }))
    .sort((a, b) => (b.view.createdAt ?? '').localeCompare(a.view.createdAt ?? ''));
  // Mark stale pending documents as expired (best effort).
  await Promise.all(
    docs
      .filter((d) => d.view.status === 'expired' && d.raw.status === 'pending')
      .map((d) => d.ref.update({ status: 'expired', resolvedAt: FieldValue.serverTimestamp() }).catch(() => undefined)),
  );
  return hydrateInvitations(docs.map((d) => d.view), docs.map((d) => d.raw));
}

export async function cancelInvitation(leaderUid: string, invitationId: string): Promise<InvitationView> {
  const membership = await findActiveMembership(leaderUid);
  if (!membership) throw new ApiError(403, 'forbidden', 'You are not part of an active team');
  if (membership.role !== 'leader') throw new ApiError(403, 'forbidden', 'Only the team leader can cancel invitations');
  const db = firestore();
  const ref = db.collection(ESPORTS.invitations).doc(invitationId);
  const data = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(404, 'invitation_not_found', 'Invitation not found');
    const d = snap.data() ?? {};
    if (str(d.teamId) !== membership.teamId) throw new ApiError(403, 'forbidden', 'You can only cancel invitations for your team');
    if (d.status !== 'pending') throw new ApiError(409, 'invitation_resolved', 'This invitation is no longer pending');
    if (isExpired(d)) {
      tx.update(ref, { status: 'expired', resolvedAt: FieldValue.serverTimestamp() });
      return { ...d, status: 'expired' };
    }
    tx.update(ref, { status: 'cancelled', resolvedAt: FieldValue.serverTimestamp() });
    return { ...d, status: 'cancelled' };
  });
  const [view] = await hydrateInvitations([mapInvitation(invitationId, data)], [data]);
  return view!;
}

export async function listMyInvitations(uid: string): Promise<InvitationView[]> {
  const db = firestore();
  const snap = await db.collection(ESPORTS.invitations).where('invitedUid', '==', uid).get();
  const docs = snap.docs
    .map((doc) => ({ view: mapInvitation(doc.id, doc.data()), raw: doc.data(), ref: doc.ref }))
    .sort((a, b) => (b.view.createdAt ?? '').localeCompare(a.view.createdAt ?? ''));
  await Promise.all(
    docs
      .filter((d) => d.raw.status === 'pending' && isExpired(d.raw))
      .map((d) => d.ref.update({ status: 'expired', resolvedAt: FieldValue.serverTimestamp() }).catch(() => undefined)),
  );
  return hydrateInvitations(docs.map((d) => d.view), docs.map((d) => d.raw));
}

async function resolveInvitation(
  uid: string,
  invitationId: string,
  accept: boolean,
): Promise<InvitationView> {
  const db = firestore();
  if (accept) {
    const settings = await getTeamSettings();
    if (!settings.teamJoiningEnabled) {
      throw new ApiError(409, 'team_joining_disabled', 'Joining teams is currently disabled by FFx Axis admins');
    }
    // A team registered for an active/playing match cannot accept new members.
    const invitePreview = await db.collection(ESPORTS.invitations).doc(invitationId).get().catch(() => null);
    const lockedTeamId = invitePreview?.exists ? str(invitePreview.data()?.teamId) : '';
    if (lockedTeamId) {
      const locks = await getTeamActiveMatchLocks(lockedTeamId);
      if (locks.length > 0) {
        throw new ApiError(
          409,
          'team_locked',
          'This team is registered for an active match and cannot accept new members right now.',
          { matches: locks.map((l) => ({ matchId: l.matchId, title: l.title, status: l.status })) },
        );
      }
    }
  }
  const inviteRef = db.collection(ESPORTS.invitations).doc(invitationId);
  const nowMs = Date.now();
  const resolved = await db.runTransaction(async (tx) => {
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) throw new ApiError(404, 'invitation_not_found', 'Invitation not found');
    const invite = inviteSnap.data() ?? {};
    if (str(invite.invitedUid) !== uid) throw new ApiError(403, 'forbidden', 'This invitation is not addressed to you');
    if (invite.status !== 'pending') throw new ApiError(409, 'invitation_resolved', 'This invitation is no longer pending');
    if (isExpired(invite)) {
      tx.update(inviteRef, { status: 'expired', resolvedAt: FieldValue.serverTimestamp() });
      return { ...invite, status: 'expired' };
    }
    if (!accept) {
      tx.update(inviteRef, { status: 'rejected', resolvedAt: FieldValue.serverTimestamp() });
      return { ...invite, status: 'rejected' };
    }

    const teamId = str(invite.teamId);
    const teamRef = db.collection(ESPORTS.teams).doc(teamId);
    const [teamSnap, userSnap, pointerSnap, membersSnap] = await Promise.all([
      tx.get(teamRef),
      tx.get(db.collection('users').doc(uid)),
      tx.get(db.collection(ESPORTS.userTeam).doc(uid)),
      tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId)),
    ]);
    if (!teamSnap.exists || teamSnap.data()?.status !== 'active') {
      throw new ApiError(409, 'team_inactive', 'This team is no longer active');
    }
    const user = userSnap.exists ? mapRawUser(uid, userSnap.data() ?? {}) : null;
    const problem = eligibilityProblem(user, false);
    if (problem) throw new ApiError(422, 'player_ineligible', `You cannot join this team: ${problem}`);
    if (pointerSnap.exists && str(pointerSnap.data()?.teamId)) {
      throw new ApiError(409, 'already_in_team', 'You already belong to an active team');
    }
    const activeMembers = membersSnap.docs.map((d) => mapMember(d.id, d.data())).filter((m) => m.status === 'active');
    if (activeMembers.some((m) => m.uid === uid)) throw new ApiError(409, 'already_member', 'You are already a member of this team');
    if (activeMembers.length >= TEAM_SIZE) {
      throw new ApiError(409, 'team_full', 'This team already has four players');
    }

    // Read everything before any write — Firestore transactions require it.
    const otherPending = await tx.get(
      db.collection(ESPORTS.invitations).where('invitedUid', '==', uid).where('status', '==', 'pending'),
    );

    const now = FieldValue.serverTimestamp();
    // Deterministic doc id (`teamId__uid`). A removed player may be re-invited later,
    // so merge-write the membership record instead of creating it.
    tx.set(db.collection(ESPORTS.members).doc(memberDocId(teamId, uid)), {
      teamId,
      uid,
      role: 'member',
      status: 'active',
      joinedAt: now,
      removedAt: null,
      removalReason: null,
    });
    tx.set(db.collection(ESPORTS.userTeam).doc(uid), { teamId, role: 'member', joinedAt: now });
    tx.update(inviteRef, { status: 'accepted', resolvedAt: now });
    // Any other pending invitation for this user becomes invalid once they join a team.
    otherPending.docs.forEach((d) => {
      if (d.id !== invitationId) tx.update(d.ref, { status: 'cancelled', resolvedAt: now });
    });
    tx.update(teamRef, { updatedAt: now });
    void nowMs;
    return { ...invite, status: 'accepted' };
  });
  const [view] = await hydrateInvitations([mapInvitation(invitationId, resolved)], [resolved]);
  return view!;
}

export async function acceptInvitation(uid: string, invitationId: string): Promise<InvitationView> {
  return resolveInvitation(uid, invitationId, true);
}

export async function rejectInvitation(uid: string, invitationId: string): Promise<InvitationView> {
  return resolveInvitation(uid, invitationId, false);
}

/* ------------------------------------------------------------------ */
/* Remove player / replacement                                         */
/* ------------------------------------------------------------------ */

export async function removeMember(leaderUid: string, memberUid: string, reason = ''): Promise<void> {
  const { teamId } = await requireLeaderTeam(leaderUid);
  // Locked by an active match / punished → members cannot be removed or replaced.
  await assertTeamNotLockedByMatch(teamId, 'remove or replace members');
  await assertTeamNotPunished(teamId, 'no_leave_or_modify', 'remove or replace members');
  const db = firestore();
  await db.runTransaction(async (tx) => {
    if (memberUid === leaderUid) throw new ApiError(400, 'cannot_remove_leader', 'The team leader cannot be removed. Delete the team or transfer leadership.');
    const memberRef = db.collection(ESPORTS.members).doc(memberDocId(teamId, memberUid));
    const snap = await tx.get(memberRef);
    if (!snap.exists || snap.data()?.status !== 'active') {
      throw new ApiError(404, 'member_not_found', 'That player is not an active member of your team');
    }
    const now = FieldValue.serverTimestamp();
    tx.update(memberRef, { status: 'removed', removedAt: now, removalReason: reason || 'Removed by leader' });
    tx.delete(db.collection(ESPORTS.userTeam).doc(memberUid));
    tx.update(db.collection(ESPORTS.teams).doc(teamId), { updatedAt: now });
  });
}

/* ------------------------------------------------------------------ */
/* Leader qualification history                                        */
/* ------------------------------------------------------------------ */

export async function getMyTeamHistory(uid: string): Promise<QualificationView[]> {
  const membership = await findActiveMembership(uid);
  if (!membership) throw new ApiError(404, 'not_in_team', 'You are not part of an active team');
  const snap = await firestore()
    .collection(ESPORTS.history)
    .where('teamId', '==', membership.teamId)
    .get();
  return snap.docs
    .map((doc) => mapHistory(doc.id, doc.data()))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/* ------------------------------------------------------------------ */
/* History & audit log                                                 */
/* ------------------------------------------------------------------ */

function mapHistory(id: string, data: DocumentData): QualificationView {
  return {
    id,
    teamId: str(data.teamId),
    previousCategoryId: str(data.previousCategoryId),
    previousCategoryName: str(data.previousCategoryName),
    newCategoryId: str(data.newCategoryId),
    newCategoryName: str(data.newCategoryName),
    previousRanking: num(data.previousRanking),
    newRanking: num(data.newRanking),
    adminId: str(data.adminId),
    adminEmail: str(data.adminEmail),
    reason: str(data.reason),
    createdAt: toIso(data.createdAt),
  };
}

function mapAudit(id: string, data: DocumentData): AuditLogView {
  return {
    id,
    adminId: str(data.adminId),
    adminEmail: str(data.adminEmail),
    action: str(data.action),
    teamId: typeof data.teamId === 'string' ? data.teamId : null,
    targetId: typeof data.targetId === 'string' ? data.targetId : null,
    previousState: data.previousState ?? null,
    newState: data.newState ?? null,
    reason: str(data.reason),
    createdAt: toIso(data.createdAt),
  };
}

async function writeAudit(
  actor: Actor,
  action: string,
  entry: {
    teamId?: string | null;
    targetId?: string | null;
    previousState?: unknown;
    newState?: unknown;
    reason?: string;
  },
): Promise<void> {
  // Admin esports mutation (team/role/punishment/category) → drop admin caches.
  void import('../lib/cache.js').then((c) => c.invalidateAdmin()).catch(() => undefined);
  await firestore().collection(ESPORTS.audit).doc().set({
    adminId: actor.uid,
    adminEmail: actor.email ?? '',
    action,
    teamId: entry.teamId ?? null,
    targetId: entry.targetId ?? null,
    previousState: entry.previousState ?? null,
    newState: entry.newState ?? null,
    reason: entry.reason ?? '',
    createdAt: FieldValue.serverTimestamp(),
  }).catch((err) => console.warn('[esports] audit write failed', err));
}

/** Public audit writer for routes that live outside this module. */
export async function writeAuditEntry(
  actor: Actor,
  action: string,
  entry: {
    teamId?: string | null;
    targetId?: string | null;
    previousState?: unknown;
    newState?: unknown;
    reason?: string;
  },
): Promise<void> {
  return writeAudit(actor, action, entry);
}

export async function listAuditLogs(limit = 50): Promise<AuditLogView[]> {
  const snap = await firestore().collection(ESPORTS.audit).orderBy('createdAt', 'desc').limit(Math.min(limit, 100)).get();
  return snap.docs.map((doc) => mapAudit(doc.id, doc.data()));
}

/* ------------------------------------------------------------------ */
/* Admin: dashboard                                                    */
/* ------------------------------------------------------------------ */

export async function getAdminDashboard(): Promise<{
  totalTeams: number;
  byCategory: { id: string; name: string; count: number }[];
  activeMembers: number;
  pendingInvitations: number;
  suspended: number;
  banned: number;
}> {
  // Admin dashboard scans the full teams + invitations collections → cache it.
  const { TTL, cached } = await import('../lib/cache.js');
  return cached('admin:esports:dashboard', { ttl: TTL.ADMIN_DASHBOARD }, () => loadAdminDashboard());
}

async function loadAdminDashboard(): Promise<{
  totalTeams: number;
  byCategory: { id: string; name: string; count: number }[];
  activeMembers: number;
  pendingInvitations: number;
  suspended: number;
  banned: number;
}> {
  await ensureDefaultCategories();
  const db = firestore();
  const [categories, teamsSnap, membersAgg, invitesSnap, suspended, banned] = await Promise.all([
    listCategories(true),
    db.collection(ESPORTS.teams).get(),
    db.collection(ESPORTS.members).where('status', '==', 'active').count().get().catch(() => ({ data: () => ({ count: 0 }) })),
    db.collection(ESPORTS.invitations).where('status', '==', 'pending').get(),
    db.collection(ESPORTS.teams).where('status', '==', 'suspended').count().get().catch(() => ({ data: () => ({ count: 0 }) })),
    db.collection(ESPORTS.teams).where('status', '==', 'banned').count().get().catch(() => ({ data: () => ({ count: 0 }) })),
  ]);
  const activeTeams = teamsSnap.docs.filter((d) => d.data().status === 'active' || d.data().status === undefined);
  const counts = new Map<string, number>();
  activeTeams.forEach((d) => counts.set(str(d.data().categoryId), (counts.get(str(d.data().categoryId)) ?? 0) + 1));
  const now = Date.now();
  const pendingInvitations = invitesSnap.docs.filter((d) => {
    const exp = toIso(d.data().expiresAt);
    return !exp || Date.parse(exp) > now;
  }).length;
  return {
    totalTeams: activeTeams.length,
    byCategory: categories.map((c) => ({ id: c.id, name: c.name, count: counts.get(c.id) ?? 0 })),
    activeMembers: membersAgg.data().count,
    pendingInvitations,
    suspended: suspended.data().count,
    banned: banned.data().count,
  };
}

/* ------------------------------------------------------------------ */
/* Admin: team management                                              */
/* ------------------------------------------------------------------ */

export interface AdminMemberView {
  uid: string;
  role: MemberRole;
  joinedAt: string | null;
  player: PublicPlayerView;
}

export interface AdminTeamView extends TeamCardView {
  teamIdCode: string;
  creatorUid: string;
  leaderUid: string;
  deletedAt: string | null;
}

async function hydrateAdminTeams(teams: AdminTeamView[]): Promise<AdminTeamView[]> {
  if (teams.length === 0) return teams;
  const db = firestore();
  const snaps = await Promise.all(teams.map((t) => db.collection(ESPORTS.members).where('teamId', '==', t.id).get()));
  const lists = snaps.map((snap) =>
    snap.docs.map((doc) => mapMember(doc.id, doc.data())).filter((m) => m.status === 'active'),
  );
  const uids = lists.flatMap((l) => l.map((m) => m.uid));
  const players = await loadPlayerViews(uids);
  return teams.map((team, i) => {
    const members = lists[i]!.map((m) => ({ ...(players.get(m.uid) ?? emptyPlayer(m.uid)), role: m.role, joinedAt: m.joinedAt }));
    const leader = members.find((m) => m.role === 'leader');
    return {
      ...team,
      members,
      memberCount: members.length,
      leader: leader ? { uid: leader.uid, username: leader.username, realName: leader.realName, ign: leader.ign, gameUid: leader.gameUid, avatar: leader.avatar } : null,
    };
  });
}

function mapAdminTeam(id: string, data: DocumentData): AdminTeamView {
  return {
    ...mapTeam(id, data),
    teamIdCode: str(data.teamIdCode),
    creatorUid: str(data.creatorUid),
    leaderUid: str(data.leaderUid),
    deletedAt: toIso(data.deletedAt),
  };
}

interface AdminCursor {
  v: 1;
  createdAt?: string;
  after?: string;
  query: string;
}

function isAdminCursor(d: unknown): d is AdminCursor {
  return typeof d === 'object' && d !== null && (d as AdminCursor).v === 1 && typeof (d as AdminCursor).query === 'string';
}

/**
 * Admin team search by name, Team ID, username, Free Fire UID or game name.
 * Uses indexed queries where possible and a bounded scan only for broad name matches.
 */
export async function adminListTeams(filter: {
  q?: string;
  categoryId?: string;
  status?: TeamStatus;
  cursor?: string;
  limit?: number;
}): Promise<{ teams: AdminTeamView[]; nextCursor: string | null; total: number; searchMode: string }> {
  // Expensive (name scan + player search + member hydration) → short admin cache.
  const { TTL, cached } = await import('../lib/cache.js');
  const key = `admin:teams:${filter.q ?? ''}:${filter.categoryId ?? ''}:${filter.status ?? ''}:${filter.cursor ?? ''}:${filter.limit ?? 25}`;
  return cached(key, { ttl: TTL.ADMIN_LIST }, () => loadAdminListTeams(filter));
}

async function loadAdminListTeams(filter: {
  q?: string;
  categoryId?: string;
  status?: TeamStatus;
  cursor?: string;
  limit?: number;
}): Promise<{ teams: AdminTeamView[]; nextCursor: string | null; total: number; searchMode: string }> {
  const db = firestore();
  const rawQ = (filter.q ?? '').trim();
  // Accept @username and #team-id style input.
  const q = rawQ.replace(/^@+/, '').replace(/^#+/, '');
  const qLower = q.toLowerCase();
  const pageSize = Math.min(Math.max(filter.limit ?? 25, 1), 100);
  const cursorKey = JSON.stringify([qLower, filter.categoryId ?? '', filter.status ?? '']);
  const cursor = decodeCursor(filter.cursor, isAdminCursor);
  if (cursor && cursor.query !== cursorKey) throw new ApiError(400, 'invalid_cursor', 'Pagination cursor does not match this query');

  let teams: AdminTeamView[] = [];
  let searchMode = 'name';

  if (qLower) {
    // 1) Exact Team ID (case-insensitive, readable format) and FFX- prefix matches.
    const teamIds: string[] = [];
    if (/^ffx-/i.test(q) || /^ffx/i.test(q)) {
      searchMode = 'teamId';
      const idDoc = await db.collection(ESPORTS.teamIds).doc(normalizeTeamId(q)).get();
      if (idDoc.exists && str(idDoc.data()?.teamId)) teamIds.push(str(idDoc.data()?.teamId));
      // Prefix scan of the readable Team ID index (e.g. "FFX-PHAN").
      const prefixSnap = await db
        .collection(ESPORTS.teamIds)
        .orderBy(FieldPath.documentId())
        .startAt(normalizeTeamId(q))
        .endAt(`${normalizeTeamId(q)}\uf8ff`)
        .limit(30)
        .get()
        .catch(() => null);
      if (prefixSnap) {
        prefixSnap.docs.forEach((d) => {
          const tid = str(d.data()?.teamId);
          if (tid) teamIds.push(tid);
        });
      }
    }

    // 2) Player matches: username, Free Fire UID, IGN, real name via the search index.
    let matchedUids: string[] = [];
    if (!teamIds.length && qLower.length >= 2) {
      searchMode = 'player';
      const players = await db.collection('playerSearch').where('keywords', 'array-contains', qLower).limit(50).get().catch(() => null);
      matchedUids = players ? players.docs.map((d) => d.id) : [];
      const exactUsername = await db.collection('playerSearch').where('usernameLower', '==', qLower).limit(5).get().catch(() => null);
      if (exactUsername) matchedUids = Array.from(new Set([...matchedUids, ...exactUsername.docs.map((d) => d.id)]));
      const exactIgn = await db.collection('playerSearch').where('ignLower', '==', qLower).limit(5).get().catch(() => null);
      if (exactIgn) matchedUids = Array.from(new Set([...matchedUids, ...exactIgn.docs.map((d) => d.id)]));
      if (/^\d{2,15}$/.test(qLower)) {
        const exactUid = await db.collection('playerSearch').where('gameUid', '==', qLower).limit(5).get().catch(() => null);
        if (exactUid) matchedUids = Array.from(new Set([...matchedUids, ...exactUid.docs.map((d) => d.id)]));
      }
    }
    let memberTeamIds: string[] = [];
    if (matchedUids.length > 0) {
      const memberSnaps = await Promise.all(
        matchedUids.slice(0, 50).map((uid) => db.collection(ESPORTS.members).where('uid', '==', uid).where('status', '==', 'active').limit(5).get()),
      );
      memberTeamIds = Array.from(new Set(memberSnaps.flatMap((s) => s.docs.map((d) => str(d.data().teamId)))));
    }

    const candidateIds = Array.from(new Set([...teamIds, ...memberTeamIds]));
    const byId = candidateIds.length
      ? (await db.getAll(...candidateIds.map((id) => db.collection(ESPORTS.teams).doc(id)))).filter((d) => d.exists)
      : [];
    let results = byId.map((d) => mapAdminTeam(d.id, d.data() ?? {}));

    // 3) Name contains match (bounded scan of the collection).
    const nameMatches = await db.collection(ESPORTS.teams).orderBy(FieldPath.documentId()).limit(2000).get().catch(() => null);
    if (nameMatches) {
      const seen = new Set(results.map((t) => t.id));
      for (const doc of nameMatches.docs) {
        if (seen.has(doc.id)) continue;
        const data = doc.data();
        if (str(data.name).toLowerCase().includes(qLower)) {
          results.push(mapAdminTeam(doc.id, data));
          seen.add(doc.id);
        }
      }
    }
    teams = filterTeams(results, filter);
  } else {
    const all = await db.collection(ESPORTS.teams).get();
    teams = filterTeams(all.docs.map((d) => mapAdminTeam(d.id, d.data())), filter);
  }

  teams.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.id.localeCompare(b.id));
  const total = teams.length;

  // Cursor pagination over the sorted list (createdAt desc, id asc).
  let start = 0;
  if (cursor?.after && cursor.createdAt !== undefined) {
    const idx = teams.findIndex((t) => t.id === cursor.after);
    start = idx >= 0 ? idx + 1 : 0;
  }
  const page = teams.slice(start, start + pageSize);
  const last = page[page.length - 1];
  return {
    teams: await hydrateAdminTeams(page),
    searchMode,
    nextCursor:
      start + pageSize < teams.length && last
        ? encodeCursor({ v: 1, createdAt: last.createdAt ?? '', after: last.id, query: cursorKey } satisfies AdminCursor)
        : null,
    total,
  };
}

function filterTeams(teams: AdminTeamView[], filter: { categoryId?: string; status?: TeamStatus }): AdminTeamView[] {
  return teams.filter((t) => {
    if (filter.categoryId && t.categoryId !== filter.categoryId) return false;
    if (filter.status) {
      if (filter.status === 'active') return t.status === 'active';
      return t.status === filter.status;
    }
    return t.status !== 'deleted';
  });
}

export async function adminGetTeam(teamId: string): Promise<AdminTeamView> {
  const doc = await firestore().collection(ESPORTS.teams).doc(teamId).get();
  if (!doc.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
  const [team] = await hydrateAdminTeams([mapAdminTeam(doc.id, doc.data() ?? {})]);
  return team!;
}

export async function adminUpdateTeam(
  admin: Actor,
  teamId: string,
  patch: z.infer<typeof AdminTeamPatchSchema>,
): Promise<AdminTeamView> {
  const db = firestore();
  const ref = db.collection(ESPORTS.teams).doc(teamId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
  const previous = mapAdminTeam(teamId, snap.data() ?? {});
  if (previous.status === 'deleted') throw new ApiError(409, 'team_deleted', 'Deleted teams cannot be restored or edited');
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.bio !== undefined) update.bio = patch.bio;
  if (patch.status !== undefined) {
    if (patch.status === 'banned') update.bannedAt = FieldValue.serverTimestamp();
    if (patch.status === 'active') {
      update.bannedAt = null;
      update.suspendedAt = null;
    }
    if (patch.status === 'suspended') update.suspendedAt = FieldValue.serverTimestamp();
    update.status = patch.status;
  }
  await ref.update(update);
  if (patch.name !== undefined) {
    const key = normalizeTeamId(previous.teamIdCode);
    if (key) await db.collection(ESPORTS.teamIds).doc(key).update({ teamName: patch.name }).catch(() => undefined);
  }
  const action =
    patch.status === 'banned' ? 'team.ban' : patch.status === 'suspended' ? 'team.suspend' : patch.status === 'active' ? 'team.restore' : 'team.update';
  await writeAudit(admin, action, {
    teamId,
    previousState: { name: previous.name, bio: previous.bio, status: previous.status },
    newState: { name: patch.name ?? previous.name, bio: patch.bio ?? previous.bio, status: patch.status ?? previous.status },
    reason: patch.reason ?? '',
  });
  return adminGetTeam(teamId);
}

export async function adminDeleteTeam(admin: Actor, teamId: string, reason: string): Promise<void> {
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  const now = FieldValue.serverTimestamp();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(teamRef);
    if (!snap.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
    const previous = mapAdminTeam(teamId, snap.data() ?? {});
    const members = await readActiveMembersTx(tx, teamId);
    const pendingInvites = await tx.get(
      db.collection(ESPORTS.invitations).where('teamId', '==', teamId).where('status', '==', 'pending'),
    );
    tx.update(teamRef, { status: 'deleted', deletedAt: now, deletedBy: admin.uid, ranking: null, updatedAt: now });
    members.forEach((m) => {
      tx.update(db.collection(ESPORTS.members).doc(m.id), { status: 'removed', removedAt: now, removalReason: reason || 'Admin deleted team' });
      tx.delete(db.collection(ESPORTS.userTeam).doc(m.uid));
    });
    pendingInvites.docs.forEach((doc) => tx.update(doc.ref, { status: 'cancelled', resolvedAt: now }));
    tx.set(db.collection(ESPORTS.audit).doc(), {
      adminId: admin.uid,
      adminEmail: admin.email ?? '',
      action: 'team.delete',
      teamId,
      targetId: teamId,
      previousState: { name: previous.name, status: previous.status, categoryId: previous.categoryId, ranking: previous.ranking, members: members.map((m) => m.uid) },
      newState: { status: 'deleted' },
      reason,
      createdAt: now,
    });
  });
}

export async function adminAddMember(admin: Actor, teamId: string, uid: string, reason: string): Promise<AdminTeamView> {
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  await db.runTransaction(async (tx) => {
    const teamSnap = await tx.get(teamRef);
    if (!teamSnap.exists || teamSnap.data()?.status === 'deleted') throw new ApiError(404, 'team_not_found', 'Team not found');
    if (teamSnap.data()?.status !== 'active') throw new ApiError(409, 'team_inactive', 'Activate the team before changing members');
    const user = await readUser(tx, uid);
    const problem = eligibilityProblem(user, false);
    if (problem) throw new ApiError(422, 'player_ineligible', `Player cannot be added: ${problem}`);
    const pointer = await tx.get(db.collection(ESPORTS.userTeam).doc(uid));
    if (pointer.exists && str(pointer.data()?.teamId)) {
      throw new ApiError(409, 'player_already_in_team', 'This player already belongs to another active team');
    }
    const membersSnap = await tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId));
    const active = membersSnap.docs.map((d) => mapMember(d.id, d.data())).filter((m) => m.status === 'active');
    if (active.some((m) => m.uid === uid)) throw new ApiError(409, 'already_member', 'This player is already in the team');
    if (active.length >= TEAM_SIZE) throw new ApiError(409, 'team_full', 'A team cannot exceed four active members');
    const now = FieldValue.serverTimestamp();
    tx.set(db.collection(ESPORTS.members).doc(memberDocId(teamId, uid)), {
      teamId,
      uid,
      role: 'member',
      status: 'active',
      joinedAt: now,
      removedAt: null,
      removalReason: null,
    });
    tx.set(db.collection(ESPORTS.userTeam).doc(uid), { teamId, role: 'member', joinedAt: now });
    tx.update(teamRef, { updatedAt: now });
  });
  await writeAudit(admin, 'team.member.add', { teamId, targetId: uid, newState: { uid, role: 'member' }, reason });
  invalidatePlayerViewCache();
  return adminGetTeam(teamId);
}

export async function adminRemoveMember(admin: Actor, teamId: string, uid: string, reason: string): Promise<AdminTeamView> {
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(teamRef);
    if (!snap.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
    const membersSnap = await tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId));
    const active = membersSnap.docs.map((d) => mapMember(d.id, d.data())).filter((m) => m.status === 'active');
    const target = active.find((m) => m.uid === uid);
    if (!target) throw new ApiError(404, 'member_not_found', 'That player is not an active member of this team');
    const now = FieldValue.serverTimestamp();
    if (target.role === 'leader') {
      const replacement = active.find((m) => m.uid !== uid);
      if (!replacement) {
        throw new ApiError(409, 'leader_required', 'A team needs a leader. Add another player before removing the current leader.');
      }
      tx.update(db.collection(ESPORTS.members).doc(replacement.id), { role: 'leader' });
      tx.set(db.collection(ESPORTS.userTeam).doc(replacement.uid), { teamId, role: 'leader', joinedAt: replacement.joinedAt }, { merge: true });
      tx.update(teamRef, { leaderUid: replacement.uid, updatedAt: now });
    }
    tx.update(db.collection(ESPORTS.members).doc(target.id), { status: 'removed', removedAt: now, removalReason: reason || 'Removed by admin' });
    tx.delete(db.collection(ESPORTS.userTeam).doc(uid));
    tx.update(teamRef, { updatedAt: now });
  });
  await writeAudit(admin, 'team.member.remove', { teamId, targetId: uid, reason });
  invalidatePlayerViewCache();
  return adminGetTeam(teamId);
}

export async function adminChangeLeader(admin: Actor, teamId: string, uid: string, reason: string): Promise<AdminTeamView> {
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  const previousLeader = await db.runTransaction(async (tx) => {
    const snap = await tx.get(teamRef);
    if (!snap.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
    if (snap.data()?.status === 'deleted') throw new ApiError(409, 'team_deleted', 'This team is deleted');
    const membersSnap = await tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId));
    const active = membersSnap.docs.map((d) => mapMember(d.id, d.data())).filter((m) => m.status === 'active');
    const target = active.find((m) => m.uid === uid);
    if (!target) throw new ApiError(404, 'member_not_found', 'The new leader must be an active member of the team');
    const old = active.find((m) => m.role === 'leader');
    active.forEach((m) => {
      const role: MemberRole = m.uid === uid ? 'leader' : 'member';
      tx.update(db.collection(ESPORTS.members).doc(m.id), { role });
      tx.set(db.collection(ESPORTS.userTeam).doc(m.uid), { teamId, role, joinedAt: m.joinedAt }, { merge: true });
    });
    tx.update(teamRef, { leaderUid: uid, updatedAt: FieldValue.serverTimestamp() });
    return old?.uid ?? str(snap.data()?.leaderUid);
  });
  await writeAudit(admin, 'team.leader.change', { teamId, targetId: uid, previousState: { leaderUid: previousLeader }, newState: { leaderUid: uid }, reason });
  invalidatePlayerViewCache();
  return adminGetTeam(teamId);
}

/* ------------------------------------------------------------------ */
/* Admin: promotion, ranking                                           */
/* ------------------------------------------------------------------ */

async function assertRankingFree(
  tx: Transaction,
  categoryId: string,
  ranking: number,
  excludeTeamId: string,
): Promise<{ id: string; name: string } | null> {
  const db = firestore();
  const snap = await tx.get(
    db.collection(ESPORTS.teams).where('categoryId', '==', categoryId).where('ranking', '==', ranking),
  );
  const holder = snap.docs.find((d) => d.id !== excludeTeamId && d.data().status !== 'deleted');
  return holder ? { id: holder.id, name: str(holder.data().name) } : null;
}

export async function adminMoveTeam(
  admin: Actor,
  teamId: string,
  input: z.infer<typeof AdminPromoteSchema>,
): Promise<AdminTeamView> {
  await ensureDefaultCategories();
  const db = firestore();
  const teamRef = db.collection(ESPORTS.teams).doc(teamId);
  const targetRef = db.collection(ESPORTS.categories).doc(input.targetCategoryId);

  await db.runTransaction(async (tx) => {
    const [teamSnap, targetSnap] = await Promise.all([tx.get(teamRef), tx.get(targetRef)]);
    if (!teamSnap.exists) throw new ApiError(404, 'team_not_found', 'Team not found');
    if (!targetSnap.exists) throw new ApiError(404, 'category_not_found', 'Target category not found');
    const team = teamSnap.data() ?? {};
    const target = mapCategory(targetRef.id, targetSnap.data() ?? {});
    if (team.status !== 'active') {
      throw new ApiError(409, 'team_inactive', 'Only active teams can be promoted or demoted');
    }
    if (target.archived || !target.isActive) {
      throw new ApiError(409, 'category_unavailable', 'The target category is disabled or archived');
    }
    const previousCategoryId = str(team.categoryId);
    const previousRanking = num(team.ranking);
    if (previousCategoryId === target.id && previousRanking === (input.ranking ?? null)) {
      throw new ApiError(400, 'no_change', 'The team is already in this category and ranking');
    }

    // Capacity check (excluding this team if it is already in the target category).
    const categoryTeams = (await tx.get(db.collection(ESPORTS.teams).where('categoryId', '==', target.id))).docs
      .map((d) => ({ id: d.id, data: d.data() }))
      .filter((t) => t.id !== teamId && t.data.status !== 'deleted');
    const activeCount = categoryTeams.filter((t) => t.data.status === 'active').length;
    if (target.teamLimit !== null && activeCount >= target.teamLimit) {
      throw new ApiError(409, 'category_full', `${target.name} has reached its team limit (${target.teamLimit})`);
    }

    let newRanking: number | null = input.ranking ?? null;
    if (!target.rankingEnabled) {
      if (newRanking !== null) throw new ApiError(400, 'ranking_disabled', `${target.name} does not use rankings`);
      newRanking = null;
    } else {
      if (newRanking === null) throw new ApiError(400, 'ranking_required', `${target.name} requires a ranking between 1 and ${target.rankingLimit ?? 0}`);
      if (target.rankingLimit === null || newRanking < 1 || newRanking > target.rankingLimit) {
        throw new ApiError(400, 'ranking_out_of_range', `Ranking positions in ${target.name} run from 1 to ${target.rankingLimit ?? 0}`);
      }
      const occupant = await assertRankingFree(tx, target.id, newRanking, teamId);
      if (occupant) {
        if (input.conflict === 'error') {
          throw new ApiError(409, 'ranking_conflict', `Rank #${newRanking} in ${target.name} is already held by ${occupant.name}`, {
            conflictTeamId: occupant.id,
            conflictTeamName: occupant.name,
          });
        }
        const occupantRef = db.collection(ESPORTS.teams).doc(occupant.id);
        const occupantSnap = await tx.get(occupantRef);
        const occupantData = occupantSnap.data() ?? {};
        if (input.conflict === 'swap') {
          if (previousCategoryId === target.id && previousRanking !== null) {
            tx.update(occupantRef, { ranking: previousRanking, updatedAt: FieldValue.serverTimestamp() });
          } else {
            // Find the lowest free position for the displaced team.
            const occupied = new Set<number>(
              categoryTeams.filter((t) => t.data.status === 'active').map((t) => num(t.data.ranking)).filter((n): n is number => n !== null),
            );
            occupied.add(newRanking);
            let slot = 1;
            while (occupied.has(slot)) slot += 1;
            if (target.rankingLimit === null || slot > target.rankingLimit) {
              throw new ApiError(409, 'category_full', 'No free ranking position is available to swap');
            }
            tx.update(occupantRef, { ranking: slot, updatedAt: FieldValue.serverTimestamp() });
          }
        } else {
          // displace: the occupant loses its numeric ranking.
          tx.update(occupantRef, { ranking: null, updatedAt: FieldValue.serverTimestamp() });
        }
      }
    }

    const now = FieldValue.serverTimestamp();
    tx.update(teamRef, {
      categoryId: target.id,
      categoryName: target.name,
      ranking: newRanking,
      updatedAt: now,
    });
    tx.set(db.collection(ESPORTS.history).doc(), {
      teamId,
      previousCategoryId,
      previousCategoryName: str(team.categoryName),
      newCategoryId: target.id,
      newCategoryName: target.name,
      previousRanking,
      newRanking,
      adminId: admin.uid,
      adminEmail: admin.email ?? '',
      reason: input.reason,
      createdAt: now,
    });
  });

  const action = previousIsPromotion(teamId) ? 'team.promote' : 'team.promote';
  await writeAudit(admin, action, {
    teamId,
    newState: { categoryId: input.targetCategoryId, ranking: input.ranking ?? null, conflict: input.conflict },
    reason: input.reason,
  });
  return adminGetTeam(teamId);
}

function previousIsPromotion(_teamId: string): boolean {
  return true;
}

/** Swaps the ranking positions of two teams in the same category. */
export async function adminSwapRanking(
  admin: Actor,
  teamId: string,
  input: { otherTeamId: string; reason: string },
): Promise<{ a: AdminTeamView; b: AdminTeamView }> {
  if (teamId === input.otherTeamId) throw new ApiError(400, 'invalid_swap', 'Choose a different team to swap with');
  const db = firestore();
  const refA = db.collection(ESPORTS.teams).doc(teamId);
  const refB = db.collection(ESPORTS.teams).doc(input.otherTeamId);
  await db.runTransaction(async (tx) => {
    const [snapA, snapB] = await Promise.all([tx.get(refA), tx.get(refB)]);
    if (!snapA.exists || !snapB.exists) throw new ApiError(404, 'team_not_found', 'One of the teams was not found');
    const a = snapA.data() ?? {};
    const b = snapB.data() ?? {};
    if (str(a.categoryId) !== str(b.categoryId)) throw new ApiError(400, 'different_categories', 'Teams must be in the same category to swap rankings');
    const rankA = num(a.ranking);
    const rankB = num(b.ranking);
    if (rankA === null || rankB === null) throw new ApiError(400, 'no_ranking', 'Both teams need a ranking to swap');
    const now = FieldValue.serverTimestamp();
    tx.update(refA, { ranking: rankB, updatedAt: now });
    tx.update(refB, { ranking: rankA, updatedAt: now });
    tx.set(db.collection(ESPORTS.history).doc(), {
      teamId,
      previousCategoryId: str(a.categoryId),
      previousCategoryName: str(a.categoryName),
      newCategoryId: str(a.categoryId),
      newCategoryName: str(a.categoryName),
      previousRanking: rankA,
      newRanking: rankB,
      adminId: admin.uid,
      adminEmail: admin.email ?? '',
      reason: input.reason || 'Ranking swap',
      createdAt: now,
    });
    tx.set(db.collection(ESPORTS.history).doc(), {
      teamId: input.otherTeamId,
      previousCategoryId: str(b.categoryId),
      previousCategoryName: str(b.categoryName),
      newCategoryId: str(b.categoryId),
      newCategoryName: str(b.categoryName),
      previousRanking: rankB,
      newRanking: rankA,
      adminId: admin.uid,
      adminEmail: admin.email ?? '',
      reason: input.reason || 'Ranking swap',
      createdAt: now,
    });
  });
  await writeAudit(admin, 'team.ranking.swap', {
    teamId,
    targetId: input.otherTeamId,
    reason: input.reason,
  });
  const [a, b] = await Promise.all([adminGetTeam(teamId), adminGetTeam(input.otherTeamId)]);
  return { a, b };
}

export async function adminListTeamHistory(teamId: string): Promise<QualificationView[]> {
  const snap = await firestore().collection(ESPORTS.history).where('teamId', '==', teamId).get();
  return snap.docs
    .map((doc) => mapHistory(doc.id, doc.data()))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function adminListHistory(limit = 100): Promise<QualificationView[]> {
  const snap = await firestore().collection(ESPORTS.history).orderBy('createdAt', 'desc').limit(Math.min(limit, 200)).get();
  return snap.docs.map((doc) => mapHistory(doc.id, doc.data()));
}/* ------------------------------------------------------------------ */
/* Admin: fairness / integrity report                                  */
/* ------------------------------------------------------------------ */

export interface IntegrityIssue {
  type:
    | 'team_underfilled'
    | 'duplicate_game_uid_member'
    | 'duplicate_team_name'
    | 'ranking_duplicate'
    | 'ranking_gap'
    | 'ranking_out_of_range'
    | 'category_over_limit'
    | 'orphan_membership';
  severity: 'info' | 'warning' | 'critical';
  message: string;
  teamIds: string[];
  details?: Record<string, unknown>;
}

/**
 * Cross-checks the live team data for fairness / data-integrity problems:
 *  - active teams with fewer than 4 members (roster rule)
 *  - the same Free Fire UID on members of more than one active team
 *  - duplicate team names
 *  - duplicate / out-of-range rankings and ranking gaps in ranked categories
 *  - categories whose active team count exceeds their limit
 */
export async function adminGetIntegrityReport(): Promise<{ issues: IntegrityIssue[]; checkedAt: string }> {
  // Scans EVERY team + member + profile → the heaviest admin query → cache.
  const { TTL, cached } = await import('../lib/cache.js');
  return cached('admin:esports:integrity', { ttl: TTL.ADMIN_REPORT }, () => loadIntegrityReport());
}

async function loadIntegrityReport(): Promise<{ issues: IntegrityIssue[]; checkedAt: string }> {
  const db = firestore();
  const issues: IntegrityIssue[] = [];
  const [categories, teamsSnap, membersSnap] = await Promise.all([
    listCategories(true),
    db.collection(ESPORTS.teams).get(),
    db.collection(ESPORTS.members).get(),
  ]);

  const activeTeams = teamsSnap.docs
    .map((d) => mapAdminTeam(d.id, d.data()))
    .filter((t) => t.status === 'active');
  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const membersByTeam = new Map<string, ReturnType<typeof mapMember>[]>();
  for (const doc of membersSnap.docs) {
    const m = mapMember(doc.id, doc.data());
    if (m.status !== 'active') continue;
    const list = membersByTeam.get(m.teamId) ?? [];
    list.push(m);
    membersByTeam.set(m.teamId, list);
    if (!activeTeamIds.has(m.teamId)) {
      issues.push({
        type: 'orphan_membership',
        severity: 'warning',
        message: 'An active membership points at a team that is not active.',
        teamIds: [m.teamId],
        details: { uid: m.uid },
      });
    }
  }

  // Under-filled rosters.
  for (const team of activeTeams) {
    const count = (membersByTeam.get(team.id) ?? []).length;
    if (count < TEAM_SIZE) {
      issues.push({
        type: 'team_underfilled',
        severity: 'warning',
        message: `${team.name} has ${count}/${TEAM_SIZE} active players (a team must have exactly four).`,
        teamIds: [team.id],
        details: { memberCount: count },
      });
    }
  }

  // Duplicate Free Fire UIDs on more than one active team.
  const activeUids = new Set<string>();
  for (const ids of membersByTeam.keys()) if (activeTeamIds.has(ids)) activeUids.add(ids);
  const uids = Array.from(activeUids).flatMap((teamId) =>
    (membersByTeam.get(teamId) ?? []).map((m) => ({ uid: m.uid, teamId })),
  );
  const players = await loadPlayerViews(uids.map((u) => u.uid));
  const uidToTeams = new Map<string, Set<string>>();
  for (const { uid, teamId } of uids) {
    const gameUid = players.get(uid)?.gameUid?.trim();
    if (!gameUid) continue;
    const set = uidToTeams.get(gameUid) ?? new Set<string>();
    set.add(teamId);
    uidToTeams.set(gameUid, set);
  }
  for (const [gameUid, teamSet] of uidToTeams) {
    if (teamSet.size > 1) {
      issues.push({
        type: 'duplicate_game_uid_member',
        severity: 'critical',
        message: `Free Fire UID ${gameUid} appears on ${teamSet.size} different active teams.`,
        teamIds: Array.from(teamSet),
        details: { gameUid },
      });
    }
  }

  // Duplicate team names.
  const byName = new Map<string, string[]>();
  for (const team of activeTeams) {
    const key = team.name.trim().toLowerCase();
    const list = byName.get(key) ?? [];
    list.push(team.id);
    byName.set(key, list);
  }
  for (const [, ids] of byName) {
    if (ids.length > 1) {
      issues.push({
        type: 'duplicate_team_name',
        severity: 'warning',
        message: `${ids.length} active teams share the same name.`,
        teamIds: ids,
      });
    }
  }

  // Ranking issues per ranked category.
  for (const category of categories) {
    const teams = activeTeams.filter((t) => t.categoryId === category.id);
    if (category.teamLimit !== null && teams.length > category.teamLimit) {
      issues.push({
        type: 'category_over_limit',
        severity: 'warning',
        message: `${category.name} has ${teams.length} active teams but its limit is ${category.teamLimit}.`,
        teamIds: teams.map((t) => t.id),
      });
    }
    if (!category.rankingEnabled) continue;
    const ranks = new Map<number, string[]>();
    for (const team of teams) {
      if (team.ranking === null || team.ranking === undefined) {
        issues.push({
          type: 'ranking_gap',
          severity: 'info',
          message: `${team.name} is active in ranked section ${category.name} without a ranking.`,
          teamIds: [team.id],
        });
        continue;
      }
      if (category.rankingLimit !== null && (team.ranking < 1 || team.ranking > category.rankingLimit)) {
        issues.push({
          type: 'ranking_out_of_range',
          severity: 'warning',
          message: `${team.name} has rank #${team.ranking} outside 1–${category.rankingLimit} in ${category.name}.`,
          teamIds: [team.id],
        });
      }
      const holders = ranks.get(team.ranking) ?? [];
      holders.push(team.id);
      ranks.set(team.ranking, holders);
    }
    for (const [rank, holders] of ranks) {
      if (holders.length > 1) {
        issues.push({
          type: 'ranking_duplicate',
          severity: 'critical',
          message: `Rank #${rank} in ${category.name} is held by ${holders.length} teams.`,
          teamIds: holders,
          details: { ranking: rank },
        });
      }
    }
  }

  return { issues, checkedAt: new Date().toISOString() };
}
/* ------------------------------------------------------------------ */
/* Team system settings (admin-controlled limits & availability)       */
/* ------------------------------------------------------------------ */

export interface TeamSettings {
  globalTeamLimit: number | null;
  maxMembersPerTeam: number;
  teamCreationEnabled: boolean;
  teamJoiningEnabled: boolean;
  updatedAt: string | null;
}

const TEAM_SETTINGS_COLLECTION = 'esportsTeamSettings';
const TEAM_SETTINGS_DOC = 'global';

const DEFAULT_TEAM_SETTINGS: TeamSettings = {
  globalTeamLimit: null,
  maxMembersPerTeam: TEAM_SIZE,
  teamCreationEnabled: true,
  teamJoiningEnabled: true,
  updatedAt: null,
};

export async function getTeamSettings(): Promise<TeamSettings> {
  const snap = await firestore().collection(TEAM_SETTINGS_COLLECTION).doc(TEAM_SETTINGS_DOC).get().catch(() => null);
  const d = snap?.exists ? snap.data() ?? {} : {};
  const maxMembers = typeof d.maxMembersPerTeam === 'number' ? d.maxMembersPerTeam : TEAM_SIZE;
  return {
    globalTeamLimit: typeof d.globalTeamLimit === 'number' ? d.globalTeamLimit : null,
    maxMembersPerTeam: maxMembers,
    teamCreationEnabled: d.teamCreationEnabled !== false,
    teamJoiningEnabled: d.teamJoiningEnabled !== false,
    updatedAt: toIso(d.updatedAt),
  };
}

export async function updateTeamSettings(
  actor: Actor,
  patch: Partial<Omit<TeamSettings, 'updatedAt'>>,
): Promise<TeamSettings> {
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) update[k] = v;
  }
  const ref = firestore().collection(TEAM_SETTINGS_COLLECTION).doc(TEAM_SETTINGS_DOC);
  await ref.set(update, { merge: true });
  const next = await getTeamSettings();
  await writeAudit(actor, 'settings.update', {
    targetId: TEAM_SETTINGS_DOC,
    newState: { ...patch },
    reason: 'Team system settings updated',
  });
  return next;
}

/** Number of active teams (used for the global team limit). */
async function countActiveTeams(): Promise<number> {
  const snap = await firestore().collection(ESPORTS.teams).where('status', '==', 'active').count().get();
  return snap.data().count;
}

/* ------------------------------------------------------------------ */
/* Leave team (member or leader) — enables switching under 1-team rule */
/* ------------------------------------------------------------------ */

/**
 * Lets a user leave their current team.
 *  - A regular member is removed from the roster and their pointer is cleared.
 *  - A leader must transfer leadership to another active member, or (if the
 *    leader is the only member) the team is soft-deleted to free everyone.
 * After leaving, the user may create or join another team.
 */
export async function leaveMyTeam(
  uid: string,
  input: { transferToUid?: string; reason?: string } = {},
): Promise<{ left: true; deletedTeam: boolean; transferredTo: string | null }> {
  const db = firestore();
  const membership = await findActiveMembership(uid);
  if (!membership) throw new ApiError(404, 'not_in_team', 'You are not part of an active team');
  const { teamId } = membership;
  // Locked by an active match / punished → nobody can leave.
  await assertTeamNotLockedByMatch(teamId, 'leave the team');
  await assertTeamNotPunished(teamId, 'no_leave_or_modify', 'leave the team');
  const now = FieldValue.serverTimestamp();
  const reason = (input.reason ?? '').trim();

  const result = await db.runTransaction(async (tx) => {
    const teamRef = db.collection(ESPORTS.teams).doc(teamId);
    const memberRef = db.collection(ESPORTS.members).doc(memberDocId(teamId, uid));
    const [teamSnap, memberSnap, membersSnap] = await Promise.all([
      tx.get(teamRef),
      tx.get(memberRef),
      tx.get(db.collection(ESPORTS.members).where('teamId', '==', teamId)),
    ]);
    if (!teamSnap.exists || teamSnap.data()?.status === 'deleted') {
      throw new ApiError(409, 'team_inactive', 'This team is no longer active');
    }
    if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
      throw new ApiError(409, 'not_a_member', 'You are no longer an active member of this team');
    }
    const activeMembers = membersSnap.docs
      .map((d) => mapMember(d.id, d.data()))
      .filter((m) => m.status === 'active');
    const isLeader = membership.role === 'leader' || memberSnap.data()?.role === 'leader';
    const others = activeMembers.filter((m) => m.uid !== uid);

    // Pending invites for this user are not relevant; nothing else to cancel here.
    if (!isLeader) {
      tx.update(memberRef, { status: 'removed', removedAt: now, removalReason: reason || 'Left team' });
      tx.delete(db.collection(ESPORTS.userTeam).doc(uid));
      tx.update(teamRef, { updatedAt: now });
      return { deletedTeam: false, transferredTo: null as string | null };
    }

    // Leader leaving.
    if (others.length === 0) {
      // Last member → delete the team so they are free to create/join another.
      tx.update(teamRef, {
        status: 'deleted',
        deletedAt: now,
        deletedBy: uid,
        ranking: null,
        updatedAt: now,
      });
      tx.update(memberRef, { status: 'removed', removedAt: now, removalReason: reason || 'Team closed by leader' });
      tx.delete(db.collection(ESPORTS.userTeam).doc(uid));
      // Cancel pending invites for the deleted team.
      tx.set(db.collection(ESPORTS.audit).doc(), {
        adminId: uid,
        adminEmail: '',
        action: 'team.delete',
        teamId,
        targetId: teamId,
        previousState: { status: teamSnap.data()?.status, memberCount: activeMembers.length },
        newState: { status: 'deleted' },
        reason: reason || 'Leader left and was the last member',
        createdAt: now,
      });
      return { deletedTeam: true, transferredTo: null as string | null };
    }

    // Leader must transfer leadership to an active member.
    const targetUid = input.transferToUid?.trim() || others[0]!.uid;
    const target = others.find((m) => m.uid === targetUid);
    if (!target) {
      throw new ApiError(400, 'transfer_target_required', 'Choose an active team member to become the new leader before leaving.');
    }
    const targetMemberRef = db.collection(ESPORTS.members).doc(memberDocId(teamId, target.uid));
    tx.update(targetMemberRef, { role: 'leader' });
    tx.set(db.collection(ESPORTS.userTeam).doc(target.uid), { teamId, role: 'leader', joinedAt: target.joinedAt ?? now });
    tx.update(teamRef, { leaderUid: target.uid, updatedAt: now });
    tx.update(memberRef, { status: 'removed', removedAt: now, removalReason: reason || 'Leader left team' });
    tx.delete(db.collection(ESPORTS.userTeam).doc(uid));
    tx.set(db.collection(ESPORTS.audit).doc(), {
      adminId: uid,
      adminEmail: '',
      action: 'team.leader_transfer',
      teamId,
      targetId: teamId,
      previousState: { leaderUid: uid },
      newState: { leaderUid: target.uid },
      reason: reason || 'Leadership transferred on leave',
      createdAt: now,
    });
    return { deletedTeam: false, transferredTo: target.uid };
  });

  invalidatePlayerViewCache();
  return { left: true, deletedTeam: result.deletedTeam, transferredTo: result.transferredTo };
}
