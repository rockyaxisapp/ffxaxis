import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { executeSystemNotificationAction } from './notificationActions';

const TASK_NAME = 'ffx-notification-actions';
let taskRegistration: Promise<void> | null = null;

TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.warn('[push] notification task error:', error);
    return;
  }
  if (!('actionIdentifier' in data)) return;

  const action = data.actionIdentifier;
  const contentData = data.notification.request.content.data;
  if (!contentData) return;

  try {
    await executeSystemNotificationAction(
      action,
      contentData as Record<string, unknown>,
      data.userText,
      true,
      data.notification.request.identifier,
    );
  } catch (taskError) {
    console.warn('[push] notification action failed:', taskError);
  }
});

export async function registerNotificationActionTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!taskRegistration) {
    taskRegistration = (async () => {
      if (!(await TaskManager.isTaskRegisteredAsync(TASK_NAME))) {
        await Notifications.registerTaskAsync(TASK_NAME);
      }
    })().catch((error: unknown) => {
      taskRegistration = null;
      throw error;
    });
  }
  await taskRegistration;
}
