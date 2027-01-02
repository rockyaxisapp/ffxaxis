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

/* -------- dynamic admin-defined form fields (form builder) -------- */

const BASE_INPUT = {
  title: 'T', description: 'D', competitionType: 'fun', registrationType: 'team', matchDate: '2027-01-01', startTime: '10:00',
};

const entryTypeField = {
  id: 'f1', key: 'entryType', label: 'Entry Type', description: '', placeholder: '', type: 'select',
  required: true, enabled: true, order: 0, options: [{ value: 'free', label: 'Free Entry', order: 0 }, { value: 'paid', label: 'Paid Entry', order: 1 }],
};

test('dynamic field: required dynamic field missing → field_required', () => {
  const c = cfg({ formFields: [entryTypeField as never] });
  const err = validateCreatorInput(c, { ...BASE_INPUT, customValues: {} });
  assert.equal(err?.code, 'field_required');
});

test('dynamic field: invalid option rejected', () => {
  const c = cfg({ formFields: [entryTypeField as never] });
  const err = validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'bogus' } });
  assert.equal(err?.code, 'invalid_option');
});

test('dynamic field: valid option passes', () => {
  const c = cfg({ formFields: [entryTypeField as never] });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'free' } }), null);
});

test('dynamic field: disabled custom field rejected if value supplied', () => {
  const c = cfg({ formFields: [{ ...entryTypeField, enabled: false, required: false } as never] });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'free' } })?.code, 'field_disabled');
});

test('dynamic field: number min/max enforced', () => {
  const numField = { id: 'f2', key: 'entryFee', label: 'Entry Fee', description: '', placeholder: '', type: 'number', required: false, enabled: true, order: 1, options: [], min: 0, max: 100 };
  const c = cfg({ formFields: [numField as never] });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryFee: 500 } })?.code, 'out_of_range');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryFee: 50 } }), null);
});