import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import {
  SupportAttachmentSchema,
  SUPPORT_CATEGORIES,
  SUPPORT_STATUSES,
  type SupportAttachment,
  type SupportCategory,
  type SupportStatus,
  type SupportTicketInput,
} from '../schemas/support_schemas.js';

const TICKETS = 'supportTickets';
const PAGE_LIMIT = 50;

export interface SupportTicket {
  id: string;
  userId: string;
  category: SupportCategory;
  title: string;
  description: string;
  attachments: SupportAttachment[];
  status: SupportStatus;
  replyCount: number;
  lastMessagePreview: string;
  lastReplyRole: 'user' | 'admin';
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SupportReporter {
  uid: string;
  username: string;
  realName: string;
  email: string;
  photoUrl: string;
  ign: string;
  gameUid: string;
  gameRegion: string;
  createdAt: string | null;
}

export interface SupportReply {
  id: string;
  body: string;
  authorId: string;
  authorRole: 'user' | 'admin';
  authorName: string;
  createdAt: string | null;
}

export interface SupportPage<T> {
  items: T[];
  nextCursor: string | null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function mapAttachments(value: unknown): SupportAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((attachment) => {
    const parsed = SupportAttachmentSchema.safeParse(attachment);
    return parsed.success ? [parsed.data] : [];
  });
}

function mapTicket(id: string, data: FirebaseFirestore.DocumentData): SupportTicket {
  const status = SUPPORT_STATUSES.includes(data.status) ? data.status as SupportStatus : 'pending';
  const category = SUPPORT_CATEGORIES.includes(data.category) ? data.category as SupportCategory : 'other';
  return {
    id,
    userId: asString(data.userId),
    category,
    title: asString(data.title),
    description: asString(data.description),
    attachments: mapAttachments(data.attachments),
    status,
    replyCount: Number.isFinite(data.replyCount) ? Number(data.replyCount) : 0,
    lastMessagePreview: asString(data.lastMessagePreview),
    lastReplyRole: data.lastReplyRole === 'admin' ? 'admin' : 'user',
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapReporter(uid: string, data: FirebaseFirestore.DocumentData = {}): SupportReporter {
  return {
    uid,
    username: asString(data.username),
    realName: asString(data.realName) || asString(data.displayName),
    email: asString(data.email),
    photoUrl: asString(data.profileImageUrl) || asString(data.photoUrl),
    ign: asString(data.ign),
    gameUid: asString(data.gameUid),
    gameRegion: asString(data.gameRegion),
    createdAt: toIso(data.createdAt),
  };
}

function mapReply(id: string, data: FirebaseFirestore.DocumentData): SupportReply {
  return {
    id,
    body: asString(data.body),
    authorId: asString(data.authorId),
    authorRole: data.authorRole === 'admin' ? 'admin' : 'user',
    authorName: asString(data.authorName),
    createdAt: toIso(data.createdAt),
  };
}

function ticketRef(ticketId: string) {
  return firestore().collection(TICKETS).doc(ticketId);
}

async function loadCursor(
  collection: FirebaseFirestore.CollectionReference,
  cursor?: string,
  isAllowed?: (data: FirebaseFirestore.DocumentData) => boolean,
): Promise<FirebaseFirestore.DocumentSnapshot | undefined> {
  if (!cursor) return undefined;
  const snapshot = await collection.doc(cursor).get();
  if (!snapshot.exists || (isAllowed && !isAllowed(snapshot.data() ?? {}))) {
    throw new ApiError(400, 'invalid_cursor', 'The pagination cursor is no longer available');
  }
  return snapshot;
}

function pageSize(limit: number): number {
  return Math.min(Math.max(1, limit), PAGE_LIMIT);
}

export async function createSupportTicket(uid: string, input: SupportTicketInput): Promise<SupportTicket> {
  const ref = firestore().collection(TICKETS).doc();
  const now = FieldValue.serverTimestamp();
  await ref.set({
    userId: uid,
    category: input.category,
    title: input.title,
    description: input.description,
    attachments: input.attachments,
    status: 'pending',
    replyCount: 0,
    lastMessagePreview: input.description.slice(0, 180),
    lastReplyRole: 'user',
    createdAt: now,
    updatedAt: now,
  });
  const saved = await ref.get();
  return mapTicket(saved.id, saved.data() ?? {});
}

export async function listUserSupportTickets(
  uid: string,
  options: { cursor?: string; limit: number },
): Promise<SupportPage<SupportTicket>> {
  const collection = firestore().collection(TICKETS);
  let query: FirebaseFirestore.Query = collection
    .where('userId', '==', uid)
    .orderBy('updatedAt', 'desc');
  const cursor = await loadCursor(collection, options.cursor, (data) => data.userId === uid);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limit(pageSize(options.limit) + 1).get();
  const hasMore = snapshot.docs.length > pageSize(options.limit);
  const docs = snapshot.docs.slice(0, pageSize(options.limit));
  return {
    items: docs.map((doc) => mapTicket(doc.id, doc.data())),
    nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
  };
}

export async function listAdminSupportTickets(options: {
  cursor?: string;
  limit: number;
  status?: SupportStatus;
  category?: SupportCategory;
}): Promise<SupportPage<{ ticket: SupportTicket; reporter: SupportReporter }>> {
  // Admin ticket list (tickets + reporters hydration) → short admin cache.
  const { TTL, cached } = await import('../lib/cache.js');
  const key = `admin:support:tickets:${options.status ?? ''}:${options.category ?? ''}:${options.cursor ?? ''}:${options.limit}`;
  return cached(key, { ttl: TTL.ADMIN_LIST }, () => loadAdminSupportTickets(options));
}

async function loadAdminSupportTickets(options: {
  cursor?: string;
  limit: number;
  status?: SupportStatus;
  category?: SupportCategory;
}): Promise<SupportPage<{ ticket: SupportTicket; reporter: SupportReporter }>> {
  const collection = firestore().collection(TICKETS);
  let query: FirebaseFirestore.Query = collection;
  if (options.status) query = query.where('status', '==', options.status);
  if (options.category) query = query.where('category', '==', options.category);
  query = query.orderBy('updatedAt', 'desc');
  const cursor = await loadCursor(collection, options.cursor);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limit(pageSize(options.limit) + 1).get();
  const hasMore = snapshot.docs.length > pageSize(options.limit);
  const docs = snapshot.docs.slice(0, pageSize(options.limit));
  const userIds = [...new Set(docs.map((doc) => asString(doc.data().userId)).filter(Boolean))];
  const userRefs = userIds.map((uid) => firestore().collection('users').doc(uid));
  const userDocs = userRefs.length > 0 ? await firestore().getAll(...userRefs) : [];
  const reporters = new Map(userDocs.map((doc) => [doc.id, mapReporter(doc.id, doc.data() ?? {})]));
  return {
    items: docs.map((doc) => {
      const ticket = mapTicket(doc.id, doc.data());
      return {
        ticket,
        reporter: reporters.get(ticket.userId) ?? mapReporter(ticket.userId),
      };
    }),
    nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
  };
}

export async function getUserSupportTicket(uid: string, id: string): Promise<SupportTicket> {
  const snapshot = await ticketRef(id).get();
  if (!snapshot.exists || snapshot.data()?.userId !== uid) {
    throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  }
  return mapTicket(snapshot.id, snapshot.data() ?? {});
}

export async function getAdminSupportTicket(
  id: string,
): Promise<{ ticket: SupportTicket; reporter: SupportReporter }> {
  const snapshot = await ticketRef(id).get();
  if (!snapshot.exists) throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  const ticket = mapTicket(snapshot.id, snapshot.data() ?? {});
  const user = await firestore().collection('users').doc(ticket.userId).get();
  return {
    ticket,
    reporter: mapReporter(ticket.userId, user.data() ?? {}),
  };
}

export async function listSupportReplies(
  uid: string,
  id: string,
  options: { cursor?: string; limit: number },
  isAdmin = false,
): Promise<SupportPage<SupportReply>> {
  if (isAdmin) {
    const ticket = await ticketRef(id).get();
    if (!ticket.exists) throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  } else {
    await getUserSupportTicket(uid, id);
  }

  const collection = ticketRef(id).collection('replies');
  let query: FirebaseFirestore.Query = collection.orderBy('createdAt', 'desc');
  const cursor = await loadCursor(collection, options.cursor);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limit(pageSize(options.limit) + 1).get();
  const hasMore = snapshot.docs.length > pageSize(options.limit);
  const docs = snapshot.docs.slice(0, pageSize(options.limit));
  return {
    items: docs.reverse().map((doc) => mapReply(doc.id, doc.data())),
    nextCursor: hasMore ? docs[0]?.id ?? null : null,
  };
}

export async function addSupportReply(
  id: string,
  actor: { uid: string; role: 'user' | 'admin'; displayName: string },
  body: string,
): Promise<{ reply: SupportReply; ticket: SupportTicket }> {
  // Support mutation → invalidate admin caches.
  void import('../lib/cache.js').then((c) => c.invalidateAdmin()).catch(() => undefined);
  const ref = ticketRef(id);
  const ticketSnapshot = await ref.get();
  if (!ticketSnapshot.exists) throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  const ticketData = ticketSnapshot.data() ?? {};
  if (actor.role === 'user' && ticketData.userId !== actor.uid) {
    throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  }

  const user = actor.role === 'user'
    ? await firestore().collection('users').doc(actor.uid).get()
    : null;
  const userData = user?.data() ?? {};
  const authorName =
    actor.role === 'user'
      ? asString(userData.realName) || asString(userData.displayName) || actor.displayName || 'Player'
      : actor.displayName || 'FFx Axis Support';
  const replyRef = ref.collection('replies').doc();
  const now = FieldValue.serverTimestamp();
  const batch = firestore().batch();
  batch.set(replyRef, {
    body,
    authorId: actor.uid,
    authorRole: actor.role,
    authorName,
    createdAt: now,
  });
  batch.update(ref, {
    updatedAt: now,
    lastReplyAt: now,
    lastReplyRole: actor.role,
    lastMessagePreview: body.slice(0, 180),
    replyCount: FieldValue.increment(1),
    ...(actor.role === 'user' && (ticketData.status === 'resolved' || ticketData.status === 'closed')
      ? { status: 'pending', statusChangedAt: now, statusChangedBy: actor.uid }
      : {}),
  });
  await batch.commit();

  const [savedReply, savedTicket] = await Promise.all([replyRef.get(), ref.get()]);
  return {
    reply: mapReply(savedReply.id, savedReply.data() ?? {}),
    ticket: mapTicket(savedTicket.id, savedTicket.data() ?? {}),
  };
}

export async function updateSupportTicketStatus(
  id: string,
  status: SupportStatus,
  adminUid: string,
): Promise<SupportTicket> {
  // Support status change → invalidate admin caches.
  void import('../lib/cache.js').then((c) => c.invalidateAdmin()).catch(() => undefined);
  const ref = ticketRef(id);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
  await ref.update({
    status,
    statusChangedAt: FieldValue.serverTimestamp(),
    statusChangedBy: adminUid,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const updated = await ref.get();
  return mapTicket(updated.id, updated.data() ?? {});
}
