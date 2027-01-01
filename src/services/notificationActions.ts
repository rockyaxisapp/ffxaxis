import * as Notifications from 'expo-notifications';

import type { ReactionType } from '../types/chat';

const reactionByAction: Record<string, ReactionType> = {
  react_like: 'like',
  react_love: 'love',
  like_message: 'like',
};

export async function executeSystemNotificationAction(
  actionIdentifier: string,
  data: Record<string, unknown>,
  userText?: string,
  restoreSession = false,
  notificationId?: string,
): Promise<boolean> {
  const callId = typeof data.callId === 'string' ? data.callId : '';
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : '';
  const messageId = typeof data.messageId === 'string' ? data.messageId : '';
  let handled = false;

  if (actionIdentifier === 'decline_call' && callId) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { callAction } = await import('./chatService');
    await callAction(callId, 'reject');
    handled = true;
  } else if (conversationId && messageId && actionIdentifier === 'reply_message' && userText?.trim()) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { sendChatMessage } = await import('./chatService');
    await sendChatMessage(conversationId, {
      text: userText.trim(),
      replyToMessageId: messageId,
    });
    handled = true;
  } else if (conversationId && messageId && reactionByAction[actionIdentifier]) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { reactToChatMessage } = await import('./chatService');
    await reactToChatMessage(conversationId, messageId, reactionByAction[actionIdentifier]);
    handled = true;
  }

  if (handled && notificationId) {
    await Notifications.dismissNotificationAsync(notificationId);
  }
  return handled;
}
