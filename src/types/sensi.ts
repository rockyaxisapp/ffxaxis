import type { DetectedDevice } from '../services/deviceInfo';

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

export interface StoreProduct {
  id: string;
  title: string;
  description: string;
  category: string;
  tier: 'free' | 'premium';
  price: number;
  currency: string;
  coverImageUrl: string;
  previewImageUrls: string[];
  downloadUrl: string;
  purchaseUrl: string;
  compatibility: string;
  version: string;
  creator: string;
  instructions: string;
  tags: string[];
  isPublished: boolean;
}

export interface SensiSettings {
  sensitivityRange: { min: number; max: number };
  storeEnabled: boolean;
  announcement: string;
}

export interface Recommendation {
  category: PresetCategory;
  ramCategory: string;
  dpi: number;
  sensitivity: Sensitivity;
  preset: SensitivityPreset | null;
  estimated: boolean;
  estimatedLabel: string | null;
  explanation: string;
}

export interface SensiCatalog {
  ramCategories: RamCategory[];
  presets: SensitivityPreset[];
  settings: SensiSettings;
  products: StoreProduct[];
}

export interface SensiState {
  device: DetectedDevice;
  catalog: SensiCatalog | null;
  recommendation: Recommendation | null;
  /** Preset id the user is previewing (null = the recommended one). */
  selectedPresetId: string | null;
  loading: boolean;
  error: string | null;
  offline: boolean;
}
