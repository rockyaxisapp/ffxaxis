import { createClient, type RedisClientType } from 'redis';

/**
 * Optional Redis connection manager.
 *
 *  - Reads REDIS_URL from the environment (never hardcoded).
 *  - Lazily connects on first use; if REDIS_URL is missing or Redis is down,
 *    every operation resolves to a graceful no-op so the backend keeps working
 *    (in-process memory cache is the fallback layer in `cache.ts`).
 *  - Reconnects automatically with backoff.
 *  - Tracks basic stats (commands, errors, connection state) for monitoring.
 */

export interface RedisStats {
  configured: boolean;
  connected: boolean;
  commands: number;
  errors: number;
  lastError: string | null;
}

let client: RedisClientType | null = null;
let connecting: Promise<RedisClientType | null> | null = null;
let connected = false;
let commands = 0;
let errors = 0;
let lastError: string | null = null;
let loggedMissing = false;

const stats: RedisStats = {
  configured: false,
  connected: false,
  commands: 0,
  errors: 0,
  lastError: null,
};

function redisUrl(): string | null {
  const url = (process.env.REDIS_URL ?? '').trim();
  return url.length > 0 ? url : null;
}

export function isRedisConfigured(): boolean {
  return redisUrl() !== null;
}

export function getRedisStats(): RedisStats {
  stats.configured = isRedisConfigured();
  stats.connected = connected;
  stats.commands = commands;
  stats.errors = errors;
  stats.lastError = lastError;
  return { ...stats };
}

async function connect(): Promise<RedisClientType | null> {
  const url = redisUrl();
  if (!url) {
    if (!loggedMissing) {
      loggedMissing = true;
      console.log('[redis] REDIS_URL not set — using in-memory cache fallback');
    }
    return null;
  }
  if (client && connected) return client;
  if (connecting) return connecting;

  connecting = (async () => {
    try {
      const c = createClient({ url }) as RedisClientType;
      c.on('error', (err: unknown) => {
        errors += 1;
        lastError = err instanceof Error ? err.message : String(err);
        // Avoid log spam: only log the first few errors.
        if (errors <= 3) console.warn('[redis] error:', lastError);
      });
      c.on('ready', () => {
        connected = true;
        console.log('[redis] connected');
      });
      c.on('end', () => {
        connected = false;
      });
      c.on('reconnecting', () => {
        connected = false;
      });
      await c.connect();
      client = c;
      connected = true;
      return c;
    } catch (err) {
      errors += 1;
      lastError = err instanceof Error ? err.message : String(err);
      console.warn('[redis] connection failed — falling back to memory:', lastError);
      connected = false;
      return null;
    } finally {
      connecting = null;
    }
  })();

  return connecting;
}

/** Returns a connected client, or null when Redis is unavailable/unconfigured. */
export async function getRedis(): Promise<RedisClientType | null> {
  try {
    return await connect();
  } catch {
    return null;
  }
}

export async function redisGet(key: string): Promise<string | null> {
  const c = await getRedis();
  if (!c) return null;
  try {
    commands += 1;
    const value = await c.get(key);
    return typeof value === 'string' ? value : null;
  } catch (err) {
    errors += 1;
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export async function redisSet(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  const c = await getRedis();
  if (!c) return false;
  try {
    commands += 1;
    if (ttlSeconds > 0) await c.set(key, value, { EX: ttlSeconds });
    else await c.set(key, value);
    return true;
  } catch (err) {
    errors += 1;
    lastError = err instanceof Error ? err.message : String(err);
    return false;
  }
}

export async function redisDel(...keys: string[]): Promise<number> {
  const c = await getRedis();
  if (!c || keys.length === 0) return 0;
  try {
    commands += 1;
    return await c.del(keys);
  } catch (err) {
    errors += 1;
    lastError = err instanceof Error ? err.message : String(err);
    return 0;
  }
}

export async function redisIncr(key: string): Promise<number> {
  const c = await getRedis();
  if (!c) return 0;
  try {
    commands += 1;
    return await c.incr(key);
  } catch {
    return 0;
  }
}

/** Deletes keys matching a pattern using SCAN (safe for production, no KEYS). */
export async function redisDelPattern(pattern: string): Promise<number> {
  const c = await getRedis();
  if (!c) return 0;
  let deleted = 0;
  try {
    for await (const key of c.scanIterator({ MATCH: pattern, COUNT: 200 })) {
      commands += 1;
      await c.del(key);
      deleted += 1;
    }
  } catch (err) {
    errors += 1;
    lastError = err instanceof Error ? err.message : String(err);
  }
  return deleted;
}

/** Graceful shutdown used by the server entrypoint. */
export async function closeRedis(): Promise<void> {
  if (!client) return;
  try {
    await client.quit();
  } catch {
    // ignore
  }
  client = null;
  connected = false;
}