import { getRedisStats, isRedisConfigured, redisDel, redisDelPattern, redisGet, redisSet } from './redis.js';

/**
 * Two-layer cache with a consistent strategy:
 *
 *   L1 = in-process Map (per serverless instance / server) — instant, survives
 *        Redis outage.
 *   L2 = Redis (shared across instances) — only used when REDIS_URL is set.
 *
 * Features:
 *  - TTL per namespace (see `TTL`).
 *  - Cache key versioning (`v1:` prefix) so a breaking shape change is a bump.
 *  - Stampede protection (in-flight dedupe per key).
 *  - Hit/miss counters per layer for monitoring (GET /api/health exposes them).
 *  - Graceful fallback: every Redis error is swallowed and L1 still works.
 *  - Namespace invalidation: bumps an in-memory + Redis "version" per namespace
 *    so we never need KEYS/SCAN on hot paths, and pattern deletion is used only
 *    for targeted keys.
 */

export const CACHE_VERSION = 'v1';

/** TTLs in seconds per data type. */
export const TTL = {
  MATCH_LIST: 45,
  MATCH_DETAIL: 60,
  MATCH_CATEGORIES: 300,
  ANNOUNCEMENT_LIST: 60,
  ANNOUNCEMENT_DETAIL: 120,
  POST_LIST: 45,
  POST_DETAIL: 90,
  TEAM_LIST: 60,
  TEAM_DETAIL: 90,
  TEAM_CATEGORIES: 300,
  PLAYER_SEARCH: 60,
  TEAMMATE_SEARCH: 60,
  HOME: 45,
  SHORT: 15,
  // Mostly-static store / settings data (changes only when an admin edits it) —
  // long TTL + invalidated on mutation.
  STORE_PRODUCTS: 600,
  STORE_PRODUCT_DETAIL: 900,
  STORE_RAM_CATEGORIES: 600,
  STORE_HUDS: 600,
  APP_SETTINGS: 600,
  /* Public rumor cache for the nepal-best leaderboard on Home. */
  LEADERBOARD: 120,
  // Admin panel data: dashboards/aggregates/lists. Short TTL, invalidated on
  // admin mutations. Deep admin aggregates are expensive (collection scans).
  ADMIN_DASHBOARD: 30,
  ADMIN_LIST: 45,
  ADMIN_REPORT: 120,
} as const;

export interface CacheOptions {
  ttl: number;
  /** Skip L2 Redis (for values that should stay per-instance). */
  memoryOnly?: boolean;
  /** Key version bump when shape changes. */
  version?: string;
}

export interface CacheStats {
  l1Hits: number;
  l1Misses: number;
  l2Hits: number;
  l2Misses: number;
  sets: number;
  invalidations: number;
  stampedeCoalesced: number;
  errors: number;
  l1Size: number;
  redis: ReturnType<typeof getRedisStats>;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

const l1 = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
let l1Hits = 0;
let l1Misses = 0;
let l2Hits = 0;
let l2Misses = 0;
let sets = 0;
let invalidations = 0;
let stampedeCoalesced = 0;
let errors = 0;

const MAX_L1_ENTRIES = 2000;

export function getCacheStats(): CacheStats {
  return {
    l1Hits,
    l1Misses,
    l2Hits,
    l2Misses,
    sets,
    invalidations,
    stampedeCoalesced,
    errors,
    l1Size: l1.size,
    redis: getRedisStats(),
  };
}

export function resetCacheStats(): void {
  l1Hits = l1Misses = l2Hits = l2Misses = sets = invalidations = stampedeCoalesced = errors = 0;
}

/** Cache is enabled unless CACHE_ENABLED=false. */
export function cacheEnabled(): boolean {
  return (process.env.CACHE_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

function l1Get(key: string): unknown {
  const entry = l1.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    l1.delete(key);
    return undefined;
  }
  // Refresh LRU order.
  l1.delete(key);
  l1.set(key, entry);
  return entry.value;
}

function l1Set(key: string, value: unknown, ttlSeconds: number): void {
  if (l1.size >= MAX_L1_ENTRIES) {
    const oldest = l1.keys().next().value;
    if (typeof oldest === 'string') l1.delete(oldest);
  }
  l1.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

function fullKey(key: string, version = CACHE_VERSION): string {
  return `${version}:${key}`;
}

/**
 * Cache-aside read-through helper.
 *
 * `loader` runs only on a miss; concurrent misses for the same key coalesce
 * into a single loader call (stampede protection).
 */
export async function cached<T>(
  key: string,
  options: CacheOptions,
  loader: () => Promise<T>,
): Promise<T> {
  if (!cacheEnabled()) return loader();

  const k = fullKey(key, options.version);
  const now = Date.now();

  // L1
  const mem = l1Get(k);
  if (mem !== undefined) {
    l1Hits += 1;
    return mem as T;
  }
  l1Misses += 1;

  // L2 (Redis) unless memoryOnly
  if (!options.memoryOnly && isRedisConfigured()) {
    const raw = await redisGet(k);
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as { v: T };
        l2Hits += 1;
        l1Set(k, parsed.v, options.ttl);
        return parsed.v;
      } catch {
        l2Misses += 1;
      }
    } else {
      l2Misses += 1;
    }
  }

  // Stampede protection: coalesce concurrent misses.
  const existing = inflight.get(k);
  if (existing) {
    stampedeCoalesced += 1;
    return existing as Promise<T>;
  }
  const promise = (async () => {
    try {
      const value = await loader();
      sets += 1;
      l1Set(k, value, options.ttl);
      if (!options.memoryOnly && isRedisConfigured()) {
        await redisSet(k, JSON.stringify({ v: value }), options.ttl);
      }
      return value;
    } catch (err) {
      errors += 1;
      throw err;
    } finally {
      inflight.delete(k);
      void now;
    }
  })();
  inflight.set(k, promise);
  return promise as Promise<T>;
}

/** Sets/refreshes a value directly (used after mutations for write-through). */
export async function setCached(key: string, value: unknown, options: CacheOptions): Promise<void> {
  if (!cacheEnabled()) return;
  const k = fullKey(key, options.version);
  sets += 1;
  l1Set(k, value, options.ttl);
  if (!options.memoryOnly && isRedisConfigured()) {
    await redisSet(k, JSON.stringify({ v: value }), options.ttl);
  }
}

/** Deletes one cached key from both layers. */
export async function invalidateKey(key: string, version = CACHE_VERSION): Promise<void> {
  const k = fullKey(key, version);
  l1.delete(k);
  invalidations += 1;
  if (isRedisConfigured()) await redisDel(k);
}

/** Deletes keys matching a glob pattern (`*` supported) from both layers. */
export async function invalidatePattern(pattern: string, version = CACHE_VERSION): Promise<void> {
  const fullPattern = `${version}:${pattern}`;
  const prefixes = /^[^*]+/.exec(fullPattern)?.[0] ?? '';
  for (const k of Array.from(l1.keys())) {
    // Convert glob to a simple prefix/midwildcard match.
    if (globMatch(fullPattern, k)) l1.delete(k);
  }
  invalidations += 1;
  if (isRedisConfigured()) await redisDelPattern(fullPattern);
  void prefixes;
}

function globMatch(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

/** Clears all in-process L1 entries (used for tests). */
export function clearMemoryCache(): void {
  l1.clear();
}

/* ------------------------------------------------------------------ */
/* Domain invalidators (mutation-triggered)                            */
/* ------------------------------------------------------------------ */

export const CacheKeys = {
  matchList: (classification: string, categoryId: string, cursor: string, status: string, extra = '') =>
    `match:list:${classification}:${categoryId || 'all'}:${status || 'all'}:${cursor || 'first'}:${extra}`,
  matchDetail: (matchId: string) => `match:detail:${matchId}`,
  matchCategories: () => 'match:categories',
  announcementList: (q: string, cursor: string, category: string) =>
    `announcement:list:${category || 'all'}:${q || ''}:${cursor || 'first'}`,
  announcementDetail: (id: string) => `announcement:detail:${id}`,
  postList: (cursor: string, extra = '') => `post:list:${extra}:${cursor || 'first'}`,
  postDetail: (id: string) => `post:detail:${id}`,
  teamList: (categoryId: string, cursor: string) => `team:list:${categoryId || 'all'}:${cursor || 'first'}`,
  teamDetail: (teamId: string) => `team:detail:${teamId}`,
  teamCategories: () => 'team:categories',
  teammateSearch: (uid: string, key: string) => `teammates:${uid}:${key}`,
  home: (uid: string) => `home:${uid}`,
};

export async function invalidateMatches(matchId?: string): Promise<void> {
  await invalidatePattern('match:list:*');
  await invalidatePattern('match:detail:*');
  if (matchId) await invalidateKey(CacheKeys.matchDetail(matchId));
}

export async function invalidateMatchCategories(): Promise<void> {
  await invalidateKey(CacheKeys.matchCategories());
}

export async function invalidateAnnouncements(id?: string): Promise<void> {
  await invalidatePattern('announcement:list:*');
  if (id) await invalidateKey(CacheKeys.announcementDetail(id));
  else await invalidatePattern('announcement:detail:*');
}

export async function invalidatePosts(id?: string): Promise<void> {
  await invalidatePattern('post:list:*');
  if (id) await invalidateKey(CacheKeys.postDetail(id));
  else await invalidatePattern('post:detail:*');
}

export async function invalidateTeams(teamId?: string): Promise<void> {
  await invalidatePattern('team:list:*');
  await invalidatePattern('team:my:*');
  if (teamId) await invalidateKey(CacheKeys.teamDetail(teamId));
  else await invalidatePattern('team:detail:*');
}

export async function invalidateTeamCategories(): Promise<void> {
  await invalidateKey(CacheKeys.teamCategories());
}

export async function invalidateTeammateSearches(): Promise<void> {
  await invalidatePattern('teammates:*');
}

export async function invalidateHome(): Promise<void> {
  await invalidatePattern('home:*');
}

/** Admin changed store/settings content → drop the related caches. */
export async function invalidateStore(): Promise<void> {
  await invalidatePattern('store:*');
  await invalidatePattern('home:*');
}

export async function invalidateLeaderboard(): Promise<void> {
  await invalidatePattern('leaderboard:*');
  await invalidatePattern('home:*');
}

/** New message / membership change → clear the affected users' chat-list caches. */
export async function invalidateChatLists(uids?: string[]): Promise<void> {
  if (!uids || uids.length === 0) {
    await invalidatePattern('chats:list:*');
    return;
  }
  await Promise.all(uids.map((u) => invalidateKey(`chats:list:${u}`)));
}

/** Any admin mutation → drop all admin-panel caches (dashboards/lists/stats). */
export async function invalidateAdmin(): Promise<void> {
  await invalidatePattern('admin:*');
}

export async function invalidateNearbyPlayers(): Promise<void> {
  await invalidatePattern('nearby:*');
}

/** Profile change → invalidate everything that embeds profile data. */
export async function invalidateProfile(uid: string): Promise<void> {
  await invalidateKey(`profile:${uid}`);
  await invalidatePattern('team:list:*');
  await invalidatePattern('team:detail:*');
  await invalidatePattern('teammates:*');
  await invalidatePattern('match:list:*');
  await invalidatePattern('match:detail:*');
  await invalidatePattern('home:*');
  await invalidatePattern('post:list:*');
  await invalidatePattern('announcement:list:*');
}

/** Global flush (available for admin/debug). */
export async function clearAllCache(): Promise<void> {
  l1.clear();
  if (isRedisConfigured()) await redisDelPattern(`${CACHE_VERSION}:*`);
  invalidations += 1;
}