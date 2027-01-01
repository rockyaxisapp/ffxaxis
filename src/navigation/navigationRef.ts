import { createNavigationContainerRef } from '@react-navigation/native';

import type { MainStackParamList, RootStackParamList } from './types';

/**
 * Global navigation ref — lets app-wide services (the incoming-call listener,
 * push-notification taps, and the realtime match listener) open a screen from
 * any focused tab.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();
const pendingNavigation: (() => void)[] = [];

function navigateWhenReady(action: () => void): boolean {
  if (navigationRef.isReady()) {
    action();
  } else {
    pendingNavigation.push(action);
  }
  return true;
}

export function flushPendingNavigation(): void {
  if (!navigationRef.isReady()) return;
  const actions = pendingNavigation.splice(0);
  actions.forEach((action) => action());
}

/** Opens the Call screen for an incoming call, wherever the user currently is. */
export function navigateToIncomingCall(params: MainStackParamList['Call']): boolean {
  return navigateToCall(params);
}

/** Opens or restores the active Call screen from an app-wide surface. */
export function navigateToCall(params: MainStackParamList['Call']): boolean {
  return navigateWhenReady(() => {
    navigationRef.navigate('Main', {
      screen: 'Call',
      params,
    } as never);
  });
}

/** Opens a match detail screen from a match notification, wherever the user is. */
export function navigateToMatchDetail(matchId: string): boolean {
  return navigateWhenReady(() => {
    navigationRef.navigate('Main', {
      screen: 'MatchDetail',
      params: { matchId },
    } as never);
  });
}

/** Opens a conversation from a chat notification, wherever the user is. */
export function navigateToConversation(params: MainStackParamList['Conversation']): boolean {
  return navigateWhenReady(() => {
    navigationRef.navigate('Main', {
      screen: 'Conversation',
      params,
    } as never);
  });
}

/** Opens an announcement detail from a community notification. */
export function navigateToAnnouncement(announcementId: string): boolean {
  return navigateWhenReady(() => {
    navigationRef.navigate('Main', {
      screen: 'AnnouncementDetail',
      params: { announcementId },
    } as never);
  });
}

/** Opens the notification preferences screen (fallback for admin/system notices). */
export function navigateToNotificationPreferences(): boolean {
  return navigateWhenReady(() => {
    navigationRef.navigate('Main', { screen: 'NotificationPreferences' } as never);
  });
}

/**
 * Safe internal navigation for a release-note `link` (allow-listed in the
 * backend schema). Unknown destinations simply do nothing.
 */
export function navigateToReleaseLink(link: string, targetId?: string): boolean {
  if (!navigationRef.isReady()) return false;
  const go = (screen: string, params?: Record<string, unknown>) => {
    navigationRef.navigate('Main', { screen, params } as never);
    return true;
  };
  switch (link) {
    case 'nearby_players':
      return go('NearbyPlayers');
    case 'matches':
      return go('EsportsMatches');
    case 'esports':
      return go('CompetitiveMatches');
    case 'community':
      return go('PostsFeed', { initialScope: 'all' });
    case 'teams':
      return go('EsportsTeams');
    case 'chats':
      return navigationRef.navigate('Main', { screen: 'MainTabs', params: { screen: 'ChatsTab' } } as never) ?? true;
    case 'home':
      return navigationRef.navigate('Main', { screen: 'MainTabs', params: { screen: 'HomeTab' } } as never) ?? true;
    default:
      if (targetId && link === 'match_detail') return go('MatchDetail', { matchId: targetId });
      return false;
  }
}