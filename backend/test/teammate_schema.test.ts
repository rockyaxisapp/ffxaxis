import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CreateTeammateRequestSchema,
  TeammateFeedQuerySchema,
} from '../src/schemas/teammate_schemas.js';
import {
  assertActiveTeammateOwner,
  getTeammateNextAllowedAt,
  TEAMMATE_POST_COOLDOWN_MS,
} from '../src/services/teammate_service.js';
import { ApiError } from '../src/lib/errors.js';

test('team request schema accepts supported choices and trims requirements', () => {
  const parsed = CreateTeammateRequestSchema.safeParse({
    slot: 'duo',
    playerType: 'cs_rank',
    playStyle: 'dynamic_duo',
    aboutMe: '  Looking for chill games  ',
    requirements: '  Voice chat preferred  ',
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.aboutMe, 'Looking for chill games');
    assert.equal(parsed.data.requirements, 'Voice chat preferred');
  }
});

test('team feed search requires a useful query and accepts pagination', () => {
  assert.equal(TeammateFeedQuerySchema.safeParse({ search: 'a' }).success, false);
  assert.equal(TeammateFeedQuerySchema.safeParse({ search: '  Player  ', cursor: 'next' }).success, true);
});

test('team request schema rejects unsupported choices and private client fields', () => {
  assert.equal(CreateTeammateRequestSchema.safeParse({
    slot: 'trio',
    playerType: 'all',
    playStyle: 'casual',
    requirements: '',
  }).success, false);

  assert.equal(CreateTeammateRequestSchema.safeParse({
    slot: 'squad',
    playerType: 'all',
    playStyle: 'team',
    requirements: '',
    creatorUid: 'client-selected-creator',
  }).success, false);
});

test('team request cooldown allows one post every 24 hours', () => {
  const now = 1_800_000_000_000;
  assert.equal(getTeammateNextAllowedAt(new Date(now), now), now + TEAMMATE_POST_COOLDOWN_MS);
  assert.equal(getTeammateNextAllowedAt(new Date(now), now + TEAMMATE_POST_COOLDOWN_MS), null);
});

test('only the creator can manage an active team post', () => {
  const now = 1_800_000_000_000;
  const post = {
    creator: { uid: 'owner' },
    expiresAt: new Date(now + 60_000),
  };
  assert.doesNotThrow(() => assertActiveTeammateOwner('owner', post, now));
  assert.throws(
    () => assertActiveTeammateOwner('other', post, now),
    (error: unknown) => error instanceof ApiError && error.status === 404,
  );
  assert.throws(
    () => assertActiveTeammateOwner('owner', { ...post, expiresAt: new Date(now) }, now),
    (error: unknown) => error instanceof ApiError && error.status === 409,
  );
});
