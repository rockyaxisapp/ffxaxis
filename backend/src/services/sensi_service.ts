import { randomInt } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { firestore } from '../lib/firebase.js';
import {
  SENSITIVITY_MAX,
  SENSITIVITY_MIN,
  type AppSettingsPatch,
  type DeviceOverrideInput,
  type GeneratePresetInput,
  type PresetInput,
  type PresetPatch,
  type ProductInput,
  type ProductPatch,
  type RamCategoryInput,
  type RamCategoryPatch,
  type RandomRange,
} from '../schemas/sensi_schemas.js';

/**
 * Sensi module data access + recommendation engine.
 *
 * Collections (single source of truth, Admin-SDK only):
 *   deviceProfiles        — device-specific overrides (by normalized device key)
 *   sensitivityPresets    — presets keyed by category + RAM category
 *   dpiRecommendations    — RAM categories with DPI recommendations
 *   tools                 — marketplace products (free & premium)
 *   productCategories     — store categories
 *   appSettings           — global settings (sensitivity range, announcement)
 *   adminAuditLog         — audit entries for admin changes
 */

const COLLECTIONS = {
  deviceProfiles: 'deviceProfiles',
  sensitivityPresets: 'sensitivityPresets',
  dpiRecommendations: 'dpiRecommendations',
  tools: 'tools',
  productCategories: 'productCategories',
  appSettings: 'appSettings',
  auditLog: 'adminAuditLog',
} as const;

const SETTINGS_DOC = 'global';

export type PresetCategory = 'Default' | 'Low-End' | 'Mid-Range' | 'High-End' | 'Pro';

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
  randomRange: RandomRange;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DpiRecommendation {
  id: string;
  ramCategory: string;
  ramGb: number;
  label: string;
  dpi: number;
  order: number;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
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
  updatedAt: string | null;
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
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AppSettings {
  sensitivityRange: RandomRange;
  storeEnabled: boolean;
  announcement: string;
  updatedAt: string | null;
}

export interface DeviceInput {
  manufacturer?: string | null;
  model?: string | null;
  brand?: string | null;
  ramGb?: number | null;
  processor?: string | null;
  gpu?: string | null;
  resolution?: string | null;
  refreshRateHz?: number | null;
  androidVersion?: string | null;
  screenDensityDpi?: number | null;
}

export interface Recommendation {
  category: PresetCategory;
  ramCategory: string;
  dpi: number;
  sensitivity: Sensitivity;
  preset: SensitivityPreset | null;
  deviceOverride: DeviceOverride | null;
  estimated: boolean;
  estimatedLabel: string | null;
  explanation: string;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export const DEFAULT_RANGE: RandomRange = { min: SENSITIVITY_MIN, max: SENSITIVITY_MAX };

/** Lowest RAM (GB) among configured categories; used to round small devices up. */
function nearestCategory(ramGb: number, categories: DpiRecommendation[]): {
  category: DpiRecommendation | null;
  estimated: boolean;
} {
  const active = categories.filter((c) => c.isActive).sort((a, b) => a.ramGb - b.ramGb);
  if (active.length === 0) return { category: null, estimated: true };
  const exact = active.find((c) => c.ramGb === ramGb);
  if (exact) return { category: exact, estimated: false };

  let closest = active[0]!;
  let bestDistance = Math.abs(closest.ramGb - ramGb);
  for (const candidate of active.slice(1)) {
    const distance = Math.abs(candidate.ramGb - ramGb);
    if (distance < bestDistance) {
      closest = candidate;
      bestDistance = distance;
    }
  }
  return { category: closest, estimated: true };
}

export function ramCategoryForGb(ramGb: number): string {
  return `${Math.max(1, Math.round(ramGb))}GB`;
}

export function normalizeDeviceKey(device: DeviceInput): string {
  const manufacturer = String(device.manufacturer ?? '').trim().toLowerCase();
  const model = String(device.model ?? device.brand ?? '').trim().toLowerCase();
  const key = `${manufacturer}|${model}`.replace(/\s+/g, ' ').trim();
  return key === '|' ? '' : key;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

let settingsCache: { value: AppSettings; expiresAt: number } | null = null;
const SETTINGS_TTL_MS = 60_000;

export function clearSettingsCache(): void {
  settingsCache = null;
}

export async function getAppSettings(): Promise<AppSettings> {
  if (settingsCache && settingsCache.expiresAt > Date.now()) return settingsCache.value;

  const snapshot = await firestore().collection(COLLECTIONS.appSettings).doc(SETTINGS_DOC).get();
  const data = snapshot.data() ?? {};
  const range = (data.sensitivityRange ?? DEFAULT_RANGE) as Partial<RandomRange>;
  const value: AppSettings = {
    sensitivityRange: {
      min: asNumber(range.min, DEFAULT_RANGE.min),
      max: asNumber(range.max, DEFAULT_RANGE.max),
    },
    storeEnabled: data.storeEnabled !== false,
    announcement: typeof data.announcement === 'string' ? data.announcement : '',
    updatedAt: toIso(data.updatedAt),
  };
  settingsCache = { value, expiresAt: Date.now() + SETTINGS_TTL_MS };
  return value;
}

export async function updateAppSettings(patch: AppSettingsPatch): Promise<AppSettings> {
  const doc = firestore().collection(COLLECTIONS.appSettings).doc(SETTINGS_DOC);
  const current = await getAppSettings();
  const next: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };

  if (patch.sensitivityRange) {
    const { min, max } = patch.sensitivityRange;
    if (min > max) throw new ApiError(400, 'invalid_range', 'min must be <= max');
    next.sensitivityRange = { min, max };
  }
  if (patch.storeEnabled !== undefined) next.storeEnabled = patch.storeEnabled;
  if (patch.announcement !== undefined) next.announcement = patch.announcement;

  await doc.set(next, { merge: true });
  clearSettingsCache();
  void current;
  return getAppSettings();
}

/* ------------------------------------------------------------------ */
/* RAM categories (dpiRecommendations)                                 */
/* ------------------------------------------------------------------ */

function mapRamCategory(id: string, data: Record<string, unknown>): DpiRecommendation {
  const ramCategory = String(data.ramCategory ?? id);
  const ramGb = asNumber(data.ramGb, parseInt(ramCategory, 10) || 1);
  return {
    id,
    ramCategory,
    ramGb,
    label: String(data.label ?? `${ramGb} GB`),
    dpi: asNumber(data.dpi, 450),
    order: asNumber(data.order, ramGb),
    isActive: data.isActive !== false,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

let ramCache: { value: DpiRecommendation[]; expiresAt: number } | null = null;
const RAM_TTL_MS = 60_000;

export function clearRamCache(): void {
  ramCache = null;
}

/** Returns RAM categories ordered by `order`, optionally only active ones. */
export async function listRamCategories(includeInactive = false): Promise<DpiRecommendation[]> {
  if (!includeInactive && ramCache && ramCache.expiresAt > Date.now()) return ramCache.value;

  const snapshot = await firestore().collection(COLLECTIONS.dpiRecommendations).get();
  const items = snapshot.docs
    .map((doc) => mapRamCategory(doc.id, doc.data()))
    .filter((item) => (includeInactive ? true : item.isActive))
    .sort((a, b) => a.order - b.order || a.ramGb - b.ramGb);

  if (!includeInactive) ramCache = { value: items, expiresAt: Date.now() + RAM_TTL_MS };
  return items;
}

export async function createRamCategory(input: RamCategoryInput): Promise<DpiRecommendation> {
  const ref = firestore().collection(COLLECTIONS.dpiRecommendations).doc(input.ramCategory);
  const existing = await ref.get();
  if (existing.exists) {
    throw new ApiError(409, 'ram_category_exists', 'That RAM category already exists');
  }
  const now = FieldValue.serverTimestamp();
  await ref.create({
    ramCategory: input.ramCategory,
    ramGb: input.ramGb,
    label: input.label,
    dpi: input.dpi,
    order: input.order ?? input.ramGb,
    isActive: input.isActive !== false,
    createdAt: now,
    updatedAt: now,
  });
  clearRamCache();
  const created = await ref.get();
  return mapRamCategory(ref.id, created.data() ?? {});
}

export async function updateRamCategory(
  ramCategory: string,
  patch: RamCategoryPatch,
): Promise<DpiRecommendation> {
  const ref = firestore().collection(COLLECTIONS.dpiRecommendations).doc(ramCategory);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'ram_category_not_found', 'RAM category not found');

  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (patch.ramGb !== undefined) update.ramGb = patch.ramGb;
  if (patch.label !== undefined) update.label = patch.label;
  if (patch.dpi !== undefined) update.dpi = patch.dpi;
  if (patch.order !== undefined) update.order = patch.order;
  if (patch.isActive !== undefined) update.isActive = patch.isActive;

  await ref.update(update);
  clearRamCache();
  const updated = await ref.get();
  return mapRamCategory(ref.id, updated.data() ?? {});
}

export async function deleteRamCategory(ramCategory: string): Promise<void> {
  const ref = firestore().collection(COLLECTIONS.dpiRecommendations).doc(ramCategory);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'ram_category_not_found', 'RAM category not found');
  await ref.delete();
  clearRamCache();
}

/* ------------------------------------------------------------------ */
/* Sensitivity presets                                                 */
/* ------------------------------------------------------------------ */

function normalizeSensitivity(value: unknown, fallback: Sensitivity): Sensitivity {
  const data = (value ?? {}) as Partial<Sensitivity>;
  const pick = (key: keyof Sensitivity) => {
    const n = data[key];
    return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : fallback[key];
  };
  return {
    general: pick('general'),
    redDot: pick('redDot'),
    scope2x: pick('scope2x'),
    scope4x: pick('scope4x'),
    sniper: pick('sniper'),
    freeLook: pick('freeLook'),
  };
}

function mapPreset(id: string, data: Record<string, unknown>): SensitivityPreset {
  const range = (data.randomRange ?? DEFAULT_RANGE) as Partial<RandomRange>;
  return {
    id,
    name: String(data.name ?? 'Preset'),
    category: (data.category as PresetCategory) ?? 'Default',
    ramCategory: String(data.ramCategory ?? '4GB'),
    dpi: asNumber(data.dpi, 450),
    sensitivity: normalizeSensitivity(data.sensitivity, BASE_SENSITIVITY),
    isActive: data.isActive !== false,
    version: asNumber(data.version, 1),
    randomRange: {
      min: asNumber(range.min, DEFAULT_RANGE.min),
      max: asNumber(range.max, DEFAULT_RANGE.max),
    },
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

const BASE_SENSITIVITY: Sensitivity = {
  general: 185,
  redDot: 180,
  scope2x: 180,
  scope4x: 180,
  sniper: 180,
  freeLook: 180,
};

let presetCache: { value: SensitivityPreset[]; expiresAt: number } | null = null;
const PRESET_TTL_MS = 60_000;

export function clearPresetCache(): void {
  presetCache = null;
}

/** Returns presets ordered by category, optionally only active ones. */
export async function listPresets(includeInactive = false): Promise<SensitivityPreset[]> {
  if (!includeInactive && presetCache && presetCache.expiresAt > Date.now()) {
    return presetCache.value;
  }
  const snapshot = await firestore().collection(COLLECTIONS.sensitivityPresets).get();
  const items = snapshot.docs
    .map((doc) => mapPreset(doc.id, doc.data()))
    .filter((item) => (includeInactive ? true : item.isActive))
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        a.ramCategory.localeCompare(b.ramCategory) ||
        a.name.localeCompare(b.name),
    );
  if (!includeInactive) presetCache = { value: items, expiresAt: Date.now() + PRESET_TTL_MS };
  return items;
}

export async function getPreset(id: string): Promise<SensitivityPreset | null> {
  const doc = await firestore().collection(COLLECTIONS.sensitivityPresets).doc(id).get();
  if (!doc.exists) return null;
  return mapPreset(doc.id, doc.data() ?? {});
}

export async function createPreset(input: PresetInput): Promise<SensitivityPreset> {
  const settings = await getAppSettings();
  const ref = firestore().collection(COLLECTIONS.sensitivityPresets).doc();
  const now = FieldValue.serverTimestamp();
  const range = input.randomRange ?? settings.sensitivityRange;

  await ref.create({
    name: input.name,
    category: input.category,
    ramCategory: input.ramCategory,
    dpi: input.dpi,
    sensitivity: input.sensitivity,
    isActive: input.isActive !== false,
    version: 1,
    randomRange: range,
    createdAt: now,
    updatedAt: now,
  });
  clearPresetCache();
  return (await getPreset(ref.id))!;
}

export async function updatePreset(id: string, patch: PresetPatch): Promise<SensitivityPreset> {
  const ref = firestore().collection(COLLECTIONS.sensitivityPresets).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'preset_not_found', 'Preset not found');

  const update: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
    version: FieldValue.increment(1),
  };
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.category !== undefined) update.category = patch.category;
  if (patch.ramCategory !== undefined) update.ramCategory = patch.ramCategory;
  if (patch.dpi !== undefined) update.dpi = patch.dpi;
  if (patch.isActive !== undefined) update.isActive = patch.isActive;
  if (patch.randomRange !== undefined) update.randomRange = patch.randomRange;
  if (patch.sensitivity !== undefined) {
    for (const [key, value] of Object.entries(patch.sensitivity)) {
      if (value !== undefined) update[`sensitivity.${key}`] = value;
    }
  }

  await ref.update(update);
  clearPresetCache();
  return (await getPreset(id))!;
}

export async function deletePreset(id: string): Promise<void> {
  const ref = firestore().collection(COLLECTIONS.sensitivityPresets).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'preset_not_found', 'Preset not found');
  await ref.delete();
  clearPresetCache();
}

/**
 * Generates distinct, randomized scope values within the configured range and
 * saves the preset once. Values are never re-rolled when the user opens the
 * screen — they are persisted so every client sees the same recommendation.
 */
export function generateScopeValues(range: RandomRange): Pick<
  Sensitivity,
  'redDot' | 'scope2x' | 'scope4x' | 'sniper' | 'freeLook'
> {
  const keys = ['redDot', 'scope2x', 'scope4x', 'sniper', 'freeLook'] as const;
  const min = Math.max(SENSITIVITY_MIN, Math.min(range.min, range.max));
  const max = Math.min(SENSITIVITY_MAX, Math.max(range.min, range.max));
  const span = max - min + 1;

  const values: number[] = [];
  if (span >= keys.length) {
    // Pick unique values so no two settings share the same number.
    const pool = Array.from({ length: span }, (_, i) => min + i);
    for (let i = 0; i < keys.length; i += 1) {
      const index = randomInt(0, pool.length);
      values.push(pool.splice(index, 1)[0]!);
    }
  } else {
    for (let i = 0; i < keys.length; i += 1) values.push(randomInt(min, max + 1));
  }

  return {
    redDot: values[0]!,
    scope2x: values[1]!,
    scope4x: values[2]!,
    sniper: values[3]!,
    freeLook: values[4]!,
  };
}

export async function generatePreset(input: GeneratePresetInput): Promise<SensitivityPreset> {
  const settings = await getAppSettings();
  const range = input.randomRange ?? settings.sensitivityRange;
  const scope = generateScopeValues(range);

  return createPreset({
    name: input.name,
    category: input.category,
    ramCategory: input.ramCategory,
    dpi: input.dpi,
    sensitivity: { general: input.general, ...scope },
    isActive: false, // generated presets are drafts until an admin publishes them
    randomRange: range,
  });
}

/* ------------------------------------------------------------------ */
/* Device overrides                                                    */
/* ------------------------------------------------------------------ */

function mapDeviceOverride(id: string, data: Record<string, unknown>): DeviceOverride {
  return {
    id,
    deviceKey: String(data.deviceKey ?? ''),
    manufacturer: String(data.manufacturer ?? ''),
    model: String(data.model ?? ''),
    ramCategory: String(data.ramCategory ?? ''),
    presetId: typeof data.presetId === 'string' ? data.presetId : null,
    dpiOverride: typeof data.dpiOverride === 'number' ? data.dpiOverride : null,
    sensitivityOverride: data.sensitivityOverride
      ? normalizeSensitivity(data.sensitivityOverride, BASE_SENSITIVITY)
      : null,
    notes: String(data.notes ?? ''),
    isActive: data.isActive !== false,
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listDeviceOverrides(): Promise<DeviceOverride[]> {
  const snapshot = await firestore()
    .collection(COLLECTIONS.deviceProfiles)
    .where('kind', '==', 'override')
    .get();
  return snapshot.docs
    .map((doc) => mapDeviceOverride(doc.id, doc.data()))
    .sort((a, b) => a.deviceKey.localeCompare(b.deviceKey));
}

export async function upsertDeviceOverride(
  input: DeviceOverrideInput,
): Promise<DeviceOverride> {
  const key = input.deviceKey.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = firestore().collection(COLLECTIONS.deviceProfiles).doc(key);
  const now = FieldValue.serverTimestamp();
  await ref.set(
    {
      kind: 'override',
      deviceKey: key,
      manufacturer: input.manufacturer,
      model: input.model,
      ramCategory: input.ramCategory,
      presetId: input.presetId ?? null,
      dpiOverride: input.dpiOverride ?? null,
      sensitivityOverride: input.sensitivityOverride ?? null,
      notes: input.notes,
      isActive: input.isActive !== false,
      updatedAt: now,
    },
    { merge: true },
  );
  const saved = await ref.get();
  return mapDeviceOverride(ref.id, saved.data() ?? {});
}

export async function deleteDeviceOverride(deviceKey: string): Promise<void> {
  const key = deviceKey.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = firestore().collection(COLLECTIONS.deviceProfiles).doc(key);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'device_override_not_found', 'Device override not found');
  await ref.delete();
}

/* ------------------------------------------------------------------ */
/* Marketplace products (tools)                                        */
/* ------------------------------------------------------------------ */

function mapProduct(id: string, data: Record<string, unknown>): StoreProduct {
  const tier = data.tier === 'premium' ? 'premium' : 'free';
  return {
    id,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    category: String(data.category ?? 'Free sensitivity'),
    tier,
    price: asNumber(data.price, 0),
    currency: String(data.currency ?? 'INR'),
    coverImageUrl: String(data.coverImageUrl ?? ''),
    previewImageUrls: Array.isArray(data.previewImageUrls)
      ? data.previewImageUrls.filter((v): v is string => typeof v === 'string')
      : [],
    downloadUrl: String(data.downloadUrl ?? ''),
    purchaseUrl: String(data.purchaseUrl ?? ''),
    compatibility: String(data.compatibility ?? ''),
    version: String(data.version ?? '1.0.0'),
    creator: String(data.creator ?? 'FFx Axis'),
    instructions: String(data.instructions ?? ''),
    tags: Array.isArray(data.tags) ? data.tags.filter((v): v is string => typeof v === 'string') : [],
    isPublished: data.isPublished !== false,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

let productCache: { value: StoreProduct[]; expiresAt: number } | null = null;
const PRODUCT_TTL_MS = 60_000;

export function clearProductCache(): void {
  productCache = null;
}

export async function listProducts(includeUnpublished = false): Promise<StoreProduct[]> {
  if (!includeUnpublished && productCache && productCache.expiresAt > Date.now()) {
    return productCache.value;
  }
  const snapshot = await firestore().collection(COLLECTIONS.tools).get();
  const items = snapshot.docs
    .map((doc) => mapProduct(doc.id, doc.data()))
    .filter((item) => (includeUnpublished ? true : item.isPublished))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier === 'free' ? -1 : 1;
      return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
    });
  if (!includeUnpublished) productCache = { value: items, expiresAt: Date.now() + PRODUCT_TTL_MS };
  return items;
}

export async function getProduct(id: string): Promise<StoreProduct | null> {
  const doc = await firestore().collection(COLLECTIONS.tools).doc(id).get();
  if (!doc.exists) return null;
  return mapProduct(doc.id, doc.data() ?? {});
}

export async function createProduct(input: ProductInput): Promise<StoreProduct> {
  const ref = firestore().collection(COLLECTIONS.tools).doc();
  const now = FieldValue.serverTimestamp();
  await ref.create({
    ...input,
    price: input.tier === 'free' ? 0 : input.price,
    isPublished: input.isPublished ?? true,
    createdAt: now,
    updatedAt: now,
  });
  clearProductCache();
  return (await getProduct(ref.id))!;
}

export async function updateProduct(id: string, patch: ProductPatch): Promise<StoreProduct> {
  const ref = firestore().collection(COLLECTIONS.tools).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'product_not_found', 'Product not found');

  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    update[key] = value;
  }
  if (patch.tier === 'free') update.price = 0;

  await ref.update(update);
  clearProductCache();
  return (await getProduct(id))!;
}

export async function deleteProduct(id: string): Promise<void> {
  const ref = firestore().collection(COLLECTIONS.tools).doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new ApiError(404, 'product_not_found', 'Product not found');
  await ref.delete();
  clearProductCache();
}

/* ------------------------------------------------------------------ */
/* Recommendation engine                                               */
/* ------------------------------------------------------------------ */

const CATEGORY_BY_RAM_GB: Record<number, PresetCategory> = {
  2: 'Low-End',
  3: 'Low-End',
  4: 'Mid-Range',
  6: 'Mid-Range',
  8: 'High-End',
  12: 'Pro',
};

function categoryForRam(ramGb: number): PresetCategory {
  if (CATEGORY_BY_RAM_GB[ramGb]) return CATEGORY_BY_RAM_GB[ramGb]!;
  if (ramGb <= 2) return 'Low-End';
  if (ramGb <= 4) return 'Mid-Range';
  if (ramGb <= 8) return 'High-End';
  return 'Pro';
}

/**
 * Builds the complete recommendation for a device:
 *   1. identify the RAM category (or the nearest configured one)
 *   2. apply any admin device-specific override
 *   3. pick the matching active preset values
 */
export async function buildRecommendation(device: DeviceInput): Promise<{
  recommendation: Recommendation;
  settings: AppSettings;
}> {
  const settings = await getAppSettings();
  const ramGb = Math.max(1, Math.round(asNumber(device.ramGb, 4)));
  const [ramCategories, deviceOverrides, presets] = await Promise.all([
    listRamCategories(false),
    listDeviceOverrides(),
    listPresets(false),
  ]);

  const deviceKey = normalizeDeviceKey(device);
  const override =
    deviceKey && deviceOverrides.length > 0
      ? deviceOverrides.find((o) => o.isActive && o.deviceKey === deviceKey) ?? null
      : null;

  const effectiveRamGb = override ? Math.max(1, ramCategoryToGb(override.ramCategory) ?? ramGb) : ramGb;
  const match = nearestCategory(effectiveRamGb, ramCategories);
  const ramCategory = override?.ramCategory || match.category?.ramCategory || ramCategoryForGb(effectiveRamGb);
  const category = categoryForRam(effectiveRamGb);

  // Choose the preset for this category + RAM; fall back to any preset for the RAM.
  const preset =
    presets.find((p) => p.category === category && p.ramCategory === ramCategory) ??
    presets.find((p) => p.ramCategory === ramCategory) ??
    presets.find((p) => p.category === category) ??
    null;

  const dpi =
    override?.dpiOverride ??
    match.category?.dpi ??
    preset?.dpi ??
    450;

  const sensitivity: Sensitivity = {
    general: override?.sensitivityOverride?.general ?? preset?.sensitivity.general ?? 185,
    redDot: override?.sensitivityOverride?.redDot ?? preset?.sensitivity.redDot ?? 178,
    scope2x: override?.sensitivityOverride?.scope2x ?? preset?.sensitivity.scope2x ?? 183,
    scope4x: override?.sensitivityOverride?.scope4x ?? preset?.sensitivity.scope4x ?? 172,
    sniper: override?.sensitivityOverride?.sniper ?? preset?.sensitivity.sniper ?? 176,
    freeLook: override?.sensitivityOverride?.freeLook ?? preset?.sensitivity.freeLook ?? 186,
  };

  const estimated = match.estimated && !override;
  const explanation = override
    ? `A device-specific override is active for ${override.deviceKey}.`
    : estimated
      ? `Your device has about ${ramGb} GB RAM; the closest configured category is ${ramCategory}, so this is an estimated match.`
      : `Your device has ${ramGb} GB RAM, which matches the ${ramCategory} category.`;

  return {
    recommendation: {
      category,
      ramCategory,
      dpi,
      sensitivity,
      preset,
      deviceOverride: override,
      estimated,
      estimatedLabel: estimated ? `Estimated match · ${ramCategory}` : null,
      explanation,
    },
    settings,
  };
}

function ramCategoryToGb(ramCategory: string): number | null {
  const parsed = parseInt(ramCategory, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

export async function logAdminActivity(
  actor: { uid: string; email?: string },
  action: string,
  target: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await firestore().collection(COLLECTIONS.auditLog).add({
      action,
      target,
      details,
      actorUid: actor.uid,
      actorEmail: actor.email ?? '',
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[audit] failed to write admin activity', err);
  }
}

export async function listAdminActivity(limit = 30) {
  const snapshot = await firestore()
    .collection(COLLECTIONS.auditLog)
    .orderBy('createdAt', 'desc')
    .limit(Math.min(Math.max(limit, 1), 100))
    .get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      action: String(data.action ?? ''),
      target: String(data.target ?? ''),
      details: (data.details ?? {}) as Record<string, unknown>,
      actorUid: String(data.actorUid ?? ''),
      actorEmail: String(data.actorEmail ?? ''),
      createdAt: toIso(data.createdAt),
    };
  });
}

export async function recordDeviceProfile(device: DeviceInput): Promise<void> {
  const key = normalizeDeviceKey(device);
  if (!key) return;
  try {
    // Only record detected devices for admin statistics; never overwrite overrides.
    const ref = firestore().collection(COLLECTIONS.deviceProfiles).doc(`seen:${key}`);
    await ref.set(
      {
        kind: 'detected',
        deviceKey: key,
        manufacturer: device.manufacturer ?? '',
        model: device.model ?? '',
        ramGb: device.ramGb ?? null,
        lastSeenAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // Non-critical telemetry.
  }
}

export async function countDevices(): Promise<number> {
  const snapshot = await firestore()
    .collection(COLLECTIONS.deviceProfiles)
    .where('kind', '==', 'detected')
    .count()
    .get();
  return snapshot.data().count;
}

export { COLLECTIONS };
