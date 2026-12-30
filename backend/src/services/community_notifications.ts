import { getMessaging } from 'firebase-admin/messaging';

import { firestore } from '../lib/firebase.js';
import {
  createNotificationRecord,
  type CommunityNotification,
} from './community_service.js';

/**
 * Firebase Cloud Messaging delivery for community notifications (Admin SDK).
 *
 * Tokens live on `users/{uid}.fcmTokens`. Delivery is best-effort: invalid
 * tokens are pruned, failures are counted, and the notification record always
 * reflects the actual delivery result.
 */

export interface SendInput {
  title: string;
  body: string;
  announcementId?: string | null;
  target?: 'all' | 'creators' | 'admins';
  scheduledAt?: string | null;
  templateKey?: string;
  /** Restrict to a specific uid (used for replies / reactions). */
  uid?: string;
  createdBy: string;
  /** Skip the stored notification record (for transactional notices). */
  silent?: boolean;
}

interface UserTokenRecord {
  uid: string;
  tokens: string[];
}

async function collectTokens(target: 'all' | 'creators' | 'admins'): Promise<UserTokenRecord[]> {
  const db = firestore();
  let query: FirebaseFirestore.Query = db.collection('users');
  if (target === 'creators') query = query.where('role', '==', 'creator');
  if (target === 'admins') query = query.where('role', '==', 'admin');

  const snapshot = await query.limit(1000).get();
  const records: UserTokenRecord[] = [];
  // Respect each user's notification preferences (master + communityAnnouncements).
  const { shouldNotify } = await import('./notification_prefs.js');
  for (const doc of snapshot.docs) {
    const tokens = doc.data().fcmTokens;
    if (Array.isArray(tokens) && tokens.length > 0) {
      const allowed = await shouldNotify(doc.id, 'communityAnnouncements').catch(() => true);
      if (!allowed) continue;
      records.push({
        uid: doc.id,
        tokens: tokens.filter((t): t is string => typeof t === 'string'),
      });
    }
  }
  return records;
}

async function getTokensForUid(uid: string): Promise<string[]> {
  const doc = await firestore().collection('users').doc(uid).get();
  const tokens = doc.data()?.fcmTokens;
  return Array.isArray(tokens) ? tokens.filter((t): t is string => typeof t === 'string') : [];
}

async function sendToTokens(tokens: string[], title: string, body: string, data: Record<string, string>) {
  if (tokens.length === 0) return { successCount: 0, failureCount: 0, invalidTokens: [] as string[] };

  const response = await getMessaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data,
    android: {
      priority: 'high',
      notification: { channelId: 'community' },
    },
  });

  const invalidTokens: string[] = [];
  response.responses.forEach((res, index) => {
    if (!res.success) {
      const code = res.error?.code ?? '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        const token = tokens[index];
        if (token) invalidTokens.push(token);
      }
    }
  });

  return {
    successCount: response.successCount,
    failureCount: response.failureCount,
    invalidTokens,
  };
}

async function pruneInvalidTokens(uid: string, tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  await firestore()
    .collection('users')
    .doc(uid)
    .update({ fcmTokens: tokens.reduce((acc, t) => acc, [] as string[]) })
    .catch(() => undefined);
  // Remove only the invalid tokens.
  const { FieldValue } = await import('firebase-admin/firestore');
  await firestore()
    .collection('users')
    .doc(uid)
    .update({ fcmTokens: FieldValue.arrayRemove(...tokens) })
    .catch(() => undefined);
}

export interface DeliveryResult {
  notification: CommunityNotification | null;
  successCount: number;
  failureCount: number;
  tokenCount: number;
}

/** Sends a community notification to the target audience (or a single user). */
export async function sendCommunityNotification(input: SendInput): Promise<DeliveryResult> {
  const target = input.target ?? 'all';
  const data: Record<string, string> = {
    type: 'community_announcement',
    announcementId: input.announcementId ?? '',
  };

  let tokenRecords: UserTokenRecord[];
  if (input.uid) tokenRecords = [{ uid: input.uid, tokens: await getTokensForUid(input.uid) }];
  else tokenRecords = await collectTokens(target);

  const allTokens = tokenRecords.flatMap((r) => r.tokens);
  const scheduled = Boolean(input.scheduledAt && new Date(input.scheduledAt).getTime() > Date.now());

  let successCount = 0;
  let failureCount = 0;

  if (!scheduled && allTokens.length > 0) {
    try {
      const result = await sendToTokens(allTokens, input.title, input.body, data);
      successCount = result.successCount;
      failureCount = result.failureCount;
      if (result.invalidTokens.length > 0) {
        // Prune per user.
        for (const record of tokenRecords) {
          const invalid = record.tokens.filter((t) => result.invalidTokens.includes(t));
          if (invalid.length > 0) await pruneInvalidTokens(record.uid, invalid);
        }
      }
    } catch (err) {
      console.warn('[fcm] send failed', err);
      failureCount = allTokens.length;
    }
  }

  if (input.silent) {
    return { notification: null, successCount, failureCount, tokenCount: allTokens.length };
  }

  const notification = await createNotificationRecord(
    {
      title: input.title,
      body: input.body,
      announcementId: input.announcementId ?? null,
      target,
      scheduledAt: input.scheduledAt ?? null,
      templateKey: input.templateKey,
    },
    input.createdBy,
    { successCount, failureCount, tokenCount: allTokens.length },
  );

  return { notification, successCount, failureCount, tokenCount: allTokens.length };
}

/** Sends notifications for due scheduled notifications. */
export async function deliverDueScheduledNotifications(): Promise<number> {
  const snapshot = await firestore()
    .collection('communityNotifications')
    .where('status', '==', 'scheduled')
    .limit(50)
    .get();

  let sent = 0;
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const scheduledAt = data.scheduledAt;
    const when = scheduledAt && typeof scheduledAt.toMillis === 'function' ? scheduledAt.toMillis() : 0;
    if (when > 0 && when <= Date.now()) {
      const target = (data.target === 'creators' || data.target === 'admins' ? data.target : 'all') as
        | 'all'
        | 'creators'
        | 'admins';
      const records = await collectTokens(target);
      const tokens = records.flatMap((r) => r.tokens);
      try {
        if (tokens.length > 0) {
          await sendToTokens(tokens, String(data.title ?? ''), String(data.body ?? ''), {
            type: 'community_announcement',
            announcementId: String(data.announcementId ?? ''),
          });
        }
        await doc.ref.update({ status: 'sent', sentAt: new Date() });
        sent += 1;
      } catch {
        await doc.ref.update({ status: 'failed' });
      }
    }
  }
  return sent;
}
