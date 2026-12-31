import assert from 'node:assert/strict';
import test from 'node:test';

import { matchStartsAtMs, DEFAULT_MATCH_CONFLICT_WINDOW_MINUTES } from '../src/services/match_common.js';
import { hasTimeConflict, matchConflictWindowMs } from '../src/services/match_registration_service.js';

test('matchStartsAtMs parses a match date + start time in NPT', () => {
  const ms = matchStartsAtMs({ matchDate: '2026-01-15', startTime: '18:30' });
  assert.equal(typeof ms, 'number');
  // 18:30 NPT (+05:45) = 12:45 UTC
  assert.equal(new Date(ms as number).toISOString(), '2026-01-15T12:45:00.000Z');
});

test('matchStartsAtMs returns null for an unparseable schedule', () => {
  assert.equal(matchStartsAtMs({ matchDate: null, startTime: '18:30' }), null);
  assert.equal(matchStartsAtMs({ matchDate: '2026-01-15', startTime: '' }), null);
});

test('hasTimeConflict detects matches with nearly identical start times', () => {
  const base = matchStartsAtMs({ matchDate: '2026-01-15', startTime: '18:30' }) as number;
  const others = [
    { matchId: 'm-other', startsAt: base + 10 * 60 * 1000 }, // 10 minutes later
    { matchId: 'm-far', startsAt: base + 200 * 60 * 1000 },
  ];
  const conflict = hasTimeConflict(base, others);
  assert.equal(conflict?.matchId, 'm-other');
});

test('hasTimeConflict allows matches outside the conflict window', () => {
  const base = matchStartsAtMs({ matchDate: '2026-01-15', startTime: '18:30' }) as number;
  const others = [{ matchId: 'm-far', startsAt: base + 200 * 60 * 1000 }];
  assert.equal(hasTimeConflict(base, others), null);
});

test('hasTimeConflict returns null when the target schedule is unknown', () => {
  assert.equal(hasTimeConflict(null, [{ matchId: 'm', startsAt: 1 }]), null);
});

test('match conflict window defaults to 60 minutes and respects the env override', () => {
  const original = process.env.MATCH_CONFLICT_WINDOW_MINUTES;
  try {
    delete process.env.MATCH_CONFLICT_WINDOW_MINUTES;
    assert.equal(DEFAULT_MATCH_CONFLICT_WINDOW_MINUTES, 60);
    assert.equal(matchConflictWindowMs(), 60 * 60 * 1000);

    process.env.MATCH_CONFLICT_WINDOW_MINUTES = '30';
    assert.equal(matchConflictWindowMs(), 30 * 60 * 1000);

    process.env.MATCH_CONFLICT_WINDOW_MINUTES = 'not-a-number';
    assert.equal(matchConflictWindowMs(), 60 * 60 * 1000);
  } finally {
    if (original === undefined) delete process.env.MATCH_CONFLICT_WINDOW_MINUTES;
    else process.env.MATCH_CONFLICT_WINDOW_MINUTES = original;
  }
});