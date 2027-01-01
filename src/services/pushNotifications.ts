import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { AppState, Platform } from 'react-native';

import { registerDeviceToken } from './communityService';

/**
 * Firebase Cloud Messaging registration via Expo's notification service.
 *
 * The app registers its device push token with the backend (`/api/community/
 * device-token`), and the backend (Admin SDK) sends FCM messages. Android
 * receives them through the project's google-services.json.
 */

let registered = false;

export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const type = notification.request.content.data?.type;
      const inAppHandled = AppState.currentState === 'active'
        && (type === 'incoming_call' || type === 'chat_message');
      return {
        shouldShowBanner: !inAppHandled,
        shouldShowList: !inAppHandled,
        shouldPlaySound: !inAppHandled,
        shouldSetBadge: false,
      };
    },
  });
  // Incoming call notification category: Accept / Decline actions shown in the
  // system notification (works when the app is backgrounded or closed).
  Notifications.setNotificationCategoryAsync('incoming_call', [
    { identifier: 'accept_call', buttonTitle: 'Accept', options: { opensAppToForeground: true } },
    { identifier: 'decline_call', buttonTitle: 'Decline', options: { opensAppToForeground: false } },
  ]).catch(() => undefined);
  Notifications.setNotificationCategoryAsync('chat_message', [
    {
      identifier: 'reply_message',
      buttonTitle: 'Reply',
      textInput: { submitButtonTitle: 'Send', placeholder: 'Write a reply…' },
      options: { opensAppToForeground: false },
    },
    { identifier: 'like_message', buttonTitle: 'Like', options: { opensAppToForeground: false } },
  ]).catch((error) => console.warn('[push] chat actions unavailable:', error));
}

/**
 * Requests permission and registers the push token with the backend.
 * Safe to call repeatedly; failures are non-fatal (notifications are optional).
 */
export async function registerForPushNotifications(): Promise<string | null> {
  if (registered) return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Notifications',
        importance: 4,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#38B6FF',
      });
      await Notifications.setNotificationChannelAsync('community', {
        name: 'Community notices',
        importance: 4, // AndroidImportance.HIGH
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#38B6FF',
      });
      await Notifications.setNotificationChannelAsync('matches', {
        name: 'Match alerts',
        importance: 4,
        vibrationPattern: [0, 220, 180, 220],
        lightColor: '#38B6FF',
      });
      await Notifications.setNotificationChannelAsync('chats', {
        name: 'Chat messages',
        importance: 4,
        vibrationPattern: [0, 180, 120, 180],
        lightColor: '#38B6FF',
      });
      await Notifications.setNotificationChannelAsync('calls', {
        name: 'Calls',
        importance: 4,
        vibrationPattern: [0, 400, 200, 400],
        lightColor: '#2FE08C',
      });
    }

    if (!Device.isDevice) {
      // Emulators cannot receive real FCM pushes; skip registration.
      return null;
    }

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
    registered = true;
    return token;
  } catch (err) {
    console.warn('[push] registration skipped:', err);
    return null;
  }
}

export function resetPushRegistration(): void {
  registered = false;
}
