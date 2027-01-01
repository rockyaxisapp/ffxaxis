import { FieldValue } from 'firebase-admin/firestore';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';
import { z } from 'zod';

import { firestore } from '../lib/firebase.js';

/**
 * Unified per-user notification preferences.
 *
 * Stored in `userNotificationPrefs/{uid}` (existing collection — extended,
 * not duplicated). Every server-side notification path (match publish/update,
 * registration confirmations, schedule changes, room credentials release,
 * reminders, cancellations, results, team invitations/updates, community
 * announcements, chat messages, calls/missed calls, admin announcements and
 * future custom types) checks these before delivering.
 *
 * Critical account/security notices (password reset, account deletion, login
 * alerts) are NOT gated by these prefs and are always delivered.
 */
export const NotificationCategorySchema = z.enum([
  'esportsMatches',          // New eSports matches
  'competitiveMatches',      // New Competitive Matches
  'registrationConfirmations',
  'matchScheduleChanges',
  'roomCredentials',
  'upcomingReminders',
  'matchCancellations',
  'matchResults',
  'matchInvites',             // Match invitations (private/team)
  'teamInvitations',
  'teamUpdates',
  'communityAnnouncements',
  'chatMessages',
  'calls',
  'missedCalls',
  'adminAnnouncements',
  // Future custom types can be added here without a schema change.
  'custom',
]);

export type NotificationCategory = z.infer<typeof NotificationCategorySchema>;

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = NotificationCategorySchema.options;

/**
 * Preferences document. `master` gates every non-critical category.
 * Any custom category key (snake/camel) is stored under `custom`.
 */
export const NotificationPrefsSchema = z
  .object({
    master: z.boolean().optional(),
    esportsMatches: z.boolean().optional(),
    competitiveMatches: z.boolean().optional(),
    registrationConfirmations: z.boolean().optional(),
    matchScheduleChanges: z.boolean().optional(),
    roomCredentials: z.boolean().optional(),
    upcomingReminders: z.boolean().optional(),
    matchCancellations: z.boolean().optional(),
    matchResults: z.boolean().optional(),
    matchInvites: z.boolean().optional(),
    teamInvitations: z.boolean().optional(),
    teamUpdates: z.boolean().optional(),
    communityAnnouncements: z.boolean().optional(),
    chatMessages: z.boolean().optional(),
    calls: z.boolean().optional(),
    missedCalls: z.boolean().optional(),
    adminAnnouncements: z.boolean().optional(),
    /** Future custom types keyed by name. */
    custom: z.record(z.string().min(1).max(60), z.boolean()).optional(),
  })
  .strict();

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

const COLLECTION = 'userNotificationPrefs';

const DEFAULT_PREFS: NotificationPrefs = {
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

/** Categories that are critical account/security notices and bypass prefs. */
const CRITICAL: ReadonlySet<NotificationCategory> = new Set();

export function buildPushMessage(
  tokens: string[],
  input: {
    title: string;
    body: string;
    category: NotificationCategory;
    data?: Record<string, string>;
    channel?: 'community' | 'matches' | 'chats' | 'calls' | 'chats_v2' | 'calls_v2';
    categoryId?: string;
    imageUrl?: string;
  },
): MulticastMessage {
  const data: Record<string, string> = {
    category: input.category,
    ...(input.categoryId ? { categoryId: input.categoryId } : {}),
    ...(input.data ?? {}),
    title: input.title,
    message: input.body,
    channelId: input.channel ?? 'community',
    ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
  };
  return {
    tokens,
    data,
    android: { priority: 'high' },
    apns: {
      payload: {
        aps: {
          alert: { title: input.title, body: input.body },
          sound: 'default',
        },
      },
    },
  };
}

function mapPrefs(d: Record<string, unknown>): NotificationPrefs {
  const customRaw = (d.custom && typeof d.custom === 'object' ? d.custom : {}) as Record<string, unknown>;
  const custom: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(customRaw)) if (typeof v === 'boolean') custom[k] = v;
  return {
    master: d.master !== false,
    esportsMatches: d.esportsMatches !== false,
    competitiveMatches: d.competitiveMatches !== false,
    registrationConfirmations: d.registrationConfirmations !== false,
    matchScheduleChanges: d.matchScheduleChanges !== false,
    roomCredentials: d.roomCredentials !== false,
    upcomingReminders: d.upcomingReminders !== false,
    matchCancellations: d.matchCancellations !== false,
    matchResults: d.matchResults !== false,
    matchInvites: d.matchInvites !== false,
    teamInvitations: d.teamInvitations !== false,
    teamUpdates: d.teamUpdates !== false,
    communityAnnouncements: d.communityAnnouncements !== false,
    chatMessages: d.chatMessages !== false,
    calls: d.calls !== false,
    missedCalls: d.missedCalls !== false,
    adminAnnouncements: d.adminAnnouncements !== false,
    custom,
  };
}

export async function getNotificationPrefs(uid: string): Promise<NotificationPrefs> {
  const doc = await firestore().collection(COLLECTION).doc(uid).get().catch(() => null);
  return mapPrefs(doc?.data() ?? {});
}

export async function updateNotificationPrefs(
  uid: string,
  patch: Partial<NotificationPrefs>,
): Promise<NotificationPrefs> {
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) update[key] = value;
  }
  await firestore().collection(COLLECTION).doc(uid).set(update, { merge: true });
  return getNotificationPrefs(uid);
}

/**
 * True if the user wants to receive a notification of this category.
 * `customKey` is a free-form key (e.g. "futureType") whose default is ON unless
 * the user explicitly turned that custom key off.
 */
export async function shouldNotify(
  uid: string,
  category: NotificationCategory,
  customKey?: string,
): Promise<boolean> {
  if (category === 'custom' && !customKey) return true;
  try {
    const prefs = await getNotificationPrefs(uid);
    if (!prefs.master) return false;
    if (category === 'custom') return prefs.custom[customKey!] !== false;
    return prefs[category] !== false;
  } catch {
    return true; // fail open — preferences must never silently drop a notification on a read error
  }
}

export async function isCriticalCategory(category: NotificationCategory): Promise<boolean> {
  return CRITICAL.has(category);
}

/** Classifies a match notification (title/key/classification) into a preference category. */
export function matchNotificationCategory(
  key: string,
  title: string,
  classification: string,
): NotificationCategory {
  const k = key.toLowerCase();
  const t = title.toLowerCase();
  if (k.includes('reminder') || t.includes('starts soon') || t.includes('starts in')) return 'upcomingReminders';
  if (k.includes('credential') || k.includes('room') || t.includes('room')) return 'roomCredentials';
  if (k.includes('cancel') || t.includes('cancelled') || t.includes('canceled')) return 'matchCancellations';
  if (k.includes('result') || t.includes('winner') || t.includes('result') || t.includes('completed')) return 'matchResults';
  if (k.includes('invite') || k.includes('invit') || t.includes('invitation') || t.includes('invited')) return 'matchInvites';
  if (k.includes('publish') || k.startsWith('new_') || t.includes('new esports match') || t.includes('new match') || t.includes('open for')) {
    return classification === 'esports' ? 'esportsMatches' : 'competitiveMatches';
  }
  if (k.includes('confirm') || t.includes('confirmed') || t.includes('registered') || t.includes('registration confirmed')) {
    return 'registrationConfirmations';
  }
  if (k.includes('schedule') || t.includes('schedule') || t.includes('time change') || t.includes('rescheduled') || t.includes('updated')) {
    return 'matchScheduleChanges';
  }
  return 'matchScheduleChanges';
}

/** Classifies a chat/call notification into a preference category. */
export function chatNotificationCategory(kind: 'message' | 'groupMessage' | 'call' | 'missedCall' | 'groupInvite'): NotificationCategory {
  switch (kind) {
    case 'call':
      return 'calls';
    case 'missedCall':
      return 'missedCalls';
    case 'groupInvite':
      return 'teamInvitations';
    default:
      return 'chatMessages';
  }
}

/**
 * Single push-delivery entry point used by match / team / chat / call / admin
 * notifications. Respects user preferences, prunes invalid tokens, and never
 * throws (delivery is best-effort).
 */
export async function sendPushToUser(
  uid: string,
  input: {
    title: string;
    body: string;
    category: NotificationCategory;
    customKey?: string;
    data?: Record<string, string>;
    channel?: 'community' | 'matches' | 'chats' | 'calls' | 'chats_v2' | 'calls_v2';
    /** Expo notification category id (e.g. 'incoming_call' for Accept/Decline actions). */
    categoryId?: string;
    imageUrl?: string;
  },
): Promise<{ sent: boolean; tokens: number }> {
  try {
    const allowed = await shouldNotify(uid, input.category, input.customKey);
    if (!allowed) return { sent: false, tokens: 0 };
    const userDoc = await firestore().collection('users').doc(uid).get().catch(() => null);
    const tokensRaw = userDoc?.data()?.fcmTokens;
    const tokens = Array.isArray(tokensRaw) ? tokensRaw.filter((t): t is string => typeof t === 'string' && t.length > 0) : [];
    if (tokens.length === 0) return { sent: false, tokens: 0 };

    const response = await getMessaging().sendEachForMulticast(buildPushMessage(tokens, input));

    const invalid: string[] = [];
    response.responses.forEach((res, i) => {
      if (!res.success) {
        const code = res.error?.code ?? '';
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          const t = tokens[i];
          if (t) invalid.push(t);
        }
      }
    });
    if (invalid.length > 0) {
      await firestore()
        .collection('users')
        .doc(uid)
        .update({ fcmTokens: FieldValue.arrayRemove(...invalid) })
        .catch(() => undefined);
    }
    return { sent: response.successCount > 0, tokens: tokens.length };
  } catch (err) {
    console.warn('[push] delivery failed', (err as Error)?.message ?? err);
    return { sent: false, tokens: 0 };
  }
}

/** Push to several users at once (deduplicated). Returns how many users were attempted. */
export async function sendPushToUsers(
  uids: string[],
  input: Parameters<typeof sendPushToUser>[1],
): Promise<number> {
  const unique = Array.from(new Set(uids.filter(Boolean)));
  await Promise.all(unique.map((uid) => sendPushToUser(uid, input)));
  return unique.length;
}

export { DEFAULT_PREFS as DEFAULT_NOTIFICATION_PREFS };