import { firestore } from '../lib/firebase.js';
import { sendPushToUser } from './notification_prefs.js';
import { listMembers, getGroup } from './chat_service.js';

/**
 * Group event notifications (push, works outside the app).
 *
 * Respects:
 *  - per-member mute (conversationMembers.muted / mutedUntil)
 *  - membership (only current members of the group get group notifications)
 *  - the user's notification preferences (via sendPushToUser → shouldNotify)
 *
 * Each payload includes a deep link: { type: 'group_*', conversationId, messageId? }
 * which the app's notification handler routes to the relevant group/message.
 */

async function memberRecipients(conversationId: string, excludeUid?: string): Promise<string[]> {
  try {
    const members = await listMembers(conversationId);
    return members
      .filter((m) => m.userId !== excludeUid)
      .filter((m) => {
        if (!m.muted) return true;
        const until = m.mutedUntil ? Date.parse(m.mutedUntil) : 0;
        // Muted forever (no until) or still within the mute window → skip.
        return Number.isFinite(until) && until > 0 && until <= Date.now();
      })
      .map((m) => m.userId);
  } catch {
    return [];
  }
}

async function notifyGroup(
  conversationId: string,
  input: {
    title: string;
    body: string;
    data: Record<string, string>;
    excludeUid?: string;
    channel?: 'chats' | 'community' | 'matches';
  },
): Promise<void> {
  const uids = await memberRecipients(conversationId, input.excludeUid);
  await Promise.all(
    uids.map((uid) =>
      sendPushToUser(uid, {
        title: input.title,
        body: input.body,
        category: 'chatMessages',
        channel: input.channel ?? 'chats',
        data: { ...input.data, conversationId },
      }).catch(() => undefined),
    ),
  );
}

/** Group message push (mute-aware). Returns silently if the group is muted for all. */
export async function notifyGroupMessage(input: {
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  type: string;
  text: string;
}): Promise<void> {
  const group = await getGroup(input.conversationId).catch(() => null);
  if (!group) return;
  const preview =
    input.type === 'text'
      ? input.text.slice(0, 120)
      : input.type === 'match'
        ? 'Shared a match'
        : input.type === 'audio'
          ? 'Voice message'
          : input.type === 'image'
            ? 'Photo'
            : input.type === 'video'
              ? 'Video'
              : 'Attachment';
  await notifyGroup(input.conversationId, {
    title: `${input.senderName || 'Member'} · ${group.name}`,
    body: preview,
    excludeUid: input.senderId,
    data: {
      type: 'group_message',
      messageId: input.messageId,
      isGroup: '1',
      groupName: group.name,
    },
  });
}

export async function notifyGroupAnnouncement(conversationId: string, groupName: string, title: string, body: string, authorName: string): Promise<void> {
  await notifyGroup(conversationId, {
    title: `📢 ${groupName} · Announcement`,
    body: `${authorName}: ${title}`.slice(0, 160),
    channel: 'community',
    data: { type: 'group_announcement', groupName },
  });
  void body;
}

export async function notifyJoinDecision(uid: string, conversationId: string, groupName: string, decision: 'approved' | 'rejected'): Promise<void> {
  await sendPushToUser(uid, {
    title: decision === 'approved' ? 'Join request approved' : 'Join request rejected',
    body: decision === 'approved'
      ? `You can now open ${groupName}.`
      : `Your request to join ${groupName} was rejected.`,
    category: 'chatMessages',
    channel: 'chats',
    data: { type: decision === 'approved' ? 'group_join_approved' : 'group_join_rejected', conversationId, groupName },
  }).catch(() => undefined);
}

export async function notifyJoinRequest(conversationId: string, groupName: string, requesterName: string): Promise<void> {
  // Admins/moderators should know — notify all members with a role that can approve.
  try {
    const db = firestore();
    const snap = await db.collection('conversationMembers').where('conversationId', '==', conversationId).get();
    const approvers = snap.docs
      .filter((d) => ['owner', 'admin', 'manager', 'moderator'].includes(String(d.data().role ?? '')))
      .map((d) => String(d.data().userId ?? ''))
      .filter(Boolean);
    await Promise.all(
      approvers.map((uid) =>
        sendPushToUser(uid, {
          title: `${groupName} · Join request`,
          body: `${requesterName || 'A player'} wants to join`,
          category: 'chatMessages',
          channel: 'chats',
          data: { type: 'group_join_request', conversationId, groupName },
        }).catch(() => undefined),
      ),
    );
  } catch {
    // best-effort
  }
}

export async function notifyMemberChange(conversationId: string, groupName: string, targetUid: string, action: 'added' | 'removed' | 'role' | 'muted', role?: string): Promise<void> {
  const messages: Record<typeof action, string> = {
    added: `You were added to ${groupName}`,
    removed: `You were removed from ${groupName}`,
    role: `Your role in ${groupName} is now ${role ?? 'member'}`,
    muted: `You were muted in ${groupName}`,
  };
  await sendPushToUser(targetUid, {
    title: groupName,
    body: messages[action],
    category: 'chatMessages',
    channel: 'chats',
    data: { type: 'group_member', action, conversationId, groupName, role: role ?? '' },
  }).catch(() => undefined);
}

export async function notifyMatchShared(conversationId: string, groupName: string, senderId: string, senderName: string, matchTitle: string, messageId: string): Promise<void> {
  await notifyGroup(conversationId, {
    title: `${groupName} · Match shared`,
    body: `${senderName} shared “${matchTitle}”`,
    excludeUid: senderId,
    channel: 'matches',
    data: { type: 'group_match_shared', messageId, groupName, matchTitle },
  });
}