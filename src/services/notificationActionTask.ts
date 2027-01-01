import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

const TASK_NAME = 'ffx-notification-actions';

TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.warn('[push] notification task error:', error);
    return;
  }
  if (!('actionIdentifier' in data)) return;

  const action = data.actionIdentifier;
  const contentData = data.notification.request.content.data;
  if (!contentData) return;
  const payload = contentData as Record<string, unknown>;
  const callId = typeof payload.callId === 'string' ? payload.callId : '';
  const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : '';
  const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';

  try {
    const session = await import('./apiClient');
    await session.restoreBackendSession();

    if (action === 'decline_call' && callId) {
      const { callAction } = await import('./chatService');
      await callAction(callId, 'reject');
      return;
    }

    if (!conversationId || !messageId) return;
    if (action === 'reply_message' && data.userText?.trim()) {
      const { sendChatMessage } = await import('./chatService');
      await sendChatMessage(conversationId, {
        text: data.userText.trim(),
        replyToMessageId: messageId,
      });
    } else if (action === 'like_message') {
      const { reactToChatMessage } = await import('./chatService');
      await reactToChatMessage(conversationId, messageId, 'like');
    }
  } catch (taskError) {
    console.warn('[push] notification action failed:', taskError);
  }
});

export async function registerNotificationActionTask(): Promise<void> {
  if (!(await TaskManager.isTaskRegisteredAsync(TASK_NAME))) {
    await Notifications.registerTaskAsync(TASK_NAME);
  }
}
