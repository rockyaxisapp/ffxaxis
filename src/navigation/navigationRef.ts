import { createNavigationContainerRef } from '@react-navigation/native';

import type { MainStackParamList, RootStackParamList } from './types';

/**
 * Global navigation ref — lets app-wide services (the incoming-call listener,
 * push-notification taps, and the realtime match listener) open a screen from
 * any focused tab.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Opens the Call screen for an incoming call, wherever the user currently is. */
export function navigateToIncomingCall(params: MainStackParamList['Call']): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', {
    screen: 'Call',
    params,
  } as never);
  return true;
}

/** Opens a match detail screen from a match notification, wherever the user is. */
export function navigateToMatchDetail(matchId: string): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', {
    screen: 'MatchDetail',
    params: { matchId },
  } as never);
  return true;
}

/** Opens a conversation from a chat notification, wherever the user is. */
export function navigateToConversation(params: MainStackParamList['Conversation']): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', {
    screen: 'Conversation',
    params,
  } as never);
  return true;
}

/** Opens an announcement detail from a community notification. */
export function navigateToAnnouncement(announcementId: string): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', {
    screen: 'AnnouncementDetail',
    params: { announcementId },
  } as never);
  return true;
}

/** Opens the notification preferences screen (fallback for admin/system notices). */
export function navigateToNotificationPreferences(): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', { screen: 'NotificationPreferences' } as never);
  return true;
}