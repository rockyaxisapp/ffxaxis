import type {
  EditableProfileFields,
  NearbyPlayerResult,
  PlayerSearchResult,
  PublicPlayerProfile,
  UserProfile,
} from '../types/user';
import type { RegisterInput } from '../types/auth';
import {
  ApiClientError,
  apiRequest,
  getApiBaseUrl,
  getSessionToken,
  getSessionUser,
  updateStoredUser,
} from './apiClient';

interface UserProfileResponse {
  user: Omit<UserProfile, 'createdAt' | 'updatedAt'> & {
    createdAt: string | null;
    updatedAt: string | null;
  };
}

export interface PrivateLocationStatus {
  enabled: boolean;
  /** Whether the user opts into appearing in Nearby Players results. */
  discoverable: boolean;
  accuracyMeters: number | null;
  updatedAt: string | null;
}

export const NEARBY_PLAYER_RADIUS_KM = 10;

function toDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function mapProfile(profile: UserProfileResponse['user']): UserProfile {
  return {
    ...profile,
    createdAt: toDate(profile.createdAt),
    updatedAt: toDate(profile.updatedAt),
  };
}

function profileInput(input: RegisterInput) {
  return {
    realName: input.realName,
    username: input.username,
    ign: input.ign,
    gameUid: input.gameUid,
    gameRegion: input.gameRegion,
    profileImageUrl: input.profileImageUrl ?? '',
  };
}

export class UsernameTakenError extends Error {
  constructor() {
    super('That username is already taken');
    this.name = 'UsernameTakenError';
  }
}

export class ProfileNotFoundError extends Error {
  constructor() {
    super('User profile was not found');
    this.name = 'ProfileNotFoundError';
  }
}

/** Reads only the authenticated user's profile through the backend API. */
export async function getUserProfile(): Promise<UserProfile | null> {
  try {
    const response = await apiRequest<UserProfileResponse>('/api/me');
    const profile = mapProfile(response.user);
    await updateStoredUser(profile);
    return profile;
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'profile_not_found') {
      return getSessionUser();
    }
    throw err;
  }
}

/** Registration username pre-check; the backend transaction remains authoritative. */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  const response = await apiRequest<{ available: boolean }>(
    `/api/usernames/${encodeURIComponent(username.trim())}/availability`,
    { authenticated: false },
  );
  return response.available;
}

/** Creates the authenticated user's profile and reserves the username atomically. */
export async function createUserProfile(input: RegisterInput): Promise<UserProfile> {
  try {
    const response = await apiRequest<UserProfileResponse>('/api/me/register', {
      method: 'POST',
      body: profileInput(input),
    });
    return mapProfile(response.user);
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'username_taken') {
      throw new UsernameTakenError();
    }
    throw err;
  }
}

/** Creates an incomplete server-owned profile for an interrupted registration. */
export async function createIncompleteProfile(): Promise<UserProfile> {
  const response = await apiRequest<UserProfileResponse>('/api/auth/incomplete', {
    method: 'POST',
  });
  return mapProfile(response.user);
}

/** Updates only fields allowed by the backend profile schema. */
export async function updateEditableProfile(
  fields: EditableProfileFields,
): Promise<UserProfile> {
  try {
    const response = await apiRequest<UserProfileResponse>('/api/me', {
      method: 'PATCH',
      body: fields,
    });
    const profile = mapProfile(response.user);
    await updateStoredUser(profile);
    return profile;
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'user_not_found') {
      throw new ProfileNotFoundError();
    }
    throw err;
  }
}

/** Reads the signed-in user's location-sharing status without returning coordinates. */
export async function getPrivateLocationStatus(): Promise<PrivateLocationStatus> {
  const response = await apiRequest<{ location: PrivateLocationStatus }>('/api/me/location');
  return response.location;
}

/** Saves exact coordinates through the authenticated, private location endpoint. */
export async function savePrivatePlayerLocation(location: {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}): Promise<PrivateLocationStatus> {
  const response = await apiRequest<{ location: PrivateLocationStatus }>('/api/me/location', {
    method: 'POST',
    body: location,
  });
  return response.location;
}

/** Removes the signed-in user's private location record. */
export async function removePrivatePlayerLocation(): Promise<void> {
  await apiRequest<{ removed: boolean }>('/api/me/location', { method: 'DELETE' });
}

/** Enables/disables Nearby Players discoverability for the saved location. */
export async function setNearbyDiscoverability(discoverable: boolean): Promise<PrivateLocationStatus> {
  const response = await apiRequest<{ location: PrivateLocationStatus }>('/api/me/location', {
    method: 'PATCH',
    body: { discoverable },
  });
  return response.location;
}

export interface NearbyPlayerPage {
  players: NearbyPlayerResult[];
  nextCursor: string | null;
}

/** Returns opt-in players within the fixed 10 km radius; never returns coordinates. */
export async function findNearbyPlayers(cursor?: string): Promise<NearbyPlayerPage> {
  const cursorParam = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return apiRequest<NearbyPlayerPage>(`/api/players/nearby${cursorParam}`);
}

/**
 * Low-read player search (username, game UID, IGN, real name).
 * Backed by indexed queries on `playerSearch` with cursor-based pages.
 */
export interface PlayerSearchPage {
  players: PlayerSearchResult[];
  nextCursor: string | null;
}

export async function searchPlayers(query: string, cursor?: string): Promise<PlayerSearchPage> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { players: [], nextCursor: null };
  const cursorParam = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
  return apiRequest<PlayerSearchPage>(
    `/api/players/search?q=${encodeURIComponent(trimmed)}${cursorParam}`,
  );
}

/** Public profile of another player (no email/contact/address/device details). */
export async function getPublicPlayerProfile(uid: string): Promise<PublicPlayerProfile> {
  const response = await apiRequest<{ player: PublicPlayerProfile }>(
    `/api/players/${encodeURIComponent(uid)}`,
  );
  return response.player;
}

/** Public profile + joined team summary + match participation counts. */
export async function getPublicProfileBundle(uid: string): Promise<import('../types/user').PublicProfileBundle> {
  return apiRequest<import('../types/user').PublicProfileBundle>(`/api/players/${encodeURIComponent(uid)}`);
}

/** Stores a push token on the authenticated profile through the backend. */
export async function addDeviceToken(token: string): Promise<void> {
  await apiRequest<{ saved: boolean }>('/api/me/device-token', {
    method: 'POST',
    body: { token },
  });
}

/** Creates a Google profile and chooses/reserves its username on the server. */
export async function createGoogleUserProfile(): Promise<UserProfile> {
  const response = await apiRequest<UserProfileResponse>('/api/me/google-profile', {
    method: 'POST',
  });
  return mapProfile(response.user);
}

/**
 * Uploads a profile picture to the backend (Cloudinary or local fallback) and
 * returns the public URL. Uses XMLHttpRequest for file:// parts on RN.
 */
export async function uploadProfileAvatar(file: { uri: string; name: string; type: string }): Promise<string> {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in to continue.');

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/api/me/avatar`);
    xhr.timeout = 60_000;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.onload = () => {
      let payload: {
        ok?: boolean;
        data?: { url?: unknown };
        error?: { message?: string };
      } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload?.ok) {
        const url = typeof payload.data?.url === 'string' ? payload.data.url.trim() : '';
        if (!/^https?:\/\/\S+$/i.test(url)) {
          reject(new Error('The server did not return a valid image URL.'));
          return;
        }
        resolve(url);
        return;
      }
      reject(new Error(
        payload && payload.ok === false
          ? payload.error?.message ?? `Photo upload failed (HTTP ${xhr.status}).`
          : `Photo upload failed (HTTP ${xhr.status}).`,
      ));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading your photo. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('Photo upload timed out. Check your connection and try again.'));

    const form = new FormData();
    form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    xhr.send(form);
  });
}
