import { firestore } from '../lib/firebase.js';
import { sendPushToUser } from './notification_prefs.js';
import { listMembers, getGroup, type CallSession } from './chat_service.js';

/**
 * Push notifications for chat messages, calls and missed calls.
 * Always respects the user's notification preferences (`userNotificationPrefs`).
 * Realtime (WebSocket) delivery is handled by the gateway; this adds the
 * background push so notifications also arrive when the app is closed.
 * Fire-and-forget: errors never break the request.
 */
export async function pushChatMessageNotification(input: {
  conversationId: string;
  senderId: string;
  senderName: string;
  type: string;
  text: string;
  isGroup: boolean;
  groupName?: string;
}): Promise<void> {
  try {
    const members = await listMembers(input.conversationId);
    const recipients = members.filter((m) => m.userId !== input.senderId);
    const preview =
      input.type === 'text'
        ? input.text.slice(0, 120)
        : input.type === 'audio'
          ? 'Voice message'
          : input.type === 'image'
            ? 'Photo'
            : input.type === 'video'
              ? 'Video'
              : 'Attachment';
    const title = input.isGroup ? (input.groupName || 'Group chat') : input.senderName || 'New message';
    const body = input.isGroup ? `${input.senderName || 'Member'}: ${preview}` : preview;
    await Promise.all(
      recipients.map((m) =>
        sendPushToUser(m.userId, {
          title,
          body,
          category: 'chatMessages',
          channel: 'chats',
          data: {
            type: 'chat_message',
            conversationId: input.conversationId,
            messageId: '',
            isGroup: input.isGroup ? '1' : '0',
          },
        }).catch(() => undefined),
      ),
    );
  } catch {
    // best-effort
  }
}

export async function pushCallNotification(input: {
  call: CallSession;
  callerName: string;
  kind: 'ringing' | 'missed';
}): Promise<void> {
  try {
    const members = await listMembers(input.call.conversationId);
    const title = input.kind === 'missed' ? 'Missed call' : input.call.kind === 'video' ? 'Incoming video call' : 'Incoming voice call';
    const body =
      input.kind === 'missed'
        ? `Missed a call from ${input.callerName || 'FFx Axis user'}`
        : `${input.callerName || 'FFx Axis user'} is calling you`;
    await Promise.all(
      members
        .filter((m) => m.userId !== input.call.callerId)
        .map((m) =>
          sendPushToUser(m.userId, {
            title,
            body,
            category: input.kind === 'missed' ? 'missedCalls' : 'calls',
            channel: 'calls',
            categoryId: input.kind === 'missed' ? undefined : 'incoming_call',
            data: {
              type: input.kind === 'missed' ? 'missed_call' : 'incoming_call',
              callId: input.call.id,
              callKind: input.call.kind,
              conversationId: input.call.conversationId,
              isGroup: input.call.isGroup ? '1' : '0',
              callerName: input.callerName,
            },
          }).catch(() => undefined),
        ),
    );
  } catch {
    // best-effort
  }
}

/** Admin announcement push to all users with fcm tokens (respects adminAnnouncements prefs). */
export async function pushAnnouncement(input: { title: string; body: string; announcementId?: string }): Promise<number> {
  try {
    const users = await firestore().collection('users').limit(2000).get().catch(() => null);
    if (!users) return 0;
    const uids = users.docs
      .filter((d) => {
        const tokens = d.data()?.fcmTokens;
        return Array.isArray(tokens) && tokens.length > 0;
      })
      .map((d) => d.id);
    await Promise.all(
      uids.map((uid) =>
        sendPushToUser(uid, {
          title: input.title,
          body: input.body,
          category: 'adminAnnouncements',
          channel: 'community',
          data: { type: 'community_announcement', announcementId: input.announcementId ?? '' },
        }).catch(() => undefined),
      ),
    );
    return uids.length;
  } catch {
    return 0;
  }
}

export { getGroup };