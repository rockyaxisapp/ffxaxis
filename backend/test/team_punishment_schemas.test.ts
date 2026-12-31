import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CreateTeamPunishmentSchema,
  ExtendTeamPunishmentSchema,
  PunishmentTypeSchema,
} from '../src/schemas/esports_schemas.js';

test('punishment type schema accepts the four restriction types', () => {
  for (const type of ['no_register', 'no_leave_or_modify', 'no_delete', 'team_readonly']) {
    assert.equal(PunishmentTypeSchema.safeParse(type).success, true);
  }
  assert.equal(PunishmentTypeSchema.safeParse('unknown_type').success, false);
});

test('create punishment schema requires a reason and a valid window', () => {
  assert.equal(
    CreateTeamPunishmentSchema.safeParse({ type: 'no_register', reason: 'Match fixing', durationHours: 24 }).success,
    true,
  );
  assert.equal(CreateTeamPunishmentSchema.safeParse({ type: 'no_register', reason: 'x' }).success, false);
  assert.equal(CreateTeamPunishmentSchema.safeParse({ type: 'no_register' }).success, false);
  assert.equal(
    CreateTeamPunishmentSchema.safeParse({ type: 'no_register', reason: 'Reason', durationHours: 0 }).success,
    false,
  );
  assert.equal(
    CreateTeamPunishmentSchema.safeParse({
      type: 'no_register',
      reason: 'Reason',
      expiresAt: '2026-12-31T12:00:00.000Z',
    }).success,
    true,
  );
});

test('extend punishment schema requires a datetime', () => {
  assert.equal(ExtendTeamPunishmentSchema.safeParse({ expiresAt: '2026-12-31T12:00:00.000Z' }).success, true);
  assert.equal(ExtendTeamPunishmentSchema.safeParse({ expiresAt: 'bad-date' }).success, false);
});