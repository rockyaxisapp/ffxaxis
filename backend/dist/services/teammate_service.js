import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';
import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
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
function timestampMillis(value) {
    if (value instanceof Timestamp)
        return value.toMillis();
    if (value instanceof Date)
        return value.getTime();
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}
export function getTeammateNextAllowedAt(lastCreatedAt, nowMs = Date.now()) {
    const lastCreatedAtMs = timestampMillis(lastCreatedAt);
    if (lastCreatedAtMs === null)
        return null;
    const nextAllowedAt = lastCreatedAtMs + TEAMMATE_POST_COOLDOWN_MS;
    return nextAllowedAt > nowMs ? nextAllowedAt : null;
}
function toIso(value) {
    const millis = timestampMillis(value);
    return millis === null ? '' : new Date(millis).toISOString();
}
function mapTeammateRequest(id, data) {
    const creatorData = (data.creator ?? {});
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
        slot: data.slot,
        playerType: data.playerType,
        playStyle: data.playStyle,
        aboutMe: String(data.aboutMe ?? ''),
        requirements: String(data.requirements ?? ''),
        createdAt: toIso(data.createdAt),
        expiresAt: toIso(data.expiresAt),
    };
}
function encodeCursor(request, scope) {
    const payload = {
        version: 3,
        id: request.id,
        expiresAtMs: Date.parse(request.expiresAt),
        createdAtMs: Date.parse(request.createdAt),
        scope,
    };
    return Buffer.from(JSON.stringify(payload)).toString('base64url');
}
function decodeCursor(value, scope) {
    if (value.length > 1024) {
        throw new ApiError(400, 'invalid_teammate_cursor', 'Team request cursor is invalid');
    }
    try {
        const parsed = CursorSchema.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
        if (parsed.success && parsed.data.scope === scope)
            return parsed.data;
    }
    catch {
        // Report all malformed cursor shapes with the same client-safe error.
    }
    throw new ApiError(400, 'invalid_teammate_cursor', 'Team request cursor is invalid');
}
function mapCreator(profile) {
    return {
        uid: profile.uid,
        realName: profile.realName,
        username: profile.username,
        avatar: profile.avatar,
        ign: profile.ign,
        gameUid: profile.gameUid,
        gameLevel: profile.gameLevel,
        gameRegion: profile.gameRegion,
        gender: profile.gender,
    };
}
async function restoreLegacyCreatorGameDetails(requests) {
    const creatorUids = Array.from(new Set(requests
        .filter((request) => (!request.creator.ign || !request.creator.gameUid) && request.creator.uid)
        .map((request) => request.creator.uid)));
    if (!creatorUids.length)
        return requests;
    const profiles = new Map();
    await Promise.all(creatorUids.map(async (uid) => {
        try {
            profiles.set(uid, await getPublicPlayerProfile(uid));
        }
        catch (error) {
            console.warn('[teammates] Could not restore legacy creator game details', error);
            profiles.set(uid, null);
        }
    }));
    const db = firestore();
    const batch = db.batch();
    let backfillCount = 0;
    const enriched = requests.map((request) => {
        const profile = profiles.get(request.creator.uid);
        if (!profile)
            return request;
        const ign = request.creator.ign || profile.ign;
        const gameUid = request.creator.gameUid || profile.gameUid;
        const patch = {};
        if (!request.creator.ign && ign)
            patch['creator.ign'] = ign;
        if (!request.creator.gameUid && gameUid)
            patch['creator.gameUid'] = gameUid;
        if (Object.keys(patch).length) {
            batch.update(db.collection(TEAMMATE_POSTS).doc(request.id), patch);
            backfillCount += 1;
        }
        return { ...request, creator: { ...request.creator, ign, gameUid } };
    });
    if (backfillCount) {
        try {
            await batch.commit();
        }
        catch (error) {
            console.warn('[teammates] Could not save restored creator game details', error);
        }
    }
    return enriched;
}
export async function listTeammateRequests(viewerUid, cursorValue, searchValue) {
    const db = firestore();
    const nowMs = Date.now();
    const now = Timestamp.fromMillis(nowMs);
    const search = searchValue?.trim().toLowerCase() ?? '';
    const scope = `feed:${search}`;
    let query = db.collection(TEAMMATE_POSTS)
        .where('expiresAt', '>', now)
        .orderBy('expiresAt', 'desc')
        .orderBy('createdAt', 'desc')
        .orderBy(FieldPath.documentId(), 'desc');
    if (search)
        query = query.where('creatorSearchTokens', 'array-contains', search);
    if (cursorValue) {
        const cursor = decodeCursor(cursorValue, scope);
        query = query.startAfter(Timestamp.fromMillis(cursor.expiresAtMs), Timestamp.fromMillis(cursor.createdAtMs), cursor.id);
    }
    const [snapshot, limitSnapshot] = await Promise.all([
        query.limit(PAGE_SIZE + 1).get(),
        db.collection(POST_LIMITS).doc(viewerUid).get(),
    ]);
    const docs = snapshot.docs.slice(0, PAGE_SIZE);
    const requests = await restoreLegacyCreatorGameDetails(docs.map((doc) => mapTeammateRequest(doc.id, doc.data())));
    const lastLimit = limitSnapshot.data()?.lastCreatedAt;
    const nextAllowedAtMs = getTeammateNextAllowedAt(lastLimit, nowMs);
    return {
        requests,
        nextCursor: snapshot.docs.length > PAGE_SIZE && requests.length
            ? encodeCursor(requests[requests.length - 1], scope)
            : null,
        nextAllowedAt: nextAllowedAtMs === null ? null : new Date(nextAllowedAtMs).toISOString(),
    };
}
export async function listMyTeammateRequests(creatorUid, cursorValue) {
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
        query = query.startAfter(Timestamp.fromMillis(cursor.expiresAtMs), Timestamp.fromMillis(cursor.createdAtMs), cursor.id);
    }
    const snapshot = await query.limit(PAGE_SIZE + 1).get();
    const docs = snapshot.docs.slice(0, PAGE_SIZE);
    const requests = await restoreLegacyCreatorGameDetails(docs.map((doc) => mapTeammateRequest(doc.id, doc.data())));
    return {
        requests,
        nextCursor: snapshot.docs.length > PAGE_SIZE && requests.length
            ? encodeCursor(requests[requests.length - 1], scope)
            : null,
    };
}
export function assertActiveTeammateOwner(uid, data, nowMs) {
    if (!data || data.creator?.uid !== uid) {
        throw new ApiError(404, 'teammate_request_not_found', 'Team request not found');
    }
    const expiresAtMs = timestampMillis(data.expiresAt);
    if (expiresAtMs === null || expiresAtMs <= nowMs) {
        throw new ApiError(409, 'teammate_request_expired', 'This team request has expired');
    }
}
export async function updateMyTeammateRequest(creatorUid, requestId, input) {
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
export async function deleteMyTeammateRequest(creatorUid, requestId) {
    const ref = firestore().collection(TEAMMATE_POSTS).doc(requestId);
    const nowMs = Date.now();
    await firestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        assertActiveTeammateOwner(creatorUid, snapshot.data(), nowMs);
        transaction.delete(ref);
    });
}
export async function createTeammateRequest(creatorUid, input) {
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
            throw new ApiError(429, 'teammate_post_cooldown', 'You can post one team request every 24 hours', { nextAllowedAt: new Date(existingNextAllowedAt).toISOString() });
        }
        transaction.set(requestRef, {
            ...input,
            creator: mapCreator(creatorProfile),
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
        creator: mapCreator(creatorProfile),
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
//# sourceMappingURL=teammate_service.js.map