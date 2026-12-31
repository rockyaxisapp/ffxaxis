import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { cachedGet, CACHE_TTL_MS } from '../services/dataCache';

/**
 * useCachedFocusData — loads data on screen focus, but skips re-fetching when the
 * previously cached result is still fresh (so navigating back and forth does not
 * hammer the backend on every screen change).
 *
 *  - First focus: shows cached data instantly if any, refreshes in background when stale.
 *  - Subsequent focuses within the TTL: no refetch — just shows cached data.
 *  - `deps` that change (e.g. tab/filter) force a fresh fetch for the new key.
 */
export function useCachedFocusData<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: { ttlMs?: number; deps?: unknown[]; initial?: T } = {},
) {
  const ttlMs = options.ttlMs ?? CACHE_TTL_MS.short;
  const [data, setData] = useState<T | undefined>(options.initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const lastKeyRef = useRef<string>('');
  const deps = options.deps ?? [];

  const run = useCallback(
    async (force: boolean) => {
      // When the key changes (e.g. tab/filter), force a fetch for the new key.
      if (lastKeyRef.current !== key) {
        lastKeyRef.current = key;
        force = true;
      }
      setError(null);
      try {
        const result = await cachedGet<T>(key, fetcher, { ttlMs, force });
        setData(result.data);
        setFromCache(result.fromCache);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load data.');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, ttlMs, fetcher, ...deps],
  );

  // Focus: skip refetch when the cached value for this key is still fresh.
  useFocusEffect(
    useCallback(() => {
      void run(false);
      return undefined;
    }, [run]),
  );

  // Changing key (tab/filter) → reload.
  useEffect(() => {
    if (lastKeyRef.current !== key) void run(true);
  }, [key, run]);

  return { data, setData, loading, error, fromCache, refresh: () => run(true) };
}