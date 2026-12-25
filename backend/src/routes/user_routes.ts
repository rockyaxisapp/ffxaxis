import { Router } from 'express';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { requireSession } from '../middleware/auth.js';
import {
  CreateUserProfileSchema,
  DeviceTokenSchema,
  UpdateProfileSchema,
  UsernameSchema,
} from '../schemas/auth_schemas.js';
import {
  addDeviceToken,
  createGoogleUserProfile,
  createIncompleteProfile,
  createUserProfile,
  getUserProfile,
  isUsernameAvailable,
  updateUserProfile,
} from '../services/user_service.js';

export const userRouter = Router();

/** GET /api/usernames/:username/availability — registration form pre-check. */
userRouter.get(
  '/usernames/:username/availability',
  asyncHandler(async (req, res) => {
    const username = UsernameSchema.parse(req.params.username);
    const available = await isUsernameAvailable(username);
    res.json({ ok: true, data: { available } });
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

/** POST /api/me/incomplete — records an authenticated account awaiting profile setup. */
userRouter.post(
  '/me/incomplete',
  requireSession,
  asyncHandler(async (req, res) => {
    const email = req.session!.email?.trim().toLowerCase();
    if (!email) {
      throw new ApiError(400, 'email_required', 'A verified account email is required');
    }
    const profile = await createIncompleteProfile(req.session!.sub, email);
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
    res.json({ ok: true, data: { user: profile } });
  }),
);
