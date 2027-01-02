export type MatchStatusValue = 'draft' | 'active' | 'playing' | 'expired' | 'success' | 'cancelled' | 'archived';

export interface MatchLinkItem {
  id?: string;
  platform: string;
  title: string;
  url: string;
  icon?: string;
  visible?: boolean;
  order?: number;
}

export interface MatchButtonItem {
  id?: string;
  title: string;
  url: string;
  icon?: string;
  platform?: string;
  visible?: boolean;
  order?: number;
}

export interface MatchConfigChoice {
  kind: 'preset' | 'custom';
  value: string;
}

export interface MatchConfig {
  gameMode: { value: string; custom: string } | string;
  maps: { value: string; custom: string }[];
  team: { mode: string; customMode: string; players: number; minLevel: number | null; spectators: number | null; presetMode: string };
  gameplay: Record<string, MatchConfigChoice | null>;
  rules: Record<string, MatchConfigChoice | null>;
  characterSkills: MatchConfigChoice | null;
  voice: MatchConfigChoice | null;
  environment: MatchConfigChoice | null;
  event: Record<string, MatchConfigChoice | null>;
  /** Creator matches: banner media type + game type. */
  bannerMediaType?: 'image' | 'video' | string;
  matchType?: string;
  customGameMode?: string;
  map?: string;
  teamMode?: string;
}

export interface MatchOrganizer {
  kind: string;
  name: string;
  description: string;
  profileImageUrl: string;
  website: string;
  socialLinks: MatchLinkItem[];
  buttons: MatchButtonItem[];
}

export interface MatchWinner {
  teamId: string;
  teamIdCode: string;
  title: string;
  teamName: string;
  teamImage: string;
  leaderName: string;
  leaderImage: string;
  description: string;
  verified: boolean;
  publishedAt: string | null;
  hasResultMedia: boolean;
}

export interface MatchSummary {
  id: string;
  title: string;
  description: string;
  coverImageUrl: string;
  galleryUrls: string[];
  videoUrl: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  competitionType: string;
  classification?: 'esports' | 'competitive' | 'creator';
  ownerUid?: string;
  creatorName?: string;
  visibility?: 'public' | 'private' | 'hidden' | 'invite_only';
  logoUrl?: string;
  registrationType?: 'team' | 'individual';
  approvalMode?: 'auto' | 'manual';
  maxPlayers?: number | null;
  featured?: boolean;
  featuredOrder?: number;
  announcements?: { id: string; title: string; body: string; pinned: boolean; createdAt: string }[];
  organizer: MatchOrganizer;
  buttons: MatchButtonItem[];
  socialLinks: MatchLinkItem[];
  schedule: { matchDate: string | null; startTime: string; endTime: string; timezone: string };
  config: MatchConfig;
  rulesText: string;
  customValues: Record<string, unknown>;
  creatorFormSnapshot?: {
    fields?: { key: string; label: string; description?: string; enabled?: boolean; order?: number }[];
    builtInFields?: Record<string, { label?: string; enabled?: boolean }>;
    matchTypes?: { id: string; label: string }[];
    maps?: { id: string; label: string }[];
    gameModes?: { id: string; label: string }[];
    teamModes?: { id: string; label: string; players?: number; registrationType?: 'team' | 'individual' }[];
  };
  status: MatchStatusValue;
  registrationEnabled: boolean;
  registrationOpen: boolean;
  registeredTeams: number;
  registeredPlayers: number;
  waitlistedTeams: number;
  roomCapacity: number | null;
  capacity?: { allowCancel?: boolean; unlimitedRegistrations?: boolean; maxRegisteredTeams?: number | null; roomCapacity?: number | null; waitlist?: boolean; registrationOpensAt?: string | null; registrationClosesAt?: string | null };
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  winner?: MatchWinner | null;
}

export interface MatchRegistrationView {
  id: string;
  matchId: string;
  teamId: string;
  teamIdCode: string;
  teamName: string;
  leaderUid: string;
  leaderName: string;
  status: 'confirmed' | 'waitlisted' | 'cancelled' | 'pending' | 'rejected' | 'disqualified';
  registrationType?: 'team' | 'individual';
  uid?: string;
  teamSize: number;
  playerCount: number;
  roster: { uid: string; username: string; ign: string; avatar: string; role: string }[];
  createdAt: string | null;
}

export interface MatchEligibilityView {
  eligible: boolean;
  reason: string | null;
  registered: boolean;
  requirements?: string[];
  registrationType?: 'team' | 'individual';
  team: { teamId: string; teamIdCode: string; teamName: string; memberCount: number; categoryName?: string; ranking?: number | null } | null;
}

export interface CompetitionTypeInfo {
  id: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  defaultRegistrationType?: 'team' | 'individual';
}

export interface MyMatchEntry {
  match: MatchSummary;
  registration: MatchRegistrationView | null;
  canViewCredentials: boolean;
  /** Released room credentials (authorized users only; null otherwise). */
  roomId?: string | null;
  roomPassword?: string | null;
  credentialsReleased?: boolean;
}

export interface MatchCredentialsStatus {
  hasCredentials: boolean;
  visible: boolean;
  released: boolean;
  releaseMode: 'immediate' | 'scheduled' | 'manual';
  releaseAt: string | null;
  note: string;
  roomId?: string;
  roomPassword?: string;
}

export interface MatchResultView {
  published: boolean;
  status: string;
  winner: MatchWinner | null;
  runnerUp: { teamId: string; teamName: string; teamIdCode: string } | null;
  thirdPlace: { teamId: string; teamName: string; teamIdCode: string } | null;
  notes: string;
  media: { url: string; kind: 'image' | 'video'; caption: string }[];
  publishedAt: string | null;
  disputeDeadline: string | null;
  disputesOpen: boolean;
}

export interface MatchDetailPayload {
  match: MatchSummary;
  credentials: MatchCredentialsStatus;
  result: MatchResultView;
  registration: MatchRegistrationView | null;
  eligibility: MatchEligibilityView;
  reported: boolean;
  canLeave?: boolean;
  leaveReason?: string | null;
}

export interface MatchFieldDefinition {
  id: string;
  sectionId: string;
  label: string;
  description: string;
  type: string;
  options: string[];
  visible?: boolean;
  order: number;
}

export interface MatchMetaDefinitions {
  version: number;
  sections: { id: string; title: string; description: string; order: number }[];
  fields: MatchFieldDefinition[];
}

export interface MatchReportView {
  id: string;
  type: string;
  matchId: string;
  title: string;
  description: string;
  status: string;
  resolution: string;
  createdAt: string | null;
}