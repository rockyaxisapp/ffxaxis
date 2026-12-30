import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import { SupportAttachmentSchema, SUPPORT_CATEGORIES, SUPPORT_STATUSES, } from '../schemas/support_schemas.js';
const TICKETS = 'supportTickets';
const PAGE_LIMIT = 50;
function asString(value) {
    return typeof value === 'string' ? value : '';
}
function toIso(value) {
    if (value instanceof Timestamp)
        return value.toDate().toISOString();
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'string')
        return value;
    return null;
}
function mapAttachments(value) {
    if (!Array.isArray(value))
        return [];
    return value.flatMap((attachment) => {
        const parsed = SupportAttachmentSchema.safeParse(attachment);
        return parsed.success ? [parsed.data] : [];
    });
}
function mapTicket(id, data) {
    const status = SUPPORT_STATUSES.includes(data.status) ? data.status : 'pending';
    const category = SUPPORT_CATEGORIES.includes(data.category) ? data.category : 'other';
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
function mapReporter(uid, data = {}) {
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
function mapReply(id, data) {
    return {
        id,
        body: asString(data.body),
        authorId: asString(data.authorId),
        authorRole: data.authorRole === 'admin' ? 'admin' : 'user',
        authorName: asString(data.authorName),
        createdAt: toIso(data.createdAt),
    };
}
function ticketRef(ticketId) {
    return firestore().collection(TICKETS).doc(ticketId);
}
async function loadCursor(collection, cursor, isAllowed) {
    if (!cursor)
        return undefined;
    const snapshot = await collection.doc(cursor).get();
    if (!snapshot.exists || (isAllowed && !isAllowed(snapshot.data() ?? {}))) {
        throw new ApiError(400, 'invalid_cursor', 'The pagination cursor is no longer available');
    }
    return snapshot;
}
function pageSize(limit) {
    return Math.min(Math.max(1, limit), PAGE_LIMIT);
}
export async function createSupportTicket(uid, input) {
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
export async function listUserSupportTickets(uid, options) {
    const collection = firestore().collection(TICKETS);
    let query = collection
        .where('userId', '==', uid)
        .orderBy('updatedAt', 'desc');
    const cursor = await loadCursor(collection, options.cursor, (data) => data.userId === uid);
    if (cursor)
        query = query.startAfter(cursor);
    const snapshot = await query.limit(pageSize(options.limit) + 1).get();
    const hasMore = snapshot.docs.length > pageSize(options.limit);
    const docs = snapshot.docs.slice(0, pageSize(options.limit));
    return {
        items: docs.map((doc) => mapTicket(doc.id, doc.data())),
        nextCursor: hasMore ? docs[docs.length - 1]?.id ?? null : null,
    };
}
export async function listAdminSupportTickets(options) {
    const collection = firestore().collection(TICKETS);
    let query = collection;
    if (options.status)
        query = query.where('status', '==', options.status);
    if (options.category)
        query = query.where('category', '==', options.category);
    query = query.orderBy('updatedAt', 'desc');
    const cursor = await loadCursor(collection, options.cursor);
    if (cursor)
        query = query.startAfter(cursor);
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
export async function getUserSupportTicket(uid, id) {
    const snapshot = await ticketRef(id).get();
    if (!snapshot.exists || snapshot.data()?.userId !== uid) {
        throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    }
    return mapTicket(snapshot.id, snapshot.data() ?? {});
}
export async function getAdminSupportTicket(id) {
    const snapshot = await ticketRef(id).get();
    if (!snapshot.exists)
        throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    const ticket = mapTicket(snapshot.id, snapshot.data() ?? {});
    const user = await firestore().collection('users').doc(ticket.userId).get();
    return {
        ticket,
        reporter: mapReporter(ticket.userId, user.data() ?? {}),
    };
}
export async function listSupportReplies(uid, id, options, isAdmin = false) {
    if (isAdmin) {
        const ticket = await ticketRef(id).get();
        if (!ticket.exists)
            throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    }
    else {
        await getUserSupportTicket(uid, id);
    }
    const collection = ticketRef(id).collection('replies');
    let query = collection.orderBy('createdAt', 'desc');
    const cursor = await loadCursor(collection, options.cursor);
    if (cursor)
        query = query.startAfter(cursor);
    const snapshot = await query.limit(pageSize(options.limit) + 1).get();
    const hasMore = snapshot.docs.length > pageSize(options.limit);
    const docs = snapshot.docs.slice(0, pageSize(options.limit));
    return {
        items: docs.reverse().map((doc) => mapReply(doc.id, doc.data())),
        nextCursor: hasMore ? docs[0]?.id ?? null : null,
    };
}
export async function addSupportReply(id, actor, body) {
    const ref = ticketRef(id);
    const ticketSnapshot = await ref.get();
    if (!ticketSnapshot.exists)
        throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    const ticketData = ticketSnapshot.data() ?? {};
    if (actor.role === 'user' && ticketData.userId !== actor.uid) {
        throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    }
    const user = actor.role === 'user'
        ? await firestore().collection('users').doc(actor.uid).get()
        : null;
    const userData = user?.data() ?? {};
    const authorName = actor.role === 'user'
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
export async function updateSupportTicketStatus(id, status, adminUid) {
    const ref = ticketRef(id);
    const snapshot = await ref.get();
    if (!snapshot.exists)
        throw new ApiError(404, 'support_ticket_not_found', 'Support request not found');
    await ref.update({
        status,
        statusChangedAt: FieldValue.serverTimestamp(),
        statusChangedBy: adminUid,
        updatedAt: FieldValue.serverTimestamp(),
    });
    const updated = await ref.get();
    return mapTicket(updated.id, updated.data() ?? {});
}
//# sourceMappingURL=support_service.js.map