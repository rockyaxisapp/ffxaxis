import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import {
  CACHE_TTL_MS,
  cachedGet,
  clearAllFrontendCache,
  invalidateCacheKey,
  invalidateCachePrefix,
  setCacheAccount,
} from './dataCache';
import type { UserProfile } from '../types/user';

interface ApiSuccess<T> {
  ok: true;
  data: T;
}

interface ApiFailure {
  ok: false;
  error?: {
    code?: string;
    message?: string;
    details?: { field?: string; message?: string }[];
  };
}

export interface BackendSession {
  sessionToken: string;
  sessionExpiresInMs: number;
  user: UserProfile;
}

interface StoredSession {
  token: string;
  expiresAt: number;
  user: UserProfile;
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

const SESSION_STORAGE_KEY = 'ffx.session.v1';

let session: StoredSession | null = null;
let restorePromise: Promise<void> | null = null;

function shouldCacheApiGet(path: string): boolean {
  const route = path.split('?')[0] ?? path;
  return !/\/(?:calls|messages|presence|location|nearby|receipts|active-call|credentials|availability|eligibility)(?:\/|$)/i.test(route);
}

/** Per-path cache TTL (ms): static content longer, fast-changing feeds shorter. */
function apiCacheTtlFor(path: string): number {
  const route = path.split('?')[0] ?? path;
  // Mostly-static (change only when an admin edits): store, categories, settings, announcements, teams lists.
  if (/\/api\/(sensi|esports\/categories|match-categories|settings|admin\/settings)/i.test(route)) return 5 * 60_000; // 5 min
  if (/\/api\/(community\/announcements|home|esports\/teams|matches)/i.test(route)) return 2 * 60_000; // 2 min
  if (/\/api\/(me|esports\/team\/me)/i.test(route)) return 20_000; // 20 s (own profile/team)
  return CACHE_TTL_MS.api;
}

async function invalidateApiCache(path: string): Promise<void> {
  const route = path.split('?')[0] ?? path;
  const segments = route.split('/').filter(Boolean);
  if (segments.length < 2) return;
  const featurePath = `/${segments.slice(0, 2).join('/')}`;
  await Promise.all([
    invalidateCacheKey(`api:${featurePath}`),
    invalidateCachePrefix(`api:${featurePath}/`),
    invalidateCacheKey('api:/api/home'),
  ]);
}

export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) {
    const baseUrl = configured.replace(/\/+$/, '');
    if (__DEV__ && Platform.OS === 'android') {
      return baseUrl.replace(
        /^(https?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/i,
        (_match: string, protocol: string) => `${protocol}10.0.2.2`,
      );
    }
    return baseUrl;
  }

  if (__DEV__) {
    if (Platform.OS === 'android') return 'http://10.0.2.2:8080';
    if (Platform.OS === 'ios' || Platform.OS === 'web') return 'http://localhost:8080';
  }

  throw new ApiClientError(
    'Backend URL is not configured. Set EXPO_PUBLIC_API_URL and restart the app.',
    'missing_api_url',
    0,
  );
}

async function fetchResponse(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiClientError(
      `Cannot reach the backend at ${url}. Check that it is running and EXPO_PUBLIC_API_URL is correct.`,
      'network_error',
      0,
    );
  }
}

async function readApiData<T>(response: Response): Promise<T> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError(
      'The backend returned an invalid response.',
      'invalid_response',
      response.status,
    );
  }

  if (typeof payload === 'object' && payload !== null && 'ok' in payload) {
    const envelope = payload as ApiSuccess<T> | ApiFailure;
    if (response.ok && envelope.ok) return envelope.data;
    if (!envelope.ok) {
      const details = envelope.error?.details?.filter(
        (detail): detail is { field: string; message: string } =>
          typeof detail.field === 'string' && typeof detail.message === 'string',
      ) ?? [];
      const detailMessage = details
        .map(({ field, message }) => `${field}: ${message}`)
        .join('; ');
      const message = envelope.error?.message ?? 'The backend request failed.';
      throw new ApiClientError(
        detailMessage ? `${message} (${detailMessage})` : message,
        envelope.error?.code ?? 'request_failed',
        response.status,
      );
    }
  }

  throw new ApiClientError(
    'The backend returned an unexpected response.',
    'invalid_response',
    response.status,
  );
}

/** Persists the backend session so the user stays signed in across launches. */
async function persistSession(next: StoredSession | null): Promise<void> {
  session = next;
  try {
    if (next) {
      await SecureStore.setItemAsync(SESSION_STORAGE_KEY, JSON.stringify(next));
    } else {
      await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
    }
  } catch {
    // Secure storage is unavailable (e.g. web); the in-memory session still works.
  }
}

/** Restores a persisted session once per app launch. */
export function restoreBackendSession(): Promise<void> {
  if (!restorePromise) {
    restorePromise = (async () => {
      try {
        const raw = await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<StoredSession>;
        if (
          typeof parsed.token === 'string' &&
          typeof parsed.expiresAt === 'number' &&
          parsed.expiresAt > Date.now() &&
          parsed.user
        ) {
          session = parsed as StoredSession;
          setCacheAccount(session.user.uid);
        } else {
          await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY).catch(() => undefined);
        }
      } catch {
        // Corrupt or unavailable storage — treat as signed out.
      }
    })();
  }
  return restorePromise;
}

/** Current in-memory session (after [restoreBackendSession] has run). */
export function getStoredSession(): StoredSession | null {
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    void persistSession(null);
    return null;
  }
  return session;
}

export function getSessionToken(): string | null {
  return getStoredSession()?.token ?? null;
}

export function getSessionUser(): UserProfile | null {
  return getStoredSession()?.user ?? null;
}

/** Saves a freshly issued session (from login/register/session exchange). */
export async function setBackendSession(issued: BackendSession): Promise<void> {
  await persistSession({
    token: issued.sessionToken,
    expiresAt: Date.now() + issued.sessionExpiresInMs,
    user: issued.user,
  });
  // Scope the frontend data cache to the signed-in account.
  setCacheAccount(issued.user.uid);
}

/** Drops the local session. */
export async function clearBackendSession(): Promise<void> {
  await persistSession(null);
  // Account switching / logout must not expose the previous account's cache.
  setCacheAccount(null);
  await clearAllFrontendCache().catch(() => undefined);
}

/** Replaces the cached profile after a profile update. */
export async function updateStoredUser(user: UserProfile): Promise<void> {
  if (!session) return;
  await persistSession({ ...session, user });
}

/**
 * Authenticated request to the backend API. Uses the backend session JWT;
 * never touches Firebase client SDKs.
 */
export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    authenticated?: boolean;
    cache?: boolean;
    forceRefresh?: boolean;
  } = {},
): Promise<T> {
  const authenticated = options.authenticated !== false;
  const method = options.method ?? 'GET';
  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (authenticated) {
    const token = getSessionToken();
    if (!token) {
      throw new ApiClientError('Please sign in to continue.', 'auth_required', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const fetchData = async () => {
    const response = await fetchResponse(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    return readApiData<T>(response);
  };

  if (method === 'GET' && options.cache !== false && shouldCacheApiGet(path)) {
    const key = `api:${path.startsWith('/') ? path : `/${path}`}`;
    // TTL by data class: mostly-static content (store, announcements, teams,
    // categories, settings) is cached much longer than fast-changing feeds.
    const ttlMs = apiCacheTtlFor(path);
    const cacheOptions = {
      ttlMs,
      persist: true,
    };
    const result = await cachedGet(key, fetchData, {
      ...cacheOptions,
      force: options.forceRefresh,
    });
    // Stale-but-present data is served immediately; refresh runs in background
    // (cachedGet already kicks one off) — don't block the UI on a network round-trip.
    return result.data;
  }

  const data = await fetchData();
  if (method !== 'GET') await invalidateApiCache(path);
  return data;
}
