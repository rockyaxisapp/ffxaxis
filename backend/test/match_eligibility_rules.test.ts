import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateEligibility, esportsTierOf } from '../src/services/match_registration_service.js';

function team(categoryId: string, extra: Record<string, unknown> = {}) {
  return {
    teamId: 'team-1',
    teamIdCode: 'FFX-TEST-ABC',
    teamName: 'Test Team',
    teamBio: '',
    teamStatus: 'active',
    categoryId,
    categoryName: categoryId,
    ranking: null,
    leaderUid: 'leader-1',
    memberCount: 4,
    leaderUidMatchesCaller: true,
    roster: [
      { uid: 'leader-1', username: 'l', realName: 'L', ign: 'L', gameUid: '111111', avatar: '', role: 'leader' as const },
      { uid: 'm2', username: 'a', realName: 'A', ign: 'A', gameUid: '222222', avatar: '', role: 'member' as const },
      { uid: 'm3', username: 'b', realName: 'B', ign: 'B', gameUid: '333333', avatar: '', role: 'member' as const },
      { uid: 'm4', username: 'c', realName: 'C', ign: 'C', gameUid: '444444', avatar: '', role: 'member' as const },
    ],
    ...extra,
  } as never;
}

function match(categoryId: string, eligibility: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return {
    id: 'match-1',
    title: 'Test Match',
    classification: 'esports',
    categoryId,
    categoryName: categoryId,
    registrationType: 'team',
    config: { team: { players: 4 } },
    eligibility: {
      allTeams: false,
      categoryIds: [],
      overrideTeamIds: [],
      allowlistTeamIds: [],
      blocklistTeamIds: [],
      minTeamRanking: null,
      maxTeamRanking: null,
      minTeamMembers: null,
      maxTeamMembers: null,
      requireFreeFireProfile: false,
      ...eligibility,
    },
    ...extra,
  } as never;
}

test('tier order is Normal < MTN < HTN < True Adam < Nepal Best', () => {
  assert.ok(esportsTierOf('normal') < esportsTierOf('mtn'));
  assert.ok(esportsTierOf('mtn') < esportsTierOf('htn'));
  assert.ok(esportsTierOf('htn') < esportsTierOf('true-adam'));
  assert.ok(esportsTierOf('true-adam') < esportsTierOf('nepal-best'));
});

test('a Normal team cannot register for an MTN match', () => {
  const res = evaluateEligibility(match('mtn'), team('normal'));
  assert.equal(res.eligible, false);
});

test('an MTN team can register for its own MTN match', () => {
  const res = evaluateEligibility(match('mtn'), team('mtn'));
  assert.equal(res.eligible, true);
});

test('a Nepal Best team can register for a lower-tier match', () => {
  const res = evaluateEligibility(match('htn'), team('nepal-best'));
  assert.equal(res.eligible, true);
});

test('multi-category match accepts any listed category (MTN, HTN, True Adam)', () => {
  const m = match('mtn', { categoryIds: ['mtn', 'htn', 'true-adam'] });
  assert.equal(evaluateEligibility(m, team('mtn')).eligible, true);
  assert.equal(evaluateEligibility(m, team('htn')).eligible, true);
  assert.equal(evaluateEligibility(m, team('true-adam')).eligible, true);
  assert.equal(evaluateEligibility(m, team('normal')).eligible, false);
});

test('a team outside the allowed categories cannot register unless an admin override applies', () => {
  const m = match('mtn', { categoryIds: ['mtn', 'htn'] });
  assert.equal(evaluateEligibility(m, team('true-adam')).eligible, false);
  const overridden = match('mtn', { categoryIds: ['mtn', 'htn'], overrideTeamIds: ['team-1'] });
  assert.equal(evaluateEligibility(overridden, team('true-adam')).eligible, true);
});

test('blocklist blocks a team and allowlist restricts to listed teams', () => {
  assert.equal(evaluateEligibility(match('normal', { blocklistTeamIds: ['team-1'] }), team('normal')).eligible, false);
  assert.equal(
    evaluateEligibility(match('normal', { allowlistTeamIds: ['other-team'] }), team('normal')).eligible,
    false,
  );
});

test('a team with fewer than the required 4 players cannot register', () => {
  const res = evaluateEligibility(match('normal'), team('normal', { memberCount: 3 }));
  assert.equal(res.eligible, false);
});

test('no team is never eligible', () => {
  const res = evaluateEligibility(match('normal'), null);
  assert.equal(res.eligible, false);
});