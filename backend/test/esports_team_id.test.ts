import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTeamIdCandidate,
  normalizeTeamId,
} from '../src/services/esports_service.js';

test('team ID is readable, prefixed and collision-resistant', () => {
  const a = buildTeamIdCandidate('Phantom Squad');
  const b = buildTeamIdCandidate('Phantom Squad');
  assert.match(a, /^FFX-PHANTOMS-[2-9A-HJ-NP-Z]{3}$/);
  assert.equal(normalizeTeamId(a), a);
  assert.notEqual(a, b);
});

test('team ID excludes ambiguous characters', () => {
  for (let i = 0; i < 200; i += 1) {
    const id = buildTeamIdCandidate('Legends');
    const suffix = id.split('-')[2] ?? '';
    assert.equal(suffix.length, 3);
    for (const ch of suffix) {
      assert.ok(!'01ILOU'.includes(ch), `ambiguous character ${ch} in ${id}`);
    }
  }
});

test('team ID falls back to a curated word when the team name has too few letters', () => {
  const id = buildTeamIdCandidate('777');
  assert.match(id, /^FFX-[A-Z]{4,}-[2-9A-HJ-NP-Z]{3}$/);
  assert.ok(!'01ILOU'.includes(id.split('-')[2]?.[0] ?? ''));
});

test('normalizeTeamId is case-insensitive', () => {
  assert.equal(normalizeTeamId('ffx-phantom-7k2'), 'FFX-PHANTOM-7K2');
});