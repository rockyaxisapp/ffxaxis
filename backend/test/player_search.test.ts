import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '../src/lib/errors.js';
import { searchPlayers } from '../src/services/player_search.js';

test('player search rejects malformed pagination cursors', async () => {
  await assert.rejects(
    searchPlayers('player', 'viewer-uid', 'not-a-valid-cursor'),
    (error: unknown) => error instanceof ApiError && error.code === 'invalid_search_cursor',
  );
});

test('player search cursor cannot be reused for a different query', async () => {
  const cursor = Buffer.from(
    JSON.stringify({ query: 'first-query', after: null, exactIds: [] }),
    'utf8',
  ).toString('base64url');

  await assert.rejects(
    searchPlayers('other-query', 'viewer-uid', cursor),
    (error: unknown) => error instanceof ApiError && error.code === 'invalid_search_cursor',
  );
});
