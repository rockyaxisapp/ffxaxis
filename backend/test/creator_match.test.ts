import assert from 'node:assert/strict';
import test from 'node:test';

import { mapSharedCreatorFields, validateCreatorInput, DEFAULT_CREATOR_FIELDS } from '../src/services/creator_match_service.js';
import type { CreatorMatchConfig } from '../src/services/creator_match_service.js';
import { AdminMatchListQuerySchema, CreatorMatchConfigSchema, CreatorMatchInputSchema } from '../src/schemas/match_schemas.js';
import { assertMatchCreationPermission, creatorMatchQuotaReached, mergeCustomValuesPreservingExisting } from '../src/services/match_service.js';
import { matchStartsAtMs } from '../src/services/match_common.js';

function cfg(overrides: Partial<CreatorMatchConfig> = {}): CreatorMatchConfig {
  return {
    enabled: true,
    allowedTypes: ['fun', 'giveaway'],
    fields: { ...DEFAULT_CREATOR_FIELDS },
    requireApproval: false,
    ...overrides,
  };
}

test('admin match list accepts creator classification and rejects unknown types', () => {
  assert.equal(AdminMatchListQuerySchema.parse({ classification: 'creator' }).classification, 'creator');
  assert.throws(() => AdminMatchListQuerySchema.parse({ classification: 'unknown' }));
});

test('creator input: required fields enforced', () => {
  const c = cfg();
  const err = validateCreatorInput(c, { competitionType: 'fun' }); // missing required title etc.
  assert.equal(err?.code, 'field_required');
});

test('creator input: disabled field rejected', () => {
  const c = cfg({ fields: { ...DEFAULT_CREATOR_FIELDS, map: { enabled: false, required: false } } });
  const err = validateCreatorInput(c, {
    title: 'T', description: 'D', competitionType: 'fun', matchType: 'br', registrationType: 'team', matchDate: '2099-01-01', startTime: '10:00', map: 'Bermuda',
  });
  assert.equal(err?.code, 'field_disabled');
});

test('creator input: competition type must be admin-allowed (no eSports)', () => {
  const c = cfg();
  const base = { title: 'T', description: 'D', matchType: 'br', registrationType: 'team', matchDate: '2099-01-01', startTime: '10:00' };
  assert.equal(validateCreatorInput(c, { ...base, competitionType: 'esports' })?.code, 'invalid_type');
  assert.equal(validateCreatorInput(c, { ...base, competitionType: 'fun' }), null);
});

test('creator input: valid full input passes', () => {
  const c = cfg();
  const ok = validateCreatorInput(c, {
    title: 'Friday Cup', description: 'Fun match', competitionType: 'fun', matchType: 'br', registrationType: 'team', matchDate: '2099-01-01', startTime: '20:00',
  });
  assert.equal(ok, null);
});

/* -------- dynamic admin-defined form fields (form builder) -------- */

const BASE_INPUT = {
  title: 'T', description: 'D', competitionType: 'fun', matchType: 'br', registrationType: 'team', matchDate: '2099-01-01', startTime: '10:00',
};

test('creator game type and mode share one validated choice, with legacy gameMode requests supported', () => {
  const c = cfg();
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: 'cs', gameMode: 'cs' }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: 'not-configured' })?.code, 'invalid_option');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: undefined, gameMode: 'lone_wolf' }), null);
});

test('custom creator game mode requires and accepts a custom name', () => {
  const c = cfg();
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: 'custom', gameMode: 'custom' })?.code, 'field_required');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: 'custom', gameMode: 'custom', customGameMode: 'Payload Rush' }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchType: 'br', customGameMode: 'Payload Rush' })?.code, 'invalid_option');
});

test('creator max-player preset and team-mode selections are server validated', () => {
  const c = cfg({ maxPlayerOptions: [20, 32, 48] });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, teamMode: 'solo', registrationType: 'individual', maxPlayers: 32 }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, teamMode: 'solo', registrationType: 'individual', maxPlayers: 21 })?.code, 'invalid_option');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, teamMode: 'duo', maxPlayers: 32 })?.code, 'invalid_option');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, teamMode: 'duo', registrationType: 'team' }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, teamMode: 'duo', registrationType: 'individual' })?.code, 'invalid_registration_type');
});

test('creator admin match settings use shared catalogs and obey admin visibility', () => {
  const c = cfg();
  const settings = {
    team: { players: 5, minLevel: 10, spectators: 2, presetMode: 'custom' },
    gameplay: { hp: { kind: 'preset', value: 'yes' } },
    rules: { headshot: { kind: 'custom', value: 'Headshots only' } },
    characterSkills: { kind: 'preset', value: 'allow' },
    event: { vehicles: { kind: 'preset', value: 'no' } },
  };
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, gameSettings: settings }), null);
  assert.equal(
    validateCreatorInput(cfg({ matchSettings: ['team.players'] }), { ...BASE_INPUT, gameSettings: settings })?.code,
    'field_disabled',
  );
  assert.equal(
    validateCreatorInput(c, { ...BASE_INPUT, gameSettings: { gameplay: { hp: { kind: 'preset', value: 'not-an-option' } } } })?.code,
    'invalid_option',
  );
  assert.equal(
    validateCreatorInput(c, { ...BASE_INPUT, gameSettings: { gameplay: { hp: { kind: 'custom', value: ' ' } } } })?.code,
    'invalid_option',
  );
});

test('creator multi-map and schedule extras validate', () => {
  const c = cfg();
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, maps: ['bermuda', 'solara'] }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, maps: ['custom'] })?.code, 'field_required');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, maps: ['custom'], customMapName: 'Arena' }), null);
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, endTime: '27:30' })?.code, 'invalid_time');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, timezone: 'Not/A_Timezone' })?.code, 'invalid_timezone');
  assert.equal(
    CreatorMatchInputSchema.parse({ maps: ['bermuda', 'solara'], gameSettings: { gameplay: { hp: { kind: 'preset', value: 'yes' } } } }).maps?.length,
    2,
  );
  assert.throws(() => CreatorMatchInputSchema.parse({ maps: ['bermuda', 'bermuda'] }));
});

test('match schedule timestamps respect the configured IANA time zone', () => {
  const date = '2030-01-02';
  assert.equal(
    matchStartsAtMs({ matchDate: date, startTime: '12:00', timezone: 'UTC' }),
    Date.UTC(2030, 0, 2, 12, 0),
  );
  assert.equal(
    matchStartsAtMs({ matchDate: date, startTime: '12:00', timezone: 'Asia/Kathmandu' }),
    Date.UTC(2030, 0, 2, 6, 15),
  );
});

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

test('creator input: rejects past and malformed schedules', () => {
  const c = cfg();
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchDate: '2020-02-31' })?.code, 'invalid_date');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, startTime: '25:60' })?.code, 'invalid_time');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, matchDate: '2020-01-01' })?.code, 'past_match_date');
});

test('creator input: media URLs and selected media type are validated', () => {
  const c = cfg();
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, bannerMediaType: 'video', videoUrl: 'javascript:alert(1)' })?.code, 'invalid_media_url');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, bannerMediaType: 'video', coverImageUrl: 'https://example.test/banner.jpg' })?.code, 'invalid_media_type');
});

test('creator input: stale custom field values are rejected when the field is disabled', () => {
  const c = cfg({ formFields: [{ ...entryTypeField, enabled: false, required: false } as never] });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'free' } })?.code, 'field_disabled');
});

test('creator partial updates do not require unrelated required fields', () => {
  assert.equal(validateCreatorInput(cfg(), { title: 'Updated title' }, true), null);
});

test('creator conditional rules control required fields on the backend', () => {
  const detailsField = { ...entryTypeField, id: 'f2', key: 'details', label: 'Details', type: 'text', required: true, options: [] };
  const config = cfg({
    formFields: [entryTypeField, detailsField] as never,
    conditionalRules: [{
      when: { op: 'AND', conditions: [{ field: 'entryType', operator: 'equals', value: 'free' }] },
      actions: [{ type: 'hide', targets: ['details'] }],
    }],
  });
  assert.equal(validateCreatorInput(config, { ...BASE_INPUT, customValues: { entryType: 'free' } }), null);
  assert.equal(validateCreatorInput(config, { ...BASE_INPUT, customValues: { entryType: 'paid' } })?.code, 'field_required');
});

test('creator request schema rejects unsafe banner URLs', () => {
  const parsed = CreatorMatchInputSchema.safeParse({ bannerMediaType: 'video', videoUrl: 'javascript:alert(1)' });
  assert.equal(parsed.success, false);
  assert.equal(CreatorMatchInputSchema.safeParse({ matchType: 'custom', customGameMode: 'Payload Rush' }).success, true);
});

test('creator admin config rejects duplicate custom field keys and option IDs', () => {
  const field = {
    id: 'one', key: 'entryType', label: 'Entry Type', type: 'select', required: false, enabled: true, order: 0,
    description: '', placeholder: '', options: [{ value: 'free', label: 'Free', order: 0 }],
  };
  const parsed = CreatorMatchConfigSchema.safeParse({ formFields: [field, { ...field, id: 'two' }] });
  assert.equal(parsed.success, false);
});

test('creator admin config accepts a creation quota and rejects out-of-range limits', () => {
  assert.equal(CreatorMatchConfigSchema.safeParse({ maxMatchesPerCreator: 5 }).success, true);
  assert.equal(CreatorMatchConfigSchema.safeParse({ maxMatchesPerCreator: 10001 }).success, false);
  assert.equal(CreatorMatchConfigSchema.safeParse({ maxMatchesPerCreator: -1 }).success, false);
  assert.equal(CreatorMatchConfigSchema.safeParse({ maxPlayerOptions: [20, 32, 48] }).success, true);
  assert.equal(CreatorMatchConfigSchema.safeParse({ maxPlayerOptions: [20, 20] }).success, false);
});

test('shared match creation denies non-admin official matches and requires creator policy context', () => {
  const creator = { uid: 'creator-1', role: 'user' };
  assert.throws(() => assertMatchCreationPermission(creator, 'esports', false), { status: 403 });
  assert.throws(() => assertMatchCreationPermission(creator, 'creator', false), { status: 403 });
  assert.doesNotThrow(() => assertMatchCreationPermission(creator, 'creator', true));
  assert.doesNotThrow(() => assertMatchCreationPermission({ uid: 'admin-1', role: 'admin' }, 'esports', false));
});

test('creator quota limit is enforced at and above the configured count', () => {
  assert.equal(creatorMatchQuotaReached(0, 100), false);
  assert.equal(creatorMatchQuotaReached(5, 4), false);
  assert.equal(creatorMatchQuotaReached(5, 5), true);
  assert.equal(creatorMatchQuotaReached(5, 6), true);
});

test('match edits preserve values whose fields were retired from the active definition', () => {
  const merged = mergeCustomValuesPreservingExisting(
    { entryType: 'giveaway', retiredValue: 'keep me', creatorOnly: 'also keep' },
    { entryType: 'paid' },
  );
  assert.deepEqual(merged, { entryType: 'paid', retiredValue: 'keep me', creatorOnly: 'also keep' });
});

test('shared match fields are exposed to creators only when their audience allows it', () => {
  const fields = mapSharedCreatorFields({
    sections: [{ id: 'basic', title: 'Basic', isActive: true }],
    fields: [
      { id: 'entryType', sectionId: 'basic', label: 'Entry Type', type: 'dropdown', options: ['free', 'paid'], required: true, visible: true, audience: ['admin', 'creator'], order: 2 },
      { id: 'staffNote', sectionId: 'basic', label: 'Staff Note', type: 'short_text', options: [], required: false, visible: true, audience: ['admin'], order: 1 },
    ],
  });
  assert.equal(fields.length, 1);
  assert.equal(fields[0]?.key, 'entryType');
  assert.equal(fields[0]?.type, 'select');
  assert.equal(fields[0]?.group, 'Basic');
  assert.deepEqual(fields[0]?.options.map((option) => option.value), ['free', 'paid']);
});

test('shared URL fields use backend URL validation in creator submissions', () => {
  const c = cfg({
    sharedFormFields: [{
      id: 'website', key: 'website', label: 'Website', description: '', placeholder: '',
      type: 'url', required: false, enabled: true, order: 0, options: [], shared: true,
    }],
  });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { website: 'javascript:alert(1)' } })?.code, 'invalid_media_url');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { website: 'https://example.test' } }), null);
});

test('dependent option rules constrain creator submissions on the backend', () => {
  const mapField = {
    id: 'mapChoice', key: 'mapChoice', label: 'Map', description: '', placeholder: '',
    type: 'select', required: false, enabled: true, order: 1,
    options: [{ value: 'bermuda', label: 'Bermuda', order: 0 }, { value: 'kalahari', label: 'Kalahari', order: 1 }],
  };
  const c = cfg({
    formFields: [entryTypeField, mapField] as never,
    dependencies: [{ sourceField: 'entryType', whenValue: 'paid', targetField: 'mapChoice', allowed: ['bermuda'] }],
  });
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'paid', mapChoice: 'kalahari' } })?.code, 'invalid_dependent_option');
  assert.equal(validateCreatorInput(c, { ...BASE_INPUT, customValues: { entryType: 'paid', mapChoice: 'bermuda' } }), null);
});

test('creator conditional rules may reference explicitly shared field IDs', () => {
  const parsed = CreatorMatchConfigSchema.safeParse({
    sharedFieldKeys: ['entryType'],
    conditionalRules: [{
      when: { op: 'AND', conditions: [{ field: 'entryType', operator: 'equals', value: 'paid' }] },
      actions: [{ type: 'require', targets: ['title'] }],
    }],
  });
  assert.equal(parsed.success, true);
});