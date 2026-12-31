import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cacheEnabled,
  cached,
  clearMemoryCache,
  getCacheStats,
  invalidateKey,
  invalidatePattern,
  resetCacheStats,
  setCached,
  TTL,
} from '../src/lib/cache.js';

test('cached() loads once and serves the L1 cache on subsequent calls', async () => {
  clearMemoryCache();
  resetCacheStats();
  let loads = 0;
  const loader = async () => {
    loads += 1;
    return { n: loads };
  };
  const a = await cached('test:key', { ttl: TTL.SHORT }, loader);
  const b = await cached('test:key', { ttl: TTL.SHORT }, loader);
  assert.deepEqual(a, { n: 1 });
  assert.equal(a, b);
  assert.equal(loads, 1);
  const stats = getCacheStats();
  assert.equal(stats.l1Hits >= 1, true);
});

test('concurrent misses coalesce into a single loader call (stampede protection)', async () => {
  clearMemoryCache();
  resetCacheStats();
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((r) => setTimeout(r, 20));
    return 'value';
  };
  const results = await Promise.all([
    cached('test:stampede', { ttl: TTL.SHORT }, loader),
    cached('test:stampede', { ttl: TTL.SHORT }, loader),
    cached('test:stampede', { ttl: TTL.SHORT }, loader),
  ]);
  assert.deepEqual(results, ['value', 'value', 'value']);
  assert.equal(loads, 1);
});

test('invalidateKey and invalidatePattern clear cached entries', async () => {
  clearMemoryCache();
  resetCacheStats();
  await setCached('team:list:a', { x: 1 }, { ttl: TTL.SHORT });
  await setCached('team:list:b', { x: 2 }, { ttl: TTL.SHORT });
  await setCached('match:detail:1', { x: 3 }, { ttl: TTL.SHORT });

  const hit = await cached('team:list:a', { ttl: TTL.SHORT }, async () => ({ x: 99 }));
  assert.deepEqual(hit, { x: 1 });

  await invalidatePattern('team:list:*');
  const after = await cached('team:list:a', { ttl: TTL.SHORT }, async () => ({ x: 99 }));
  assert.deepEqual(after, { x: 99 });

  await invalidateKey('match:detail:1');
  const matchAfter = await cached('match:detail:1', { ttl: TTL.SHORT }, async () => ({ x: 42 }));
  assert.deepEqual(matchAfter, { x: 42 });
});

test('cacheEnabled() respects CACHE_ENABLED=false', () => {
  const prev = process.env.CACHE_ENABLED;
  try {
    delete process.env.CACHE_ENABLED;
    assert.equal(cacheEnabled(), true);
    process.env.CACHE_ENABLED = 'false';
    assert.equal(cacheEnabled(), false);
    process.env.CACHE_ENABLED = 'true';
    assert.equal(cacheEnabled(), true);
  } finally {
    if (prev === undefined) delete process.env.CACHE_ENABLED;
    else process.env.CACHE_ENABLED = prev;
  }
});