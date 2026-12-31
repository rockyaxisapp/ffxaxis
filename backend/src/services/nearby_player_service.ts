import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Timestamp, type Query } from 'firebase-admin/firestore';
import { z } from 'zod';

import { ApiError } from '../lib/errors.js';
import { getEnv } from '../lib/env.js';
import { firestore } from '../lib/firebase.js';
import { mapPlayerSearchDoc, PLAYER_SEARCH, type PlayerSearchResult } from './player_search.js';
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
}).strict().refine(
  (cursor) => (cursor.afterId === null) === (cursor.afterVersion === null),
);

type NearbyCursor = z.infer<typeof NearbyCursorSchema>;

interface Bounds {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
}

interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface NearbyPlayerResult extends PlayerSearchResult {
  /** Approximate distance in km (rounded). */
  distanceKm: number;
  /** Privacy-preserving broad distance category (never exact meters). */
  distanceCategory: 'under_2km' | 'under_5km' | 'under_10km';
}

export function distanceCategory(distanceKm: number): NearbyPlayerResult['distanceCategory'] {
  if (distanceKm <= 2) return 'under_2km';
  if (distanceKm <= 5) return 'under_5km';
  return 'under_10km';
}

export interface NearbyPlayerPage {
  players: NearbyPlayerResult[];
  nextCursor: string | null;
}

function cursorError(message = 'Nearby search cursor is invalid'): ApiError {
  return new ApiError(400, 'invalid_nearby_cursor', message);
}

function decodeCursor(value: string): NearbyCursor {
  if (value.length > 2048) throw cursorError();
  let decoded: unknown;
  try {
    const encrypted = Buffer.from(value, 'base64url');
    if (encrypted.length < 29) throw cursorError();
    const key = createHash('sha256').update(getEnv().JWT_SECRET).digest();
    const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
    decipher.setAuthTag(encrypted.subarray(12, 28));
    const plaintext = Buffer.concat([
      decipher.update(encrypted.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
    decoded = JSON.parse(plaintext);
  } catch {
    throw cursorError();
  }
  const parsed = NearbyCursorSchema.safeParse(decoded);
  if (!parsed.success) throw cursorError();
  return parsed.data;
}

function encodeCursor(cursor: NearbyCursor): string {
  const key = createHash('sha256').update(getEnv().JWT_SECRET).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(cursor), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function timestampVersion(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function getNearbyBounds(latitude: number, longitude: number): Bounds[] {
  const latitudeDelta = SEARCH_RADIUS_KM / 111.32;
  const longitudeDelta = Math.min(
    180,
    SEARCH_RADIUS_KM / (111.32 * Math.max(Math.abs(Math.cos((latitude * Math.PI) / 180)), 0.000001)),
  );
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

export function calculateDistanceKm(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (latitudeB - latitudeA) * radians;
  const longitudeDelta = (longitudeB - longitudeA) * radians;
  const arc =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeA * radians) * Math.cos(latitudeB * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(arc)));
}

function readCoordinates(data: Record<string, unknown>): Coordinates | null {
  const { latitude, longitude } = data;
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return { latitude, longitude };
}

export async function findNearbyPlayers(
  viewerUid: string,
  cursorValue?: string,
): Promise<NearbyPlayerPage> {
  // Short-TTL cache per viewer + cursor (results depend on viewer location).
  // Invalidated on any location/discoverability change (see routes + cache invalidators).
  const { TTL, cached } = await import('../lib/cache.js');
  const key = `nearby:${viewerUid}:${cursorValue ?? 'first'}`;
  return cached(key, { ttl: TTL.SHORT }, () => loadNearbyPlayers(viewerUid, cursorValue));
}

async function loadNearbyPlayers(
  viewerUid: string,
  cursorValue?: string,
): Promise<NearbyPlayerPage> {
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
  let boxIndex = cursor ? cursor.boxIndex : 0;
  let afterId: string | null = cursor?.afterId ?? null;
  let afterVersion: number | null = cursor?.afterVersion ?? null;
  if (!Number.isFinite(boxIndex) || boxIndex < 0) throw cursorError();
  if (boxIndex >= bounds.length) throw cursorError();

  let players: NearbyPlayerResult[] = [];
  let hasMore = false;

  while (boxIndex < bounds.length && players.length < PAGE_SIZE) {
    const box = bounds[boxIndex];
    if (!box) break;
    const boxStartBox = boxIndex;
    const boxStartAfterId = afterId;
    const boxStartAfterVersion = afterVersion;

    // Composite index [latitude ASC, __name__ ASC] (see firestore.indexes.json) supports a
    // range filter + deterministic ordering/pagination without scanning the collection.
    let query: Query = locations
      .where('latitude', '>=', box.minLatitude)
      .where('latitude', '<=', box.maxLatitude)
      .orderBy('latitude')
      .orderBy('__name__');

    if (afterId) {
      const afterSnapshot = await locations.doc(afterId).get();
      if (!afterSnapshot.exists || timestampVersion(afterSnapshot.get('updatedAt')) !== afterVersion) {
        throw cursorError('Nearby results changed. Start a new nearby search');
      }
      const afterLatitude = readCoordinates(afterSnapshot.data() ?? {})?.latitude;
      if (afterLatitude === undefined) {
        throw cursorError('Nearby results changed. Start a new nearby search');
      }
      // Keyset pagination: resume after the exact (latitude, doc id) of the previous page.
      query = query.startAfter(afterLatitude, afterId);
    }

    const snapshot = await query.limit(CANDIDATE_SCAN_SIZE).get();
    if (!snapshot || snapshot.empty) {
      boxIndex += 1;
      afterId = null;
      afterVersion = null;
      continue;
    }

    const distanceByUid = new Map<string, number>();
    for (const doc of snapshot.docs) {
      if (doc.id === viewerUid) continue;
      // Privacy: only users who explicitly enabled discoverability appear in results.
      if (doc.data().discoverable === false) continue;
      const candidate = readCoordinates(doc.data());
      if (!candidate) continue;
      if (candidate.longitude < box.minLongitude || candidate.longitude > box.maxLongitude) continue;
      const distance = calculateDistanceKm(origin.latitude, origin.longitude, candidate.latitude, candidate.longitude);
      if (distance <= SEARCH_RADIUS_KM) distanceByUid.set(doc.id, distance);
    }

    const candidateIds = Array.from(distanceByUid.keys());
    const profileSnapshots = candidateIds.length > 0
      ? await db.getAll(...candidateIds.map((uid) => db.collection(PLAYER_SEARCH).doc(uid)))
      : [];
    const profilesByUid = new Map(profileSnapshots.map((profile) => [profile.id, profile]));

    let processedCount = 0;
    for (const doc of snapshot.docs) {
      if (players.length >= PAGE_SIZE) break;
      processedCount += 1;
      afterId = doc.id;
      afterVersion = timestampVersion(doc.get('updatedAt'));

      const distance = distanceByUid.get(doc.id);
      const playerProfile = profilesByUid.get(doc.id);
      if (distance === undefined || !playerProfile?.exists) continue;
      players.push({
        ...mapPlayerSearchDoc(doc.id, playerProfile.data() ?? {}),
        distanceKm: Math.round(distance * 10) / 10,
        distanceCategory: distanceCategory(distance),
      });
    }

    const consumedAll = processedCount === snapshot.size;
    if (players.length >= PAGE_SIZE) {
      if (!consumedAll || snapshot.size === CANDIDATE_SCAN_SIZE) {
        hasMore = true;
      } else if (boxIndex + 1 < bounds.length) {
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
    } else if (
      processedCount === 0 &&
      boxIndex === boxStartBox &&
      afterId === boxStartAfterId &&
      afterVersion === boxStartAfterVersion
    ) {
      // Defensive: never loop forever on a stalled cursor or a saturated scan window.
      boxIndex += 1;
      afterId = null;
      afterVersion = null;
    }
  }

  players.sort((a, b) => a.distanceKm - b.distanceKm);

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
