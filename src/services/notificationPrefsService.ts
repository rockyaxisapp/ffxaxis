import { apiRequest } from './apiClient';

/**
 * Notification preferences (server-side `userNotificationPrefs`).
 * Mirrors `backend/src/services/notification_prefs.ts`.
 */
export interface NotificationPrefs {
  master: boolean;
  esportsMatches: boolean;
  competitiveMatches: boolean;
  registrationConfirmations: boolean;
  matchScheduleChanges: boolean;
  roomCredentials: boolean;
  upcomingReminders: boolean;
  matchCancellations: boolean;
  matchResults: boolean;
  matchInvites: boolean;
  teamInvitations: boolean;
  teamUpdates: boolean;
  communityAnnouncements: boolean;
  chatMessages: boolean;
  calls: boolean;
  missedCalls: boolean;
  adminAnnouncements: boolean;
  custom: Record<string, boolean>;
}

export type NotificationPrefKey = Exclude<keyof NotificationPrefs, 'custom'>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  master: true,
  esportsMatches: true,
  competitiveMatches: true,
  registrationConfirmations: true,
  matchScheduleChanges: true,
  roomCredentials: true,
  upcomingReminders: true,
  matchCancellations: true,
  matchResults: true,
  matchInvites: true,
  teamInvitations: true,
  teamUpdates: true,
  communityAnnouncements: true,
  chatMessages: true,
  calls: true,
  missedCalls: true,
  adminAnnouncements: true,
  custom: {},
};

export async function fetchNotificationPrefs(forceRefresh = false): Promise<NotificationPrefs> {
  const data = await apiRequest<{ preferences: NotificationPrefs }>('/api/me/notification-prefs', { forceRefresh });
  return { ...DEFAULT_NOTIFICATION_PREFS, ...data.preferences, custom: data.preferences.custom ?? {} };
}

export async function updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
  const data = await apiRequest<{ preferences: NotificationPrefs }>('/api/me/notification-prefs', {
    method: 'PATCH',
    body: patch,
  });
  return { ...DEFAULT_NOTIFICATION_PREFS, ...data.preferences, custom: data.preferences.custom ?? {} };
}