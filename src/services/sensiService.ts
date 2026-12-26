import AsyncStorage from '@react-native-async-storage/async-storage';

import { apiRequest, ApiClientError } from './apiClient';
import { detectDevice, devicePayload } from './deviceInfo';
import type {
  Recommendation,
  SensiCatalog,
  SensiSettings,
  SensitivityPreset,
  StoreProduct,
} from '../types/sensi';

const CACHE_KEY = 'ffx.sensi.v1';
const RECOMMENDATION_CACHE_KEY = 'ffx.sensi.recommendation.v1';

export interface CachedSensi {
  catalog: SensiCatalog;
  savedAt: number;
}

export interface CachedRecommendation {
  recommendation: Recommendation;
  settings: SensiSettings;
  savedAt: number;
}

/** Loads the last catalog saved on this device (offline support). */
export async function loadCachedCatalog(): Promise<CachedSensi | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSensi;
  } catch {
    return null;
  }
}

async function saveCachedCatalog(catalog: SensiCatalog): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ catalog, savedAt: Date.now() }));
  } catch {
    // Cache write failures are non-fatal.
  }
}

export async function loadCachedRecommendation(): Promise<CachedRecommendation | null> {
  try {
    const raw = await AsyncStorage.getItem(RECOMMENDATION_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedRecommendation;
  } catch {
    return null;
  }
}

async function saveCachedRecommendation(
  recommendation: Recommendation,
  settings: SensiSettings,
): Promise<void> {
  try {
    await AsyncStorage.setItem(
      RECOMMENDATION_CACHE_KEY,
      JSON.stringify({ recommendation, settings, savedAt: Date.now() }),
    );
  } catch {
    // Cache write failures are non-fatal.
  }
}

/** Fetches the published catalog (RAM categories, presets, products, settings). */
export async function fetchCatalog(): Promise<SensiCatalog> {
  const data = await apiRequest<{ ramCategories: SensiCatalog['ramCategories']; presets: SensitivityPreset[]; settings: SensiSettings; products: StoreProduct[] }>(
    '/api/sensi/catalog',
  );
  const catalog: SensiCatalog = {
    ramCategories: data.ramCategories ?? [],
    presets: data.presets ?? [],
    settings: data.settings,
    products: data.products ?? [],
  };
  await saveCachedCatalog(catalog);
  return catalog;
}

/** Asks the backend for the device recommendation (server is the source of truth). */
export async function fetchRecommendation(): Promise<{
  recommendation: Recommendation;
  settings: SensiSettings;
}> {
  const device = detectDevice();
  const data = await apiRequest<{ recommendation: Recommendation; settings: SensiSettings }>(
    '/api/sensi/recommendation',
    { method: 'POST', body: devicePayload(device) },
  );
  await saveCachedRecommendation(data.recommendation, data.settings);
  return data;
}

/** Fetches one product (for the detail screen) with cache fallback. */
export async function fetchProduct(id: string, fallback: StoreProduct | null): Promise<StoreProduct> {
  try {
    const data = await apiRequest<{ product: StoreProduct }>(
      `/api/sensi/products/${encodeURIComponent(id)}`,
    );
    return data.product;
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'product_not_found' && fallback) {
      return fallback;
    }
    if (fallback) return fallback;
    throw err;
  }
}
