import { randomInt } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import { syncPlayerSearch } from './player_search.js';
import type {
  CreateUserProfileInput,
  PreciseLocationInput,
  UpdateProfileInput,
} from '../schemas/auth_schemas.js';

export type UserRole = 'user' | 'admin' | 'moderator';
export type AuthProvider = 'google' | 'password' | 'unknown';

export interface SocialLinks {
  youtube: string;
  youtubeHandle: string;
  tiktok: string;
  tiktokHandle: string;
  facebook: string;
  facebookHandle: string;
  instagram: string;
  instagramHandle: string;
  twitter: string;
  discord: string;
}

const EMPTY_SOCIALS: SocialLinks = {
  youtube: '',
  youtubeHandle: '',
  tiktok: '',
  tiktokHandle: '',
  facebook: '',
  facebookHandle: '',
  instagram: '',
  instagramHandle: '',
  twitter: '',
  discord: '',
};

function mapSocials(value: unknown): SocialLinks {
  const data = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const str = (key: keyof SocialLinks) => String(data[key] ?? '');
  return {
    youtube: str('youtube'),
    youtubeHandle: str('youtubeHandle'),
    tiktok: str('tiktok'),
    tiktokHandle: str('tiktokHandle'),
    facebook: str('facebook'),
    facebookHandle: str('facebookHandle'),
    instagram: str('instagram'),
    instagramHandle: str('instagramHandle'),
    twitter: str('twitter'),
    discord: str('discord'),
  };
}

export interface UserProfile {
  uid: string;
  email: string;
  realName: string;
  displayName: string;
  username: string;
  ign: string;
  gameUid: string;
  gameRegion: string;
  gameLevel: string;
  gender: string;
  profileImageUrl: string;
  photoUrl: string;
  role: UserRole;
  bio: string;
  country: string;
  language: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  socials: SocialLinks;
  deviceName: string;
  provider: AuthProvider;
  createdAt: string | null;
  updatedAt: string | null;
  isActive: boolean;
  profileCompleted: boolean;
  customHud?: string;
}

const USERS = 'users';
const USERNAMES = 'usernames';
export const PRIVATE_PLAYER_LOCATIONS = 'privatePlayerLocations';

export interface PrivateLocationStatus {
  enabled: boolean;
  discoverable: boolean;
  accuracyMeters: number | null;
  updatedAt: string | null;
}

/** Rounds coordinates to ~1 km grid for privacy-preserving discovery (never exact GPS). */
export function approximateCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function mapProvider(value: unknown): AuthProvider {
  if (value === 'google' || value === 'google.com') return 'google';
  if (value === 'password') return 'password';
  return 'unknown';
}

function mapProfile(uid: string, data: Record<string, unknown>): UserProfile {
  const realName = String(data.realName ?? data.displayName ?? '');
  const profileImageUrl = String(data.profileImageUrl ?? data.photoUrl ?? '');

  return {
    uid,
    email: String(data.email ?? ''),
    realName,
    displayName: realName,
    username: String(data.username ?? ''),
    ign: String(data.ign ?? ''),
    gameUid: String(data.gameUid ?? ''),
    gameRegion: String(data.gameRegion ?? ''),
    gameLevel: String(data.gameLevel ?? ''),
    gender: String(data.gender ?? 'Prefer not to say'),
    profileImageUrl,
    photoUrl: profileImageUrl,
    role:
      data.role === 'admin' || data.role === 'moderator' ? data.role : 'user',
    bio: String(data.bio ?? ''),
    country: String(data.country ?? ''),
    language: String(data.language ?? ''),
    address: String(data.address ?? ''),
    contactPhone: String(data.contactPhone ?? ''),
    contactEmail: String(data.contactEmail ?? ''),
    socials: mapSocials(data.socials),
    deviceName: String(data.deviceName ?? ''),
    customHud: String(data.customHud ?? ''),
    provider: mapProvider(data.provider),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    isActive: data.isActive !== false,
    profileCompleted: data.profileCompleted === true,
  };
}

function userRef(uid: string) {
  return firestore().collection(USERS).doc(uid);
}

function privateLocationRef(uid: string) {
  return firestore().collection(PRIVATE_PLAYER_LOCATIONS).doc(uid);
}

export async function getPrivateLocationStatus(uid: string): Promise<PrivateLocationStatus> {
  const snapshot = await privateLocationRef(uid).get();
  if (!snapshot.exists) {
    return { enabled: false, discoverable: false, accuracyMeters: null, updatedAt: null };
  }

  const data = snapshot.data() ?? {};
  return {
    enabled: true,
    // Legacy docs without a flag stay discoverable so existing users aren't silently hidden.
    discoverable: data.discoverable !== false,
    accuracyMeters: typeof data.accuracyMeters === 'number' ? data.accuracyMeters : null,
    updatedAt: toIso(data.updatedAt),
  };
}

export async function savePrivatePlayerLocation(
  uid: string,
  location: PreciseLocationInput,
): Promise<PrivateLocationStatus> {
  // Store APPROXIMATE coordinates for discovery only; exact GPS is never persisted
  // or exposed. `discoverable` defaults to true when a user actively saves a location.
  await privateLocationRef(uid).set({
    latitude: approximateCoordinate(location.latitude),
    longitude: approximateCoordinate(location.longitude),
    accuracyMeters: location.accuracyMeters,
    discoverable: location.discoverable !== false,
    // Numeric client timestamp (millis). Avoids serverTimestamp placeholder values in
    // cursor pagination comparisons, which caused Firestore "index" errors.
    updatedAt: Timestamp.now(),
  });
  return getPrivateLocationStatus(uid);
}

/** Toggles Nearby Players discoverability without changing the saved approximate location. */
export async function setNearbyDiscoverability(uid: string, discoverable: boolean): Promise<PrivateLocationStatus> {
  const ref = privateLocationRef(uid);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new ApiError(409, 'location_required', 'Save your location before changing discoverability.');
  }
  await ref.update({ discoverable });
  return getPrivateLocationStatus(uid);
}

export async function removePrivatePlayerLocation(uid: string): Promise<void> {
  await privateLocationRef(uid).delete();
}

function usernameRef(username: string) {
  return firestore().collection(USERNAMES).doc(username.trim().toLowerCase());
}

function usernameTaken(): ApiError {
  return new ApiError(409, 'username_taken', 'That username is already taken');
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snapshot = await userRef(uid).get();
  if (!snapshot.exists) return null;
  return mapProfile(uid, snapshot.data() ?? {});
}

/**
 * Retained for the legacy backend auth endpoints. New app flows exchange a
 * Firebase token for a backend session and explicitly complete their profile.
 */
export async function ensureUserProfile(params: {
  uid: string;
  email: string | undefined;
  displayName: string | undefined;
  photoUrl?: string | undefined;
  provider?: string | undefined;
}): Promise<UserProfile> {
  const ref = userRef(params.uid);
  const snapshot = await ref.get();
  const existing = snapshot.data();
  const incomingProvider = mapProvider(params.provider);

  if (!snapshot.exists) {
    const now = FieldValue.serverTimestamp();
    await firestore().runTransaction(async (transaction) => {
      const current = await transaction.get(ref);
      if (current.exists) return;
      transaction.create(ref, {
        uid: params.uid,
        email: params.email ?? '',
        realName: params.displayName ?? '',
        displayName: params.displayName ?? '',
        username: '',
        ign: '',
        gameUid: '',
        gameRegion: '',
        profileImageUrl: params.photoUrl ?? '',
        photoUrl: params.photoUrl ?? '',
        provider: incomingProvider,
        role: 'user',
        bio: '',
        gender: 'Prefer not to say',
        createdAt: now,
        updatedAt: now,
        isActive: true,
        profileCompleted: false,
      });
    });
  } else {
    const updates: Record<string, unknown> = {};
    if (params.email && existing?.email !== params.email) updates.email = params.email;
    if (params.displayName && existing?.realName !== params.displayName) {
      updates.realName = params.displayName;
      updates.displayName = params.displayName;
    }
    if (params.photoUrl && existing?.profileImageUrl !== params.photoUrl) {
      updates.profileImageUrl = params.photoUrl;
      updates.photoUrl = params.photoUrl;
    }
    if (incomingProvider !== 'unknown' && existing?.provider !== incomingProvider) {
      updates.provider = incomingProvider;
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = FieldValue.serverTimestamp();
      await ref.set(updates, { merge: true });
    }
  }

  const profile = await getUserProfile(params.uid);
  if (!profile) throw new Error('User profile could not be loaded after creation');
  return profile;
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const snapshot = await usernameRef(username).get();
  return !snapshot.exists;
}

export async function createUserProfile(
  uid: string,
  email: string,
  input: CreateUserProfileInput,
): Promise<UserProfile> {
  const normalizedUsername = input.username.trim().toLowerCase();
  const profileRef = userRef(uid);
  const nameRef = usernameRef(normalizedUsername);
  const db = firestore();

  await db.runTransaction(async (transaction) => {
    const [profileSnapshot, usernameSnapshot] = await Promise.all([
      transaction.get(profileRef),
      transaction.get(nameRef),
    ]);
    const current = profileSnapshot.data();

    if (usernameSnapshot.exists && usernameSnapshot.data()?.uid !== uid) {
      throw usernameTaken();
    }

    if (profileSnapshot.exists && current?.profileCompleted === true) {
      if (String(current.username ?? '').toLowerCase() !== normalizedUsername) {
        throw new ApiError(409, 'profile_already_completed', 'This profile is already complete');
      }
      return;
    }

    const now = FieldValue.serverTimestamp();
    transaction.set(
      nameRef,
      {
        uid,
        username: normalizedUsername,
        createdAt: current?.username === normalizedUsername
          ? current.createdAt ?? now
          : now,
      },
      { merge: true },
    );
    transaction.set(
      profileRef,
      {
        uid,
        email,
        realName: input.realName,
        displayName: input.realName,
        username: normalizedUsername,
        ign: input.ign,
        gameUid: input.gameUid,
        gameRegion: input.gameRegion,
        gameLevel: input.gameLevel ?? '',
        gender: current?.gender ?? 'Prefer not to say',
        profileImageUrl: input.profileImageUrl,
        photoUrl: input.profileImageUrl,
        role: current?.role ?? 'user',
        bio: String(current?.bio ?? ''),
        provider: current?.provider ?? 'unknown',
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
        isActive: current?.isActive !== false,
        profileCompleted: true,
      },
      { merge: true },
    );
  });

  const profile = await getUserProfile(uid);
  if (!profile) throw new Error('User profile could not be loaded after registration');
  await syncPlayerSearch({
    uid,
    username: profile.username,
    realName: profile.realName,
    ign: profile.ign,
    gameUid: profile.gameUid,
    gameLevel: profile.gameLevel,
    gameRegion: profile.gameRegion,
    avatar: profile.profileImageUrl,
    gender: profile.gender,
  });
  return profile;
}

export async function createIncompleteProfile(
  uid: string,
  email: string,
): Promise<UserProfile> {
  const ref = userRef(uid);
  await firestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists) return;

    const now = FieldValue.serverTimestamp();
    transaction.create(ref, {
      uid,
      email,
      realName: '',
      displayName: '',
      username: '',
      ign: '',
      gameUid: '',
      gameRegion: '',
      profileImageUrl: '',
      photoUrl: '',
      role: 'user',
      bio: '',
      gender: 'Prefer not to say',
      provider: 'unknown',
      createdAt: now,
      updatedAt: now,
      isActive: true,
      profileCompleted: false,
    });
  });

  const profile = await getUserProfile(uid);
  if (!profile) throw new Error('Incomplete profile could not be loaded after creation');
  return profile;
}

function usernameBase(displayName: string, email: string): string {
  const raw = (displayName || email.split('@')[0] || 'player')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const prefixed = /^[a-z]/.test(raw) ? raw : `player${raw}`;
  const padded = prefixed.length >= 4 ? prefixed : `${prefixed}player`;
  return padded.slice(0, 20);
}

export async function createGoogleUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
}): Promise<UserProfile> {
  const existing = await getUserProfile(params.uid);
  if (existing) return existing;

  const base = usernameBase(params.displayName, params.email);
  const profileRef = userRef(params.uid);
  const db = firestore();

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const suffix = attempt === 0 ? '' : String(randomInt(1000, 10000));
    const candidate = `${base.slice(0, 20 - suffix.length)}${suffix}`;
    const nameRef = usernameRef(candidate);

    try {
      await db.runTransaction(async (transaction) => {
        const [profileSnapshot, usernameSnapshot] = await Promise.all([
          transaction.get(profileRef),
          transaction.get(nameRef),
        ]);
        if (profileSnapshot.exists) return;
        if (usernameSnapshot.exists) throw usernameTaken();

        const now = FieldValue.serverTimestamp();
        transaction.create(nameRef, {
          uid: params.uid,
          username: candidate,
          createdAt: now,
        });
        transaction.create(profileRef, {
          uid: params.uid,
          email: params.email,
          realName: params.displayName,
          displayName: params.displayName,
          username: candidate,
          ign: '',
          gameUid: '',
          gameRegion: '',
          profileImageUrl: params.photoUrl,
          photoUrl: params.photoUrl,
          role: 'user',
          bio: '',
          gender: 'Prefer not to say',
          provider: 'google',
          createdAt: now,
          updatedAt: now,
          isActive: true,
          profileCompleted: true,
        });
      });

      const profile = await getUserProfile(params.uid);
      if (!profile) throw new Error('Google profile could not be loaded after creation');
      await syncPlayerSearch({
        uid: params.uid,
        username: profile.username,
        realName: profile.realName,
        ign: profile.ign,
        gameUid: profile.gameUid,
        gameLevel: profile.gameLevel,
        gameRegion: profile.gameRegion,
        avatar: profile.profileImageUrl,
        gender: profile.gender,
      });
      return profile;
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'username_taken') throw err;
    }
  }

  throw new ApiError(503, 'username_generation_failed', 'Could not reserve a username. Try again.');
}

export async function updateUserProfile(
  uid: string,
  updates: UpdateProfileInput,
): Promise<UserProfile | null> {
  const ref = userRef(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) return null;
  const current = snapshot.data() ?? {};

  const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (updates.displayName !== undefined) {
    patch.realName = updates.displayName;
    patch.displayName = updates.displayName;
  }
  if (updates.realName !== undefined) {
    patch.realName = updates.realName;
    patch.displayName = updates.realName;
  }
  if (updates.email !== undefined) patch.email = updates.email;
  if (updates.ign !== undefined) patch.ign = updates.ign;
  if (updates.gameUid !== undefined) patch.gameUid = updates.gameUid;
  if (updates.gameRegion !== undefined) patch.gameRegion = updates.gameRegion;
  if (updates.gameLevel !== undefined) patch.gameLevel = updates.gameLevel;
  if (updates.gender !== undefined) patch.gender = updates.gender;
  if (updates.country !== undefined) patch.country = updates.country;
  if (updates.language !== undefined) patch.language = updates.language;
  if (updates.bio !== undefined) patch.bio = updates.bio;
  if (updates.address !== undefined) patch.address = updates.address;
  if (updates.contactPhone !== undefined) patch.contactPhone = updates.contactPhone;
  if (updates.contactEmail !== undefined) patch.contactEmail = updates.contactEmail;
  if (updates.deviceName !== undefined) patch.deviceName = updates.deviceName;
  if (updates.customHud !== undefined) patch.customHud = updates.customHud;
  if (updates.profileImageUrl !== undefined) {
    patch.profileImageUrl = updates.profileImageUrl;
    patch.photoUrl = updates.profileImageUrl;
  }
  if (updates.socials !== undefined) {
    patch.socials = { ...EMPTY_SOCIALS, ...(current.socials ?? {}), ...updates.socials };
  }

  // Username change: reserve the new name transactionally and release the old one.
  if (updates.username !== undefined) {
    const nextUsername = updates.username.trim().toLowerCase();
    const prevUsername = String(current.username ?? '').trim().toLowerCase();
    if (nextUsername !== prevUsername) {
      const newRef = usernameRef(nextUsername);
      const oldRef = prevUsername ? usernameRef(prevUsername) : null;
      const db = firestore();
      await db.runTransaction(async (transaction) => {
        // Firestore requires ALL reads before ANY writes.
        const nextSnap = await transaction.get(newRef);
        const oldSnap = oldRef ? await transaction.get(oldRef) : null;
        if (nextSnap.exists && nextSnap.data()?.uid !== uid) {
          throw new ApiError(409, 'username_taken', 'That username is already taken');
        }
        // Writes (after all reads): reserve the new username, release the old, update the profile.
        transaction.set(newRef, { uid, username: nextUsername, createdAt: FieldValue.serverTimestamp() });
        if (oldRef && oldSnap && oldSnap.exists && oldSnap.data()?.uid === uid) {
          transaction.delete(oldRef);
        }
        transaction.update(ref, { ...patch, username: nextUsername });
      });
      const updated = await getUserProfile(uid);
      if (updated) {
        await syncPlayerSearch({
          uid,
          username: updated.username,
          realName: updated.realName,
          ign: updated.ign,
          gameUid: updated.gameUid,
          gameLevel: updated.gameLevel,
          gameRegion: updated.gameRegion,
          avatar: updated.profileImageUrl,
          gender: updated.gender,
        });
      }
      return updated;
    }
  }

  await ref.update(patch);
  const updated = await getUserProfile(uid);
  if (updated) {
    await syncPlayerSearch({
      uid,
      username: updated.username,
      realName: updated.realName,
      ign: updated.ign,
      gameUid: updated.gameUid,
      gameLevel: updated.gameLevel,
      gameRegion: updated.gameRegion,
      avatar: updated.profileImageUrl,
      gender: updated.gender,
    });
  }
  return updated;
}

export async function addDeviceToken(uid: string, token: string): Promise<void> {
  const ref = userRef(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new ApiError(404, 'user_not_found', 'User profile does not exist');
  }
  await ref.update({
    fcmTokens: FieldValue.arrayUnion(token),
    updatedAt: FieldValue.serverTimestamp(),
  });
}
