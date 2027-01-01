import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Frontend data cache (React Native).
 *
 * A single consistent cache layer for frequently viewed public data:
 *  - Memory (fast, synchronous) + AsyncStorage persistence (survives restarts).
 *  - TTL per key; stale entries are served once and refreshed in the background.
 *  - In-flight request de-duplication (no duplicate network calls).
 *  - Per-account namespacing (keys include the signed-in uid) so switching
 *    accounts never shows another user's data.
 *  - Cleared on logout.
 *
 * Usage:
 *   const data = await cachedGet('matches', '/api/matches', { ttlMs: 30000 }, apiRequest);
 */

const PREFIX = 'ffx.cache.v1';
const MAX_MEMORY_ENTRIES = 300;

interface CacheEntry<T = unknown> {
  value: T;
  /** Epoch ms when the value becomes stale. */
  expiresAt: number;
  /** Epoch ms when the value was fetched. */
  fetchedAt: number;
  /** Account uid that owns this entry (undefined = shared/public). */
  account?: string | null;
}

const memory = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const generations = new Map<string, number>();

let currentAccount: string | null = null;

/** Called by the auth layer when the signed-in user changes (null on logout). */
export function setCacheAccount(uid: string | null): void {
  if (uid === currentAccount) return;
  const previousAccount = currentAccount;
  currentAccount = uid;
  // Drop in-memory entries that belong to a different account.
  for (const [key, entry] of memory.entries()) {
    if (entry.account && entry.account !== uid) invalidateScopedKey(key);
  }
  if (previousAccount) {
    const previousPrefix = `${previousAccount}:`;
    for (const key of inflight.keys()) {
      if (key.startsWith(previousPrefix)) invalidateScopedKey(key);
    }
  }
}

export function getCacheAccount(): string | null {
  return currentAccount;
}

function scopedKey(key: string): string {
  return currentAccount ? `${currentAccount}:${key}` : key;
}

function storageKey(scoped: string): string {
  return `${PREFIX}:${scoped}`;
}

async function readPersisted<T>(scoped: string): Promise<CacheEntry<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(scoped));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writePersisted<T>(scoped: string, entry: CacheEntry<T>, generation: number): Promise<void> {
  try {
    await AsyncStorage.setItem(storageKey(scoped), JSON.stringify(entry));
    if (generation !== (generations.get(scoped) ?? 0)) {
      await AsyncStorage.removeItem(storageKey(scoped));
      return;
    }
  } catch {
    // AsyncStorage may be unavailable — memory cache still works.
  }
  if (generation === (generations.get(scoped) ?? 0)) writeMemory(scoped, entry as CacheEntry);
}

function writeMemory(scoped: string, entry: CacheEntry): void {
  memory.delete(scoped);
  if (memory.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (typeof oldest === 'string') memory.delete(oldest);
  }
  memory.set(scoped, entry);
}

function invalidateScopedKey(scoped: string): void {
  generations.set(scoped, (generations.get(scoped) ?? 0) + 1);
  memory.delete(scoped);
  inflight.delete(scoped);
}

export interface CachedGetOptions {
  /** Time-to-live in ms. Default 30s. */
  ttlMs?: number;
  /** Force a fresh network request (still updates the cache). */
  force?: boolean;
  /** Persist to AsyncStorage (default true). */
  persist?: boolean;
}

export interface CachedGetResult<T> {
  data: T;
  /** True when served from a stale entry and a background refresh is running. */
  stale: boolean;
  /** True when the value came from cache (fresh or stale). */
  fromCache: boolean;
}

/**
 * Cache-aside GET with background refresh.
 *  - Fresh cache hit  → return immediately.
 *  - Stale cache hit  → return stale data + refresh in background (if a
 *                       fetcher is provided).
 *  - Miss             → fetch, cache, return.
 */
export async function cachedGet<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: CachedGetOptions = {},
): Promise<CachedGetResult<T>> {
  const ttlMs = options.ttlMs ?? 30_000;
  const scoped = scopedKey(key);
  const generation = generations.get(scoped) ?? 0;

  if (!options.force) {
    const memEntry = memory.get(scoped) as CacheEntry<T> | undefined;
    const persisted = memEntry ?? (options.persist === false ? null : await readPersisted<T>(scoped));
    if (persisted && generation === (generations.get(scoped) ?? 0)) {
      const fresh = persisted.expiresAt > Date.now();
      if (fresh) return { data: persisted.value, stale: false, fromCache: true };
      // Stale — serve it and refresh in the background.
      void refreshInBackground(scoped, fetcher, ttlMs, options.persist !== false).catch(() => undefined);
      return { data: persisted.value, stale: true, fromCache: true };
    }
  }

  const data = await refreshInBackground(scoped, fetcher, ttlMs, options.persist !== false);
  return { data, stale: false, fromCache: false };
}

function refreshInBackground<T>(
  scoped: string,
  fetcher: () => Promise<T>,
  ttlMs: number,
  persist: boolean,
): Promise<T> {
  const existing = inflight.get(scoped);
  if (existing) return existing as Promise<T>;
  const generation = generations.get(scoped) ?? 0;
  const account = currentAccount;
  const promise = (async () => {
    try {
      const data = await fetcher();
      if (generation === (generations.get(scoped) ?? 0)) {
        const entry: CacheEntry<T> = {
          value: data,
          expiresAt: Date.now() + ttlMs,
          fetchedAt: Date.now(),
          account,
        };
        if (persist) await writePersisted(scoped, entry, generation);
        else writeMemory(scoped, entry as CacheEntry);
      }
      return data;
    } finally {
      if (generation === (generations.get(scoped) ?? 0)) inflight.delete(scoped);
    }
  })();
  inflight.set(scoped, promise);
  return promise;
}

/** Removes one key from memory + storage. */
export async function invalidateCacheKey(key: string): Promise<void> {
  const scoped = scopedKey(key);
  invalidateScopedKey(scoped);
  try {
    await AsyncStorage.removeItem(storageKey(scoped));
  } catch {
    // ignore
  }
}

/** Removes all keys whose (account-scoped) name starts with the given prefix. */
export async function invalidateCachePrefix(prefix: string): Promise<void> {
  const scopedPrefix = scopedKey(prefix);
  const matched = new Set([
    ...Array.from(memory.keys()).filter((key) => key.startsWith(scopedPrefix)),
    ...Array.from(inflight.keys()).filter((key) => key.startsWith(scopedPrefix)),
  ]);
  for (const key of matched) {
    invalidateScopedKey(key);
  }
  try {
    const all = await AsyncStorage.getAllKeys();
    const matched = all.filter((k) => k.startsWith(storageKey(scopedPrefix)));
    if (matched.length) await AsyncStorage.multiRemove(matched);
  } catch {
    // ignore
  }
}

/** Clears every cached entry (used on logout / account switch). */
export async function clearAllFrontendCache(): Promise<void> {
  for (const key of new Set([...memory.keys(), ...inflight.keys()])) {
    invalidateScopedKey(key);
  }
  memory.clear();
  try {
    const all = await AsyncStorage.getAllKeys();
    const ours = all.filter((k) => k.startsWith(PREFIX));
    if (ours.length) await AsyncStorage.multiRemove(ours);
  } catch {
    // ignore
  }
}

export const CACHE_TTL_MS = {
  api: 20_000,
  matches: 30_000,
  matchDetail: 60_000,
  announcements: 45_000,
  teamLists: 45_000,
  teamDetail: 60_000,
  posts: 30_000,
  short: 10_000,
} as const;