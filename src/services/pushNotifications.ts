import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { registerDeviceToken } from './communityService';
import { registerNotificationActionTask } from './notificationActionTask';

/**
 * Firebase Cloud Messaging registration via Expo's notification service.
 *
 * The app registers its device push token with the backend (`/api/community/
 * device-token`), and the backend (Admin SDK) sends FCM messages. Android
 * receives them through the project's google-services.json.
 */

let registrationPromise: Promise<string | null> | null = null;
let configurationPromise: Promise<void> | null = null;

export function configureNotificationHandler(): Promise<void> {
  if (!configurationPromise) {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const type = notification.request.content.data?.type;
        const priority = type === 'incoming_call'
          ? Notifications.AndroidNotificationPriority.MAX
          : type === 'chat_message'
            ? Notifications.AndroidNotificationPriority.HIGH
            : Notifications.AndroidNotificationPriority.DEFAULT;
        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
          priority,
        };
      },
    });

    configurationPromise = (async () => {
      if (Platform.OS === 'web') return;
      await Promise.all([
        Notifications.setNotificationCategoryAsync('incoming_call', [
          { identifier: 'accept_call', buttonTitle: 'Accept', options: { opensAppToForeground: true } },
          { identifier: 'decline_call', buttonTitle: 'Decline', options: { opensAppToForeground: false } },
        ]),
        Notifications.setNotificationCategoryAsync('chat_message', [
          {
            identifier: 'reply_message',
            buttonTitle: 'Reply',
            textInput: { submitButtonTitle: 'Send', placeholder: 'Write a reply…' },
            options: { opensAppToForeground: false },
          },
          { identifier: 'react_like', buttonTitle: '👍 Like', options: { opensAppToForeground: false } },
          { identifier: 'react_love', buttonTitle: '❤️ Love', options: { opensAppToForeground: false } },
        ]),
      ]);
    })().catch((error: unknown) => {
      configurationPromise = null;
      throw error;
    });
  }
  return configurationPromise;
}

/**
 * Requests permission and registers the push token with the backend.
 * Safe to call repeatedly; failures are non-fatal (notifications are optional).
 */
export function registerForPushNotifications(): Promise<string | null> {
  if (registrationPromise) return registrationPromise;
  const pending = (async () => {
    try {
      await registerNotificationActionTask();
      await configureNotificationHandler();
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Notifications',
          importance: 4,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#38B6FF',
        });
        await Notifications.setNotificationChannelAsync('community', {
          name: 'Community notices',
          importance: 4,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#38B6FF',
        });
        await Notifications.setNotificationChannelAsync('matches', {
          name: 'Match alerts',
          importance: 4,
          vibrationPattern: [0, 220, 180, 220],
          lightColor: '#38B6FF',
        });
        await Notifications.setNotificationChannelAsync('chats_v2', {
          name: 'Chat messages',
          description: 'Incoming direct and group messages with quick actions.',
          importance: 6,
          sound: 'default',
          vibrationPattern: [0, 180, 120, 180],
          lightColor: '#38B6FF',
        });
        await Notifications.setNotificationChannelAsync('calls_v2', {
          name: 'Incoming calls',
          description: 'Incoming call alerts with Accept and Decline actions.',
          importance: 6,
          sound: 'default',
          vibrationPattern: [0, 400, 200, 400],
          lightColor: '#2FE08C',
        });
      }

      if (!Device.isDevice) return null;

      const existing = await Notifications.getPermissionsAsync();
      let status = existing.status;
      if (status !== 'granted') {
        const requested = await Notifications.requestPermissionsAsync();
        status = requested.status;
      }
      if (status !== 'granted') return null;

      const tokenResponse = await Notifications.getDevicePushTokenAsync();
      const token = String(tokenResponse.data ?? '');
      if (!token) return null;

      await registerDeviceToken(token, Platform.OS === 'ios' ? 'ios' : 'android');
      return token;
    } catch (err) {
      console.warn('[push] registration skipped:', err);
      return null;
    }
  })();
  registrationPromise = pending;
  void pending.finally(() => {
    if (registrationPromise === pending) registrationPromise = null;
  });
  return pending;
}

export function resetPushRegistration(): void {
  registrationPromise = null;
}
