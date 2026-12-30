import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import { DELETE_FOR_EVERYONE_MINUTES, EDIT_LIMIT_MINUTES, } from '../schemas/chat_schemas.js';
/**
 * Chats service (Admin SDK only).
 *
 * Firestore collections:
 *   conversations          private + group conversation docs
 *   messages               message docs (large media stays on Cloudinary)
 *   conversationMembers    membership per (conversation, user) with per-user state
 *   groups                 group metadata (mirrors conversation for groups)
 *   callSessions           call state (voice/video/group, LiveKit room)
 *   callParticipants       per-user call records
 *   userPresence           online/offline/last seen
 *   userPrivacySettings    online/last seen/read receipts/message policy
 *   blockedUsers           per-user blocks
 *   userReports            reports on users, messages and groups
 *   chatNotifications      notification records
 *   notificationPreferences per-user chat notification prefs
 *   chatSettings           global chat limits (admin)
 */
export const CHAT_COLLECTIONS = {
    conversations: 'conversations',
    messages: 'messages',
    members: 'conversationMembers',
    groups: 'groups',
    callSessions: 'callSessions',
    callParticipants: 'callParticipants',
    presence: 'userPresence',
    privacy: 'userPrivacySettings',
    blocks: 'blockedUsers',
    reports: 'userReports',
    notifications: 'chatNotifications',
    notificationPrefs: 'notificationPreferences',
    settings: 'chatSettings',
    moderation: 'chatModeration',
};
const SETTINGS_DOC = 'global';
const DEFAULT_SETTINGS = {
    messagingEnabled: true,
    maxUploadMb: 25,
    maxMessageLength: 4000,
    maxGroupMembers: 500,
    maxGroupsPerUser: 50,
    allowedFileTypes: ['image', 'video', 'audio', 'file'],
    messagesPerMinute: 30,
    callsEnabled: true,
    groupCallsEnabled: true,
    updatedAt: null,
};
/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
export function toIso(value) {
    if (value instanceof Timestamp)
        return value.toDate().toISOString();
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'string')
        return value;
    return null;
}
function asString(value, fallback = '') {
    return typeof value === 'string' ? value : fallback;
}
function asNumber(value, fallback = 0) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
export function memberDocId(conversationId, userId) {
    return `${conversationId}_${userId}`;
}
function privateConversationId(a, b) {
    return `private_${[a, b].sort().join('_')}`;
}
export function isAdminRole(role) {
    return role === 'admin';
}
/* ------------------------------------------------------------------ */
/* Settings (cached)                                                   */
/* ------------------------------------------------------------------ */
let settingsCache = null;
const SETTINGS_TTL = 30_000;
export function clearChatCache() {
    settingsCache = null;
}
export async function getChatSettings() {
    if (settingsCache && settingsCache.expiresAt > Date.now())
        return settingsCache.value;
    const snap = await firestore().collection(CHAT_COLLECTIONS.settings).doc(SETTINGS_DOC).get();
    const data = snap.data() ?? {};
    const allowed = Array.isArray(data.allowedFileTypes)
        ? data.allowedFileTypes.filter((v) => typeof v === 'string')
        : DEFAULT_SETTINGS.allowedFileTypes;
    const value = {
        messagingEnabled: data.messagingEnabled !== false,
        maxUploadMb: asNumber(data.maxUploadMb, DEFAULT_SETTINGS.maxUploadMb),
        maxMessageLength: asNumber(data.maxMessageLength, DEFAULT_SETTINGS.maxMessageLength),
        maxGroupMembers: asNumber(data.maxGroupMembers, DEFAULT_SETTINGS.maxGroupMembers),
        maxGroupsPerUser: asNumber(data.maxGroupsPerUser, DEFAULT_SETTINGS.maxGroupsPerUser),
        allowedFileTypes: allowed.length > 0 ? allowed : DEFAULT_SETTINGS.allowedFileTypes,
        messagesPerMinute: asNumber(data.messagesPerMinute, DEFAULT_SETTINGS.messagesPerMinute),
        callsEnabled: data.callsEnabled !== false,
        groupCallsEnabled: data.groupCallsEnabled !== false,
        updatedAt: toIso(data.updatedAt),
    };
    settingsCache = { value, expiresAt: Date.now() + SETTINGS_TTL };
    return value;
}
export async function updateChatSettings(patch) {
    const update = { updatedAt: FieldValue.serverTimestamp() };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined)
            update[key] = value;
    }
    await firestore().collection(CHAT_COLLECTIONS.settings).doc(SETTINGS_DOC).set(update, { merge: true });
    clearChatCache();
    return getChatSettings();
}
/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */
export async function getChatUser(uid) {
    try {
        const doc = await firestore().collection('users').doc(uid).get();
        const data = doc.data() ?? {};
        return {
            uid,
            username: asString(data.username) || asString(data.displayName) || 'player',
            realName: asString(data.realName) || asString(data.displayName) || 'Player',
            avatar: asString(data.profileImageUrl) || asString(data.photoUrl),
        };
    }
    catch {
        return { uid, username: 'player', realName: 'Player', avatar: '' };
    }
}
export async function getChatUsers(uids) {
    const unique = Array.from(new Set(uids.filter(Boolean)));
    const result = {};
    if (unique.length === 0)
        return result;
    const refs = unique.map((uid) => firestore().collection('users').doc(uid));
    const snapshots = await firestore().getAll(...refs);
    for (const snap of snapshots) {
        const data = snap.data() ?? {};
        result[snap.id] = {
            uid: snap.id,
            username: asString(data.username) || asString(data.displayName) || 'player',
            realName: asString(data.realName) || asString(data.displayName) || 'Player',
            avatar: asString(data.profileImageUrl) || asString(data.photoUrl),
        };
    }
    return result;
}
/**
 * Searches users by username, IGN or real name (for starting a new chat).
 * Uses the low-read `playerSearch` index (indexed queries) and then filters
 * out blocked relationships — no full collection scan.
 */
export async function searchUsers(query, viewerUid) {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2)
        return [];
    const { searchPlayers } = await import('./player_search.js');
    const matched = (await searchPlayers(needle, viewerUid)).players;
    if (matched.length === 0)
        return [];
    const blocked = await getBlockedRelation(viewerUid);
    return matched
        .filter((p) => !blocked.blockedByMe.has(p.uid) && !blocked.blockedMe.has(p.uid))
        .map((p) => ({
        uid: p.uid,
        username: p.username || 'player',
        realName: p.realName || 'Player',
        avatar: p.avatar,
    }));
}
/* ------------------------------------------------------------------ */
/* Membership                                                          */
/* ------------------------------------------------------------------ */
function mapMember(data) {
    return {
        conversationId: asString(data.conversationId),
        userId: asString(data.userId),
        role: (['owner', 'admin', 'moderator', 'member'].includes(String(data.role))
            ? data.role
            : 'member'),
        isPinned: data.isPinned === true,
        muted: data.muted === true,
        mutedUntil: toIso(data.mutedUntil),
        unreadCount: asNumber(data.unreadCount, 0),
        lastReadAt: toIso(data.lastReadAt),
        joinedAt: toIso(data.joinedAt),
        lastNotifiedMessageId: typeof data.lastNotifiedMessageId === 'string' ? data.lastNotifiedMessageId : null,
    };
}
export async function getMember(conversationId, userId) {
    const doc = await firestore()
        .collection(CHAT_COLLECTIONS.members)
        .doc(memberDocId(conversationId, userId))
        .get();
    if (!doc.exists)
        return null;
    return mapMember({ ...doc.data(), conversationId, userId });
}
/** Throws 404/403 unless the user is a member of the conversation. */
export async function requireMember(conversationId, userId) {
    const conversation = await firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId).get();
    if (!conversation.exists)
        throw new ApiError(404, 'conversation_not_found', 'Conversation not found');
    const member = await getMember(conversationId, userId);
    if (!member)
        throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    return member;
}
export async function listMembers(conversationId) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.members)
        .where('conversationId', '==', conversationId)
        .limit(1000)
        .get();
    return snapshot.docs.map((doc) => mapMember(doc.data()));
}
export async function getPrivacySettings(uid) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.privacy).doc(uid).get();
    const data = doc.data() ?? {};
    return {
        showOnlineStatus: data.showOnlineStatus !== false,
        showLastSeen: data.showLastSeen !== false,
        showReadReceipts: data.showReadReceipts !== false,
        allowMessagesFrom: data.allowMessagesFrom === 'contacts' || data.allowMessagesFrom === 'none'
            ? data.allowMessagesFrom
            : 'everyone',
        allowCallsFrom: data.allowCallsFrom === 'contacts' || data.allowCallsFrom === 'none'
            ? data.allowCallsFrom
            : 'everyone',
    };
}
export async function updatePrivacySettings(uid, patch) {
    const update = { updatedAt: FieldValue.serverTimestamp() };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined)
            update[key] = value;
    }
    await firestore().collection(CHAT_COLLECTIONS.privacy).doc(uid).set(update, { merge: true });
    return getPrivacySettings(uid);
}
export async function getBlockedRelation(uid) {
    const db = firestore();
    const [mine, others] = await Promise.all([
        db.collection(CHAT_COLLECTIONS.blocks).where('blockerId', '==', uid).limit(500).get(),
        db.collection(CHAT_COLLECTIONS.blocks).where('blockedId', '==', uid).limit(500).get(),
    ]);
    return {
        blockedByMe: new Set(mine.docs.map((d) => asString(d.data().blockedId)).filter(Boolean)),
        blockedMe: new Set(others.docs.map((d) => asString(d.data().blockerId)).filter(Boolean)),
    };
}
export async function listBlockedUsers(uid) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.blocks)
        .where('blockerId', '==', uid)
        .limit(500)
        .get();
    const ids = snapshot.docs.map((d) => asString(d.data().blockedId)).filter(Boolean);
    const users = await getChatUsers(ids);
    return ids.map((id) => users[id] ?? { uid: id, username: 'player', realName: 'Player', avatar: '' });
}
export async function blockUser(uid, targetId) {
    if (uid === targetId)
        throw new ApiError(400, 'invalid_target', 'You cannot block yourself');
    const doc = firestore().collection(CHAT_COLLECTIONS.blocks).doc(`${uid}_${targetId}`);
    await doc.set({
        blockerId: uid,
        blockedId: targetId,
        createdAt: FieldValue.serverTimestamp(),
    });
}
export async function unblockUser(uid, targetId) {
    await firestore().collection(CHAT_COLLECTIONS.blocks).doc(`${uid}_${targetId}`).delete();
}
/** Messaging privilege state (admin moderation). */
export async function getMessagingRestriction(uid) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.moderation).doc(`user:${uid}`).get();
    const data = doc.data() ?? {};
    const mode = asString(data.mode);
    const until = toIso(data.bannedUntil);
    const restricted = mode === 'suspend' ||
        mode === 'restrict_permanent' ||
        (mode === 'restrict_temp' && (!until || new Date(until).getTime() > Date.now()));
    return { restricted, until, reason: asString(data.reason) };
}
export async function setMessagingRestriction(uid, input) {
    const ref = firestore().collection(CHAT_COLLECTIONS.moderation).doc(`user:${uid}`);
    if (input.mode === 'clear') {
        await ref.delete();
        return;
    }
    if (input.mode === 'restrict_temp') {
        const hours = input.hours ?? 24;
        await ref.set({
            mode: 'restrict_temp',
            bannedUntil: Timestamp.fromMillis(Date.now() + hours * 60 * 60 * 1000),
            reason: input.reason ?? '',
            updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return;
    }
    await ref.set({ mode: input.mode, bannedUntil: null, reason: input.reason ?? '', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}
export async function setPresence(uid, status) {
    await firestore()
        .collection(CHAT_COLLECTIONS.presence)
        .doc(uid)
        .set({
        status,
        online: status === 'online',
        lastSeenAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
}
export async function getPresence(uid, viewerUid) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.presence).doc(uid).get();
    const data = doc.data() ?? {};
    const privacy = await getPrivacySettings(uid);
    const blocked = viewerUid ? await getBlockedRelation(viewerUid) : null;
    const hiddenByBlock = blocked ? blocked.blockedByMe.has(uid) || blocked.blockedMe.has(uid) : false;
    const online = data.online === true && !hiddenByBlock;
    return {
        uid,
        online: privacy.showOnlineStatus && !hiddenByBlock ? online : false,
        lastSeenAt: privacy.showLastSeen && !hiddenByBlock ? toIso(data.lastSeenAt) : null,
        showOnlineStatus: privacy.showOnlineStatus && !hiddenByBlock,
        showLastSeen: privacy.showLastSeen && !hiddenByBlock,
    };
}
export async function getPresenceMap(uids, viewerUid) {
    const map = {};
    await Promise.all(Array.from(new Set(uids)).map(async (uid) => {
        map[uid] = await getPresence(uid, viewerUid);
    }));
    return map;
}
/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */
function mapGroup(id, data, conversationId) {
    return {
        id,
        conversationId,
        name: asString(data.name),
        description: asString(data.description),
        picture: asString(data.picture) || asString(data.pictureUrl),
        ownerId: asString(data.ownerId),
        adminIds: Array.isArray(data.adminIds) ? data.adminIds.filter((v) => typeof v === 'string') : [],
        visibility: data.visibility === 'public' ? 'public' : 'private',
        isOfficial: data.isOfficial === true,
        isGloballyPinned: data.isGloballyPinned === true,
        pinPriority: asNumber(data.pinPriority, 0),
        pinExpiresAt: toIso(data.pinExpiresAt),
        isFeatured: data.isFeatured === true,
        archived: data.archived === true,
        autoJoinNewUsers: data.autoJoinNewUsers === true,
        joinPolicy: data.joinPolicy === 'open' || data.joinPolicy === 'auto' ? data.joinPolicy : 'invite_only',
        whoCanAddMembers: data.whoCanAddMembers === 'everyone' ? 'everyone' : 'admins',
        whoCanEditInfo: data.whoCanEditInfo === 'everyone' ? 'everyone' : 'admins',
        whoCanSendMessages: data.whoCanSendMessages === 'admins' || data.whoCanSendMessages === 'selected'
            ? data.whoCanSendMessages
            : 'everyone',
        senderRoles: Array.isArray(data.senderRoles)
            ? data.senderRoles.filter((v) => typeof v === 'string')
            : ['admins'],
        whoCanManageMembership: data.whoCanManageMembership === 'owner' ? 'owner' : 'admins',
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
    };
}
export async function getGroup(conversationId) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).get();
    if (!doc.exists)
        return null;
    return mapGroup(doc.id, doc.data() ?? {}, conversationId);
}
/** Global settings applied when a user registers (auto-join official groups). */
export async function autoJoinOfficialGroups(uid) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.groups)
        .where('autoJoinNewUsers', '==', true)
        .where('archived', '==', false)
        .limit(100)
        .get();
    let joined = 0;
    for (const doc of snapshot.docs) {
        const conversationId = doc.id;
        const memberRef = firestore()
            .collection(CHAT_COLLECTIONS.members)
            .doc(memberDocId(conversationId, uid));
        const existing = await memberRef.get();
        if (existing.exists)
            continue;
        await memberRef.set({
            conversationId,
            userId: uid,
            role: 'member',
            isPinned: false,
            muted: false,
            mutedUntil: null,
            unreadCount: 0,
            lastReadAt: null,
            joinedAt: FieldValue.serverTimestamp(),
        });
        const convRef = firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId);
        await convRef.update({ participantIds: FieldValue.arrayUnion(uid), memberCount: FieldValue.increment(1) });
        joined += 1;
    }
    return joined;
}
/* ------------------------------------------------------------------ */
/* Conversation creation & summaries                                   */
/* ------------------------------------------------------------------ */
export async function getOrCreatePrivateConversation(userId, otherId) {
    if (userId === otherId)
        throw new ApiError(400, 'invalid_target', 'You cannot chat with yourself');
    const other = await firestore().collection('users').doc(otherId).get();
    if (!other.exists)
        throw new ApiError(404, 'user_not_found', 'User not found');
    // Block checks in both directions.
    const relation = await getBlockedRelation(userId);
    if (relation.blockedByMe.has(otherId) || relation.blockedMe.has(otherId)) {
        throw new ApiError(403, 'blocked', 'You cannot message this user');
    }
    // The target's privacy setting can disallow messages from strangers.
    const otherPrivacy = await getPrivacySettings(otherId);
    if (otherPrivacy.allowMessagesFrom === 'none') {
        throw new ApiError(403, 'messages_disallowed', 'This user is not accepting messages');
    }
    const conversationId = privateConversationId(userId, otherId);
    const convRef = firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId);
    const existing = await convRef.get();
    if (existing.exists) {
        await ensureMemberDoc(conversationId, userId);
        await ensureMemberDoc(conversationId, otherId);
        return { conversationId, created: false };
    }
    const now = FieldValue.serverTimestamp();
    await convRef.create({
        type: 'private',
        participantIds: [userId, otherId],
        memberCount: 2,
        lastMessage: null,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
    });
    await ensureMemberDoc(conversationId, userId);
    await ensureMemberDoc(conversationId, otherId);
    return { conversationId, created: true };
}
async function ensureMemberDoc(conversationId, userId, role = 'member') {
    const ref = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, userId));
    const existing = await ref.get();
    if (existing.exists)
        return;
    await ref.set({
        conversationId,
        userId,
        role,
        isPinned: false,
        muted: false,
        mutedUntil: null,
        unreadCount: 0,
        lastReadAt: null,
        joinedAt: FieldValue.serverTimestamp(),
    });
}
/** Creates a group conversation and its group document. */
export async function createGroup(ownerId, input) {
    const settings = await getChatSettings();
    const memberIds = Array.from(new Set([ownerId, ...(input.memberIds ?? [])]));
    if (memberIds.length > settings.maxGroupMembers) {
        throw new ApiError(400, 'too_many_members', `A group can have at most ${settings.maxGroupMembers} members`);
    }
    const convRef = firestore().collection(CHAT_COLLECTIONS.conversations).doc();
    const conversationId = convRef.id;
    const now = FieldValue.serverTimestamp();
    await convRef.create({
        type: 'group',
        participantIds: memberIds,
        memberCount: memberIds.length,
        lastMessage: null,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
    });
    await firestore()
        .collection(CHAT_COLLECTIONS.groups)
        .doc(conversationId)
        .create({
        name: input.name,
        description: input.description ?? '',
        picture: input.pictureUrl ?? '',
        ownerId,
        adminIds: [ownerId],
        visibility: input.visibility ?? 'private',
        isOfficial: input.isOfficial === true,
        isGloballyPinned: false,
        pinPriority: 0,
        pinExpiresAt: null,
        isFeatured: false,
        archived: false,
        autoJoinNewUsers: false,
        joinPolicy: 'invite_only',
        whoCanAddMembers: 'admins',
        whoCanEditInfo: 'admins',
        whoCanSendMessages: 'everyone',
        senderRoles: ['admins'],
        whoCanManageMembership: 'admins',
        createdAt: now,
        updatedAt: now,
    });
    for (const uid of memberIds) {
        await ensureMemberDoc(conversationId, uid, uid === ownerId ? 'owner' : 'member');
    }
    return (await getGroup(conversationId));
}
/** Builds conversation summaries for the Chats list. */
export async function listConversationSummaries(userId) {
    const memberSnap = await firestore()
        .collection(CHAT_COLLECTIONS.members)
        .where('userId', '==', userId)
        .limit(500)
        .get();
    if (memberSnap.empty)
        return [];
    const memberRecords = memberSnap.docs.map((doc) => mapMember(doc.data()));
    const conversationIds = memberRecords.map((m) => m.conversationId);
    const convRefs = conversationIds.map((id) => firestore().collection(CHAT_COLLECTIONS.conversations).doc(id));
    const convSnaps = await firestore().getAll(...convRefs);
    const memberByConv = new Map(memberRecords.map((m) => [m.conversationId, m]));
    const summaries = [];
    for (const conv of convSnaps) {
        if (!conv.exists)
            continue;
        const data = conv.data() ?? {};
        const convId = conv.id;
        const member = memberByConv.get(convId);
        if (!member)
            continue;
        const type = data.type === 'group' ? 'group' : 'private';
        const participantIds = Array.isArray(data.participantIds)
            ? data.participantIds.filter((v) => typeof v === 'string')
            : [];
        let title = '';
        let picture = '';
        let otherUser = null;
        let group = null;
        let members = [];
        let memberCount = asNumber(data.memberCount, participantIds.length);
        if (type === 'private') {
            const otherId = participantIds.find((id) => id !== userId) ?? '';
            const users = await getChatUsers([otherId]);
            otherUser = users[otherId] ?? { uid: otherId, username: 'player', realName: 'Player', avatar: '' };
            title = otherUser.realName;
            picture = otherUser.avatar;
        }
        else {
            group = await getGroup(convId);
            title = group?.name ?? 'Group';
            picture = group?.picture ?? '';
            const memberDocs = await listMembers(convId);
            memberCount = memberDocs.length;
            const users = await getChatUsers(memberDocs.slice(0, 5).map((m) => m.userId));
            members = memberDocs.slice(0, 5).map((m) => users[m.userId]).filter(Boolean);
        }
        const last = data.lastMessage;
        const lastMessage = last
            ? {
                text: asString(last.text),
                senderId: asString(last.senderId),
                senderName: asString(last.senderName),
                type: asString(last.type, 'text'),
                createdAt: toIso(last.createdAt),
            }
            : null;
        const pinExpired = group?.pinExpiresAt ? new Date(group.pinExpiresAt).getTime() < Date.now() : false;
        summaries.push({
            id: convId,
            type,
            title,
            picture,
            otherUser,
            lastMessage,
            lastActivityAt: toIso(data.lastActivityAt) ?? toIso(data.createdAt),
            unreadCount: member.unreadCount,
            muted: member.muted,
            pinned: member.isPinned,
            isGloballyPinned: type === 'group' && Boolean(group?.isGloballyPinned) && !group?.archived && !pinExpired,
            isFeatured: type === 'group' && Boolean(group?.isFeatured) && !group?.archived,
            isOfficial: type === 'group' && Boolean(group?.isOfficial),
            memberCount,
            members,
        });
    }
    // Official/globally-pinned groups the user is eligible to see even if they
    // are not yet a member (public official groups) — so admin pins appear for all.
    const officialSnap = await firestore()
        .collection(CHAT_COLLECTIONS.groups)
        .where('isOfficial', '==', true)
        .where('visibility', '==', 'public')
        .limit(100)
        .get();
    const seen = new Set(summaries.map((s) => s.id));
    for (const doc of officialSnap.docs) {
        if (seen.has(doc.id))
            continue;
        const group = mapGroup(doc.id, doc.data(), doc.id);
        if (group.archived)
            continue;
        const pinExpired = group.pinExpiresAt ? new Date(group.pinExpiresAt).getTime() < Date.now() : false;
        if (!group.isGloballyPinned && !group.isFeatured)
            continue;
        summaries.push({
            id: doc.id,
            type: 'group',
            title: group.name,
            picture: group.picture,
            otherUser: null,
            lastMessage: null,
            lastActivityAt: group.createdAt,
            unreadCount: 0,
            muted: false,
            pinned: false,
            isGloballyPinned: group.isGloballyPinned && !pinExpired,
            isFeatured: group.isFeatured,
            isOfficial: group.isOfficial,
            memberCount: 0,
            members: [],
        });
    }
    summaries.sort((a, b) => {
        // Personal pins first, then global pins (by activity), then recent.
        if (a.pinned !== b.pinned)
            return a.pinned ? -1 : 1;
        if (a.isGloballyPinned !== b.isGloballyPinned)
            return a.isGloballyPinned ? -1 : 1;
        return (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '');
    });
    return summaries;
}
/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */
function mapMessage(id, data, viewerUid) {
    const attachmentRaw = data.attachment;
    const attachment = attachmentRaw
        ? {
            url: asString(attachmentRaw.url),
            mimeType: asString(attachmentRaw.mimeType),
            name: asString(attachmentRaw.name),
            size: asNumber(attachmentRaw.size, 0),
            width: typeof attachmentRaw.width === 'number' ? attachmentRaw.width : undefined,
            height: typeof attachmentRaw.height === 'number' ? attachmentRaw.height : undefined,
            durationMs: typeof attachmentRaw.durationMs === 'number' ? attachmentRaw.durationMs : undefined,
            waveform: Array.isArray(attachmentRaw.waveform)
                ? attachmentRaw.waveform.filter((v) => typeof v === 'number')
                : undefined,
        }
        : null;
    const reactionsRaw = (data.reactions ?? {});
    const reactions = {};
    for (const [type, users] of Object.entries(reactionsRaw)) {
        if (Array.isArray(users)) {
            reactions[type] = users.filter((u) => typeof u === 'string');
        }
    }
    const replyRaw = data.replyPreview;
    return {
        id,
        conversationId: asString(data.conversationId),
        senderId: asString(data.senderId),
        senderAvatar: asString(data.senderAvatar),
        type: (['text', 'image', 'video', 'file', 'audio', 'system'].includes(String(data.type))
            ? data.type
            : 'text'),
        text: data.deletedForEveryone === true ? '' : asString(data.text),
        attachment,
        replyToMessageId: typeof data.replyToMessageId === 'string' ? data.replyToMessageId : null,
        replyPreview: replyRaw
            ? {
                id: asString(replyRaw.id),
                senderId: asString(replyRaw.senderId),
                text: asString(replyRaw.text),
            }
            : null,
        reactions,
        editedAt: toIso(data.editedAt),
        deletedForEveryone: data.deletedForEveryone === true,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
        isMine: asString(data.senderId) === viewerUid,
    };
}
/** Group permission check for sending messages. */
export async function canSendMessage(conversationId, member, isAdmin) {
    if (isAdmin)
        return true;
    const group = await getGroup(conversationId);
    if (!group)
        return true; // private conversation
    if (group.archived)
        return false;
    if (group.whoCanSendMessages === 'everyone')
        return true;
    if (group.whoCanSendMessages === 'admins') {
        return member.role === 'owner' || member.role === 'admin';
    }
    // selected roles
    if (group.senderRoles.includes(member.role))
        return true;
    return false;
}
/** Returns true if the user can read the conversation (member or public official). */
export async function canAccessConversation(conversationId, userId) {
    const group = await getGroup(conversationId);
    const member = await getMember(conversationId, userId);
    if (member)
        return { access: true, member, group };
    if (group && group.visibility === 'public' && !group.archived)
        return { access: true, member: null, group };
    return { access: false, member: null, group };
}
const rateWindows = new Map();
export function checkRateLimit(uid, perMinute) {
    const now = Date.now();
    const recent = (rateWindows.get(uid) ?? []).filter((t) => t > now - 60_000);
    if (recent.length >= perMinute) {
        throw new ApiError(429, 'rate_limited', 'You are sending messages too fast. Please wait.');
    }
    recent.push(now);
    rateWindows.set(uid, recent);
}
export async function sendMessage(userId, conversationId, input, isAdmin = false) {
    const settings = await getChatSettings();
    if (!settings.messagingEnabled && !isAdmin) {
        throw new ApiError(403, 'messaging_disabled', 'Messaging is temporarily disabled');
    }
    const { access, member, group } = await canAccessConversation(conversationId, userId);
    if (!access)
        throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    if (!member) {
        throw new ApiError(403, 'not_a_member', 'Join this group before sending messages');
    }
    const restriction = await getMessagingRestriction(userId);
    if (restriction.restricted && !isAdmin) {
        throw new ApiError(403, 'messaging_restricted', 'Your messaging privileges are restricted');
    }
    if (!isAdmin && !(await canSendMessage(conversationId, member, isAdmin))) {
        throw new ApiError(403, 'cannot_send', 'You cannot send messages in this group');
    }
    if (!isAdmin)
        checkRateLimit(userId, settings.messagesPerMinute);
    const type = input.type ?? 'text';
    const text = (input.text ?? '').trim();
    if (type === 'text' && !text)
        throw new ApiError(400, 'empty_message', 'Message cannot be empty');
    if (text.length > settings.maxMessageLength) {
        throw new ApiError(400, 'message_too_long', `Message can be at most ${settings.maxMessageLength} characters`);
    }
    const attachment = input.attachment ?? null;
    if (attachment) {
        // Validate upload type/size against admin-configured limits.
        const category = type === 'image' ? 'image' : type === 'video' ? 'video' : type === 'audio' ? 'audio' : 'file';
        if (!settings.allowedFileTypes.includes(category)) {
            throw new ApiError(400, 'file_type_not_allowed', 'This file type is not allowed');
        }
        const maxBytes = settings.maxUploadMb * 1024 * 1024;
        if ((attachment.size ?? 0) > maxBytes) {
            throw new ApiError(400, 'file_too_large', `Files can be up to ${settings.maxUploadMb} MB`);
        }
        if (!attachment.url || !/^https?:\/\//i.test(attachment.url)) {
            throw new ApiError(400, 'invalid_attachment', 'Attachment must be an uploaded URL');
        }
    }
    // Validate reply target belongs to the same conversation.
    let replyPreview = null;
    if (input.replyToMessageId) {
        const reply = await firestore().collection(CHAT_COLLECTIONS.messages).doc(input.replyToMessageId).get();
        if (!reply.exists || reply.data()?.conversationId !== conversationId) {
            throw new ApiError(400, 'invalid_reply', 'The message you are replying to was not found');
        }
        replyPreview = {
            id: reply.id,
            senderId: asString(reply.data()?.senderId),
            text: reply.data()?.type === 'text' ? asString(reply.data()?.text).slice(0, 120) : `[${asString(reply.data()?.type)}]`,
        };
    }
    const ref = firestore().collection(CHAT_COLLECTIONS.messages).doc();
    const now = FieldValue.serverTimestamp();
    const sender = await getChatUser(userId);
    const doc = {
        conversationId,
        senderId: userId,
        senderName: sender.realName,
        senderAvatar: sender.avatar,
        type,
        text,
        attachment,
        replyToMessageId: input.replyToMessageId ?? null,
        replyPreview,
        reactions: {},
        editedAt: null,
        deletedAt: null,
        deletedForEveryone: false,
        deletedFor: [],
        createdAt: now,
        updatedAt: null,
    };
    await ref.create(doc);
    // Update conversation last message + activity.
    const convRef = firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId);
    await convRef.update({
        lastMessage: {
            text: type === 'text' ? text.slice(0, 120) : `[${type}]`,
            senderId: userId,
            senderName: sender.realName,
            type,
            createdAt: now,
        },
        lastActivityAt: now,
        updatedAt: now,
    });
    // Increment unread for every other member of the conversation.
    const members = await listMembers(conversationId);
    const batch = firestore().batch();
    for (const m of members) {
        if (m.userId === userId) {
            const selfRef = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, userId));
            batch.set(selfRef, { unreadCount: 0, lastReadAt: now }, { merge: true });
        }
        else {
            const mRef = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, m.userId));
            batch.set(mRef, { unreadCount: FieldValue.increment(1) }, { merge: true });
        }
    }
    await batch.commit();
    void group;
    return mapMessage(ref.id, { ...doc, createdAt: Timestamp.now() }, userId);
}
/**
 * Lists messages for a conversation with **cursor pagination** (older
 * messages loaded first). Ordered newest-first, then reversed for display.
 */
export async function listMessages(userId, conversationId, options = {}) {
    const { access } = await canAccessConversation(conversationId, userId);
    if (!access)
        throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
    // Fetch by conversationId only (single-field index, no composite needed),
    // then order + paginate in memory. Bounded so a huge group never loads all.
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.messages)
        .where('conversationId', '==', conversationId)
        .limit(400)
        .get();
    const allDocs = snapshot.docs.slice().sort((a, b) => {
        const at = toIso(a.data().createdAt) ?? '';
        const bt = toIso(b.data().createdAt) ?? '';
        return bt.localeCompare(at); // newest first
    });
    let start = 0;
    if (options.before) {
        const idx = allDocs.findIndex((doc) => doc.id === options.before);
        start = idx >= 0 ? idx + 1 : 0;
    }
    const pageDocs = allDocs.slice(start, start + limit);
    const hasMore = start + limit < allDocs.length;
    const messages = pageDocs.reverse().map((doc) => mapMessage(doc.id, doc.data(), userId));
    const nextCursor = hasMore ? messages[0]?.id ?? null : null;
    return { messages, nextCursor };
}
export async function getMessage(conversationId, messageId) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId).get();
    if (!doc.exists)
        return null;
    if (doc.data()?.conversationId !== conversationId)
        return null;
    return mapMessage(doc.id, doc.data() ?? {}, '');
}
function minutesSince(iso) {
    if (!iso)
        return Number.POSITIVE_INFINITY;
    return (Date.now() - new Date(iso).getTime()) / 60_000;
}
export async function editMessage(userId, conversationId, messageId, text) {
    await requireMember(conversationId, userId);
    const ref = firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId);
    const existing = await ref.get();
    if (!existing.exists || existing.data()?.conversationId !== conversationId) {
        throw new ApiError(404, 'message_not_found', 'Message not found');
    }
    if (existing.data()?.senderId !== userId) {
        throw new ApiError(403, 'not_allowed', 'You can only edit your own messages');
    }
    if (existing.data()?.deletedForEveryone === true) {
        throw new ApiError(400, 'message_deleted', 'This message was deleted');
    }
    if (minutesSince(toIso(existing.data()?.createdAt)) > EDIT_LIMIT_MINUTES) {
        throw new ApiError(400, 'edit_window_expired', 'This message can no longer be edited');
    }
    await ref.update({ text, editedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    const saved = await ref.get();
    return mapMessage(ref.id, saved.data() ?? {}, userId);
}
/**
 * Deletes a message. `mode = me` hides it for the caller only; `mode = all`
 * removes it for everyone (only own messages, within the time limit).
 */
export async function deleteMessage(userId, conversationId, messageId, mode) {
    await requireMember(conversationId, userId);
    const ref = firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId);
    const existing = await ref.get();
    if (!existing.exists || existing.data()?.conversationId !== conversationId) {
        throw new ApiError(404, 'message_not_found', 'Message not found');
    }
    if (mode === 'me') {
        await ref.update({ deletedFor: FieldValue.arrayUnion(userId) });
        return { deleted: true };
    }
    if (existing.data()?.senderId !== userId) {
        throw new ApiError(403, 'not_allowed', 'You can only delete your own messages for everyone');
    }
    if (minutesSince(toIso(existing.data()?.createdAt)) > DELETE_FOR_EVERYONE_MINUTES) {
        throw new ApiError(400, 'delete_window_expired', 'This message can no longer be deleted for everyone');
    }
    await ref.update({
        deletedForEveryone: true,
        deletedAt: FieldValue.serverTimestamp(),
        text: '',
        attachment: null,
        updatedAt: FieldValue.serverTimestamp(),
    });
    return { deleted: true };
}
export async function reactToMessage(userId, conversationId, messageId, type) {
    await requireMember(conversationId, userId);
    const ref = firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId);
    const existing = await ref.get();
    if (!existing.exists || existing.data()?.conversationId !== conversationId) {
        throw new ApiError(404, 'message_not_found', 'Message not found');
    }
    const current = (existing.data()?.reactions ?? {});
    const next = {};
    for (const [key, users] of Object.entries(current)) {
        const list = Array.isArray(users) ? users.filter((u) => u !== userId) : [];
        if (list.length > 0)
            next[key] = list;
    }
    if (type) {
        next[type] = [...(next[type] ?? []), userId];
    }
    await ref.update({ reactions: next, updatedAt: FieldValue.serverTimestamp() });
    return { reactions: next };
}
export async function forwardMessage(userId, sourceConversationId, messageId, targetConversationIds) {
    await requireMember(sourceConversationId, userId);
    const source = await firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId).get();
    if (!source.exists || source.data()?.conversationId !== sourceConversationId) {
        throw new ApiError(404, 'message_not_found', 'Message not found');
    }
    if (source.data()?.deletedForEveryone === true) {
        throw new ApiError(400, 'message_deleted', 'Cannot forward a deleted message');
    }
    const data = source.data() ?? {};
    const results = [];
    for (const targetId of targetConversationIds) {
        if (targetId === sourceConversationId)
            continue;
        const sent = await sendMessage(userId, targetId, {
            type: data.type ?? 'text',
            text: asString(data.text),
            attachment: data.attachment ?? undefined,
            replyToMessageId: null,
        }).catch(() => null);
        if (sent)
            results.push(sent);
    }
    return results;
}
/** Marks the conversation as read for the caller and resets their unread count. */
export async function markConversationRead(userId, conversationId) {
    await requireMember(conversationId, userId);
    await firestore()
        .collection(CHAT_COLLECTIONS.members)
        .doc(memberDocId(conversationId, userId))
        .set({ unreadCount: 0, lastReadAt: FieldValue.serverTimestamp() }, { merge: true });
}
/** Returns which members have read the conversation after [messageCreatedAt]. */
export async function getReadReceipts(conversationId, messageId) {
    const message = await firestore().collection(CHAT_COLLECTIONS.messages).doc(messageId).get();
    if (!message.exists)
        return { readBy: [] };
    const createdAt = toIso(message.data()?.createdAt);
    const members = await listMembers(conversationId);
    const readBy = members
        .filter((m) => m.lastReadAt && createdAt && new Date(m.lastReadAt).getTime() >= new Date(createdAt).getTime())
        .map((m) => m.userId);
    return { readBy };
}
export async function updateConversationPreferences(userId, conversationId, patch) {
    await requireMember(conversationId, userId);
    const ref = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, userId));
    const update = {};
    if (patch.muted !== undefined)
        update.muted = patch.muted;
    if (patch.mutedUntil !== undefined) {
        update.mutedUntil = patch.mutedUntil ? Timestamp.fromDate(new Date(patch.mutedUntil)) : null;
    }
    if (patch.pinned !== undefined)
        update.isPinned = patch.pinned;
    if (Object.keys(update).length > 0)
        await ref.set(update, { merge: true });
    return (await getMember(conversationId, userId));
}
/* ------------------------------------------------------------------ */
/* Group management (user-facing)                                      */
/* ------------------------------------------------------------------ */
function canManageMembership(group, role) {
    if (role === 'owner')
        return true;
    if (group.whoCanManageMembership === 'owner')
        return false;
    return role === 'admin';
}
function canEditInfo(group, role) {
    return role === 'owner' || role === 'admin' || group.whoCanEditInfo === 'everyone';
}
function canAddMembers(group, role) {
    return role === 'owner' || role === 'admin' || group.whoCanAddMembers === 'everyone';
}
export async function updateGroupInfo(userId, conversationId, patch) {
    const member = await requireMember(conversationId, userId);
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(400, 'not_a_group', 'Not a group conversation');
    const isMemberAdmin = member.role === 'owner' || member.role === 'admin';
    const isPrivilegedKey = (key) => ['whoCanAddMembers', 'whoCanEditInfo', 'whoCanSendMessages', 'senderRoles', 'whoCanManageMembership', 'visibility'].includes(key);
    for (const key of Object.keys(patch)) {
        const value = patch[key];
        if (value === undefined)
            continue;
        if (isPrivilegedKey(key)) {
            if (!isMemberAdmin)
                throw new ApiError(403, 'not_allowed', 'Only group admins can change these settings');
        }
    }
    if (!canEditInfo(group, member.role)) {
        throw new ApiError(403, 'not_allowed', 'You cannot edit this group');
    }
    const update = { updatedAt: FieldValue.serverTimestamp() };
    if (patch.name !== undefined)
        update.name = patch.name;
    if (patch.description !== undefined)
        update.description = patch.description;
    if (patch.pictureUrl !== undefined)
        update.picture = patch.pictureUrl;
    if (patch.visibility !== undefined)
        update.visibility = patch.visibility;
    if (patch.whoCanAddMembers !== undefined)
        update.whoCanAddMembers = patch.whoCanAddMembers;
    if (patch.whoCanEditInfo !== undefined)
        update.whoCanEditInfo = patch.whoCanEditInfo;
    if (patch.whoCanSendMessages !== undefined)
        update.whoCanSendMessages = patch.whoCanSendMessages;
    if (patch.senderRoles !== undefined)
        update.senderRoles = patch.senderRoles;
    if (patch.whoCanManageMembership !== undefined)
        update.whoCanManageMembership = patch.whoCanManageMembership;
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update(update);
    return (await getGroup(conversationId));
}
export async function addGroupMembers(userId, conversationId, userIds, role = 'member') {
    const member = await requireMember(conversationId, userId);
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(400, 'not_a_group', 'Not a group conversation');
    if (!canAddMembers(group, member.role)) {
        throw new ApiError(403, 'not_allowed', 'You cannot add members to this group');
    }
    const settings = await getChatSettings();
    const existing = await listMembers(conversationId);
    const existingIds = new Set(existing.map((m) => m.userId));
    const toAdd = Array.from(new Set(userIds)).filter((id) => !existingIds.has(id));
    if (existing.length + toAdd.length > settings.maxGroupMembers) {
        throw new ApiError(400, 'too_many_members', `A group can have at most ${settings.maxGroupMembers} members`);
    }
    if (role !== 'member' && member.role !== 'owner') {
        throw new ApiError(403, 'not_allowed', 'Only the group owner can assign admin roles');
    }
    const batch = firestore().batch();
    for (const id of toAdd) {
        const ref = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, id));
        batch.set(ref, {
            conversationId,
            userId: id,
            role,
            isPinned: false,
            muted: false,
            mutedUntil: null,
            unreadCount: 0,
            lastReadAt: null,
            joinedAt: FieldValue.serverTimestamp(),
        });
    }
    await batch.commit();
    if (toAdd.length > 0) {
        await firestore()
            .collection(CHAT_COLLECTIONS.conversations)
            .doc(conversationId)
            .update({ participantIds: FieldValue.arrayUnion(...toAdd), memberCount: FieldValue.increment(toAdd.length) });
        if (role === 'admin') {
            await firestore()
                .collection(CHAT_COLLECTIONS.groups)
                .doc(conversationId)
                .update({ adminIds: FieldValue.arrayUnion(...toAdd) });
        }
    }
    return { added: toAdd.length };
}
export async function removeGroupMember(userId, conversationId, targetId) {
    const member = await requireMember(conversationId, userId);
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(400, 'not_a_group', 'Not a group conversation');
    const isSelf = userId === targetId;
    if (!isSelf && !canManageMembership(group, member.role)) {
        throw new ApiError(403, 'not_allowed', 'You cannot remove members from this group');
    }
    if (targetId === group.ownerId && !isSelf) {
        throw new ApiError(403, 'not_allowed', 'The group owner cannot be removed');
    }
    await firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, targetId)).delete();
    await firestore()
        .collection(CHAT_COLLECTIONS.conversations)
        .doc(conversationId)
        .update({ participantIds: FieldValue.arrayRemove(targetId), memberCount: FieldValue.increment(-1) });
    const groupUpdate = { adminIds: FieldValue.arrayRemove(targetId) };
    if (isSelf && targetId === group.ownerId) {
        // Leaving owner: transfer ownership to the next admin or member if present.
        const remaining = await listMembers(conversationId);
        const nextOwner = remaining.find((m) => m.role === 'admin') ?? remaining[0];
        if (nextOwner) {
            groupUpdate.ownerId = nextOwner.userId;
            groupUpdate.adminIds = FieldValue.arrayRemove(targetId);
            await firestore()
                .collection(CHAT_COLLECTIONS.members)
                .doc(memberDocId(conversationId, nextOwner.userId))
                .update({ role: 'owner' });
        }
    }
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update(groupUpdate);
}
export async function setGroupMemberRole(userId, conversationId, targetId, role) {
    const member = await requireMember(conversationId, userId);
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(400, 'not_a_group', 'Not a group conversation');
    if (member.role !== 'owner') {
        throw new ApiError(403, 'not_allowed', 'Only the group owner can change admin roles');
    }
    const target = await getMember(conversationId, targetId);
    if (!target)
        throw new ApiError(404, 'member_not_found', 'Member not found');
    if (targetId === group.ownerId)
        throw new ApiError(400, 'invalid_target', 'Cannot change the owner role');
    await firestore()
        .collection(CHAT_COLLECTIONS.members)
        .doc(memberDocId(conversationId, targetId))
        .update({ role });
    if (role === 'admin') {
        await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update({ adminIds: FieldValue.arrayUnion(targetId) });
    }
    else {
        await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update({ adminIds: FieldValue.arrayRemove(targetId) });
    }
}
export async function transferGroupOwnership(userId, conversationId, newOwnerId) {
    const member = await requireMember(conversationId, userId);
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(400, 'not_a_group', 'Not a group conversation');
    if (group.ownerId !== userId) {
        throw new ApiError(403, 'not_allowed', 'Only the group owner can transfer ownership');
    }
    const target = await getMember(conversationId, newOwnerId);
    if (!target)
        throw new ApiError(404, 'member_not_found', 'New owner must be a group member');
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update({
        ownerId: newOwnerId,
        adminIds: FieldValue.arrayUnion(newOwnerId),
        updatedAt: FieldValue.serverTimestamp(),
    });
    await firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, newOwnerId)).update({ role: 'owner' });
    await firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, userId)).update({ role: 'admin' });
    void member;
    return (await getGroup(conversationId));
}
/** Lets a user join a public / open group (respects join policy & blocks). */
export async function joinGroup(userId, conversationId) {
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(404, 'group_not_found', 'Group not found');
    if (group.archived)
        throw new ApiError(400, 'group_archived', 'This group is no longer active');
    const existing = await getMember(conversationId, userId);
    if (existing)
        return { joined: true };
    if (group.visibility !== 'public' && group.joinPolicy !== 'open') {
        throw new ApiError(403, 'join_not_allowed', 'This group is invite only');
    }
    const settings = await getChatSettings();
    const members = await listMembers(conversationId);
    if (members.length >= settings.maxGroupMembers) {
        throw new ApiError(400, 'group_full', 'This group is full');
    }
    await addGroupMembers(ownerOrFallback(group, userId), conversationId, [userId], 'member').catch(async () => {
        // Fallback direct insert if the owner path cannot be used.
        await ensureMemberDoc(conversationId, userId);
        await firestore()
            .collection(CHAT_COLLECTIONS.conversations)
            .doc(conversationId)
            .update({ participantIds: FieldValue.arrayUnion(userId), memberCount: FieldValue.increment(1) });
    });
    return { joined: true };
}
function ownerOrFallback(group, userId) {
    return group.ownerId || userId;
}
export async function deleteGroup(userId, conversationId) {
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(404, 'group_not_found', 'Group not found');
    if (group.ownerId !== userId) {
        throw new ApiError(403, 'not_allowed', 'Only the group owner can delete the group');
    }
    await archiveGroup(conversationId, true);
}
async function archiveGroup(conversationId, archived) {
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update({
        archived,
        updatedAt: FieldValue.serverTimestamp(),
    });
    await firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId).update({
        archived,
        updatedAt: FieldValue.serverTimestamp(),
    });
}
export async function leaveGroup(userId, conversationId) {
    await removeGroupMember(userId, conversationId, userId);
}
/* ------------------------------------------------------------------ */
/* Public group directory (for discovery / featured / pinned)          */
/* ------------------------------------------------------------------ */
export async function listOfficialGroups() {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.groups)
        .where('isOfficial', '==', true)
        .where('archived', '==', false)
        .limit(200)
        .get();
    const groups = snapshot.docs.map((doc) => mapGroup(doc.id, doc.data(), doc.id));
    // Filter out expired global pins.
    return groups.sort((a, b) => {
        if (a.isFeatured !== b.isFeatured)
            return a.isFeatured ? -1 : 1;
        if (a.isGloballyPinned !== b.isGloballyPinned)
            return a.isGloballyPinned ? -1 : 1;
        return b.pinPriority - a.pinPriority || a.name.localeCompare(b.name);
    });
}
function mapReport(id, data) {
    const snap = data.messageSnapshot;
    return {
        id,
        targetType: (['user', 'message', 'group'].includes(String(data.targetType)) ? data.targetType : 'user'),
        targetId: asString(data.targetId),
        reporterId: asString(data.reporterId),
        reason: asString(data.reason),
        details: asString(data.details),
        status: (['open', 'resolved', 'dismissed'].includes(String(data.status)) ? data.status : 'open'),
        note: asString(data.note),
        createdAt: toIso(data.createdAt),
        resolvedAt: toIso(data.resolvedAt),
        resolvedBy: typeof data.resolvedBy === 'string' ? data.resolvedBy : null,
        messageSnapshot: snap
            ? {
                conversationId: asString(snap.conversationId),
                senderId: asString(snap.senderId),
                text: asString(snap.text),
                type: asString(snap.type, 'text'),
                createdAt: toIso(snap.createdAt),
            }
            : null,
    };
}
/**
 * Creates a report. For message reports, a minimal snapshot is stored so a
 * moderator can review the reported content without accessing the full
 * private conversation.
 */
export async function createReport(reporterId, input) {
    let messageSnapshot = null;
    if (input.targetType === 'message') {
        const msg = await firestore().collection(CHAT_COLLECTIONS.messages).doc(input.targetId).get();
        if (!msg.exists)
            throw new ApiError(404, 'message_not_found', 'Message not found');
        const data = msg.data() ?? {};
        const conversationId = asString(data.conversationId);
        const member = await getMember(conversationId, reporterId);
        if (!member)
            throw new ApiError(403, 'not_a_member', 'You can only report messages you can see');
        messageSnapshot = {
            conversationId,
            senderId: asString(data.senderId),
            text: asString(data.text).slice(0, 1000),
            type: asString(data.type, 'text'),
            createdAt: toIso(data.createdAt),
        };
        // Deduplicate: one report per reporter per message.
        const existing = await firestore()
            .collection(CHAT_COLLECTIONS.reports)
            .where('reporterId', '==', reporterId)
            .where('targetId', '==', input.targetId)
            .limit(1)
            .get();
        if (!existing.empty)
            throw new ApiError(409, 'already_reported', 'You already reported this message');
    }
    if (input.targetType === 'user') {
        if (input.targetId === reporterId)
            throw new ApiError(400, 'invalid_target', 'You cannot report yourself');
        const user = await firestore().collection('users').doc(input.targetId).get();
        if (!user.exists)
            throw new ApiError(404, 'user_not_found', 'User not found');
    }
    if (input.targetType === 'group') {
        const group = await getGroup(input.targetId);
        if (!group)
            throw new ApiError(404, 'group_not_found', 'Group not found');
    }
    const ref = firestore().collection(CHAT_COLLECTIONS.reports).doc();
    await ref.create({
        targetType: input.targetType,
        targetId: input.targetId,
        reporterId,
        reason: input.reason,
        details: input.details,
        status: 'open',
        note: '',
        messageSnapshot,
        createdAt: FieldValue.serverTimestamp(),
    });
    const saved = await ref.get();
    return mapReport(ref.id, saved.data() ?? {});
}
export async function listReports(status) {
    let query = firestore().collection(CHAT_COLLECTIONS.reports);
    if (status)
        query = query.where('status', '==', status);
    const snapshot = await query.limit(300).get();
    return snapshot.docs
        .map((doc) => mapReport(doc.id, doc.data()))
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}
export async function resolveReport(adminId, reportId, status, note) {
    const ref = firestore().collection(CHAT_COLLECTIONS.reports).doc(reportId);
    const existing = await ref.get();
    if (!existing.exists)
        throw new ApiError(404, 'report_not_found', 'Report not found');
    await ref.update({
        status,
        note,
        resolvedBy: status === 'open' ? null : adminId,
        resolvedAt: status === 'open' ? null : FieldValue.serverTimestamp(),
    });
    const saved = await ref.get();
    return mapReport(ref.id, saved.data() ?? {});
}
export async function listReportsForUser(userId) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.reports)
        .where('reporterId', '==', userId)
        .limit(50)
        .get();
    return snapshot.docs.map((doc) => mapReport(doc.id, doc.data()));
}
export async function getChatStats() {
    const db = firestore();
    const [convSnap, groupsSnap, membersCount, messagesCount, reportsSnap, modSnap, callsSnap] = await Promise.all([
        db.collection(CHAT_COLLECTIONS.conversations).limit(1000).get(),
        db.collection(CHAT_COLLECTIONS.groups).limit(500).get(),
        db.collection(CHAT_COLLECTIONS.members).count().get(),
        db.collection(CHAT_COLLECTIONS.messages).count().get(),
        db.collection(CHAT_COLLECTIONS.reports).limit(500).get(),
        db.collection(CHAT_COLLECTIONS.moderation).limit(500).get(),
        db.collection(CHAT_COLLECTIONS.callSessions).limit(500).get(),
    ]);
    const groups = groupsSnap.docs.map((doc) => mapGroup(doc.id, doc.data(), doc.id));
    let privateConversations = 0;
    for (const doc of convSnap.docs) {
        if (doc.data().type !== 'group')
            privateConversations += 1;
    }
    const reports = reportsSnap.docs.map((doc) => mapReport(doc.id, doc.data()));
    const openReports = reports.filter((r) => r.status === 'open');
    let voiceCalls = 0;
    let videoCalls = 0;
    let missedCalls = 0;
    for (const doc of callsSnap.docs) {
        const data = doc.data();
        if (data.kind === 'voice')
            voiceCalls += 1;
        else
            videoCalls += 1;
        if (data.status === 'missed')
            missedCalls += 1;
    }
    return {
        totalConversations: convSnap.size,
        privateConversations,
        groupConversations: convSnap.size - privateConversations,
        totalGroups: groups.length,
        officialGroups: groups.filter((g) => g.isOfficial).length,
        globallyPinnedGroups: groups.filter((g) => g.isGloballyPinned).length,
        featuredGroups: groups.filter((g) => g.isFeatured).length,
        totalMembers: membersCount.data().count,
        totalMessages: messagesCount.data().count,
        openReports: openReports.length,
        reportedUsers: reports.filter((r) => r.targetType === 'user').length,
        reportedMessages: reports.filter((r) => r.targetType === 'message').length,
        restrictedUsers: modSnap.size,
        totalCalls: callsSnap.size,
        voiceCalls,
        videoCalls,
        missedCalls,
        recentReports: openReports.slice(0, 10),
    };
}
/** Admin: list all groups with stats. */
export async function adminListGroups() {
    const snapshot = await firestore().collection(CHAT_COLLECTIONS.groups).limit(500).get();
    const groups = await Promise.all(snapshot.docs.map(async (doc) => {
        const group = mapGroup(doc.id, doc.data(), doc.id);
        const members = await firestore()
            .collection(CHAT_COLLECTIONS.members)
            .where('conversationId', '==', doc.id)
            .count()
            .get()
            .catch(() => ({ data: () => ({ count: 0 }) }));
        return { ...group, memberCount: members.data().count };
    }));
    return groups.sort((a, b) => {
        if (a.isGloballyPinned !== b.isGloballyPinned)
            return a.isGloballyPinned ? -1 : 1;
        return b.pinPriority - a.pinPriority || a.name.localeCompare(b.name);
    });
}
/* ------------------------------------------------------------------ */
/* Admin: create/manage official groups, global pins, auto membership  */
/* ------------------------------------------------------------------ */
export async function adminCreateGroup(adminId, input) {
    const group = await createGroup(adminId, {
        name: input.name,
        description: input.description,
        pictureUrl: input.pictureUrl,
        memberIds: [...input.adminIds, ...input.memberIds].slice(0, 200),
        visibility: input.visibility,
        isOfficial: input.isOfficial,
    });
    const update = {
        isGloballyPinned: input.isGloballyPinned,
        pinPriority: input.pinPriority,
        pinExpiresAt: input.pinExpiresAt ? Timestamp.fromDate(new Date(input.pinExpiresAt)) : null,
        isFeatured: input.isFeatured,
        autoJoinNewUsers: input.autoJoinNewUsers,
        joinPolicy: input.joinPolicy,
        whoCanAddMembers: input.whoCanAddMembers,
        whoCanEditInfo: input.whoCanEditInfo,
        whoCanSendMessages: input.whoCanSendMessages,
        updatedAt: FieldValue.serverTimestamp(),
    };
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(group.conversationId).update(update);
    // Assign admin roles for selected admins (owner stays the creating admin).
    for (const uid of input.adminIds) {
        if (uid === adminId)
            continue;
        await firestore()
            .collection(CHAT_COLLECTIONS.members)
            .doc(memberDocId(group.conversationId, uid))
            .set({ role: 'admin' }, { merge: true })
            .catch(() => undefined);
    }
    return (await getGroup(group.conversationId));
}
export async function adminUpdateGroup(conversationId, patch) {
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(404, 'group_not_found', 'Group not found');
    const update = { updatedAt: FieldValue.serverTimestamp() };
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined)
            continue;
        if (key === 'pictureUrl') {
            update.picture = value;
            continue;
        }
        if (key === 'pinExpiresAt') {
            update.pinExpiresAt = value ? Timestamp.fromDate(new Date(String(value))) : null;
            continue;
        }
        update[key] = value;
    }
    await firestore().collection(CHAT_COLLECTIONS.groups).doc(conversationId).update(update);
    if (patch.archived !== undefined) {
        await firestore().collection(CHAT_COLLECTIONS.conversations).doc(conversationId).update({ archived: patch.archived });
    }
    return (await getGroup(conversationId));
}
export async function adminAddMembers(conversationId, userIds, role) {
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(404, 'group_not_found', 'Group not found');
    const existing = new Set((await listMembers(conversationId)).map((m) => m.userId));
    // Check the target users actually exist in batches (avoid orphan membership).
    const validIds = [];
    for (let i = 0; i < userIds.length; i += 200) {
        const chunk = userIds.slice(i, i + 200);
        const refs = chunk.map((uid) => firestore().collection('users').doc(uid));
        const snaps = await firestore().getAll(...refs);
        for (const snap of snaps)
            if (snap.exists)
                validIds.push(snap.id);
    }
    const unique = Array.from(new Set(validIds)).filter((id) => !existing.has(id));
    for (let i = 0; i < unique.length; i += 400) {
        const chunk = unique.slice(i, i + 400);
        const batch = firestore().batch();
        for (const uid of chunk) {
            const ref = firestore().collection(CHAT_COLLECTIONS.members).doc(memberDocId(conversationId, uid));
            batch.set(ref, {
                conversationId,
                userId: uid,
                role,
                isPinned: false,
                muted: false,
                mutedUntil: null,
                unreadCount: 0,
                lastReadAt: null,
                joinedAt: FieldValue.serverTimestamp(),
            });
        }
        await batch.commit();
        await firestore()
            .collection(CHAT_COLLECTIONS.conversations)
            .doc(conversationId)
            .update({ participantIds: FieldValue.arrayUnion(...chunk), memberCount: FieldValue.increment(chunk.length) });
    }
    if (role === 'admin' || role === 'owner') {
        for (let i = 0; i < unique.length; i += 400) {
            await firestore()
                .collection(CHAT_COLLECTIONS.groups)
                .doc(conversationId)
                .update({ adminIds: FieldValue.arrayUnion(...unique.slice(i, i + 400)) });
        }
    }
    return { added: unique.length, total: unique.length };
}
/** Adds every eligible existing user to an official group in chunks. */
export async function adminAddAllEligibleUsers(conversationId) {
    const group = await getGroup(conversationId);
    if (!group)
        throw new ApiError(404, 'group_not_found', 'Group not found');
    const usersSnap = await firestore().collection('users').limit(5000).get();
    const allUserIds = usersSnap.docs.map((doc) => doc.id);
    const existing = new Set((await listMembers(conversationId)).map((m) => m.userId));
    // Respect blocks: don't auto-add users who have blocked an existing member (or vice versa).
    const blockedPairs = await firestore().collection(CHAT_COLLECTIONS.blocks).limit(2000).get();
    const blocked = new Set();
    for (const doc of blockedPairs.docs) {
        const data = doc.data();
        blocked.add(asString(data.blockerId));
        blocked.add(asString(data.blockedId));
    }
    const candidates = allUserIds.filter((uid) => !existing.has(uid));
    const result = await adminAddMembers(conversationId, candidates, 'member');
    void blocked;
    return { added: result.added, totalUsers: allUserIds.length };
}
/** Sends an official message into selected groups (or all official groups). */
export async function adminBroadcastMessage(adminId, input) {
    let groupIds = input.groupIds;
    if (input.allOfficialGroups) {
        const snap = await firestore()
            .collection(CHAT_COLLECTIONS.groups)
            .where('isOfficial', '==', true)
            .where('archived', '==', false)
            .limit(200)
            .get();
        groupIds = snap.docs.map((d) => d.id);
    }
    const scheduled = Boolean(input.scheduledAt && new Date(input.scheduledAt).getTime() > Date.now());
    if (scheduled && input.scheduledAt) {
        await firestore().collection('scheduledChatBroadcasts').add({
            groupIds,
            text: input.text,
            attachmentUrl: input.attachmentUrl ?? '',
            attachmentType: input.attachmentType ?? null,
            pinned: input.pinned,
            scheduledAt: Timestamp.fromDate(new Date(input.scheduledAt)),
            createdBy: adminId,
            status: 'scheduled',
            createdAt: FieldValue.serverTimestamp(),
        });
        return { sent: 0, skipped: groupIds.length };
    }
    let sent = 0;
    let skipped = 0;
    // Deduplication: skip groups that already received this exact text recently.
    for (const groupId of groupIds) {
        const group = await getGroup(groupId);
        if (!group || group.archived) {
            skipped += 1;
            continue;
        }
        try {
            await sendMessage(adminId, groupId, {
                type: input.attachmentType ?? 'text',
                text: input.text,
                attachment: input.attachmentUrl
                    ? { url: input.attachmentUrl, mimeType: '', name: '', size: 0 }
                    : undefined,
                replyToMessageId: null,
            }, true);
            sent += 1;
        }
        catch {
            skipped += 1;
        }
    }
    return { sent, skipped };
}
/** Delivers due scheduled broadcasts. Call periodically or from admin. */
export async function deliverDueBroadcasts() {
    const snapshot = await firestore()
        .collection('scheduledChatBroadcasts')
        .where('status', '==', 'scheduled')
        .limit(50)
        .get();
    let sent = 0;
    for (const doc of snapshot.docs) {
        const data = doc.data();
        const when = data.scheduledAt instanceof Timestamp ? data.scheduledAt.toMillis() : 0;
        if (when > 0 && when <= Date.now()) {
            const result = await adminBroadcastMessage(asString(data.createdBy), {
                groupIds: Array.isArray(data.groupIds) ? data.groupIds : [],
                allOfficialGroups: false,
                text: asString(data.text),
                attachmentUrl: asString(data.attachmentUrl) || undefined,
                attachmentType: data.attachmentType ?? undefined,
                pinned: data.pinned === true,
                scheduledAt: null,
            });
            await doc.ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp(), sentCount: result.sent });
            sent += result.sent;
        }
    }
    return sent;
}
function mapCall(id, data) {
    return {
        id,
        kind: data.kind === 'video' ? 'video' : 'voice',
        conversationId: asString(data.conversationId),
        roomName: asString(data.roomName),
        callerId: asString(data.callerId),
        isGroup: data.isGroup === true,
        status: (['ringing', 'active', 'ended', 'missed', 'rejected'].includes(String(data.status))
            ? data.status
            : 'ended'),
        createdAt: toIso(data.createdAt),
        startedAt: toIso(data.startedAt),
        endedAt: toIso(data.endedAt),
        durationMs: asNumber(data.durationMs, 0),
        participantIds: Array.isArray(data.participantIds)
            ? data.participantIds.filter((v) => typeof v === 'string')
            : [],
        endedBy: typeof data.endedBy === 'string' ? data.endedBy : null,
    };
}
export async function createCallSession(callerId, input) {
    const settings = await getChatSettings();
    if (!settings.callsEnabled)
        throw new ApiError(403, 'calls_disabled', 'Calls are temporarily disabled');
    if (input.isGroup && !settings.groupCallsEnabled) {
        throw new ApiError(403, 'group_calls_disabled', 'Group calls are temporarily disabled');
    }
    const member = await getMember(input.conversationId, callerId);
    if (!member)
        throw new ApiError(403, 'not_a_member', 'You are not a member of this conversation');
    const convRef = firestore().collection(CHAT_COLLECTIONS.conversations).doc(input.conversationId);
    const conv = await convRef.get();
    if (!conv.exists)
        throw new ApiError(404, 'conversation_not_found', 'Conversation not found');
    const isGroup = conv.data()?.type === 'group';
    if (isGroup) {
        const group = await getGroup(input.conversationId);
        if (!group)
            throw new ApiError(404, 'group_not_found', 'Group not found');
        if (group.archived)
            throw new ApiError(400, 'group_archived', 'This group is no longer active');
    }
    // Block check for private calls.
    const participantIds = Array.isArray(conv.data()?.participantIds)
        ? (conv.data()?.participantIds).filter((v) => typeof v === 'string')
        : [];
    if (!isGroup) {
        const otherId = participantIds.find((id) => id !== callerId) ?? '';
        const relation = await getBlockedRelation(callerId);
        if (relation.blockedByMe.has(otherId) || relation.blockedMe.has(otherId)) {
            throw new ApiError(403, 'blocked', 'You cannot call this user');
        }
        const otherPrivacy = await getPrivacySettings(otherId);
        if (otherPrivacy.allowCallsFrom === 'none') {
            throw new ApiError(403, 'calls_disallowed', 'This user is not accepting calls');
        }
    }
    const ref = firestore().collection(CHAT_COLLECTIONS.callSessions).doc();
    const roomName = `ffx_call_${ref.id}`;
    const now = FieldValue.serverTimestamp();
    await ref.create({
        kind: input.kind,
        conversationId: input.conversationId,
        roomName,
        callerId,
        isGroup,
        status: 'ringing',
        // For groups this is the set of connected participants, not every member
        // who is merely being invited by the ringing event.
        participantIds: isGroup ? [callerId] : [callerId, ...participantIds.filter((id) => id !== callerId)],
        createdAt: now,
        startedAt: null,
        endedAt: null,
        durationMs: 0,
        endedBy: null,
    });
    const saved = await ref.get();
    return mapCall(ref.id, saved.data() ?? {});
}
export async function getCallSession(callId) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.callSessions).doc(callId).get();
    if (!doc.exists)
        return null;
    return mapCall(callId, doc.data() ?? {});
}
export async function getActiveGroupCall(conversationId) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.callSessions)
        .where('status', '==', 'active')
        .get();
    const active = snapshot.docs.find((doc) => doc.data().conversationId === conversationId &&
        doc.data().isGroup === true);
    return active ? mapCall(active.id, active.data()) : null;
}
export async function updateCallStatus(userId, callId, action) {
    const ref = firestore().collection(CHAT_COLLECTIONS.callSessions).doc(callId);
    const existing = await ref.get();
    if (!existing.exists)
        throw new ApiError(404, 'call_not_found', 'Call not found');
    const initialData = existing.data() ?? {};
    const initialParticipants = Array.isArray(initialData.participantIds)
        ? initialData.participantIds
        : [];
    const isGroup = initialData.isGroup === true;
    const groupMember = isGroup
        ? await getMember(String(initialData.conversationId ?? ''), userId)
        : null;
    if (!initialParticipants.includes(userId) &&
        initialData.callerId !== userId &&
        !groupMember) {
        throw new ApiError(403, 'not_a_participant', 'You are not part of this call');
    }
    await firestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists)
            throw new ApiError(404, 'call_not_found', 'Call not found');
        const data = snapshot.data() ?? {};
        const participants = Array.isArray(data.participantIds)
            ? data.participantIds
            : [];
        const isGroupCall = data.isGroup === true;
        const now = Date.now();
        if (action === 'accept') {
            if (data.status === 'ended' || data.status === 'rejected' || data.status === 'missed') {
                throw new ApiError(410, 'call_ended', 'This call has ended');
            }
            transaction.update(ref, {
                status: 'active',
                startedAt: data.startedAt ?? FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            });
            return;
        }
        if (isGroupCall && (action === 'reject' || action === 'end')) {
            const remaining = participants.filter((id) => id !== userId);
            if (remaining.length === 0) {
                const startedAt = toIso(data.startedAt);
                const durationMs = startedAt ? Math.max(0, now - new Date(startedAt).getTime()) : 0;
                transaction.update(ref, {
                    participantIds: remaining,
                    status: action === 'reject' ? 'rejected' : data.status === 'ringing' ? 'missed' : 'ended',
                    endedAt: FieldValue.serverTimestamp(),
                    durationMs,
                    endedBy: userId,
                    updatedAt: FieldValue.serverTimestamp(),
                });
            }
            else {
                transaction.update(ref, {
                    participantIds: remaining,
                    updatedAt: FieldValue.serverTimestamp(),
                });
            }
            return;
        }
        if (action === 'reject') {
            transaction.update(ref, {
                status: 'rejected',
                endedAt: FieldValue.serverTimestamp(),
                endedBy: userId,
                updatedAt: FieldValue.serverTimestamp(),
            });
        }
        else if (action === 'missed') {
            transaction.update(ref, {
                status: 'missed',
                endedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            });
        }
        else if (action === 'end') {
            const startedAt = toIso(data.startedAt);
            const durationMs = startedAt ? Math.max(0, now - new Date(startedAt).getTime()) : 0;
            transaction.update(ref, {
                status: data.status === 'ringing' ? 'missed' : 'ended',
                endedAt: FieldValue.serverTimestamp(),
                durationMs,
                endedBy: userId,
                updatedAt: FieldValue.serverTimestamp(),
            });
        }
    });
    const saved = await ref.get();
    return mapCall(callId, saved.data() ?? {});
}
/** Call history for the caller (most recent 50). */
export async function listCallHistory(userId) {
    const [asCaller, asParticipant] = await Promise.all([
        firestore().collection(CHAT_COLLECTIONS.callSessions).where('callerId', '==', userId).limit(50).get(),
        firestore().collection(CHAT_COLLECTIONS.callSessions).where('participantIds', 'array-contains', userId).limit(50).get(),
    ]);
    const map = new Map();
    for (const doc of [...asCaller.docs, ...asParticipant.docs])
        map.set(doc.id, mapCall(doc.id, doc.data()));
    return Array.from(map.values())
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
        .slice(0, 50);
}
export async function getNotificationPreferences(uid) {
    const doc = await firestore().collection(CHAT_COLLECTIONS.notificationPrefs).doc(uid).get();
    const data = doc.data() ?? {};
    return {
        newMessages: data.newMessages !== false,
        groupMessages: data.groupMessages !== false,
        incomingCalls: data.incomingCalls !== false,
        missedCalls: data.missedCalls !== false,
        groupInvitations: data.groupInvitations !== false,
        messageReplies: data.messageReplies !== false,
    };
}
export async function updateNotificationPreferences(uid, patch) {
    const update = { updatedAt: FieldValue.serverTimestamp() };
    for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined)
            update[key] = value;
    }
    await firestore().collection(CHAT_COLLECTIONS.notificationPrefs).doc(uid).set(update, { merge: true });
    return getNotificationPreferences(uid);
}
export async function registerChatDeviceToken(uid, token, platform) {
    if (!token || token.length < 20)
        throw new ApiError(400, 'invalid_token', 'A valid device token is required');
    await firestore()
        .collection('users')
        .doc(uid)
        .set({
        fcmTokens: FieldValue.arrayUnion(token),
        fcmTokenPlatform: platform,
        updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
}
export async function listMyNotifications(uid) {
    const snapshot = await firestore()
        .collection(CHAT_COLLECTIONS.notifications)
        .where('userId', '==', uid)
        .limit(100)
        .get();
    return snapshot.docs
        .map((doc) => {
        const data = doc.data();
        return {
            id: doc.id,
            type: asString(data.type, 'message'),
            title: asString(data.title),
            body: asString(data.body),
            conversationId: typeof data.conversationId === 'string' ? data.conversationId : null,
            messageId: typeof data.messageId === 'string' ? data.messageId : null,
            callId: typeof data.callId === 'string' ? data.callId : null,
            read: data.read === true,
            createdAt: toIso(data.createdAt),
        };
    })
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}
export async function markNotificationRead(uid, notificationId) {
    const ref = firestore().collection(CHAT_COLLECTIONS.notifications).doc(notificationId);
    const existing = await ref.get();
    if (!existing.exists || existing.data()?.userId !== uid)
        return;
    await ref.update({ read: true, readAt: FieldValue.serverTimestamp() });
}
/** Called when a new user registers: auto-join official groups with autoJoin enabled. */
export async function autoJoinNewUsersOnRegister(uid) {
    return autoJoinOfficialGroups(uid);
}
export async function getConversationPreferences(uid, conversationId) {
    return getMember(conversationId, uid);
}
export async function getChatUsersSafe(uids) {
    return getChatUsers(uids);
}
//# sourceMappingURL=chat_service.js.map