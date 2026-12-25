import { Platform } from 'react-native';

import { getFirebaseAuth } from './firebase';

interface ApiSuccess<T> {
  ok: true;
  data: T;
}

interface ApiFailure {
  ok: false;
  error?: {
    code?: string;
    message?: string;
  };
}

interface BackendSession {
  sessionToken: string;
  sessionExpiresInMs: number;
  profile: unknown | null;
}

interface CachedSession {
  uid: string;
  token: string;
  expiresAt: number;
  profile: unknown | null;
  profileAvailable: boolean;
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

let cachedSession: CachedSession | null = null;
let sessionRequest: { uid: string; promise: Promise<string> } | null = null;

function getBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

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
    throw new ApiClientError('The backend returned an invalid response.', 'invalid_response', response.status);
  }

  if (typeof payload === 'object' && payload !== null && 'ok' in payload) {
    const envelope = payload as ApiSuccess<T> | ApiFailure;
    if (response.ok && envelope.ok) return envelope.data;
    if (!envelope.ok) {
      throw new ApiClientError(
        envelope.error?.message ?? 'The backend request failed.',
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

async function createBackendSession(uid: string, forceFirebaseRefresh: boolean): Promise<string> {
  const user = getFirebaseAuth().currentUser;
  if (!user || user.uid !== uid) {
    cachedSession = null;
    throw new ApiClientError('Please sign in again to continue.', 'auth_required', 401);
  }

  const idToken = await user.getIdToken(forceFirebaseRefresh);
  const response = await fetchResponse(`${getBaseUrl()}/api/auth/session`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const session = await readApiData<BackendSession>(response);

  if (
    typeof session.sessionToken !== 'string' ||
    typeof session.sessionExpiresInMs !== 'number' ||
    !Number.isFinite(session.sessionExpiresInMs) ||
    session.sessionExpiresInMs <= 0 ||
    !('profile' in session)
  ) {
    throw new ApiClientError('The backend returned an invalid session.', 'invalid_session', response.status);
  }

  cachedSession = {
    uid,
    token: session.sessionToken,
    expiresAt: Date.now() + session.sessionExpiresInMs,
    profile: session.profile,
    profileAvailable: true,
  };
  return session.sessionToken;
}

async function getBackendSession(forceRefresh = false): Promise<string> {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    cachedSession = null;
    throw new ApiClientError('Please sign in to continue.', 'auth_required', 401);
  }

  if (
    !forceRefresh &&
    cachedSession?.uid === user.uid &&
    cachedSession.expiresAt > Date.now() + 30_000
  ) {
    return cachedSession.token;
  }

  if (sessionRequest?.uid === user.uid) return sessionRequest.promise;

  const promise = createBackendSession(user.uid, forceRefresh);
  sessionRequest = { uid: user.uid, promise };
  try {
    return await promise;
  } finally {
    if (sessionRequest?.promise === promise) sessionRequest = null;
  }
}

export function clearBackendSession(): void {
  cachedSession = null;
  sessionRequest = null;
}

export async function takeSessionProfile<T>(): Promise<
  { available: false } | { available: true; profile: T | null }
> {
  await getBackendSession();
  const user = getFirebaseAuth().currentUser;
  if (
    !user ||
    cachedSession?.uid !== user.uid ||
    !cachedSession.profileAvailable
  ) {
    return { available: false };
  }

  const profile = cachedSession.profile as T | null;
  cachedSession.profileAvailable = false;
  return { available: true, profile };
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    authenticated?: boolean;
  } = {},
): Promise<T> {
  const authenticated = options.authenticated !== false;
  const user = authenticated ? getFirebaseAuth().currentUser : null;
  const method = options.method ?? 'GET';
  const url = `${getBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  const send = async (token?: string) => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    return fetchResponse(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  };

  let token = authenticated ? await getBackendSession() : undefined;
  if (
    authenticated &&
    method !== 'GET' &&
    cachedSession &&
    cachedSession.uid === user?.uid
  ) {
    cachedSession.profileAvailable = false;
  }
  let response = await send(token);

  if (authenticated && response.status === 401 && user) {
    token = await getBackendSession(true);
    if (method !== 'GET' && cachedSession && cachedSession.uid === user.uid) {
      cachedSession.profileAvailable = false;
    }
    response = await send(token);
  }

  return readApiData<T>(response);
}
