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

let currentAccount: string | null = null;

/** Called by the auth layer when the signed-in user changes (null on logout). */
export function setCacheAccount(uid: string | null): void {
  if (uid === currentAccount) return;
  currentAccount = uid;
  // Drop in-memory entries that belong to a different account.
  for (const [key, entry] of memory.entries()) {
    if (entry.account && entry.account !== uid) memory.delete(key);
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

async function writePersisted<T>(scoped: string, entry: CacheEntry<T>): Promise<void> {
  try {
    await AsyncStorage.setItem(storageKey(scoped), JSON.stringify(entry));
  } catch {
    // AsyncStorage may be unavailable — memory cache still works.
  }
  if (memory.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (typeof oldest === 'string') memory.delete(oldest);
  }
  memory.set(scoped, entry as CacheEntry);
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

  if (!options.force) {
    const memEntry = memory.get(scoped) as CacheEntry<T> | undefined;
    const persisted = memEntry ?? (options.persist === false ? null : await readPersisted<T>(scoped));
    if (persisted) {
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
  const promise = (async () => {
    try {
      const data = await fetcher();
      const entry: CacheEntry<T> = {
        value: data,
        expiresAt: Date.now() + ttlMs,
        fetchedAt: Date.now(),
        account: currentAccount,
      };
      if (persist) await writePersisted(scoped, entry);
      else memory.set(scoped, entry as CacheEntry);
      return data;
    } finally {
      inflight.delete(scoped);
    }
  })();
  inflight.set(scoped, promise);
  return promise;
}

/** Removes one key from memory + storage. */
export async function invalidateCacheKey(key: string): Promise<void> {
  const scoped = scopedKey(key);
  memory.delete(scoped);
  try {
    await AsyncStorage.removeItem(storageKey(scoped));
  } catch {
    // ignore
  }
}

/** Removes all keys whose (account-scoped) name starts with the given prefix. */
export async function invalidateCachePrefix(prefix: string): Promise<void> {
  const scopedPrefix = scopedKey(prefix);
  for (const k of Array.from(memory.keys())) {
    if (k.startsWith(scopedPrefix)) memory.delete(k);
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
  matches: 30_000,
  matchDetail: 60_000,
  announcements: 45_000,
  teamLists: 45_000,
  teamDetail: 60_000,
  posts: 30_000,
  short: 10_000,
} as const;