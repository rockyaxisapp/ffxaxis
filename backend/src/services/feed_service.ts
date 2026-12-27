import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import {
  FeedAttachmentSchema,
  type FeedAttachment,
  type FeedPostInput,
} from '../schemas/feed_schemas.js';

const POSTS = 'feedPosts';
const PAGE_LIMIT = 50;
const POST_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  attachments: FeedAttachment[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  createdAt: string | null;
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
  createdAt: string | null;
}

export interface FeedPage<T> {
  items: T[];
  nextCursor: string | null;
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

function mapPost(
  id: string,
  data: FirebaseFirestore.DocumentData,
  likedByMe = false,
): FeedPost {
  return {
    id,
    authorId: asString(data.authorId),
    authorName: asString(data.authorName) || 'Player',
    username: asString(data.username),
    authorAvatarUrl: asString(data.authorAvatarUrl),
    title: asString(data.title),
    description: asString(data.description),
    attachments: mapAttachments(data.attachments),
    likeCount: asCount(data.likeCount),
    commentCount: asCount(data.commentCount),
    likedByMe,
    createdAt: toIso(data.createdAt),
    expiresAt: toIso(data.expiresAt),
  };
}

function mapComment(id: string, postId: string, data: FirebaseFirestore.DocumentData): FeedComment {
  return {
    id,
    postId,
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

function assertActivePost(snapshot: FirebaseFirestore.DocumentSnapshot): FirebaseFirestore.DocumentData {
  const data = snapshot.data();
  if (!snapshot.exists || !data || !(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() <= Date.now()) {
    throw new ApiError(404, 'feed_post_not_found', 'Post not found or expired');
  }
  return data;
}

function postLimitRef(uid: string) {
  return firestore().collection('users').doc(uid).collection('feedPostLimits').doc('latest');
}

export async function listFeedPosts(
  uid: string,
  options: { cursor?: string; limit: number },
): Promise<FeedPage<FeedPost> & { canPost: boolean; nextPostAt: string | null }> {
  const collection = firestore().collection(POSTS);
  const now = Timestamp.now();
  let query: FirebaseFirestore.Query = collection
    .where('expiresAt', '>', now)
    .orderBy('expiresAt', 'desc');
  const cursor = await loadCursor(collection, options.cursor);
  if (cursor) query = query.startAfter(cursor);
  const limit = pageSize(options.limit);
  const [snapshot, limitSnapshot] = await Promise.all([
    query.limit(limit + 1).get(),
    postLimitRef(uid).get(),
  ]);
  const hasMore = snapshot.docs.length > limit;
  const docs = snapshot.docs.slice(0, limit);
  const likedDocs = await Promise.all(
    docs.map((doc) => doc.ref.collection('likes').doc(uid).get()),
  );
  const limitData = limitSnapshot.data();
  const nextPostTimestamp = limitData?.nextPostAt instanceof Timestamp ? limitData.nextPostAt : null;
  const canPost = !nextPostTimestamp || nextPostTimestamp.toMillis() <= now.toMillis();
  return {
    items: docs.map((doc, index) => mapPost(doc.id, doc.data(), likedDocs[index]?.exists === true)),
    nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
    canPost,
    nextPostAt: canPost ? null : nextPostTimestamp!.toDate().toISOString(),
  };
}

export async function createFeedPost(
  uid: string,
  displayName: string,
  input: FeedPostInput,
): Promise<{ post: FeedPost; nextPostAt: string }> {
  const userSnapshot = await firestore().collection('users').doc(uid).get();
  const user = userSnapshot.data() ?? {};
  const username = asString(user.username);
  const authorName =
    asString(user.realName) || asString(user.displayName) || displayName || username || 'Player';
  const authorAvatarUrl = asString(user.profileImageUrl) || asString(user.photoUrl);
  const collection = firestore().collection(POSTS);
  const ref = collection.doc();
  const limiter = postLimitRef(uid);
  const now = Timestamp.now();
  const nextPostAt = Timestamp.fromMillis(now.toMillis() + POST_LIFETIME_MS);

  await firestore().runTransaction(async (transaction) => {
    const limitSnapshot = await transaction.get(limiter);
    const previousNextPostAt = limitSnapshot.data()?.nextPostAt;
    if (previousNextPostAt instanceof Timestamp && previousNextPostAt.toMillis() > now.toMillis()) {
      throw new ApiError(429, 'feed_daily_limit', 'You can create your next post after your current 24-hour limit ends.');
    }

    transaction.create(ref, {
      authorId: uid,
      authorName,
      username,
      authorAvatarUrl,
      title: input.title,
      description: input.description,
      attachments: input.attachments,
      likeCount: 0,
      commentCount: 0,
      createdAt: now,
      expiresAt: nextPostAt,
    });
    transaction.set(limiter, { postId: ref.id, nextPostAt, updatedAt: now });
  });

  const saved = await ref.get();
  if (!saved.exists) {
    throw new ApiError(500, 'feed_post_save_failed', 'The post could not be saved');
  }
  return {
    post: mapPost(saved.id, saved.data() ?? {}),
    nextPostAt: nextPostAt.toDate().toISOString(),
  };
}

export async function toggleFeedPostLike(
  uid: string,
  id: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const ref = postRef(id);
  const likeRef = ref.collection('likes').doc(uid);
  let result = { liked: false, likeCount: 0 };
  await firestore().runTransaction(async (transaction) => {
    const postSnapshot = await transaction.get(ref);
    const likeSnapshot = await transaction.get(likeRef);
    const data = assertActivePost(postSnapshot);
    const currentCount = asCount(data.likeCount);
    if (likeSnapshot.exists) {
      result = { liked: false, likeCount: Math.max(0, currentCount - 1) };
      transaction.delete(likeRef);
      transaction.update(ref, { likeCount: result.likeCount });
    } else {
      result = { liked: true, likeCount: currentCount + 1 };
      transaction.create(likeRef, { userId: uid, createdAt: Timestamp.now() });
      transaction.update(ref, { likeCount: result.likeCount });
    }
  });
  return result;
}

export async function listFeedComments(
  postId: string,
  options: { cursor?: string; limit: number },
): Promise<FeedPage<FeedComment>> {
  const postSnapshot = await postRef(postId).get();
  assertActivePost(postSnapshot);
  const collection = postSnapshot.ref.collection('comments');
  let query: FirebaseFirestore.Query = collection.orderBy('createdAt', 'desc');
  const cursor = await loadCursor(collection, options.cursor);
  if (cursor) query = query.startAfter(cursor);
  const limit = pageSize(options.limit);
  const snapshot = await query.limit(limit + 1).get();
  const hasMore = snapshot.docs.length > limit;
  const docs = snapshot.docs.slice(0, limit);
  return {
    items: [...docs].reverse().map((doc) => mapComment(doc.id, postId, doc.data())),
    nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
  };
}

export async function addFeedComment(
  uid: string,
  displayName: string,
  postId: string,
  body: string,
): Promise<FeedComment> {
  const [postSnapshot, userSnapshot] = await Promise.all([
    postRef(postId).get(),
    firestore().collection('users').doc(uid).get(),
  ]);
  assertActivePost(postSnapshot);
  const user = userSnapshot.data() ?? {};
  const username = asString(user.username);
  const authorName =
    asString(user.realName) || asString(user.displayName) || displayName || username || 'Player';
  const authorAvatarUrl = asString(user.profileImageUrl) || asString(user.photoUrl);
  const ref = postSnapshot.ref.collection('comments').doc();
  const now = Timestamp.now();

  await firestore().runTransaction(async (transaction) => {
    const currentPost = await transaction.get(postSnapshot.ref);
    assertActivePost(currentPost);
    transaction.create(ref, {
      postId,
      authorId: uid,
      authorName,
      username,
      authorAvatarUrl,
      body,
      createdAt: now,
    });
    transaction.update(postSnapshot.ref, {
      commentCount: FieldValue.increment(1),
      updatedAt: now,
    });
  });

  const saved = await ref.get();
  if (!saved.exists) {
    throw new ApiError(500, 'feed_comment_save_failed', 'The comment could not be saved');
  }
  return mapComment(saved.id, postId, saved.data() ?? {});
}
