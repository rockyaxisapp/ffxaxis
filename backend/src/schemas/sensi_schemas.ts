import { z } from 'zod';

/**
 * Validation schemas for the Sensi module (RAM categories, DPI and
 * sensitivity presets, device overrides, marketplace products, app settings).
 *
 * Every value is validated on the backend; the client never supplies privileged
 * fields such as `role`, `isActive` or ownership.
 */

/** Supported sensitivity range for the scope settings (Red Dot … Free Look). */
export const SENSITIVITY_MIN = 160;
export const SENSITIVITY_MAX = 190;

export const PRESET_CATEGORIES = [
  'Default',
  'Low-End',
  'Mid-Range',
  'High-End',
  'Pro',
] as const;

export const RAM_CATEGORIES = ['2GB', '3GB', '4GB', '6GB', '8GB', '12GB'] as const;

const ramCategoryId = z
  .string()
  .trim()
  .regex(/^[0-9]{1,2}GB$/, 'RAM category must look like "6GB"');

const intInRange = (min: number, max: number) =>
  z.number().int().min(min).max(max);

/** Sensitivity values for every in-game setting. */
export const SensitivitySchema = z
  .object({
    general: intInRange(1, 300),
    redDot: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
    scope2x: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
    scope4x: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
    sniper: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
    freeLook: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
  })
  .strict();

export const RandomRangeSchema = z
  .object({
    min: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
    max: intInRange(SENSITIVITY_MIN, SENSITIVITY_MAX),
  })
  .strict()
  .refine((value) => value.min <= value.max, {
    message: 'min must be less than or equal to max',
  });

export type RandomRange = z.infer<typeof RandomRangeSchema>;

/** A preset is (category, RAM category) → DPI + sensitivity values. */
export const PresetInputSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    category: z.enum(PRESET_CATEGORIES),
    ramCategory: ramCategoryId,
    dpi: intInRange(200, 1200),
    sensitivity: SensitivitySchema,
    isActive: z.boolean().optional(),
    randomRange: RandomRangeSchema.optional(),
  })
  .strict();

export const PresetPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    category: z.enum(PRESET_CATEGORIES).optional(),
    ramCategory: ramCategoryId.optional(),
    dpi: intInRange(200, 1200).optional(),
    sensitivity: SensitivitySchema.partial().strict().optional(),
    isActive: z.boolean().optional(),
    randomRange: RandomRangeSchema.optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const GeneratePresetSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    category: z.enum(PRESET_CATEGORIES),
    ramCategory: ramCategoryId,
    dpi: intInRange(200, 1200),
    general: intInRange(1, 300),
    randomRange: RandomRangeSchema.optional(),
  })
  .strict();

export const RamCategoryInputSchema = z
  .object({
    ramCategory: ramCategoryId,
    ramGb: z.number().int().min(1).max(32),
    label: z.string().trim().min(1).max(40),
    dpi: intInRange(200, 1200),
    order: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const RamCategoryPatchSchema = z
  .object({
    ramGb: z.number().int().min(1).max(32).optional(),
    label: z.string().trim().min(1).max(40).optional(),
    dpi: intInRange(200, 1200).optional(),
    order: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

/** Device-specific override keyed on normalized device identity + RAM. */
export const DeviceOverrideInputSchema = z
  .object({
    deviceKey: z.string().trim().min(2).max(120),
    manufacturer: z.string().trim().max(80).default(''),
    model: z.string().trim().max(120).default(''),
    ramCategory: ramCategoryId,
    presetId: z.string().trim().min(1).max(128).nullable().optional(),
    dpiOverride: intInRange(200, 1200).nullable().optional(),
    sensitivityOverride: SensitivitySchema.nullable().optional(),
    notes: z.string().trim().max(500).default(''),
    isActive: z.boolean().optional(),
  })
  .strict();

export const ProductCategories = z.enum([
  'Free sensitivity',
  'Premium sensitivity',
  'Regedit files',
  'Free Fire tools',
  'Custom HUD',
  'Guides',
]);

export const ProductInputSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(1).max(2000),
    category: ProductCategories,
    tier: z.enum(['free', 'premium']),
    price: z.number().min(0).max(100000).default(0),
    currency: z.string().trim().length(3).default('INR'),
    coverImageUrl: z.string().trim().max(2048).default(''),
    previewImageUrls: z.array(z.string().trim().max(2048)).max(10).default([]),
    downloadUrl: z.string().trim().max(2048).default(''),
    purchaseUrl: z.string().trim().max(2048).default(''),
    compatibility: z.string().trim().max(300).default(''),
    version: z.string().trim().max(40).default('1.0.0'),
    creator: z.string().trim().max(80).default('FFx Axis'),
    instructions: z.string().trim().max(2000).default(''),
    tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
    isPublished: z.boolean().optional(),
  })
  .strict();

export const ProductPatchSchema = ProductInputSchema.partial()
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export const AppSettingsPatchSchema = z
  .object({
    sensitivityRange: RandomRangeSchema.optional(),
    storeEnabled: z.boolean().optional(),
    announcement: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one field must be provided',
  });

export type PresetInput = z.infer<typeof PresetInputSchema>;
export type PresetPatch = z.infer<typeof PresetPatchSchema>;
export type GeneratePresetInput = z.infer<typeof GeneratePresetSchema>;
export type RamCategoryInput = z.infer<typeof RamCategoryInputSchema>;
export type RamCategoryPatch = z.infer<typeof RamCategoryPatchSchema>;
export type DeviceOverrideInput = z.infer<typeof DeviceOverrideInputSchema>;
export type ProductInput = z.infer<typeof ProductInputSchema>;
export type ProductPatch = z.infer<typeof ProductPatchSchema>;
export type AppSettingsPatch = z.infer<typeof AppSettingsPatchSchema>;
