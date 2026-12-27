/**
 * Admin API client — talks to the existing FFx Axis backend.
 * The session JWT is kept in localStorage (admin panel is a separate origin).
 */

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080').replace(
  /\/+$/,
  '',
);

const TOKEN_KEY = 'ffx-admin-session';

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; authenticated?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const authenticated = options.authenticated !== false;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (authenticated) {
    const token = getToken();
    if (!token) throw new ApiError('Please sign in.', 'auth_required', 401);
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError('Cannot reach the FFx Axis backend.', 'network_error', 0);
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError('The backend returned an invalid response.', 'invalid_response', response.status);
  }

  if (!response.ok || !payload.ok) {
    throw new ApiError(
      payload.error?.message ?? 'Request failed',
      payload.error?.code ?? 'request_failed',
      response.status,
    );
  }
  return payload.data as T;
}

/** Uploads product media to the backend, which forwards it to Cloudinary. */
async function uploadFile(file: File, type: 'image' | 'media'): Promise<{ url: string; publicId: string }> {
  const token = getToken();
  if (!token) throw new ApiError('Please sign in.', 'auth_required', 401);

  const form = new FormData();
  form.append('file', file);

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/admin/uploads/${type}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body: form,
    });
  } catch {
    throw new ApiError('Cannot reach the FFx Axis backend.', 'network_error', 0);
  }

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<{ url: string; publicId: string }> | null;
  if (!response.ok || !payload?.ok) {
    throw new ApiError(payload?.error?.message ?? 'Upload failed', payload?.error?.code ?? 'upload_failed', response.status);
  }
  return payload.data!;
}

export async function uploadImage(file: File): Promise<{ url: string; publicId: string }> {
  return uploadFile(file, 'image');
}

export async function uploadMedia(file: File): Promise<{ url: string; publicId: string }> {
  return uploadFile(file, 'media');
}
