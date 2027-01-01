import assert from 'node:assert/strict';
import test from 'node:test';

import { decideAtStart } from '../src/services/match_common.js';

const START = 1_700_000_000_000;

test('released credentials before start → ongoing', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: true, released: true, releasedAtMs: START - 60_000 }), 'ongoing');
});

test('saved but not released → expired', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: true, released: false, releasedAtMs: null }), 'expired');
});

test('no credentials → expired', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: false, released: false, releasedAtMs: null }), 'expired');
});

test('release exactly at start → expired (does not prevent expiry)', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: true, released: true, releasedAtMs: START }), 'expired');
});

test('release after start → expired', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: true, released: true, releasedAtMs: START + 1000 }), 'expired');
});

test('released before start but missing timestamp → expired (safe)', () => {
  assert.equal(decideAtStart({ startMs: START, hasCredentials: true, released: true, releasedAtMs: null }), 'expired');
});