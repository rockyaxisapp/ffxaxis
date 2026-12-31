import { Router } from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { getEnv } from '../lib/env.js';
import { isCloudinaryConfigured } from '../lib/media.js';
import { rateLimit } from '../lib/rate_limit.js';
import { requireSession } from '../middleware/auth.js';
import {
  CreateUserProfileSchema,
  DeviceTokenSchema,
  PreciseLocationSchema,
  UpdateProfileSchema,
  UsernameSchema,
} from '../schemas/auth_schemas.js';
import {
  addDeviceToken,
  createGoogleUserProfile,
  createUserProfile,
  getPrivateLocationStatus,
  getUserProfile,
  isUsernameAvailable,
  removePrivatePlayerLocation,
  savePrivatePlayerLocation,
  setNearbyDiscoverability,
  updateUserProfile,
} from '../services/user_service.js';
import { getPublicPlayerProfile, searchPlayers } from '../services/player_search.js';
import { findNearbyPlayers } from '../services/nearby_player_service.js';

export const userRouter = Router();

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new ApiError(400, 'invalid_file_type', 'Only image uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

/**
 * POST /api/me/avatar — uploads the signed-in user's profile picture to
 * Cloudinary (or local storage when Cloudinary is not configured).
 */
userRouter.post(
  '/me/avatar',
  requireSession,
  avatarUpload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new ApiError(400, 'file_required', 'Attach an image as `file`');

    if (!isCloudinaryConfigured()) {
      const uploadsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads', 'avatars');
      mkdirSync(uploadsRoot, { recursive: true });
      const extension = extname(file.originalname || '').slice(0, 10) || '.jpg';
      const filename = `${Date.now()}_${randomUUID().slice(0, 8)}${extension}`;
      writeFileSync(join(uploadsRoot, filename), file.buffer);
      const base = `${req.protocol}://${req.get('host')}`;
      res.status(201).json({ ok: true, data: { url: `${base}/uploads/avatars/${filename}` } });
      return;
    }

    const env = getEnv();
    if (env.CLOUDINARY_URL) cloudinary.config({ secure: true });
    else
      cloudinary.config({
        cloud_name: env.CLOUDINARY_CLOUD_NAME,
        api_key: env.CLOUDINARY_API_KEY,
        api_secret: env.CLOUDINARY_API_SECRET,
        secure: true,
      });

    const uploaded = await new Promise<{ secure_url: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'ffx-axis/avatars', resource_type: 'image', width: 512, crop: 'limit' },
        (error, result) => {
          if (error || !result) {
            reject(new ApiError(502, 'upload_failed', error?.message ? `Upload failed: ${error.message}` : 'Upload failed'));
            return;
          }
          resolve({ secure_url: result.secure_url });
        },
      );
      stream.end(file.buffer);
    });

    res.status(201).json({ ok: true, data: { url: uploaded.secure_url } });
  }),
);

/** GET /api/usernames/:username/availability — registration form pre-check. */
userRouter.get(
  '/usernames/:username/availability',
  asyncHandler(async (req, res) => {
    const username = UsernameSchema.parse(req.params.username);
    const available = await isUsernameAvailable(username);
    res.json({ ok: true, data: { available } });
  }),
);

/**
 * GET /api/players/search?q= — low-read player search by username, game UID,
 * IGN or real name (indexed queries on `playerSearch`, paged 20 results).
 */
userRouter.get(
  '/players/search',
  requireSession,
  asyncHandler(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rawCursor = req.query.cursor;
    if (rawCursor !== undefined && typeof rawCursor !== 'string') {
      throw new ApiError(400, 'invalid_search_cursor', 'Search cursor is invalid');
    }
    const page = await searchPlayers(query, req.session!.sub, rawCursor);
    res.json({ ok: true, data: page });
  }),
);

/* ---------- rate limiter for nearby discovery (privacy abuse protection) ---------- */
const nearbyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: { code: 'rate_limited', message: 'Too many nearby searches. Please wait a moment.' } },
});

/** GET /api/players/nearby — finds opted-in players within 10 km. */
userRouter.get(
  '/players/nearby',
  requireSession,
  nearbyLimiter,
  asyncHandler(async (req, res) => {
    const rawCursor = req.query.cursor;
    if (rawCursor !== undefined && typeof rawCursor !== 'string') {
      throw new ApiError(400, 'invalid_nearby_cursor', 'Nearby search cursor is invalid');
    }
    const page = await findNearbyPlayers(req.session!.sub, rawCursor);
    res.json({ ok: true, data: page });
  }),
);

/** GET /api/players/:uid — public player profile (no secrets / private fields). */
userRouter.get(
  '/players/:uid',
  requireSession,
  asyncHandler(async (req, res) => {
    const profile = await getPublicPlayerProfile(req.params.uid ?? '');
    if (!profile) throw new ApiError(404, 'player_not_found', 'Player not found');
    const { getPlayerTeamSummary } = await import('../services/team_profile_service.js');
    const team = await getPlayerTeamSummary(profile.uid).catch(() => null);
    res.json({
      ok: true,
      data: {
        player: profile,
        team,
        matchesPlayed: team?.matchesPlayed ?? 0,
        matchesCompleted: team?.matchesCompleted ?? 0,
      },
    });
  }),
);

/** GET /api/me — returns the profile of the session's user. */
userRouter.get(
  '/me',
  requireSession,
  asyncHandler(async (req, res) => {
    const profile = await getUserProfile(req.session!.sub);
    if (!profile) {
      throw new ApiError(404, 'profile_not_found', 'User profile does not exist');
    }
    res.json({ ok: true, data: { user: profile } });
  }),
);

/** POST /api/me/register — atomically creates a profile and reserves its username. */
userRouter.post(
  '/me/register',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = CreateUserProfileSchema.parse(req.body);
    const email = req.session!.email?.trim().toLowerCase();
    if (!email) {
      throw new ApiError(400, 'email_required', 'A verified account email is required');
    }
    const profile = await createUserProfile(req.session!.sub, email, input);
    res.status(201).json({ ok: true, data: { user: profile } });
  }),
);

/** POST /api/me/google-profile — creates a server-generated Google username. */
userRouter.post(
  '/me/google-profile',
  requireSession,
  asyncHandler(async (req, res) => {
    if (req.session!.provider !== 'google.com' && req.session!.provider !== 'google') {
      throw new ApiError(403, 'google_account_required', 'Google sign-in is required');
    }
    const email = req.session!.email?.trim().toLowerCase();
    if (!email) {
      throw new ApiError(400, 'email_required', 'A verified account email is required');
    }
    const profile = await createGoogleUserProfile({
      uid: req.session!.sub,
      email,
      displayName: req.session!.displayName?.trim() ?? '',
      photoUrl: req.session!.photoUrl ?? '',
    });
    res.status(201).json({ ok: true, data: { user: profile } });
  }),
);

/** POST /api/me/device-token — adds a push token to the authenticated profile. */
userRouter.post(
  '/me/device-token',
  requireSession,
  asyncHandler(async (req, res) => {
    const { token } = DeviceTokenSchema.parse(req.body);
    await addDeviceToken(req.session!.sub, token);
    res.json({ ok: true, data: { saved: true } });
  }),
);

/** GET /api/me/location — returns location-sharing status, never coordinates. */
userRouter.get(
  '/me/location',
  requireSession,
  asyncHandler(async (req, res) => {
    const location = await getPrivateLocationStatus(req.session!.sub);
    res.json({ ok: true, data: { location } });
  }),
);

/** POST /api/me/location — stores APPROXIMATE coordinates in a private backend record. */
userRouter.post(
  '/me/location',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = PreciseLocationSchema.parse(req.body);
    const location = await savePrivatePlayerLocation(req.session!.sub, input);
    const { invalidateNearbyPlayers } = await import('../lib/cache.js');
    await invalidateNearbyPlayers();
    res.json({ ok: true, data: { location } });
  }),
);

/** PATCH /api/me/location — enable/disable Nearby Players discoverability. */
userRouter.patch(
  '/me/location',
  requireSession,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as { discoverable?: unknown };
    if (typeof body.discoverable !== 'boolean') {
      throw new ApiError(400, 'invalid_discoverability', 'discoverable must be true or false');
    }
    const location = await setNearbyDiscoverability(req.session!.sub, body.discoverable);
    const { invalidateNearbyPlayers } = await import('../lib/cache.js');
    await invalidateNearbyPlayers();
    res.json({ ok: true, data: { location } });
  }),
);

/** DELETE /api/me/location — removes the saved location and disables nearby matching. */
userRouter.delete(
  '/me/location',
  requireSession,
  asyncHandler(async (req, res) => {
    await removePrivatePlayerLocation(req.session!.sub);
    const { invalidateNearbyPlayers } = await import('../lib/cache.js');
    await invalidateNearbyPlayers();
    res.json({ ok: true, data: { removed: true } });
  }),
);

/** PATCH /api/me — updates only allow-listed profile fields. */
userRouter.patch(
  '/me',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = UpdateProfileSchema.parse(req.body);
    const profile = await updateUserProfile(req.session!.sub, input);
    if (!profile) {
      throw new ApiError(404, 'user_not_found', 'User profile does not exist');
    }
    // Profile changes must propagate to cached team/match/community data immediately.
    const { invalidateProfile } = await import('../lib/cache.js');
    await invalidateProfile(req.session!.sub);
    const { invalidatePlayerViewCache } = await import('../services/esports_service.js');
    invalidatePlayerViewCache(req.session!.sub);
    res.json({ ok: true, data: { user: profile } });
  }),
);
/**
 * POST /api/me/reauth — re-authentication check before destructive actions
 * (account deletion). Verifies the signed-in account's current password
 * without issuing a new session.
 */
const ReauthSchema = z.object({ password: z.string().min(6).max(200) });
userRouter.post(
  '/me/reauth',
  requireSession,
  asyncHandler(async (req, res) => {
    const input = ReauthSchema.parse(req.body ?? {});
    const { verifyPasswordForSession } = await import('../services/auth_service.js');
    await verifyPasswordForSession(req.session!.sub, input.password);
    res.json({ ok: true, data: { verified: true } });
  }),
);

/**
 * DELETE /api/me/account
 * Permanently deletes the signed-in user's account and all related data
 * (Firebase Auth + Firestore across every module). Irreversible.
 */
userRouter.delete(
  '/me/account',
  requireSession,
  asyncHandler(async (req, res) => {
    const { deleteUserAccountEverywhere } = await import('../services/account_service.js');
    const uid = req.session!.sub;
    const result = await deleteUserAccountEverywhere(uid, { uid, email: req.session!.email, role: req.session!.role }, 'Deleted by user from app settings');
    // Revoke the session so the app is signed out immediately.
    try {
      const { revokeSession } = await import('../lib/session_store.js');
      if (req.session!.jti) await revokeSession(req.session!.jti);
    } catch {
      // best effort
    }
    res.json({ ok: true, data: result });
  }),
);/**
 * GET /api/me/notification-prefs
 * PATCH /api/me/notification-prefs
 * General notification preferences (eSports matches, competitive matches,
 * match invitations, team invitations, match updates, chat, announcements).
 */
userRouter.get(
  '/me/notification-prefs',
  requireSession,
  asyncHandler(async (req, res) => {
    const { getNotificationPrefs } = await import('../services/notification_prefs.js');
    res.json({ ok: true, data: { preferences: await getNotificationPrefs(req.session!.sub) } });
  }),
);

userRouter.patch(
  '/me/notification-prefs',
  requireSession,
  asyncHandler(async (req, res) => {
    const { updateNotificationPrefs, NotificationPrefsSchema } = await import('../services/notification_prefs.js');
    const input = NotificationPrefsSchema.parse(req.body ?? {});
    res.json({ ok: true, data: { preferences: await updateNotificationPrefs(req.session!.sub, input) } });
  }),
);