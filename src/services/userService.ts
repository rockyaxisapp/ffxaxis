import type { EditableProfileFields, UserProfile } from '../types/user';
import type { RegisterInput } from '../types/auth';
import {
  ApiClientError,
  apiRequest,
  getSessionUser,
  updateStoredUser,
} from './apiClient';

interface UserProfileResponse {
  user: Omit<UserProfile, 'createdAt' | 'updatedAt'> & {
    createdAt: string | null;
    updatedAt: string | null;
  };
}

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
