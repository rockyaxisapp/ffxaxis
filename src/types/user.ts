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

export const PROFILE_GENDERS = [
  'Female',
  'Male',
  'Non-binary',
  'Other',
  'Prefer not to say',
] as const;

export type ProfileGender = (typeof PROFILE_GENDERS)[number];

export const COUNTRIES = [
  'India',
  'Bangladesh',
  'Pakistan',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'Thailand',
  'Philippines',
  'Vietnam',
  'Brazil',
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Saudi Arabia',
  'Other',
] as const;

export const LANGUAGES = [
  'English',
  'Hindi',
  'Bengali',
  'Urdu',
  'Indonesian',
  'Malay',
  'Thai',
  'Arabic',
  'Portuguese',
  'Spanish',
  'Other',
] as const;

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

export const EMPTY_SOCIALS: SocialLinks = {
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

/**
 * Firestore `users/{uid}` document — the single source of truth for a
 * player's profile.
 */
export interface UserProfile {
  uid: string;
  realName: string;
  username: string;
  email: string;
  ign: string;
  gameUid: string;
  gameRegion: GameRegion | string;
  gameLevel: string;
  gender: ProfileGender | string;
  profileImageUrl: string;
  role: UserRole;
  bio: string;
  country: string;
  language: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  socials: SocialLinks;
  deviceName: string;
  createdAt: Date | null;
  updatedAt: Date | null;
  isActive: boolean;
  profileCompleted: boolean;
  customHud?: string;
}

/** Fields a user is allowed to edit on their own profile. */
export interface EditableProfileFields {
  realName?: string;
  username?: string;
  email?: string;
  ign?: string;
  gameUid?: string;
  gameRegion?: string;
  gameLevel?: string;
  gender?: ProfileGender;
  country?: string;
  language?: string;
  bio?: string;
  profileImageUrl?: string;
  address?: string;
  contactPhone?: string;
  contactEmail?: string;
  socials?: Partial<SocialLinks>;
  deviceName?: string;
  customHud?: string;
}

/** A search result row (from the low-read playerSearch index). */
export interface PlayerSearchResult {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  avatar: string;
  gender: ProfileGender | string;
}

export interface NearbyPlayerResult extends PlayerSearchResult {
  distanceKm: number;
}

/** Public profile of another player (no login details or secrets). */
export interface PublicPlayerProfile {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  gameRegion: string;
  gameLevel: string;
  gender: ProfileGender | string;
  country: string;
  language: string;
  bio: string;
  avatar: string;
  socials: Record<string, string>;
  role: UserRole | string;
  createdAt: string | null;
  isVerified: boolean;
  customHud?: string;
}

export interface PublicTeamSummary {
  teamId: string;
  teamIdCode: string;
  teamName: string;
  teamBio: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  role: 'leader' | 'member';
  memberCount: number;
  members: { uid: string; username: string; ign: string; avatar: string; role: string }[];
  matchesPlayed: number;
  matchesCompleted: number;
}

export interface PublicProfileBundle {
  player: PublicPlayerProfile;
  team: PublicTeamSummary | null;
  matchesPlayed: number;
  matchesCompleted: number;
}

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated';
