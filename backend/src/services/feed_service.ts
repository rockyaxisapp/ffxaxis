import { FieldValue, FieldPath, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import {
  FEED_CATEGORY_IDS,
  LEGACY_FEED_CATEGORY_ALIASES,
  FeedAttachmentSchema,
  type FeedAttachment,
  type FeedCategory,
  type FeedPostInput,
  type FeedPostType,
  type FeedPostUpdate,
  type FeedPostsQuery,
} from '../schemas/feed_schemas.js';

const POSTS = 'feedPosts';
const PAGE_LIMIT = 50;

/** Posts never expire on their own — they live until the author deletes or hides them. */
export const FEED_POST_LIFETIME_MS = null;

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  category: FeedCategory;
  type: FeedPostType;
  isPrivate: boolean;
  attachments: FeedAttachment[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isOwner: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
}

export interface FeedComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  body: string;
  /** Set when this comment is a reply to a top-level comment. */
  parentId: string | null;
  /** Number of directly attached replies (only set for top-level comments). */
  replyCount: number;
  createdAt: string | null;
}

export interface FeedCategoryFacet {
  id: FeedCategory;
  count: number;
}

export interface FeedPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface FeedPostsResult extends FeedPage<FeedPost> {
  canPost: boolean;
  nextPostAt: string | null;
  /** Total posts matching the current filters (unpaginated), for the pager UI. */
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  /** Category counts for the current viewer, used for filter chips. */
  categories: FeedCategoryFacet[];
  myPostCount: number;
  privatePostCount: number;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asCount(value: unknown): number {
  return Number.isFinite(value) ? Math.max(0, Number(value)) : 0;
}

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function mapAttachments(value: unknown): FeedAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((attachment) => {
    const parsed = FeedAttachmentSchema.safeParse(attachment);
    return parsed.success ? [parsed.data] : [];
  });
}

function normalizeCategory(value: unknown): FeedCategory {
  if (typeof value !== 'string') return 'general';
  if ((FEED_CATEGORY_IDS as readonly string[]).includes(value)) return value as FeedCategory;
  const alias = LEGACY_FEED_CATEGORY_ALIASES[value];
  return alias && (FEED_CATEGORY_IDS as readonly string[]).includes(alias)
    ? (alias as FeedCategory)
    : 'general';
}

/** Derives the post type from its attachments (text / image / video / mixed). */
export function derivePostType(attachments: FeedAttachment[]): FeedPostType {
  if (!attachments.length) return 'text';
  const hasImage = attachments.some((item) => item.type === 'image');
  const hasVideo = attachments.some((item) => item.type === 'video');
  if (hasImage && hasVideo) return 'mixed';
  return hasVideo ? 'video' : 'image';
}

function mapPost(
  id: string,
  data: FirebaseFirestore.DocumentData,
  viewerId: string,
  likedByMe = false,
): FeedPost {
  const attachments = mapAttachments(data.attachments);
  const storedType = data.type as FeedPostType | undefined;
  return {
    id,
    authorId: asString(data.authorId),
    authorName: asString(data.authorName) || 'Player',
    username: asString(data.username),
    authorAvatarUrl: asString(data.authorAvatarUrl),
    title: asString(data.title),
    description: asString(data.description),
    category: normalizeCategory(data.category),
    type: storedType ?? derivePostType(attachments),
    isPrivate: data.isPrivate === true,
    attachments,
    likeCount: asCount(data.likeCount),
    commentCount: asCount(data.commentCount),
    likedByMe,
    isOwner: asString(data.authorId) === viewerId,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    expiresAt: toIso(data.expiresAt),
  };
}

function mapComment(id: string, postId: string, data: FirebaseFirestore.DocumentData): FeedComment {
  const parentId = asString(data.parentId);
  return {
    id,
    postId,
    parentId: parentId || null,
    replyCount: parentId ? 0 : asCount(data.replyCount),
    authorId: asString(data.authorId),
    authorName: asString(data.authorName) || 'Player',
    username: asString(data.username),
    authorAvatarUrl: asString(data.authorAvatarUrl),
    body: asString(data.body),
    createdAt: toIso(data.createdAt),
  };
}

function postRef(id: string) {
  return firestore().collection(POSTS).doc(id);
}

function pageSize(limit: number): number {
  return Math.min(Math.max(1, limit), PAGE_LIMIT);
}

async function loadCursor(
  collection: FirebaseFirestore.CollectionReference,
  cursor?: string,
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  if (!cursor) return undefined;
  const snapshot = await collection.doc(cursor).get();
  if (!snapshot.exists) {
    throw new ApiError(400, 'invalid_cursor', 'The pagination cursor is no longer available');
  }
  return snapshot;
}

/** Only runs for legacy posts that still carry a 24h `expiresAt` timestamp. */
function isExpiredLegacy(data: FirebaseFirestore.DocumentData): boolean {
  return data.expiresAt instanceof Timestamp && data.expiresAt.toMillis() <= Date.now();
}

/** Resolves a post for viewing — private posts are only visible to their author. */
function assertVisiblePost(
  snapshot: FirebaseFirestore.DocumentSnapshot,
  viewerId: string,
): FirebaseFirestore.DocumentData {
  const data = snapshot.data();
  if (!snapshot.exists || !data || isExpiredLegacy(data)) {
    throw new ApiError(404, 'feed_post_not_found', 'Post not found');
  }
  if (data.isPrivate === true && asString(data.authorId) !== viewerId) {
    throw new ApiError(404, 'feed_post_not_found', 'Post not found');
  }
  return data;
}

/** Resolves a post for mutations — the caller must be its author. */
function assertOwnedPost(
  snapshot: FirebaseFirestore.DocumentSnapshot,
  viewerId: string,
): FirebaseFirestore.DocumentData {
  const data = snapshot.data();
  if (!snapshot.exists || !data || isExpiredLegacy(data) || asString(data.authorId) !== viewerId) {
    throw new ApiError(404, 'feed_post_not_found', 'Post not found');
  }
  return data;
}

async function loadLikedIds(uid: string, postIds: string[]): Promise<Set<string>> {
  if (!postIds.length) return new Set();
  const reads = await Promise.all(
    postIds.map((id) => postRef(id).collection('likes').doc(uid).get()),
  );
  const liked = new Set<string>();
  reads.forEach((snapshot, index) => {
    if (snapshot.exists) liked.add(postIds[index]!);
  });
  return liked;
}

/** Cache of category facet counts (shared by all viewers) — avoids 6 count() queries per request. */
let facetsCache: { at: number; data: FeedCategoryFacet[] } | null = null;
const FACETS_TTL_MS = 5 * 60 * 1000;

function emptyFacets(): FeedCategoryFacet[] {
  return FEED_CATEGORY_IDS.map((id) => ({ id, count: 0 }));
}

function cachedFacets(nowMs = Date.now()): FeedCategoryFacet[] | null {
  if (facetsCache && nowMs - facetsCache.at < FACETS_TTL_MS) return facetsCache.data;
  return null;
}

function storeFacets(data: FeedCategoryFacet[]): void {
  facetsCache = { at: Date.now(), data };
}

/**
 * Lists one page of feed posts with optional filters.
 *
 * Read budget per request (indexed path):
 *   - `limit + 1` post documents (+1 only when a cursor is passed)
 *   - `likedByMe` comes from the `likedPostIds` array on the user doc — 1 read, not 1 per post
 *   - total comes from the same snapshot unless there are more pages; then 1 count() query
 *   - category facets are served from a 5-minute cache (or skipped with `facets=0`)
 * My-posts tab uses `authorId == uid` without `isPrivate` — private posts are included.
 */
export async function listFeedPosts(
  uid: string,
  options: FeedPostsQuery,
): Promise<FeedPostsResult> {
  // Per-viewer cache (result embeds viewer-specific liked/saved state).
  const key = `post:list:${uid}:${options.scope ?? 'all'}:${options.q ?? ''}:${options.cursor ?? 'first'}:${options.limit ?? 20}`;
  const load = async (): Promise<FeedPostsResult> => {
    try {
      return await queryFeedPosts(uid, options);
    } catch (error) {
      // While a composite index is still building (or was never created), Firestore rejects the
      // query with FAILED_PRECONDITION. Fall back to a simple in-memory filter so the feed keeps
      // working; the console link is logged for the operator.
      if (!isIndexMissingError(error)) throw error;
      logIndexMissing(error);
      return scanFeedPosts(uid, options);
    }
  };
  const { TTL, cached } = await import('../lib/cache.js');
  return cached(key, { ttl: TTL.POST_LIST }, load);
}

/** Detects the Firestore "index required" failure and returns the console URL if present. */
export function isIndexMissingError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return (
    (code === 9 || code === 'failed-precondition') &&
    typeof message === 'string' &&
    /index/i.test(message)
  );
}

/** Extracts the Firestore console link and the index description from the error text. */
export function indexHint(error: unknown): { url: string | null; description: string | null } {
  const message = (error as { message?: unknown })?.message;
  if (typeof message !== 'string') return { url: null, description: null };
  const url = /https:\/\/console\.firebase\.google\.com\/firestore\/indexes\?create_index=[^\s]+/.exec(message)?.[0] ?? null;
  const description = /\/collectionGroups\/[^\s]+/.exec(message)?.[0] ?? null;
  return { url, description };
}

function logIndexMissing(error: unknown): void {
  const { url, description } = indexHint(error);
  console.warn(
    `[feed] Firestore composite index is missing — using the slow fallback. Create it: ${url ?? description ?? 'see firestore.indexes.json'}`,
  );
}

async function queryFeedPosts(
  uid: string,
  options: FeedPostsQuery,
): Promise<FeedPostsResult> {
  const collection = firestore().collection(POSTS);
  const limit = pageSize(options.limit);
  const scope = options.scope ?? 'all';
  const search = options.q?.trim().toLowerCase() ?? '';

  let query: FirebaseFirestore.Query = collection;

  if (scope === 'all') {
    query = query.where('isPrivate', '==', false);
  } else {
    // My posts: includes both public and private posts.
    query = query.where('authorId', '==', uid);
  }

  if (options.category) query = query.where('category', '==', options.category);
  if (search) query = query.where('searchTokens', 'array-contains', searchToken(search));

  query = query.orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');

  // Keep the un-cursored query for the total count, and apply the cursor on a derived query.
  const baseQuery = query;
  const cursor = await loadCursor(collection, options.cursor);
  if (cursor) query = query.startAfter(cursor);

  // Page read: the post docs + the viewer's liked ids (array field, 1 read) in parallel.
  const [snapshot, viewerSnapshot] = await Promise.all([
    query.limit(limit + 1).get(),
    firestore().collection('users').doc(uid).get(),
  ]);
  const hasMore = snapshot.docs.length > limit;
  const docs = snapshot.docs.slice(0, limit);
  const likedIds = new Set(
    Array.isArray(viewerSnapshot.data()?.likedPostIds)
      ? (viewerSnapshot.data()!.likedPostIds as unknown[]).filter((v): v is string => typeof v === 'string')
      : [],
  );
  const total = hasMore ? baseQuery.count().get().then((c) => c.data().count) : Promise.resolve(docs.length);

  // Facets are shared across viewers and cached for 5 minutes; `facets=0` skips them entirely.
  let categories: FeedCategoryFacet[] = cachedFacets() ?? emptyFacets();
  if (options.facets !== '0' && !cachedFacets()) {
    categories = await Promise.all(
      FEED_CATEGORY_IDS.map(async (category) => {
        const countSnapshot = await collection
          .where('isPrivate', '==', false)
          .where('category', '==', category)
          .count()
          .get();
        return { id: category, count: countSnapshot.data().count };
      }),
    );
    storeFacets(categories);
  }

  return {
    items: docs.map((doc) => mapPost(doc.id, doc.data(), uid, likedIds.has(doc.id))),
    nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
    canPost: true,
    nextPostAt: null,
    total: await total,
    page: 1,
    pageSize: limit,
    hasMore,
    categories,
    myPostCount: 0,
    privatePostCount: 0,
  };
}

/**
 * Index-free fallback for `listFeedPosts`: reads the whole `feedPosts` collection once and
 * filters/sorts/pages in memory. Slower and reads more, but keeps the feed alive until the
 * composite indexes exist. Mirrors every filter of `queryFeedPosts` exactly.
 */
async function scanFeedPosts(
  uid: string,
  options: FeedPostsQuery,
): Promise<FeedPostsResult> {
  const collection = firestore().collection(POSTS);
  const limit = pageSize(options.limit);
  const scope = options.scope ?? 'all';
  const search = options.q?.trim().toLowerCase() ?? '';
  const tokenSearch = search ? searchToken(search) : '';

  // The fallback reads the collection once; the viewer's liked ids come along for free.
  const [snapshot, viewerSnapshot] = await Promise.all([
    collection.get(),
    firestore().collection('users').doc(uid).get(),
  ]);
  const likedIds = new Set(
    Array.isArray(viewerSnapshot.data()?.likedPostIds)
      ? (viewerSnapshot.data()!.likedPostIds as unknown[]).filter((v): v is string => typeof v === 'string')
      : [],
  );
  const categoryCounts: FeedCategoryFacet[] = emptyFacets();
  const countByCategory = new Map(categoryCounts.map((facet) => [facet.id, facet]));
  let myPostCount = 0;
  let privatePostCount = 0;

  const matches: { id: string; data: FirebaseFirestore.DocumentData; createdAtMs: number }[] = [];

  for (const doc of snapshot.docs) {
    const data = doc.data();
    if (isExpiredLegacy(data)) continue;
    const authorId = asString(data.authorId);
    const isPrivate = data.isPrivate === true;
    const category = normalizeCategory(data.category);
    const title = asString(data.title);
    const description = asString(data.description);

    if (authorId === uid) {
      myPostCount += 1;
      if (isPrivate) privatePostCount += 1;
    }
    if (!isPrivate) {
      const facet = countByCategory.get(category);
      if (facet) facet.count += 1;
    }

    // Scope filter (my posts includes private ones)
    if (scope === 'all' && isPrivate) continue;
    if (scope === 'mine' && authorId !== uid) continue;

    // Category filter
    if (options.category && category !== options.category) continue;

    // Search (token prefix match against the stored search index, or raw text for legacy docs)
    if (tokenSearch) {
      const tokens: string[] = Array.isArray(data.searchTokens)
        ? data.searchTokens.filter((item): item is string => typeof item === 'string')
        : buildFeedSearchTokens({ title, description, category });
      if (!tokens.some((item) => item.startsWith(tokenSearch))) continue;
    }

    const createdAt = data.createdAt;
    const createdAtMs = createdAt instanceof Timestamp
      ? createdAt.toMillis()
      : createdAt instanceof Date
        ? createdAt.getTime()
        : 0;
    matches.push({ id: doc.id, data, createdAtMs });
  }

  // Newest first, id as a stable tiebreaker (matches the Firestore query ordering).
  matches.sort((a, b) => b.createdAtMs - a.createdAtMs || b.id.localeCompare(a.id));

  // Cursor: the cursor is the id of the last item of the previous page.
  let startIndex = 0;
  if (options.cursor) {
    const cursorIndex = matches.findIndex((item) => item.id === options.cursor);
    startIndex = cursorIndex >= 0 ? cursorIndex + 1 : matches.length;
  }
  const pageSlice = matches.slice(startIndex, startIndex + limit);
  const hasMore = startIndex + pageSlice.length < matches.length;

  return {
    items: pageSlice.map((item) => mapPost(item.id, item.data, uid, likedIds.has(item.id))),
    nextCursor: hasMore ? pageSlice[pageSlice.length - 1]?.id ?? null : null,
    canPost: true,
    nextPostAt: null,
    total: matches.length,
    page: 1,
    pageSize: limit,
    hasMore,
    categories: categoryCounts,
    myPostCount,
    privatePostCount,
  };
}

/** Lowercase search tokens for array-contains: full words, word prefixes and the full phrase. */
export function buildFeedSearchTokens(fields: { title: string; description: string; category: string }): string[] {
  const tokens = new Set<string>();
  const add = (value: string) => {
    const lower = value.trim().toLowerCase();
    if (!lower) return;
    tokens.add(lower);
    for (const part of lower.split(/[^a-z0-9]+/).filter(Boolean)) {
      if (part.length < 2) continue;
      tokens.add(part);
      for (let i = 2; i <= Math.min(part.length, 18); i += 1) tokens.add(part.slice(0, i));
    }
  };
  add(fields.title);
  add(fields.description);
  add(fields.category);
  return Array.from(tokens).slice(0, 120);
}

/**
 * Picks the single token to use with `array-contains` for a free-text query.
 * Single word → that word (prefix match). Multiple words → the longest word (≥2 chars),
 * because Firestore array-contains only accepts one value.
 */
export function searchToken(query: string): string {
  const lower = query.trim().toLowerCase();
  const words = lower.split(/[^a-z0-9]+/).filter((word) => word.length >= 2);
  if (words.length <= 1) return lower;
  return words.reduce((best, word) => (word.length > best.length ? word : best), words[0]!);
}

export async function createFeedPost(
  uid: string,
  displayName: string,
  input: FeedPostInput,
): Promise<{ post: FeedPost }> {
  const userSnapshot = await firestore().collection('users').doc(uid).get();
  const user = userSnapshot.data() ?? {};
  const username = asString(user.username);
  const authorName =
    asString(user.realName) || asString(user.displayName) || displayName || username || 'Player';
  const authorAvatarUrl = asString(user.profileImageUrl) || asString(user.photoUrl);
  const ref = firestore().collection(POSTS).doc();
  const now = Timestamp.now();
  const category = normalizeCategory(input.category);
  const type = derivePostType(input.attachments);

  const data = {
    authorId: uid,
    authorName,
    username,
    authorAvatarUrl,
    title: input.title,
    description: input.description,
    category,
    type,
    isPrivate: input.isPrivate === true,
    searchTokens: buildFeedSearchTokens({ title: input.title, description: input.description, category }),
    attachments: input.attachments,
    likeCount: 0,
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await ref.create(data);
  return { post: mapPost(ref.id, data, uid, false) };
}

export async function updateFeedPost(
  uid: string,
  id: string,
  patch: FeedPostUpdate,
): Promise<FeedPost> {
  const ref = postRef(id);
  const update: Record<string, unknown> = { updatedAt: Timestamp.now() };
  if (patch.title !== undefined) update.title = patch.title;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.category !== undefined) update.category = normalizeCategory(patch.category);
  if (patch.attachments !== undefined) update.attachments = patch.attachments;
  if (patch.isPrivate !== undefined) update.isPrivate = patch.isPrivate;

  const updated = await firestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = assertOwnedPost(snapshot, uid);
    const merged = { ...data, ...update };
    if (patch.title !== undefined || patch.description !== undefined || patch.category !== undefined) {
      update.searchTokens = buildFeedSearchTokens({
        title: asString(merged.title),
        description: asString(merged.description),
        category: normalizeCategory(merged.category),
      });
      merged.searchTokens = update.searchTokens;
    }
    if (patch.attachments !== undefined) {
      update.type = derivePostType(patch.attachments);
      merged.type = update.type;
    }
    transaction.update(ref, update);
    return mapPost(id, { ...data, ...update }, uid, false);
  });
  const liked = await loadLikedIds(uid, [id]);
  return { ...updated, likedByMe: liked.has(id) };
}

export async function deleteFeedPost(uid: string, id: string): Promise<void> {
  const ref = postRef(id);
  await firestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    assertOwnedPost(snapshot, uid);
    transaction.delete(ref);
  });
}

/**
 * Toggles the viewer's like on a post.
 *
 * Reads: 1 post + 1 user doc (the user doc carries `likedPostIds`, so the per-post `likes`
 * subcollection is no longer read on every feed page). The `likes/{uid}` doc is still created
 * for legacy data continuity but inside the same transaction with no extra read.
 */
export async function toggleFeedPostLike(
  uid: string,
  id: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const ref = postRef(id);
  const userRef = firestore().collection('users').doc(uid);
  const likeRef = ref.collection('likes').doc(uid);
  let result = { liked: false, likeCount: 0 };
  await firestore().runTransaction(async (transaction) => {
    const [postSnapshot, userSnapshot] = await Promise.all([
      transaction.get(ref),
      transaction.get(userRef),
    ]);
    const data = assertVisiblePost(postSnapshot, uid);
    if (data.isPrivate === true) {
      throw new ApiError(403, 'feed_post_private', 'Private posts cannot be liked by others');
    }
    const currentCount = asCount(data.likeCount);
    const likedIds: string[] = Array.isArray(userSnapshot.data()?.likedPostIds)
      ? (userSnapshot.data()!.likedPostIds as unknown[]).filter((v): v is string => typeof v === 'string')
      : [];
    const alreadyLiked = likedIds.includes(id);
    if (alreadyLiked) {
      result = { liked: false, likeCount: Math.max(0, currentCount - 1) };
      transaction.set(userRef, { likedPostIds: FieldValue.arrayRemove(id) }, { merge: true });
      transaction.delete(likeRef);
      transaction.update(ref, { likeCount: result.likeCount });
    } else {
      result = { liked: true, likeCount: currentCount + 1 };
      transaction.set(userRef, { likedPostIds: FieldValue.arrayUnion(id) }, { merge: true });
      transaction.set(likeRef, { userId: uid, createdAt: Timestamp.now() });
      transaction.update(ref, { likeCount: result.likeCount });
    }
  });
  return result;
}

/** Lists top-level comments (newest first, cursor paged). Replies are fetched on demand per parent. */
export async function listFeedComments(
  viewerId: string,
  postId: string,
  options: { cursor?: string; limit: number },
): Promise<FeedPage<FeedComment> & { total: number }> {
  const postSnapshot = await postRef(postId).get();
  assertVisiblePost(postSnapshot, viewerId);
  const collection = postSnapshot.ref.collection('comments');
  const limit = pageSize(options.limit);
  const cursor = await loadCursor(collection, options.cursor);

  try {
    // Only top-level comments are paged here (replies are fetched when a thread is expanded).
    const base = collection.where('parentId', '==', null);
    let query: FirebaseFirestore.Query = base.orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
    if (cursor) query = query.startAfter(cursor);
    const [snapshot, countSnapshot] = await Promise.all([
      query.limit(limit + 1).get(),
      base.count().get(),
    ]);
    const hasMore = snapshot.docs.length > limit;
    const docs = snapshot.docs.slice(0, limit);
    return {
      items: docs.map((doc) => mapComment(doc.id, postId, doc.data())).reverse(),
      nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
      total: countSnapshot.data().count,
    };
  } catch (error) {
    if (!isIndexMissingError(error)) throw error;
    logIndexMissing(error);
    // Index-free fallback: one read of the post's comments, filtered/paged in memory.
    const all = await collection.get();
    const topLevel = all.docs
      .filter((doc) => !asString(doc.data().parentId))
      .sort((a, b) => {
        const ta = a.data().createdAt instanceof Timestamp ? a.data().createdAt.toMillis() : 0;
        const tb = b.data().createdAt instanceof Timestamp ? b.data().createdAt.toMillis() : 0;
        return tb - ta;
      });
    let start = 0;
    if (options.cursor) {
      const i = topLevel.findIndex((doc) => doc.id === options.cursor);
      start = i >= 0 ? i + 1 : topLevel.length;
    }
    const page = topLevel.slice(start, start + limit);
    const hasMore = start + page.length < topLevel.length;
    return {
      items: page.map((doc) => mapComment(doc.id, postId, doc.data())).reverse(),
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
      total: topLevel.length,
    };
  }
}

/** Lists replies of one top-level comment, oldest first. */
export async function listFeedCommentReplies(
  viewerId: string,
  postId: string,
  parentId: string,
): Promise<FeedComment[]> {
  const postSnapshot = await postRef(postId).get();
  assertVisiblePost(postSnapshot, viewerId);
  const collection = postSnapshot.ref.collection('comments');
  try {
    const snapshot = await collection
      .where('parentId', '==', parentId)
      .orderBy('createdAt', 'asc')
      .limit(50)
      .get();
    return snapshot.docs.map((doc) => mapComment(doc.id, postId, doc.data()));
  } catch (error) {
    if (!isIndexMissingError(error)) throw error;
    const all = await collection.where('parentId', '==', parentId).get();
    return all.docs
      .filter((doc) => doc.data().parentId === parentId)
      .sort((a, b) => {
        const ta = a.data().createdAt instanceof Timestamp ? a.data().createdAt.toMillis() : 0;
        const tb = b.data().createdAt instanceof Timestamp ? b.data().createdAt.toMillis() : 0;
        return ta - tb;
      })
      .map((doc) => mapComment(doc.id, postId, doc.data()));
  }
}

export async function addFeedComment(
  uid: string,
  displayName: string,
  postId: string,
  body: string,
  parentId?: string,
): Promise<{ comment: FeedComment; parentReplyCount: number | null }> {
  const [postSnapshot, userSnapshot] = await Promise.all([
    postRef(postId).get(),
    firestore().collection('users').doc(uid).get(),
  ]);
  const postData = assertVisiblePost(postSnapshot, uid);
  if (postData.isPrivate === true && asString(postData.authorId) !== uid) {
    throw new ApiError(403, 'feed_post_private', 'Private posts cannot be commented on');
  }
  const user = userSnapshot.data() ?? {};
  const username = asString(user.username);
  const authorName =
    asString(user.realName) || asString(user.displayName) || displayName || username || 'Player';
  const authorAvatarUrl = asString(user.profileImageUrl) || asString(user.photoUrl);
  const ref = postSnapshot.ref.collection('comments').doc();
  const parentRef = parentId ? postSnapshot.ref.collection('comments').doc(parentId) : null;
  const now = Timestamp.now();
  let parentReplyCount: number | null = null;

  await firestore().runTransaction(async (transaction) => {
    const currentPost = await transaction.get(postSnapshot.ref);
    const currentData = assertVisiblePost(currentPost, uid);
    if (currentData.isPrivate === true && asString(currentData.authorId) !== uid) {
      throw new ApiError(403, 'feed_post_private', 'Private posts cannot be commented on');
    }
    if (parentRef) {
      const parentSnapshot = await transaction.get(parentRef);
      if (!parentSnapshot.exists) {
        throw new ApiError(404, 'feed_comment_not_found', 'The comment you replied to no longer exists');
      }
      const parentData = parentSnapshot.data() ?? {};
      if (asString(parentData.parentId)) {
        throw new ApiError(400, 'feed_reply_to_reply', 'Replies can only target a top-level comment');
      }
      parentReplyCount = asCount(parentData.replyCount) + 1;
    }
    transaction.create(ref, {
      postId,
      parentId: parentRef ? parentId : null,
      replyCount: 0,
      authorId: uid,
      authorName,
      username,
      authorAvatarUrl,
      body,
      createdAt: now,
    });
    if (parentRef) {
      transaction.update(parentRef, { replyCount: FieldValue.increment(1), updatedAt: now });
    }
    transaction.update(postSnapshot.ref, {
      commentCount: FieldValue.increment(1),
      updatedAt: now,
    });
  });

  const saved = await ref.get();
  if (!saved.exists) {
    throw new ApiError(500, 'feed_comment_save_failed', 'The comment could not be saved');
  }
  return {
    comment: mapComment(saved.id, postId, saved.data() ?? {}),
    parentReplyCount,
  };
}
