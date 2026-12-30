export type Sensitivity = {
  general: number;
  redDot: number;
  scope2x: number;
  scope4x: number;
  sniper: number;
  freeLook: number;
};

export interface RamCategory {
  id: string;
  ramCategory: string;
  ramGb: number;
  label: string;
  dpi: number;
  order: number;
  isActive: boolean;
}

export interface DeviceOverride {
  id: string;
  deviceKey: string;
  manufacturer: string;
  model: string;
  ramCategory: string;
  dpiOverride: number | null;
  sensitivityOverride: Sensitivity | null;
  notes: string;
  isActive: boolean;
}

export interface StoreProduct {
  id: string;
  title: string;
  description: string;
  category: string;
  tier: 'free' | 'premium';
  price: number;
  currency: string;
  coverImageUrl: string;
  previewVideoUrl: string;
  downloadUrl: string;
  purchaseUrl: string;
  compatibility: string;
  version: string;
  creator: string;
  instructions: string;
  tags: string[];
  isPublished: boolean;
}

export interface CustomHud {
  id: string;
  youtuberName: string;
  profileImageUrl: string;
  server: string;
  hudCode: string;
  description: string;
  note: string;
  isPublished: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AppSettings {
  sensitivityRange: { min: number; max: number };
  storeEnabled: boolean;
  announcement: string;
}

export interface AdminActivity {
  id: string;
  action: string;
  target: string;
  details: Record<string, unknown>;
  actorUid: string;
  actorEmail: string;
  createdAt: string | null;
}

export interface Overview {
  totalUsers: number;
  totalDevices: number;
  freeProducts: number;
  premiumProducts: number;
  totalProducts: number;
  ramCategories: number;
  recentActivity: AdminActivity[];
}

export interface Profile {
  uid: string;
  email: string;
  role: string;
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Esports Teams                                                       */
/* ------------------------------------------------------------------ */

export interface EsportsPlayer {
  uid: string;
  username: string;
  realName: string;
  ign: string;
  gameUid: string;
  avatar: string;
}

export interface EsportsCategory {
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

export interface EsportsTeamMember extends EsportsPlayer {
  role: 'leader' | 'member';
  joinedAt: string | null;
}

export interface EsportsTeam {
  id: string;
  name: string;
  bio: string;
  teamIdCode: string;
  categoryId: string;
  categoryName: string;
  ranking: number | null;
  status: 'active' | 'suspended' | 'banned' | 'deleted';
  creatorUid: string;
  leaderUid: string;
  createdAt: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
  leader: EsportsPlayer | null;
  members: EsportsTeamMember[];
  memberCount: number;
}

export interface EsportsDashboard {
  totalTeams: number;
  byCategory: { id: string; name: string; count: number }[];
  activeMembers: number;
  pendingInvitations: number;
  suspended: number;
  banned: number;
}

export interface EsportsHistoryEntry {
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

export interface EsportsAuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  teamId: string | null;
  targetId: string | null;
  previousState: unknown;
  newState: unknown;
  reason: string;
  createdAt: string | null;
}
