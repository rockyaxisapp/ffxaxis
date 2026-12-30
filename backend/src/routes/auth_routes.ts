import { Router } from 'express';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { firebaseAuth } from '../lib/firebase.js';
import { revokeSession } from '../lib/session_store.js';
import {
  ForgotPasswordSchema,
  LoginSchema,
  RefreshSchema,
  RegisterWithProfileSchema,
} from '../schemas/auth_schemas.js';
import {
  ensureIncompleteProfile,
  issueSession,
  loginWithPassword,
  mapFirebaseAuthError,
  registerAccount,
  requestPasswordReset,
} from '../services/auth_service.js';
import { ensureUserProfile, getUserProfile } from '../services/user_service.js';
import { requireSession } from '../middleware/auth.js';

export const authRouter = Router();

/**
 * POST /api/auth/session
 *
 * Exchanges a verified Firebase ID token (e.g. from Google sign-in) for an
 * API session. Does not create or modify a Firestore profile.
 */
authRouter.post(
  '/session',
  asyncHandler(async (req, res) => {
    const { idToken } = RefreshSchema.parse(req.body);

    let decoded;
    try {
      decoded = await firebaseAuth().verifyIdToken(idToken, true);
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }

    const profile = await getUserProfile(decoded.uid);
    if (profile && !profile.isActive) {
      throw new ApiError(403, 'account_disabled', 'This account has been disabled');
    }

    const session = await issueSession({
      uid: decoded.uid,
      email: decoded.email ?? '',
      realName: profile?.realName ?? '',
      displayName: profile?.displayName ?? (typeof decoded.name === 'string' ? decoded.name : ''),
      username: profile?.username ?? '',
      ign: profile?.ign ?? '',
      gameUid: profile?.gameUid ?? '',
      gameRegion: profile?.gameRegion ?? '',
      gameLevel: profile?.gameLevel ?? '',
      gender: profile?.gender ?? 'Prefer not to say',
      profileImageUrl:
        profile?.profileImageUrl ?? (typeof decoded.picture === 'string' ? decoded.picture : ''),
      photoUrl: profile?.photoUrl ?? (typeof decoded.picture === 'string' ? decoded.picture : ''),
      role: profile?.role ?? 'user',
      bio: profile?.bio ?? '',
      country: profile?.country ?? '',
      language: profile?.language ?? '',
      address: profile?.address ?? '',
      contactPhone: profile?.contactPhone ?? '',
      contactEmail: profile?.contactEmail ?? '',
      socials: profile?.socials ?? {
        youtube: '',
        youtubeHandle: '',
        tiktok: '',
        tiktokHandle: '',
        facebook: '',
        facebookHandle: '',
        instagram: '',
        instagramHandle: '',
        twitter: '',
        discord: '',
      },
      deviceName: profile?.deviceName ?? '',
      provider:
        profile?.provider ??
        (decoded.firebase?.sign_in_provider === 'google.com' ? 'google' : 'password'),
      createdAt: profile?.createdAt ?? null,
      updatedAt: profile?.updatedAt ?? null,
      isActive: !profile || profile.isActive !== false,
      profileCompleted: profile?.profileCompleted ?? false,
    });

    res.json({ ok: true, data: session });
  }),
);

/**
 * POST /api/auth/register
 *
 * Creates the Firebase Auth account and the matching Firestore profile in one
 * Admin SDK operation. If the profile cannot be saved (e.g. username taken),
 * the Auth account is rolled back. Returns an API session on success.
 */
authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const input = RegisterWithProfileSchema.parse(req.body);
    const session = await registerAccount(input);
    res.status(201).json({ ok: true, data: session });
  }),
);

/**
 * POST /api/auth/login
 *
 * Verifies email/password server-side (Admin SDK / Identity Toolkit) and
 * returns an API session. The app never calls Firebase Auth for passwords.
 */
authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const session = await loginWithPassword(input.email, input.password);
    res.json({ ok: true, data: session });
  }),
);

/**
 * POST /api/auth/forgot-password
 *
 * Triggers a password-reset email through the Admin SDK. The response is the
 * same whether or not the account exists (no user enumeration).
 */
authRouter.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const input = ForgotPasswordSchema.parse(req.body);
    const result = await requestPasswordReset(input.email);
    res.json({ ok: true, data: { sent: result.sent } });
  }),
);

/** POST /api/auth/refresh — exchanges a fresh Firebase ID token for a new session JWT. */
authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const input = RefreshSchema.parse(req.body);

    let decoded;
    try {
      decoded = await firebaseAuth().verifyIdToken(input.idToken, true);
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }

    const profile = await ensureUserProfile({
      uid: decoded.uid,
      email: decoded.email,
      displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
      photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      provider: decoded.firebase?.sign_in_provider,
    });

    res.json({ ok: true, data: await issueSession(profile) });
  }),
);

/**
 * POST /api/auth/incomplete — records an authenticated account awaiting profile setup.
 * Kept on the auth router so the recovery flow stays with account lifecycle.
 */
authRouter.post(
  '/incomplete',
  requireSession,
  asyncHandler(async (req, res) => {
    const email = req.session!.email?.trim().toLowerCase();
    if (!email) {
      throw new ApiError(400, 'email_required', 'A verified account email is required');
    }
    const profile = await ensureIncompleteProfile(req.session!.sub, email);
    res.status(201).json({ ok: true, data: { user: profile } });
  }),
);

/**
 * POST /api/auth/logout
 *
 * Revokes the caller's API session server-side (deletes its `sessions/{jti}`
 * record), so the token is rejected immediately even before it expires.
 */
authRouter.post(
  '/logout',
  requireSession,
  asyncHandler(async (req, res) => {
    if (req.session?.jti) await revokeSession(req.session.jti);
    res.json({ ok: true, data: { loggedOut: true } });
  }),
);

/**
 * POST /api/auth/account-deletion-request
 *
 * External web account deletion mechanism (Google Play requirement): a user who
 * cannot access the app can request permanent deletion from the hosted web page
 * by verifying their email + password. No session is created; the credentials
 * are verified against Firebase, then the same full deletion routine runs.
 */
authRouter.post(
  '/account-deletion-request',
  asyncHandler(async (req, res) => {
    const { email, password } = LoginSchema.parse(req.body ?? {});
    const normalizedEmail = email.trim().toLowerCase();
    // Verify credentials without creating a session.
    const { firebaseAuth: adminAuth } = await import('../lib/firebase.js');
    const { getEnv } = await import('../lib/env.js');
    const apiKey = getEnv().FIREBASE_WEB_API_KEY;
    if (!apiKey) throw new ApiError(503, 'deletion_unavailable', 'Account deletion is temporarily unavailable');
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, password, returnSecureToken: true }),
      },
    );
    const payload = (await response.json().catch(() => null)) as { localId?: string; error?: { message?: string } } | null;
    if (!response.ok || !payload?.localId) {
      throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password');
    }
    const uid = payload.localId;
    // Confirm the Auth record exists (avoid deleting an arbitrary uid).
    await adminAuth().getUser(uid).catch(() => {
      throw new ApiError(404, 'account_not_found', 'No account found for these credentials');
    });
    const { deleteUserAccountEverywhere } = await import('../services/account_service.js');
    const result = await deleteUserAccountEverywhere(uid, { uid, email: normalizedEmail, role: 'user' }, 'Deleted via web account deletion page');
    res.json({ ok: true, data: { deleted: true, removed: result.removed } });
  }),
);
