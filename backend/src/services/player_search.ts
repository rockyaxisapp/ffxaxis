import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';

import { firestore } from '../lib/firebase.js';
import { ApiError } from '../lib/errors.js';

/**
 * Low-read player search index.
 *
 * Instead of scanning the whole `users` collection per query (hundreds of
 * reads), every profile write also maintains one tiny document in
 * `playerSearch/{uid}` containing only the searchable fields:
 *
 *   usernameLower  — exact match on username
 *   gameUid        — exact match on Free Fire UID
 *   keywords       — array of lowercase prefixes/tokens (array-contains)
 *   realName, ign, gameLevel, avatar, gameRegion, gameUid, gender
 *
 * Searches use indexed equality/array-contains queries and fetch one
 * document-cursor page at a time, never scanning the users collection.
 */

export const PLAYER_SEARCH = 'playerSearch';
const SEARCH_PAGE_SIZE = 20;

const SearchCursorSchema = z.object({
  query: z.string().min(2),
  after: z.string().min(1).nullable(),
  exactIds: z.array(z.string().min(1)).max(SEARCH_PAGE_SIZE),
}).strict();

type SearchCursor = z.infer<typeof SearchCursorSchema>;

export interface PlayerSearchDoc {
  uid: string;
  usernameLower: string;
  ignLower: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  avatar: string;
  gender: string;
  keywords: string[];
  updatedAt: FieldValue | null;
}

export interface PlayerSearchResult {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  avatar: string;
  gender: string;
}

export interface PlayerSearchPage {
  players: PlayerSearchResult[];
  nextCursor: string | null;
}

function decodeSearchCursor(value: string, query: string): SearchCursor {
  if (value.length > 4096) {
    throw new ApiError(400, 'invalid_search_cursor', 'Search cursor is invalid');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_search_cursor', 'Search cursor is invalid');
  }
  const parsed = SearchCursorSchema.safeParse(decoded);
  if (!parsed.success || parsed.data.query !== query) {
    throw new ApiError(400, 'invalid_search_cursor', 'Search cursor does not match this query');
  }
  return parsed.data;
}

function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** Builds lowercase keyword tokens for a profile (for array-contains). */
export function buildKeywords(fields: {
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
}): string[] {
  const tokens = new Set<string>();
  const addTokens = (value: string) => {
    const lower = value.trim().toLowerCase();
    if (!lower) return;
    tokens.add(lower);
    // Prefix tokens (2–20 chars) let "em" match "emuign".
    for (let i = 2; i <= Math.min(lower.length, 20); i += 1) tokens.add(lower.slice(0, i));
    // Word tokens for "player one" → "player", "one".
    for (const part of lower.split(/[\s_\-]+/)) {
      if (part.length >= 2) tokens.add(part);
    }
  };
  addTokens(fields.username);
  addTokens(fields.realName);
  addTokens(fields.ign);
  if (fields.gameUid) {
    const uid = fields.gameUid.trim();
    tokens.add(uid);
    // UID prefixes so typing part of a Free Fire UID still finds the player.
    for (let i = 2; i <= Math.min(uid.length, 15); i += 1) tokens.add(uid.slice(0, i));
  }
  return Array.from(tokens).slice(0, 140);
}

/** Writes/replaces the search index doc for a user (one write per profile update). */
export async function syncPlayerSearch(params: {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  avatar: string;
  gender: string;
}): Promise<void> {
  try {
    const ref = firestore().collection(PLAYER_SEARCH).doc(params.uid);
    await ref.set(
      {
        uid: params.uid,
        usernameLower: params.username.trim().toLowerCase(),
        ignLower: params.ign.trim().toLowerCase(),
        realName: params.realName.trim(),
        ign: params.ign.trim(),
        gameUid: params.gameUid.trim(),
        gameLevel: params.gameLevel.trim(),
        gameRegion: params.gameRegion.trim(),
        avatar: params.avatar.trim(),
        gender: params.gender,
        keywords: buildKeywords({
          username: params.username,
          realName: params.realName,
          ign: params.ign,
          gameUid: params.gameUid,
        }),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    // The search index is an optimization; never fail the profile write.
    console.warn('[playerSearch] sync failed', err);
  }
}

/** Removes the index doc when a profile is deleted/disabled. */
export async function removePlayerSearch(uid: string): Promise<void> {
  await firestore().collection(PLAYER_SEARCH).doc(uid).delete().catch(() => undefined);
}

export function mapPlayerSearchDoc(id: string, data: Record<string, unknown>): PlayerSearchResult {
  return {
    uid: id,
    username: String(data.usernameLower ?? ''),
    realName: String(data.realName ?? ''),
    ign: String(data.ign ?? ''),
    gameUid: String(data.gameUid ?? ''),
    gameLevel: String(data.gameLevel ?? ''),
    gameRegion: String(data.gameRegion ?? ''),
    avatar: String(data.avatar ?? ''),
    gender: String(data.gender ?? 'Prefer not to say'),
  };
}

/**
 * Searches players by username, game UID, IGN or real name.
 *
 * Uses indexed equality queries + array-contains on `keywords`, with a
 * document cursor for subsequent pages. Deduplicates by uid and excludes the
 * caller. Minimum query length 2.
 */
export async function searchPlayers(
  query: string,
  viewerUid: string,
  cursorValue?: string,
  options: { includeViewer?: boolean } = {},
): Promise<PlayerSearchPage> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return { players: [], nextCursor: null };
  const excludeUid = options.includeViewer ? '__none__' : viewerUid;
  const cursor = cursorValue ? decodeSearchCursor(cursorValue, needle) : null;
  const db = firestore();
  const collection = db.collection(PLAYER_SEARCH);
  const players: PlayerSearchResult[] = [];
  const exactIds = new Set(cursor?.exactIds ?? []);
  let after = cursor?.after ?? null;

  if (!cursor) {
    const collectExact = (snapshot: FirebaseFirestore.QuerySnapshot) => {
      for (const doc of snapshot.docs) {
        if (doc.id === excludeUid || exactIds.has(doc.id)) continue;
        exactIds.add(doc.id);
        players.push(mapPlayerSearchDoc(doc.id, doc.data()));
      }
    };

    const byUsername = await collection.where('usernameLower', '==', needle).limit(1).get();
    collectExact(byUsername);

    if (players.length < SEARCH_PAGE_SIZE) {
      // Exact Free Fire IGN (case-insensitive) — indexed field.
      const byIgn = await collection.where('ignLower', '==', needle).limit(SEARCH_PAGE_SIZE - players.length).get().catch(() => null);
      if (byIgn) collectExact(byIgn);
    }

    if (players.length < SEARCH_PAGE_SIZE && /^\d{2,15}$/.test(needle)) {
      const byGameUid = await collection
        .where('gameUid', '==', needle)
        .limit(SEARCH_PAGE_SIZE - players.length)
        .get();
      collectExact(byGameUid);
    }
  }

  let hasMore = players.length >= SEARCH_PAGE_SIZE;
  const byKeyword = collection
    .where('keywords', 'array-contains', needle)
    .orderBy(FieldPath.documentId());

  while (players.length < SEARCH_PAGE_SIZE) {
    const pageQuery = after ? byKeyword.startAfter(after) : byKeyword;
    const snapshot = await pageQuery.limit(SEARCH_PAGE_SIZE).get();
    if (snapshot.empty) {
      hasMore = false;
      break;
    }

    let consumedAll = true;
    for (const doc of snapshot.docs) {
      if (players.length >= SEARCH_PAGE_SIZE) {
        consumedAll = false;
        break;
      }
      after = doc.id;
      if (doc.id === excludeUid || exactIds.has(doc.id)) continue;
      players.push(mapPlayerSearchDoc(doc.id, doc.data()));
    }

    if (players.length >= SEARCH_PAGE_SIZE) {
      hasMore = !consumedAll || snapshot.size === SEARCH_PAGE_SIZE;
      break;
    }
    if (snapshot.size < SEARCH_PAGE_SIZE) {
      hasMore = false;
      break;
    }
  }

  return {
    players,
    nextCursor: hasMore
      ? encodeSearchCursor({ query: needle, after, exactIds: Array.from(exactIds) })
      : null,
  };
}

/** Public player profile (no login/contact/private fields). */
export interface PublicPlayerProfile {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameRegion: string;
  gameLevel: string;
  gender: string;
  country: string;
  language: string;
  bio: string;
  avatar: string;
  socials: Record<string, string>;
  role: string;
  createdAt: string | null;
  isVerified: boolean;
  customHud: string;
}

/** Reads a single public profile by uid (1 read). */
export async function getPublicPlayerProfile(uid: string): Promise<PublicPlayerProfile | null> {
  const doc = await firestore().collection('users').doc(uid).get();
  if (!doc.exists) return null;
  const data = doc.data() ?? {};
  const socialsRaw = (data.socials ?? {}) as Record<string, unknown>;
  const socials: Record<string, string> = {};
  for (const [key, value] of Object.entries(socialsRaw)) {
    if (typeof value === 'string' && value.length > 0) socials[key] = value;
  }
  return {
    uid,
    username: String(data.username ?? ''),
    realName: String(data.realName ?? data.displayName ?? ''),
    ign: String(data.ign ?? ''),
    gameUid: String(data.gameUid ?? ''),
    gameRegion: String(data.gameRegion ?? ''),
    gameLevel: String(data.gameLevel ?? ''),
    gender: String(data.gender ?? 'Prefer not to say'),
    country: String(data.country ?? ''),
    language: String(data.language ?? ''),
    bio: String(data.bio ?? ''),
    avatar: String(data.profileImageUrl ?? data.photoUrl ?? ''),
    socials,
    role: data.role === 'admin' || data.role === 'moderator' ? data.role : 'user',
    createdAt:
      data.createdAt && typeof data.createdAt.toDate === 'function'
        ? (data.createdAt.toDate() as Date).toISOString()
        : typeof data.createdAt === 'string'
          ? data.createdAt
          : null,
    isVerified: data.role === 'admin',
    customHud: String(data.customHud ?? ''),
  };
}
