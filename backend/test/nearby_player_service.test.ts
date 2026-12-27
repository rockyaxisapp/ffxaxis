import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '../src/lib/errors.js';
import {
  calculateDistanceKm,
  findNearbyPlayers,
  getNearbyBounds,
} from '../src/services/nearby_player_service.js';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';

test('nearby distance calculation uses kilometers', () => {
  const tenKilometerLongitude = (10 / 6371.0088) * (180 / Math.PI);
  assert.ok(Math.abs(calculateDistanceKm(0, 0, 0, tenKilometerLongitude) - 10) < 0.01);
});

test('nearby search bounds split across the international date line', () => {
  const bounds = getNearbyBounds(0, 179.95);
  assert.equal(bounds.length, 2);
  assert.ok(bounds.every((box) => box.minLatitude <= box.maxLatitude));
  assert.ok(bounds.some((box) => box.minLongitude === -180));
  assert.ok(bounds.some((box) => box.maxLongitude === 180));
});

test('nearby search rejects malformed cursors before reading locations', async () => {
  await assert.rejects(
    findNearbyPlayers('viewer-uid', 'not-a-valid-cursor'),
    (error: unknown) => error instanceof ApiError && error.code === 'invalid_nearby_cursor',
  );
});
