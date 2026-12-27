export type PresetCategory = 'Default' | 'Low-End' | 'Mid-Range' | 'High-End' | 'Pro';

export const PRESET_CATEGORIES: PresetCategory[] = [
  'Default',
  'Low-End',
  'Mid-Range',
  'High-End',
  'Pro',
];

export interface Sensitivity {
  general: number;
  redDot: number;
  scope2x: number;
  scope4x: number;
  sniper: number;
  freeLook: number;
}

export interface SensitivityPreset {
  id: string;
  name: string;
  category: PresetCategory;
  ramCategory: string;
  dpi: number;
  sensitivity: Sensitivity;
  isActive: boolean;
  version: number;
  randomRange: { min: number; max: number };
}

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
  presetId: string | null;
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
  publishedPresets: number;
  totalPresets: number;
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
