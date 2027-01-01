import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import type { CreateTeammateRequestSchema } from '../schemas/teammate_schemas.js';
import { buildKeywords, getPublicPlayerProfile } from './player_search.js';

const TEAMMATE_POSTS = 'teammateRequests';
const POST_LIMITS = 'teammateRequestLimits';
const PAGE_SIZE = 20;
export const TEAMMATE_POST_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const CursorSchema = z.object({
  version: z.literal(3),
  id: z.string().min(1).max(128),
  expiresAtMs: z.number().int().positive(),
  createdAtMs: z.number().int().positive(),
  scope: z.string().max(160),
}).strict();

type TeammateInput = z.infer<typeof CreateTeammateRequestSchema>;

interface TeammateCreator {
  uid: string;
  realName: string;
  username: string;
  avatar: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  gender: string;
}

export interface TeammateRequest {
  id: string;
  creator: TeammateCreator;
  slot: TeammateInput['slot'];
  playerType: TeammateInput['playerType'];
  playStyle: TeammateInput['playStyle'];
  aboutMe: string;
  requirements: string;
  /** Preferred gender of teammates the author wants to find (optional). */
  preferredGender: string;
  /** Hidden from the public feed (visible only to the author in "My posts"). */
  isPrivate: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface TeammateRequestPage {
  requests: TeammateRequest[];
  nextCursor: string | null;
  nextAllowedAt: string | null;
}

function timestampMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function getTeammateNextAllowedAt(lastCreatedAt: unknown, nowMs = Date.now()): number | null {
  const lastCreatedAtMs = timestampMillis(lastCreatedAt);
  if (lastCreatedAtMs === null) return null;
  const nextAllowedAt = lastCreatedAtMs + TEAMMATE_POST_COOLDOWN_MS;
  return nextAllowedAt > nowMs ? nextAllowedAt : null;
}

function toIso(value: unknown): string {
  const millis = timestampMillis(value);
  return millis === null ? '' : new Date(millis).toISOString();
}

function mapTeammateRequest(id: string, data: Record<string, unknown>): TeammateRequest {
  const creatorData = (data.creator ?? {}) as Record<string, unknown>;
  return {
    id,
    creator: {
      uid: String(creatorData.uid ?? ''),
      realName: String(creatorData.realName ?? ''),
      username: String(creatorData.username ?? ''),
      avatar: String(creatorData.avatar ?? ''),
      ign: String(creatorData.ign ?? ''),
      gameUid: String(creatorData.gameUid ?? ''),
      gameLevel: String(creatorData.gameLevel ?? ''),
      gameRegion: String(creatorData.gameRegion ?? ''),
      gender: String(creatorData.gender ?? 'Prefer not to say'),
    },
    slot: data.slot as TeammateRequest['slot'],
    playerType: data.playerType as TeammateRequest['playerType'],
    playStyle: data.playStyle as TeammateRequest['playStyle'],
    aboutMe: String(data.aboutMe ?? ''),
    requirements: String(data.requirements ?? ''),
    preferredGender: String(data.preferredGender ?? 'any'),
    isPrivate: data.isPrivate === true,
    createdAt: toIso(data.createdAt),
    expiresAt: toIso(data.expiresAt),
  };
}

function encodeCursor(request: TeammateRequest, scope: string): string {
  const payload = {
    version: 3,
    id: request.id,
    expiresAtMs: Date.parse(request.expiresAt),
    createdAtMs: Date.parse(request.createdAt),
    scope,
  };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

function decodeCursor(value: string, scope: string) {
  if (value.length > 1024) {
    throw new ApiError(400, 'invalid_teammate_cursor', 'Team request cursor is invalid');
  }
  try {
    const parsed = CursorSchema.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    if (parsed.success && parsed.data.scope === scope) return parsed.data;
  } catch {
    // Report all malformed cursor shapes with the same client-safe error.
  }
  throw new ApiError(400, 'invalid_teammate_cursor', 'Team request cursor is invalid');
}

function mapCreator(
  profile: NonNullable<Awaited<ReturnType<typeof getPublicPlayerProfile>>>,
  genderOverride?: string,
): TeammateCreator {
  return {
    uid: profile.uid,
    realName: profile.realName,
    username: profile.username,
    avatar: profile.avatar,
    ign: profile.ign,
    gameUid: profile.gameUid,
    gameLevel: profile.gameLevel,
    gameRegion: profile.gameRegion,
    gender: genderOverride && genderOverride.trim() ? genderOverride.trim() : profile.gender,
  };
}

async function restoreLegacyCreatorGameDetails(requests: TeammateRequest[]): Promise<TeammateRequest[]> {
  const creatorUids = Array.from(new Set(
    requests
      .filter((request) => (!request.creator.ign || !request.creator.gameUid) && request.creator.uid)
      .map((request) => request.creator.uid),
  ));
  if (!creatorUids.length) return requests;

  const profiles = new Map<string, Awaited<ReturnType<typeof getPublicPlayerProfile>>>();
  await Promise.all(creatorUids.map(async (uid) => {
    try {
      profiles.set(uid, await getPublicPlayerProfile(uid));
    } catch (error) {
      console.warn('[teammates] Could not restore legacy creator game details', error);
      profiles.set(uid, null);
    }
  }));

  const db = firestore();
  const batch = db.batch();
  let backfillCount = 0;
  const enriched = requests.map((request) => {
    const profile = profiles.get(request.creator.uid);
    if (!profile) return request;

    const ign = request.creator.ign || profile.ign;
    const gameUid = request.creator.gameUid || profile.gameUid;
    const patch: Record<string, string> = {};
    if (!request.creator.ign && ign) patch['creator.ign'] = ign;
    if (!request.creator.gameUid && gameUid) patch['creator.gameUid'] = gameUid;
    if (Object.keys(patch).length) {
      batch.update(db.collection(TEAMMATE_POSTS).doc(request.id), patch);
      backfillCount += 1;
    }

    return { ...request, creator: { ...request.creator, ign, gameUid } };
  });

  if (backfillCount) {
    try {
      await batch.commit();
    } catch (error) {
      console.warn('[teammates] Could not save restored creator game details', error);
    }
  }
  return enriched;
}

export async function listTeammateRequests(
  viewerUid: string,
  cursorValue?: string,
  searchValue?: string,
  genderValue?: string,
): Promise<TeammateRequestPage> {
  const { TTL, cached } = await import('../lib/cache.js');
  const gender = (genderValue ?? '').trim().toLowerCase();
  const cacheKey = `teammates:${viewerUid}:feed:${searchValue ?? ''}:${gender}:${cursorValue ?? 'first'}`;
  // Cache-aside per viewer (the response includes per-viewer cooldown nextAllowedAt).
  return cached(cacheKey, { ttl: TTL.TEAMMATE_SEARCH }, async () => {
    const db = firestore();
    const nowMs = Date.now();
    const now = Timestamp.fromMillis(nowMs);
    const search = searchValue?.trim().toLowerCase() ?? '';
    const scope = `feed:${search}:${gender}`;
    let query = db.collection(TEAMMATE_POSTS)
      .where('expiresAt', '>', now)
      .orderBy('expiresAt', 'desc')
      .orderBy('createdAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc');

    if (search) query = query.where('creatorSearchTokens', 'array-contains', search);

    if (cursorValue) {
      const cursor = decodeCursor(cursorValue, scope);
      query = query.startAfter(
        Timestamp.fromMillis(cursor.expiresAtMs),
        Timestamp.fromMillis(cursor.createdAtMs),
        cursor.id,
      );
    }

    const [snapshot, limitSnapshot] = await Promise.all([
      query.limit(PAGE_SIZE + 1).get(),
      db.collection(POST_LIMITS).doc(viewerUid).get(),
    ]);
    let docs = snapshot.docs.slice(0, PAGE_SIZE);
    // Private teammate posts are never shown in the public feed (only in "My posts").
    docs = docs.filter((doc) => doc.data().isPrivate !== true);
    // Optional gender preference filter (normalised against creator gender).
    if (gender) {
      const wanted = gender === 'prefer_not_to_say' ? 'prefer not to say' : gender;
      docs = docs.filter((doc) => {
        const g = String((doc.data().creator as Record<string, unknown> | undefined)?.gender ?? '').toLowerCase();
        return g === wanted || g === gender;
      });
    }
    const requests = await restoreLegacyCreatorGameDetails(
      docs.map((doc) => mapTeammateRequest(doc.id, doc.data())),
    );
    const lastLimit = limitSnapshot.data()?.lastCreatedAt;
    const nextAllowedAtMs = getTeammateNextAllowedAt(lastLimit, nowMs);

    return {
      requests,
      nextCursor: snapshot.docs.length > PAGE_SIZE && requests.length
        ? encodeCursor(requests[requests.length - 1]!, scope)
        : null,
      nextAllowedAt: nextAllowedAtMs === null ? null : new Date(nextAllowedAtMs).toISOString(),
    };
  });
}

export async function listMyTeammateRequests(
  creatorUid: string,
  cursorValue?: string,
): Promise<{ requests: TeammateRequest[]; nextCursor: string | null }> {
  const nowMs = Date.now();
  const now = Timestamp.fromMillis(nowMs);
  const scope = `mine:${creatorUid}`;
  let query = firestore().collection(TEAMMATE_POSTS)
    .where('creator.uid', '==', creatorUid)
    .where('expiresAt', '>', now)
    .orderBy('expiresAt', 'desc')
    .orderBy('createdAt', 'desc')
    .orderBy(FieldPath.documentId(), 'desc');

  if (cursorValue) {
    const cursor = decodeCursor(cursorValue, scope);
    query = query.startAfter(
      Timestamp.fromMillis(cursor.expiresAtMs),
      Timestamp.fromMillis(cursor.createdAtMs),
      cursor.id,
    );
  }

  const snapshot = await query.limit(PAGE_SIZE + 1).get();
  const docs = snapshot.docs.slice(0, PAGE_SIZE);
  const requests = await restoreLegacyCreatorGameDetails(
    docs.map((doc) => mapTeammateRequest(doc.id, doc.data())),
  );
  return {
    requests,
    nextCursor: snapshot.docs.length > PAGE_SIZE && requests.length
      ? encodeCursor(requests[requests.length - 1]!, scope)
      : null,
  };
}

export function assertActiveTeammateOwner(
  uid: string,
  data: Record<string, unknown> | undefined,
  nowMs: number,
): void {
  if (!data || (data.creator as Record<string, unknown> | undefined)?.uid !== uid) {
    throw new ApiError(404, 'teammate_request_not_found', 'Team request not found');
  }
  const expiresAtMs = timestampMillis(data.expiresAt);
  if (expiresAtMs === null || expiresAtMs <= nowMs) {
    throw new ApiError(409, 'teammate_request_expired', 'This team request has expired');
  }
}

export async function updateMyTeammateRequest(
  creatorUid: string,
  requestId: string,
  input: TeammateInput,
): Promise<TeammateRequest> {
  const ref = firestore().collection(TEAMMATE_POSTS).doc(requestId);
  const nowMs = Date.now();
  return firestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data();
    assertActiveTeammateOwner(creatorUid, data, nowMs);
    transaction.update(ref, { ...input, updatedAt: Timestamp.fromMillis(nowMs) });
    return mapTeammateRequest(requestId, { ...data, ...input });
  });
}

export async function deleteMyTeammateRequest(
  creatorUid: string,
  requestId: string,
): Promise<void> {
  const ref = firestore().collection(TEAMMATE_POSTS).doc(requestId);
  const nowMs = Date.now();
  await firestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    assertActiveTeammateOwner(creatorUid, snapshot.data(), nowMs);
    transaction.delete(ref);
  });
}

export async function createTeammateRequest(
  creatorUid: string,
  input: TeammateInput,
): Promise<{ request: TeammateRequest; nextAllowedAt: string }> {
  const db = firestore();
  const creatorProfile = await getPublicPlayerProfile(creatorUid);
  if (!creatorProfile) {
    throw new ApiError(404, 'profile_not_found', 'Complete your profile before posting a team request');
  }

  const nowMs = Date.now();
  const createdAt = Timestamp.fromMillis(nowMs);
  const expiresAt = Timestamp.fromMillis(nowMs + TEAMMATE_POST_COOLDOWN_MS);
  const nextAllowedAt = new Date(nowMs + TEAMMATE_POST_COOLDOWN_MS).toISOString();
  const requestRef = db.collection(TEAMMATE_POSTS).doc();
  const limitRef = db.collection(POST_LIMITS).doc(creatorUid);

  await db.runTransaction(async (transaction) => {
    const limitSnapshot = await transaction.get(limitRef);
    const existingNextAllowedAt = getTeammateNextAllowedAt(limitSnapshot.data()?.lastCreatedAt, nowMs);
    if (existingNextAllowedAt !== null) {
      throw new ApiError(
        429,
        'teammate_post_cooldown',
        'You can post one team request every 24 hours',
        { nextAllowedAt: new Date(existingNextAllowedAt).toISOString() },
      );
    }

    transaction.set(requestRef, {
      ...input,
      preferredGender: input.preferredGender ?? 'any',
      creator: mapCreator(creatorProfile, input.gender),
      creatorSearchTokens: buildKeywords({
        username: creatorProfile.username,
        realName: creatorProfile.realName,
        ign: creatorProfile.ign,
        gameUid: creatorProfile.gameUid,
      }),
      createdAt,
      expiresAt,
    });
    transaction.set(limitRef, { lastCreatedAt: createdAt }, { merge: true });
  });

  const data = {
    ...input,
    preferredGender: input.preferredGender ?? 'any',
    creator: mapCreator(creatorProfile, input.gender),
    creatorSearchTokens: buildKeywords({
      username: creatorProfile.username,
      realName: creatorProfile.realName,
      ign: creatorProfile.ign,
      gameUid: creatorProfile.gameUid,
    }),
    createdAt,
    expiresAt,
  };
  return {
    request: mapTeammateRequest(requestRef.id, data),
    nextAllowedAt,
  };
}
