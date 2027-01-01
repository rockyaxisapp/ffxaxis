export const TEAMMATE_SLOT_OPTIONS = [
  { value: 'duo', label: 'Duo' },
  { value: 'squad', label: 'Squad' },
] as const;

export const TEAMMATE_PLAYER_TYPE_OPTIONS = [
  { value: 'custom', label: 'Custom Player' },
  { value: 'full_map', label: 'Full Map Player' },
  { value: 'cs_rank', label: 'CS Rank Player' },
  { value: 'all', label: 'All' },
] as const;

export const TEAMMATE_PLAY_STYLE_OPTIONS = [
  { value: 'casual', label: 'Casual Playing' },
  { value: 'dynamic_duo', label: 'Dynamic Duo' },
  { value: 'friendship', label: 'Friendship' },
  { value: 'team', label: 'Be a Team' },
] as const;

export const TEAMMATE_GENDER_OPTIONS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
] as const;

export const TEAMMATE_PREFERRED_GENDER_OPTIONS = [
  { value: 'any', label: 'Any' },
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
] as const;

export type TeammateSlot = (typeof TEAMMATE_SLOT_OPTIONS)[number]['value'];
export type TeammatePlayerType = (typeof TEAMMATE_PLAYER_TYPE_OPTIONS)[number]['value'];
export type TeammatePlayStyle = (typeof TEAMMATE_PLAY_STYLE_OPTIONS)[number]['value'];
export type TeammateGender = (typeof TEAMMATE_GENDER_OPTIONS)[number]['value'];
export type TeammatePreferredGender = (typeof TEAMMATE_PREFERRED_GENDER_OPTIONS)[number]['value'];

export interface TeammateCreator {
  uid: string;
  realName: string;
  username: string;
  avatar: string;
  ign: string;
  gameUid: string;
  gameLevel: string;
  gameRegion: string;
  gender: string;
}

export interface TeammateRequest {
  id: string;
  creator: TeammateCreator;
  slot: TeammateSlot;
  playerType: TeammatePlayerType;
  playStyle: TeammatePlayStyle;
  aboutMe: string;
  requirements: string;
  preferredGender: string;
  /** When true, the post is hidden from the public feed. */
  isPrivate?: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface TeammateRequestPage {
  requests: TeammateRequest[];
  nextCursor: string | null;
  nextAllowedAt: string | null;
}

export interface MyTeammateRequestPage {
  requests: TeammateRequest[];
  nextCursor: string | null;
}

export type CreateTeammateRequestInput = Omit<
  TeammateRequest,
  'id' | 'creator' | 'createdAt' | 'expiresAt' | 'preferredGender' | 'isPrivate'
> & {
  /** Optional: author's own gender (profile gender is used when omitted). */
  gender?: string;
  /** Optional: preferred gender of teammates. */
  preferredGender?: string;
  /** Optional: hide from public feed. */
  isPrivate?: boolean;
};
