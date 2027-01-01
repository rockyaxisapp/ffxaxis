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
): Promise<boolean> {
  const callId = typeof data.callId === 'string' ? data.callId : '';
  const conversationId = typeof data.conversationId === 'string' ? data.conversationId : '';
  const messageId = typeof data.messageId === 'string' ? data.messageId : '';

  if (actionIdentifier === 'decline_call' && callId) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { callAction } = await import('./chatService');
    await callAction(callId, 'reject');
    return true;
  }

  if (!conversationId || !messageId) return false;

  if (actionIdentifier === 'reply_message' && userText?.trim()) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { sendChatMessage } = await import('./chatService');
    await sendChatMessage(conversationId, {
      text: userText.trim(),
      replyToMessageId: messageId,
    });
    return true;
  }

  const reaction = reactionByAction[actionIdentifier];
  if (reaction) {
    if (restoreSession) {
      const { restoreBackendSession } = await import('./apiClient');
      await restoreBackendSession();
    }
    const { reactToChatMessage } = await import('./chatService');
    await reactToChatMessage(conversationId, messageId, reaction);
    return true;
  }

  return false;
}
