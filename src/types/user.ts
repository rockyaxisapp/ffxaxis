export type UserRole = 'user' | 'admin' | 'moderator';

/** Free Fire regions supported by the registration form. */
export const GAME_REGIONS = [
  'India',
  'Bangladesh',
  'Pakistan',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'Thailand',
  'Brazil',
  'Middle East',
  'Europe',
  'North America',
  'South America',
] as const;

export type GameRegion = (typeof GAME_REGIONS)[number];

/**
 * Firestore `users/{uid}` document — the single source of truth for a
 * player's profile. Mirrors the Phase 1 specification exactly.
 */
export interface UserProfile {
  uid: string;
  realName: string;
  username: string;
  email: string;
  ign: string;
  gameUid: string;
  gameRegion: GameRegion | string;
  profileImageUrl: string;
  role: UserRole;
  bio: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  isActive: boolean;
  profileCompleted: boolean;
}

/** Fields a user is allowed to edit on their own profile after sign-up. */
export interface EditableProfileFields {
  ign?: string;
  gameUid?: string;
  bio?: string;
}

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated';
