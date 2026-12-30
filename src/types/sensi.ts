import type { DetectedDevice } from '../services/deviceInfo';

export interface Sensitivity {
  general: number;
  redDot: number;
  scope2x: number;
  scope4x: number;
  sniper: number;
  freeLook: number;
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

export interface SensiSettings {
  sensitivityRange: { min: number; max: number };
  storeEnabled: boolean;
  announcement: string;
}

export interface Recommendation {
  ramCategory: string;
  dpi: number;
  sensitivity: Sensitivity;
  estimated: boolean;
  estimatedLabel: string | null;
  explanation: string;
}

export interface SensiCatalog {
  ramCategories: RamCategory[];
  settings: SensiSettings;
  products: StoreProduct[];
}

export interface SensiState {
  device: DetectedDevice;
  catalog: SensiCatalog | null;
  recommendation: Recommendation | null;
  loading: boolean;
  error: string | null;
  offline: boolean;
}
