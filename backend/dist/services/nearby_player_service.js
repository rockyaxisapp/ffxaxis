import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';
import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
import { firestore } from '../lib/firebase.js';
import { mapPlayerSearchDoc, PLAYER_SEARCH } from './player_search.js';
import { PRIVATE_PLAYER_LOCATIONS } from './user_service.js';
const SEARCH_RADIUS_KM = 10;
const PAGE_SIZE = 20;
const CANDIDATE_SCAN_SIZE = 30;
const EARTH_RADIUS_KM = 6371.0088;
const NearbyCursorSchema = z.object({
    version: z.literal(1),
    locationVersion: z.number().int().nonnegative(),
    boxIndex: z.number().int().min(0).max(1),
    afterId: z.string().min(1).nullable(),
    afterVersion: z.number().int().nonnegative().nullable(),
}).strict().refine((cursor) => (cursor.afterId === null) === (cursor.afterVersion === null));
function cursorError(message = 'Nearby search cursor is invalid') {
    return new ApiError(400, 'invalid_nearby_cursor', message);
}
function decodeCursor(value) {
    if (value.length > 2048)
        throw cursorError();
    let decoded;
    try {
        const encrypted = Buffer.from(value, 'base64url');
        if (encrypted.length < 29)
            throw cursorError();
        const key = createHash('sha256').update(getEnv().JWT_SECRET).digest();
        const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
        decipher.setAuthTag(encrypted.subarray(12, 28));
        const plaintext = Buffer.concat([
            decipher.update(encrypted.subarray(28)),
            decipher.final(),
        ]).toString('utf8');
        decoded = JSON.parse(plaintext);
    }
    catch {
        throw cursorError();
    }
    const parsed = NearbyCursorSchema.safeParse(decoded);
    if (!parsed.success)
        throw cursorError();
    return parsed.data;
}
function encodeCursor(cursor) {
    const key = createHash('sha256').update(getEnv().JWT_SECRET).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
        cipher.update(JSON.stringify(cursor), 'utf8'),
        cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
function timestampVersion(value) {
    if (value instanceof Timestamp)
        return value.toMillis();
    if (value instanceof Date)
        return value.getTime();
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}
export function getNearbyBounds(latitude, longitude) {
    const latitudeDelta = SEARCH_RADIUS_KM / 111.32;
    const longitudeDelta = Math.min(180, SEARCH_RADIUS_KM / (111.32 * Math.max(Math.abs(Math.cos((latitude * Math.PI) / 180)), 0.000001)));
    const minLatitude = Math.max(-90, latitude - latitudeDelta);
    const maxLatitude = Math.min(90, latitude + latitudeDelta);
    if (longitudeDelta >= 180) {
        return [{ minLatitude, maxLatitude, minLongitude: -180, maxLongitude: 180 }];
    }
    const minLongitude = longitude - longitudeDelta;
    const maxLongitude = longitude + longitudeDelta;
    if (minLongitude < -180) {
        return [
            { minLatitude, maxLatitude, minLongitude: -180, maxLongitude },
            { minLatitude, maxLatitude, minLongitude: minLongitude + 360, maxLongitude: 180 },
        ];
    }
    if (maxLongitude > 180) {
        return [
            { minLatitude, maxLatitude, minLongitude, maxLongitude: 180 },
            { minLatitude, maxLatitude, minLongitude: -180, maxLongitude: maxLongitude - 360 },
        ];
    }
    return [{ minLatitude, maxLatitude, minLongitude, maxLongitude }];
}
export function calculateDistanceKm(latitudeA, longitudeA, latitudeB, longitudeB) {
    const radians = Math.PI / 180;
    const latitudeDelta = (latitudeB - latitudeA) * radians;
    const longitudeDelta = (longitudeB - longitudeA) * radians;
    const arc = Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(latitudeA * radians) * Math.cos(latitudeB * radians) * Math.sin(longitudeDelta / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(arc)));
}
function readCoordinates(data) {
    const { latitude, longitude } = data;
    if (typeof latitude !== 'number' ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        typeof longitude !== 'number' ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180) {
        return null;
    }
    return { latitude, longitude };
}
export async function findNearbyPlayers(viewerUid, cursorValue) {
    const cursor = cursorValue ? decodeCursor(cursorValue) : null;
    const db = firestore();
    const locations = db.collection(PRIVATE_PLAYER_LOCATIONS);
    const viewerLocation = await locations.doc(viewerUid).get();
    if (!viewerLocation.exists) {
        throw new ApiError(409, 'location_required', 'Save your location before searching nearby players');
    }
    const originData = viewerLocation.data() ?? {};
    const origin = readCoordinates(originData);
    if (!origin) {
        throw new ApiError(409, 'location_unavailable', 'Your saved location is invalid. Refresh it and try again');
    }
    const locationVersion = timestampVersion(originData.updatedAt);
    if (cursor && cursor.locationVersion !== locationVersion) {
        throw new ApiError(409, 'nearby_location_changed', 'Your location changed. Start a new nearby search');
    }
    const bounds = getNearbyBounds(origin.latitude, origin.longitude);
    let boxIndex = cursor?.boxIndex ?? 0;
    let afterId = cursor?.afterId ?? null;
    let afterVersion = cursor?.afterVersion ?? null;
    if (boxIndex >= bounds.length)
        throw cursorError();
    let players = [];
    let hasMore = false;
    while (boxIndex < bounds.length && players.length < PAGE_SIZE) {
        const box = bounds[boxIndex];
        if (!box)
            break;
        let query = locations
            .where('latitude', '>=', box.minLatitude)
            .where('latitude', '<=', box.maxLatitude)
            .where('longitude', '>=', box.minLongitude)
            .where('longitude', '<=', box.maxLongitude)
            .orderBy('latitude')
            .orderBy('longitude')
            .orderBy(FieldPath.documentId());
        if (afterId) {
            const afterSnapshot = await locations.doc(afterId).get();
            if (!afterSnapshot.exists || timestampVersion(afterSnapshot.get('updatedAt')) !== afterVersion) {
                throw cursorError('Nearby results changed. Start a new nearby search');
            }
            query = query.startAfter(afterSnapshot);
        }
        const snapshot = await query.limit(CANDIDATE_SCAN_SIZE).get();
        if (snapshot.empty) {
            boxIndex += 1;
            afterId = null;
            afterVersion = null;
            continue;
        }
        const distanceByUid = new Map();
        for (const doc of snapshot.docs) {
            if (doc.id === viewerUid)
                continue;
            const candidate = readCoordinates(doc.data());
            if (!candidate)
                continue;
            const distance = calculateDistanceKm(origin.latitude, origin.longitude, candidate.latitude, candidate.longitude);
            if (distance <= SEARCH_RADIUS_KM)
                distanceByUid.set(doc.id, distance);
        }
        const candidateIds = Array.from(distanceByUid.keys());
        const profileSnapshots = candidateIds.length > 0
            ? await db.getAll(...candidateIds.map((uid) => db.collection(PLAYER_SEARCH).doc(uid)))
            : [];
        const profilesByUid = new Map(profileSnapshots.map((profile) => [profile.id, profile]));
        let processedCount = 0;
        for (const doc of snapshot.docs) {
            if (players.length >= PAGE_SIZE)
                break;
            processedCount += 1;
            afterId = doc.id;
            afterVersion = timestampVersion(doc.get('updatedAt'));
            const distance = distanceByUid.get(doc.id);
            const playerProfile = profilesByUid.get(doc.id);
            if (distance === undefined || !playerProfile?.exists)
                continue;
            players.push({
                ...mapPlayerSearchDoc(doc.id, playerProfile.data() ?? {}),
                distanceKm: Math.round(distance * 10) / 10,
            });
        }
        const consumedAll = processedCount === snapshot.size;
        if (players.length >= PAGE_SIZE) {
            if (!consumedAll || snapshot.size === CANDIDATE_SCAN_SIZE) {
                hasMore = true;
            }
            else if (boxIndex + 1 < bounds.length) {
                boxIndex += 1;
                afterId = null;
                afterVersion = null;
                hasMore = true;
            }
            break;
        }
        if (snapshot.size < CANDIDATE_SCAN_SIZE) {
            boxIndex += 1;
            afterId = null;
            afterVersion = null;
        }
    }
    return {
        players,
        nextCursor: hasMore
            ? encodeCursor({
                version: 1,
                locationVersion,
                boxIndex,
                afterId,
                afterVersion,
            })
            : null,
    };
}
//# sourceMappingURL=nearby_player_service.js.map