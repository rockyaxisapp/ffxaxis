export interface TeamPlayer {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  avatar: string;
}

export interface TeamMember extends TeamPlayer {
  role: 'leader' | 'member';
  joinedAt: string | null;
}

export interface TeamCategory {
  id: string;
  name: string;
  description: string;
  order: number;
  teamLimit: number | null;
  rankingEnabled: boolean;
  rankingLimit: number | null;
  createEligible: boolean;
  isActive: boolean;
  archived: boolean;
  teamCount?: number;
}

export interface TeamCard {
  id: string;
  name: string;
  bio: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  status: 'active' | 'suspended' | 'banned' | 'deleted';
  createdAt: string | null;
  updatedAt: string | null;
  leader: TeamPlayer | null;
  members: TeamMember[];
  memberCount: number;
}

export interface MyTeam extends Omit<TeamCard, 'members'> {
  teamIdCode?: string;
  members: TeamMember[];
  myRole: 'leader' | 'member';
}

export interface TeamInvitation {
  id: string;
  teamId: string;
  teamName: string;
  team: { id: string; name: string; categoryName: string } | null;
  invitedUser: TeamPlayer | null;
  invitedBy: TeamPlayer | null;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
  createdAt: string | null;
  expiresAt: string | null;
}

export interface QualificationHistoryEntry {
  id: string;
  teamId: string;
  previousCategoryId: string;
  previousCategoryName: string;
  newCategoryId: string;
  newCategoryName: string;
  previousRanking: number | null;
  newRanking: number | null;
  adminId: string;
  adminEmail: string;
  reason: string;
  createdAt: string | null;
}

export interface TeamSearchPlayer extends TeamPlayer {
  gameLevel: string;
  gameRegion: string;
  gender: string;
}