import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_NOTIFICATION_PREFS,
  NotificationPrefsSchema,
  chatNotificationCategory,
  matchNotificationCategory,
} from '../src/services/notification_prefs.js';
import { assertCanDelete } from '../src/services/account_service.js';

test('notification preferences schema accepts the master toggle and every documented category', () => {
  const parsed = NotificationPrefsSchema.safeParse({
    master: true,
    esportsMatches: false,
    competitiveMatches: true,
    registrationConfirmations: true,
    matchScheduleChanges: true,
    roomCredentials: false,
    upcomingReminders: true,
    matchCancellations: true,
    matchResults: true,
    teamInvitations: true,
    teamUpdates: true,
    communityAnnouncements: true,
    chatMessages: false,
    calls: true,
    missedCalls: true,
    adminAnnouncements: true,
    custom: { futureType: true },
  });
  assert.equal(parsed.success, true);
});

test('notification preferences schema rejects unknown fields', () => {
  assert.equal(NotificationPrefsSchema.safeParse({ unknownKey: true }).success, false);
});

test('all documented categories default to enabled and master is on', () => {
  assert.equal(DEFAULT_NOTIFICATION_PREFS.master, true);
  for (const key of [
    'esportsMatches',
    'competitiveMatches',
    'registrationConfirmations',
    'matchScheduleChanges',
    'roomCredentials',
    'upcomingReminders',
    'matchCancellations',
    'matchResults',
    'teamInvitations',
    'teamUpdates',
    'communityAnnouncements',
    'chatMessages',
    'calls',
    'missedCalls',
    'adminAnnouncements',
  ] as const) {
    assert.equal(DEFAULT_NOTIFICATION_PREFS[key], true, key);
  }
});

test('match notification category classification covers every match lifecycle event', () => {
  assert.equal(matchNotificationCategory('published', 'New eSports match', 'esports'), 'esportsMatches');
  assert.equal(matchNotificationCategory('published', 'New competitive match', 'competitive'), 'competitiveMatches');
  assert.equal(matchNotificationCategory('reminder_30m', 'Match starts soon', 'esports'), 'upcomingReminders');
  assert.equal(matchNotificationCategory('credentials_released', 'Room credentials released', 'esports'), 'roomCredentials');
  assert.equal(matchNotificationCategory('cancelled', 'Match cancelled', 'esports'), 'matchCancellations');
  assert.equal(matchNotificationCategory('result_published', 'Result published', 'esports'), 'matchResults');
  assert.equal(matchNotificationCategory('schedule_change', 'Match schedule changed', 'esports'), 'matchScheduleChanges');
});

test('chat notification category classification', () => {
  assert.equal(chatNotificationCategory('message'), 'chatMessages');
  assert.equal(chatNotificationCategory('groupMessage'), 'chatMessages');
  assert.equal(chatNotificationCategory('call'), 'calls');
  assert.equal(chatNotificationCategory('missedCall'), 'missedCalls');
});

test('account deletion authorization: owner may delete, admins may delete others, plain users may not', () => {
  assert.doesNotThrow(() => assertCanDelete({ uid: 'u1', role: 'user' }, 'u1'));
  assert.doesNotThrow(() => assertCanDelete({ uid: 'admin', role: 'admin' }, 'u2'));
  assert.throws(() => assertCanDelete({ uid: 'u1', role: 'user' }, 'u2'), /Admin access required/);
  assert.throws(() => assertCanDelete({ uid: 'm1', role: 'moderator' }, 'u2'), /Admin access required/);
});