import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { getEnv } from '../lib/env.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import {
  AppSettingsPatchSchema,
  DeviceOverrideInputSchema,
  GeneratePresetSchema,
  PresetInputSchema,
  PresetPatchSchema,
  ProductInputSchema,
  ProductPatchSchema,
  RamCategoryInputSchema,
  RamCategoryPatchSchema,
} from '../schemas/sensi_schemas.js';
import {
  logAdminActivity,
  createPreset,
  createProduct,
  createRamCategory,
  deleteDeviceOverride,
  deletePreset,
  deleteProduct,
  deleteRamCategory,
  generatePreset,
  getAppSettings,
  getProduct,
  listAdminActivity,
  listDeviceOverrides,
  listPresets,
  listProducts,
  listRamCategories,
  updateAppSettings,
  updatePreset,
  updateProduct,
  updateRamCategory,
  upsertDeviceOverride,
  countDevices,
  COLLECTIONS,
} from '../services/sensi_service.js';
import {
  CustomHudInputSchema,
  CustomHudPatchSchema,
} from '../schemas/custom_hud_schemas.js';
import {
  createCustomHud,
  deleteCustomHud,
  listCustomHuds,
  updateCustomHud,
} from '../services/custom_hud_service.js';
import { firestore } from '../lib/firebase.js';

export const adminRouter = Router();

// Every admin route requires a valid session AND admin role.
adminRouter.use(requireSession, requireAdmin);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/') && !file.mimetype.startsWith('video/')) {
      cb(new ApiError(400, 'invalid_file_type', 'Only image or video uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

function configureCloudinary(): void {
  const env = getEnv();
  if (env.CLOUDINARY_URL) {
    // CLOUDINARY_URL=cloudinary://key:secret@cloud
    cloudinary.config({ secure: true });
    return;
  }
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    return;
  }
  throw new ApiError(503, 'media_unavailable', 'Cloudinary is not configured');
}

function actor(req: Express.Request) {
  return { uid: req.session!.sub, email: req.session!.email };
}

/* ---------------------------------------------------------------- */
/* Dashboard overview                                                */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const db = firestore();
    const [users, ramCategories, presets, products, devices, activity] = await Promise.all([
      db.collection('users').count().get(),
      listRamCategories(true),
      listPresets(true),
      listProducts(true),
      countDevices().catch(() => 0),
      listAdminActivity(20),
    ]);

    res.json({
      ok: true,
      data: {
        totalUsers: users.data().count,
        totalDevices: devices,
        publishedPresets: presets.filter((p) => p.isActive).length,
        totalPresets: presets.length,
        freeProducts: products.filter((p) => p.tier === 'free' && p.isPublished).length,
        premiumProducts: products.filter((p) => p.tier === 'premium' && p.isPublished).length,
        totalProducts: products.length,
        ramCategories: ramCategories.length,
        recentActivity: activity,
      },
    });
  }),
);

/* ---------------------------------------------------------------- */
/* RAM categories & DPI                                              */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/ram-categories',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { ramCategories: await listRamCategories(true) } });
  }),
);

adminRouter.post(
  '/ram-categories',
  asyncHandler(async (req, res) => {
    const input = RamCategoryInputSchema.parse(req.body);
    const created = await createRamCategory(input);
    await logAdminActivity(actor(req), 'ram_category.create', created.ramCategory, {
      dpi: created.dpi,
    });
    res.status(201).json({ ok: true, data: { ramCategory: created } });
  }),
);

adminRouter.patch(
  '/ram-categories/:ramCategory',
  asyncHandler(async (req, res) => {
    const patch = RamCategoryPatchSchema.parse(req.body);
    const updated = await updateRamCategory(req.params.ramCategory!, patch);
    await logAdminActivity(actor(req), 'ram_category.update', updated.ramCategory, {
      ...patch,
    });
    res.json({ ok: true, data: { ramCategory: updated } });
  }),
);

adminRouter.delete(
  '/ram-categories/:ramCategory',
  asyncHandler(async (req, res) => {
    await deleteRamCategory(req.params.ramCategory!);
    await logAdminActivity(actor(req), 'ram_category.delete', req.params.ramCategory!);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Sensitivity presets                                               */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/presets',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { presets: await listPresets(true) } });
  }),
);

adminRouter.post(
  '/presets',
  asyncHandler(async (req, res) => {
    const input = PresetInputSchema.parse(req.body);
    const created = await createPreset(input);
    await logAdminActivity(actor(req), 'preset.create', created.id, { name: created.name });
    res.status(201).json({ ok: true, data: { preset: created } });
  }),
);

/** Generates randomized scope values within the configured range and saves a draft. */
adminRouter.post(
  '/presets/generate',
  asyncHandler(async (req, res) => {
    const input = GeneratePresetSchema.parse(req.body);
    const preset = await generatePreset(input);
    await logAdminActivity(actor(req), 'preset.generate', preset.id, {
      name: preset.name,
      sensitivity: preset.sensitivity,
    });
    res.status(201).json({ ok: true, data: { preset } });
  }),
);

adminRouter.patch(
  '/presets/:id',
  asyncHandler(async (req, res) => {
    const patch = PresetPatchSchema.parse(req.body);
    const updated = await updatePreset(req.params.id!, patch);
    await logAdminActivity(actor(req), 'preset.update', updated.id, { ...patch });
    res.json({ ok: true, data: { preset: updated } });
  }),
);

adminRouter.post(
  '/presets/:id/publish',
  asyncHandler(async (req, res) => {
    const updated = await updatePreset(req.params.id!, { isActive: true });
    await logAdminActivity(actor(req), 'preset.publish', updated.id);
    res.json({ ok: true, data: { preset: updated } });
  }),
);

adminRouter.post(
  '/presets/:id/unpublish',
  asyncHandler(async (req, res) => {
    const updated = await updatePreset(req.params.id!, { isActive: false });
    await logAdminActivity(actor(req), 'preset.unpublish', updated.id);
    res.json({ ok: true, data: { preset: updated } });
  }),
);

adminRouter.delete(
  '/presets/:id',
  asyncHandler(async (req, res) => {
    await deletePreset(req.params.id!);
    await logAdminActivity(actor(req), 'preset.delete', req.params.id!);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Device-specific overrides                                         */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/device-overrides',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { overrides: await listDeviceOverrides() } });
  }),
);

adminRouter.put(
  '/device-overrides',
  asyncHandler(async (req, res) => {
    const input = DeviceOverrideInputSchema.parse(req.body);
    const override = await upsertDeviceOverride(input);
    await logAdminActivity(actor(req), 'device_override.upsert', override.deviceKey);
    res.json({ ok: true, data: { override } });
  }),
);

adminRouter.delete(
  '/device-overrides/:deviceKey',
  asyncHandler(async (req, res) => {
    await deleteDeviceOverride(decodeURIComponent(req.params.deviceKey!));
    await logAdminActivity(actor(req), 'device_override.delete', req.params.deviceKey!);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Store products                                                    */
/* ---------------------------------------------------------------- */

/* ---------------------------------------------------------------- */
/* Custom HUD creator codes                                          */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/custom-huds',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { customHuds: await listCustomHuds(true) } });
  }),
);

adminRouter.post(
  '/custom-huds',
  asyncHandler(async (req, res) => {
    const input = CustomHudInputSchema.parse(req.body);
    const customHud = await createCustomHud(input);
    await logAdminActivity(actor(req), 'custom_hud.create', customHud.id, {
      youtuberName: customHud.youtuberName,
      server: customHud.server,
    });
    res.status(201).json({ ok: true, data: { customHud } });
  }),
);

adminRouter.patch(
  '/custom-huds/:id',
  asyncHandler(async (req, res) => {
    const patch = CustomHudPatchSchema.parse(req.body);
    const customHud = await updateCustomHud(req.params.id!, patch);
    await logAdminActivity(actor(req), 'custom_hud.update', customHud.id, {
      fields: Object.keys(patch),
    });
    res.json({ ok: true, data: { customHud } });
  }),
);

adminRouter.delete(
  '/custom-huds/:id',
  asyncHandler(async (req, res) => {
    await deleteCustomHud(req.params.id!);
    await logAdminActivity(actor(req), 'custom_hud.delete', req.params.id!);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

adminRouter.get(
  '/products',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { products: await listProducts(true) } });
  }),
);

adminRouter.get(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const product = await getProduct(req.params.id!);
    if (!product) throw new ApiError(404, 'product_not_found', 'Product not found');
    res.json({ ok: true, data: { product } });
  }),
);

adminRouter.post(
  '/products',
  asyncHandler(async (req, res) => {
    const input = ProductInputSchema.parse(req.body);
    const product = await createProduct(input);
    await logAdminActivity(actor(req), 'product.create', product.id, { title: product.title });
    res.status(201).json({ ok: true, data: { product } });
  }),
);

adminRouter.patch(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const patch = ProductPatchSchema.parse(req.body);
    const product = await updateProduct(req.params.id!, patch);
    await logAdminActivity(actor(req), 'product.update', product.id, {
      fields: Object.keys(patch),
    });
    res.json({ ok: true, data: { product } });
  }),
);

adminRouter.post(
  '/products/:id/publish',
  asyncHandler(async (req, res) => {
    const product = await updateProduct(req.params.id!, { isPublished: true });
    await logAdminActivity(actor(req), 'product.publish', product.id);
    res.json({ ok: true, data: { product } });
  }),
);

adminRouter.post(
  '/products/:id/unpublish',
  asyncHandler(async (req, res) => {
    const product = await updateProduct(req.params.id!, { isPublished: false });
    await logAdminActivity(actor(req), 'product.unpublish', product.id);
    res.json({ ok: true, data: { product } });
  }),
);

adminRouter.delete(
  '/products/:id',
  asyncHandler(async (req, res) => {
    await deleteProduct(req.params.id!);
    await logAdminActivity(actor(req), 'product.delete', req.params.id!);
    res.json({ ok: true, data: { deleted: true } });
  }),
);

/* ---------------------------------------------------------------- */
/* Media upload (Cloudinary)                                         */
/* ---------------------------------------------------------------- */

adminRouter.post(
  ['/uploads/image', '/uploads/media'],
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image or video as `file`');
    configureCloudinary();

    const uploaded = await new Promise<{ secure_url: string; public_id: string }>(
      (resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: 'ffx-axis/store', resource_type: 'auto' },
          (error, result) => {
            if (error || !result) {
              reject(new ApiError(502, 'upload_failed', 'Media upload failed'));
              return;
            }
            resolve({ secure_url: result.secure_url, public_id: result.public_id });
          },
        );
        stream.end(file.buffer);
      },
    );

    await logAdminActivity(actor(req), 'media.upload', uploaded.public_id);
    res.status(201).json({
      ok: true,
      data: { url: uploaded.secure_url, publicId: uploaded.public_id },
    });
  }),
);

/* ---------------------------------------------------------------- */
/* App settings & audit log                                          */
/* ---------------------------------------------------------------- */

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { settings: await getAppSettings() } });
  }),
);

adminRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const patch = AppSettingsPatchSchema.parse(req.body);
    const settings = await updateAppSettings(patch);
    await logAdminActivity(actor(req), 'settings.update', 'global', { ...patch });
    res.json({ ok: true, data: { settings } });
  }),
);

adminRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 50);
    res.json({
      ok: true,
      data: { activity: await listAdminActivity(Number.isFinite(limit) ? limit : 50) },
    });
  }),
);

/** Admin check helper used by the admin panel to verify the signed-in user. */
adminRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    res.json({
      ok: true,
      data: {
        uid: req.session!.sub,
        email: req.session!.email ?? '',
        role: req.session!.role,
        collections: COLLECTIONS,
      },
    });
  }),
);
