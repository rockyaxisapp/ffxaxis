import assert from 'node:assert/strict';
import test from 'node:test';

import { canLeaveMatch } from '../src/services/match_registration_service.js';

function schedule(minutesFromNow: number): { matchDate: string | null; startTime: string } {
  const t = new Date(Date.now() + minutesFromNow * 60_000);
  // Convert to NPT (UTC+5:45) date + HH:MM
  const npt = new Date(t.getTime() + (5 * 60 + 45) * 60_000);
  const matchDate = npt.toISOString().slice(0, 10);
  const startTime = npt.toISOString().slice(11, 16);
  return { matchDate, startTime };
}

test('can leave when 120 minutes remain', () => {
  const res = canLeaveMatch({ status: 'active', schedule: schedule(120) });
  assert.equal(res.allowed, true);
});

test('can leave when 61 minutes remain', () => {
  const res = canLeaveMatch({ status: 'active', schedule: schedule(61) });
  assert.equal(res.allowed, true);
});

test('cannot leave when exactly 60 minutes remain', () => {
  const res = canLeaveMatch({ status: 'active', schedule: schedule(60) });
  assert.equal(res.allowed, false);
});

test('cannot leave when 30 minutes remain', () => {
  const res = canLeaveMatch({ status: 'active', schedule: schedule(30) });
  assert.equal(res.allowed, false);
});

test('cannot leave once match is playing', () => {
  const res = canLeaveMatch({ status: 'playing', schedule: schedule(120) });
  assert.equal(res.allowed, false);
});
