import assert from 'node:assert/strict';
import test from 'node:test';

import { isAdminOrOwner } from '../src/services/match_common.js';

test('owner of a creator match may manage it', () => {
  assert.equal(isAdminOrOwner({ uid: 'creator-1', role: 'user' }, { classification: 'creator', ownerUid: 'creator-1' }), true);
});

test('non-owner creator cannot manage another creator match', () => {
  assert.equal(isAdminOrOwner({ uid: 'creator-2', role: 'user' }, { classification: 'creator', ownerUid: 'creator-1' }), false);
});

test('creator cannot manage an admin-created (eSports) match even if createdBy matches', () => {
  assert.equal(isAdminOrOwner({ uid: 'creator-1', role: 'user' }, { classification: 'esports', ownerUid: 'creator-1' }), false);
});

test('admin can manage any match', () => {
  assert.equal(isAdminOrOwner({ uid: 'admin-1', role: 'admin' }, { classification: 'esports' }), true);
  assert.equal(isAdminOrOwner({ uid: 'admin-1', role: 'admin' }, { classification: 'creator', ownerUid: 'creator-1' }), true);
});

test('createdByUid fallback works when ownerUid missing', () => {
  assert.equal(isAdminOrOwner({ uid: 'creator-1', role: 'user' }, { classification: 'creator', createdByUid: 'creator-1' }), true);
});