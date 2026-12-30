import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_CATEGORIES } from '../src/services/esports_service.js';
import { TeamSettingsPatchSchema, LeaveTeamSchema } from '../src/schemas/esports_schemas.js';

test('official team categories are exactly Normal, MTN, HTN, True Adam, Nepal Best', () => {
  const slugs = DEFAULT_CATEGORIES.map((c) => c.slug);
  const names = DEFAULT_CATEGORIES.map((c) => c.name);
  assert.deepEqual(slugs, ['normal', 'mtn', 'htn', 'true-adam', 'nepal-best']);
  assert.deepEqual(names, ['Normal', 'MTN', 'HTN', 'True Adam', 'Nepal Best']);
});

test('there is no NSD Best category anywhere in the defaults', () => {
  const blob = JSON.stringify(DEFAULT_CATEGORIES).toLowerCase();
  assert.ok(!blob.includes('nsd'), 'NSD Best must not exist');
});

test('only Normal is create-eligible by default (teams are promoted by admins)', () => {
  const eligible = DEFAULT_CATEGORIES.filter((c) => c.createEligible).map((c) => c.slug);
  assert.deepEqual(eligible, ['normal']);
});

test('team settings schema validates global limit, members and flags', () => {
  assert.equal(
    TeamSettingsPatchSchema.safeParse({
      globalTeamLimit: 100,
      maxMembersPerTeam: 4,
      teamCreationEnabled: true,
      teamJoiningEnabled: false,
    }).success,
    true,
  );
  assert.equal(TeamSettingsPatchSchema.safeParse({ globalTeamLimit: null }).success, true);
  assert.equal(TeamSettingsPatchSchema.safeParse({ maxMembersPerTeam: 1 }).success, false);
  assert.equal(TeamSettingsPatchSchema.safeParse({ unknownFlag: true }).success, false);
});

test('leave-team schema accepts optional transfer target and rejects unknown fields', () => {
  assert.equal(LeaveTeamSchema.safeParse({}).success, true);
  assert.equal(LeaveTeamSchema.safeParse({ transferToUid: 'uid-2', reason: 'Left' }).success, true);
  assert.equal(LeaveTeamSchema.safeParse({ bad: 1 }).success, false);
});