/**
 * Firebase Cloud Messaging — preparation for Phase 2.
 *
 * The project does not install `@react-native-firebase/messaging` yet (it is
 * a native module that needs a custom dev build). This module isolates the
 * future integration so screens/providers already speak to one API.
 */
import { getFirebaseApp } from './firebase';

export const FCM_READY = false;

export async function initializeMessaging(): Promise<null> {
  // Placeholder: Phase 2 will register the device token and save it to the
  // user's profile via `addDeviceToken`. Keeps startup free of native calls.
  void getFirebaseApp();
  return null;
}

export async function requestNotificationPermission(): Promise<boolean> {
  return false;
}
