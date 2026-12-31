import { createHash } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';

import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireAdmin, requireSession } from '../middleware/auth.js';
import { isCloudinaryConfigured } from '../lib/media.js';
import { TTL, cached, invalidatePattern } from '../lib/cache.js';
import {
  AppUpdateQuerySchema,
  CreateAppReleaseSchema,
  UpdateAppReleaseSchema,
} from '../schemas/app_release_schemas.js';
import {
  adminCreateRelease,
  adminDeleteRelease,
  adminListReleases,
  adminSetReleasePublished,
  adminUpdateRelease,
  checkForUpdate,
  getLatestPublishedRelease,
} from '../services/app_release_service.js';

export const appRouter = Router();
export const appAdminRouter = Router();

appAdminRouter.use(requireSession, requireAdmin);

/* ------------------------------------------------------------------ */
/* Public: in-app update check                                          */
/* ------------------------------------------------------------------ */

/** GET /api/app/update?versionCode=123&versionName=1.0.0 */
appRouter.get(
  '/update',
  asyncHandler(async (req, res) => {
    const query = AppUpdateQuerySchema.parse({
      versionCode: req.query.versionCode,
      versionName: req.query.versionName,
    });
    const result = await cached(
      `app:update:${query.versionCode}`,
      { ttl: TTL.SHORT },
      () => checkForUpdate(query.versionCode),
    );
    res.json({ ok: true, data: result });
  }),
);

/** GET /api/app/latest — latest published release (no client version supplied). */
appRouter.get(
  '/latest',
  asyncHandler(async (_req, res) => {
    const release = await cached('app:latest', { ttl: TTL.SHORT }, () => getLatestPublishedRelease());
    res.json({ ok: true, data: { release } });
  }),
);

/* ------------------------------------------------------------------ */
/* Admin: APK upload + release records                                  */
/* ------------------------------------------------------------------ */

const apkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 250 * 1024 * 1024, files: 1 },
});

const apkUploadErrorHandler = (err: unknown, _req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }, next: (e?: unknown) => void): void => {
  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      ok: false,
      error: {
        code: tooLarge ? 'file_too_large' : 'upload_error',
        message: tooLarge ? 'APK is larger than the 250 MB limit' : `Upload error: ${err.message}`,
      },
    });
    return;
  }
  next(err);
};

/**
 * POST /api/admin/app-releases/upload-apk — uploads an .apk to Cloudinary (raw
 * resource) and returns its URL, size and SHA-256 checksum. The APK binary is
 * never stored in Firestore.
 */
appAdminRouter.post(
  '/upload-apk',
  apkUpload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an APK file in the "file" field');
    const name = (file.originalname ?? '').toLowerCase();
    if (!name.endsWith('.apk')) throw new ApiError(400, 'invalid_apk', 'The uploaded file must be a .apk');
    if (!isCloudinaryConfigured()) {
      throw new ApiError(503, 'storage_unavailable', 'Cloudinary storage is not configured on this server');
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const uploaded = await new Promise<{ secure_url: string; bytes: number }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'ffx-axis/apk', resource_type: 'raw', public_id: `ffx-axis-${sha256.slice(0, 12)}.apk` },
        (error, result) => {
          if (error || !result?.secure_url) reject(new ApiError(502, 'upload_failed', error?.message ?? 'APK upload failed'));
          else resolve({ secure_url: result.secure_url, bytes: result.bytes ?? file.size });
        },
      );
      stream.end(file.buffer);
    });
    res.status(201).json({
      ok: true,
      data: { url: uploaded.secure_url, sha256, size: uploaded.bytes },
    });
  }),
);

/** GET /api/admin/app-releases — list all releases (history + current). */
appAdminRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit ?? 50) || 50;
    const releases = await adminListReleases(Math.max(1, Math.min(100, limit)));
    res.json({ ok: true, data: { releases } });
  }),
);

/** POST /api/admin/app-releases — create a release record. */
appAdminRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = CreateAppReleaseSchema.parse(req.body ?? {});
    const release = await adminCreateRelease(
      { uid: req.session!.sub, email: req.session!.email },
      {
        versionName: input.versionName,
        versionCode: input.versionCode,
        minSupportedVersionCode: input.minSupportedVersionCode,
        mandatory: input.mandatory,
        description: input.description,
        releaseNotes: input.releaseNotes,
        downloadUrl: input.downloadUrl,
        fallbackDownloadUrl: input.fallbackDownloadUrl,
        bannerUrl: input.bannerUrl,
        sha256: input.sha256,
        published: input.published,
      },
    );
    await invalidatePattern('app:*');
    res.status(201).json({ ok: true, data: { release } });
  }),
);

/** PATCH /api/admin/app-releases/:id — edit a release. */
appAdminRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const patch = UpdateAppReleaseSchema.parse(req.body ?? {});
    const release = await adminUpdateRelease(String(req.params.id), patch);
    await invalidatePattern('app:*');
    res.json({ ok: true, data: { release } });
  }),
);

/** POST /api/admin/app-releases/:id/publish — publish or unpublish. */
appAdminRouter.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    const published = (req.body ?? {}).published;
    if (typeof published !== 'boolean') throw new ApiError(400, 'invalid_payload', 'published must be true or false');
    const release = await adminSetReleasePublished(String(req.params.id), published);
    await invalidatePattern('app:*');
    res.json({ ok: true, data: { release } });
  }),
);

/** DELETE /api/admin/app-releases/:id */
appAdminRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await adminDeleteRelease(String(req.params.id));
    await invalidatePattern('app:*');
    res.json({ ok: true, data: { deleted: true } });
  }),
);

appAdminRouter.use(apkUploadErrorHandler);