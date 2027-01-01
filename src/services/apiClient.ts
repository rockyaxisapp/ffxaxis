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
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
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
    const cacheOptions = {
      ttlMs: CACHE_TTL_MS.api,
      persist: false,
    };
    const result = await cachedGet(key, fetchData, {
      ...cacheOptions,
      force: options.forceRefresh,
    });
    if (result.stale) {
      const fresh = await cachedGet(key, fetchData, { ...cacheOptions, force: true });
      return fresh.data;
    }
    return result.data;
  }

  const data = await fetchData();
  if (method !== 'GET') await invalidateApiCache(path);
  return data;
}
