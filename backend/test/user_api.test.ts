import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import { CreateUserProfileSchema, PreciseLocationSchema } from '../src/schemas/auth_schemas.js';

process.env.JWT_SECRET = 'test-session-secret-long-enough-for-validation';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');

test('profile input is validated before it reaches Admin SDK services', () => {
  const valid = CreateUserProfileSchema.safeParse({
    realName: 'Test Player',
    username: 'test_player',
    ign: 'Player One',
    gameUid: '123456789',
    gameRegion: 'India',
  });
  assert.equal(valid.success, true);

  const invalidUsername = CreateUserProfileSchema.safeParse({
    realName: 'Test Player',
    username: 'not valid',
    ign: 'Player One',
    gameUid: '123456789',
    gameRegion: 'India',
  });
  assert.equal(invalidUsername.success, false);

  const suppliedUserId = CreateUserProfileSchema.safeParse({
    realName: 'Test Player',
    username: 'test_player',
    ign: 'Player One',
    gameUid: '123456789',
    gameRegion: 'India',
    uid: 'attacker-selected-uid',
  });
  assert.equal(suppliedUserId.success, false);
});

test('private location input accepts valid coordinates and rejects out-of-range values', () => {
  assert.equal(PreciseLocationSchema.safeParse({
    latitude: 28.6139,
    longitude: 77.209,
    accuracyMeters: 8,
  }).success, true);

  assert.equal(PreciseLocationSchema.safeParse({
    latitude: 91,
    longitude: 77.209,
    accuracyMeters: 8,
  }).success, false);

  assert.equal(PreciseLocationSchema.safeParse({
    latitude: 28.6139,
    longitude: 77.209,
    accuracyMeters: 8,
    uid: 'client-selected-user',
  }).success, false);
});

test('profile read and write routes reject requests without a backend session', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const requests: Array<[string, RequestInit?]> = [
    ['/api/me'],
    ['/api/me/register', { method: 'POST', body: '{}' }],
    ['/api/auth/incomplete', { method: 'POST' }],
    ['/api/auth/logout', { method: 'POST' }],
    ['/api/me/google-profile', { method: 'POST' }],
    ['/api/me', { method: 'PATCH', body: '{}' }],
    ['/api/me/device-token', { method: 'POST', body: '{}' }],
    ['/api/me/location'],
    ['/api/me/location', { method: 'POST', body: '{}' }],
    ['/api/me/location', { method: 'DELETE' }],
    ['/api/players/search?q=player'],
    ['/api/players/nearby'],
    ['/api/teammates'],
    ['/api/teammates/mine'],
    ['/api/teammates?search=player'],
    ['/api/teammates/request-id', { method: 'PATCH', body: '{}' }],
    ['/api/teammates/request-id', { method: 'DELETE' }],
    ['/api/teammates', { method: 'POST', body: '{}' }],
  ];

  for (const [path, init] of requests) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    assert.equal(response.status, 401, `${init?.method ?? 'GET'} ${path}`);
    const payload = (await response.json()) as { error?: { code?: string } };
    assert.equal(payload.error?.code, 'missing_token');
  }
});
