import assert from 'node:assert/strict';
import test from 'node:test';

import { validateCreatorInput, DEFAULT_CREATOR_FIELDS } from '../src/services/creator_match_service.js';
import type { CreatorMatchConfig } from '../src/services/creator_match_service.js';

function cfg(overrides: Partial<CreatorMatchConfig> = {}): CreatorMatchConfig {
  return {
    enabled: true,
    allowedTypes: ['fun', 'giveaway'],
    fields: { ...DEFAULT_CREATOR_FIELDS },
    requireApproval: false,
    ...overrides,
  };
}

test('creator input: required fields enforced', () => {
  const c = cfg();
  const err = validateCreatorInput(c, { competitionType: 'fun' }); // missing required title etc.
  assert.equal(err?.code, 'field_required');
});

test('creator input: disabled field rejected', () => {
  const c = cfg({ fields: { ...DEFAULT_CREATOR_FIELDS, map: { enabled: false, required: false } } });
  const err = validateCreatorInput(c, {
    title: 'T', description: 'D', competitionType: 'fun', registrationType: 'team', matchDate: '2027-01-01', startTime: '10:00', map: 'Bermuda',
  });
  assert.equal(err?.code, 'field_disabled');
});

test('creator input: competition type must be admin-allowed (no eSports)', () => {
  const c = cfg();
  const base = { title: 'T', description: 'D', registrationType: 'team', matchDate: '2027-01-01', startTime: '10:00' };
  assert.equal(validateCreatorInput(c, { ...base, competitionType: 'esports' })?.code, 'invalid_type');
  assert.equal(validateCreatorInput(c, { ...base, competitionType: 'fun' }), null);
});

test('creator input: valid full input passes', () => {
  const c = cfg();
  const ok = validateCreatorInput(c, {
    title: 'Friday Cup', description: 'Fun match', competitionType: 'fun', registrationType: 'team', matchDate: '2027-01-01', startTime: '20:00',
  });
  assert.equal(ok, null);
});