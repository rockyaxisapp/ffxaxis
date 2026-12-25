import { Router } from 'express';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/async_handler.js';
import { firebaseAuth } from '../lib/firebase.js';
import { signSessionToken, tokenMaxAgeMs } from '../lib/session.js';
import { getEnv } from '../lib/env.js';
import { RefreshSchema, RegisterSchema } from '../schemas/auth_schemas.js';
import {
  ensureUserProfile,
  getUserProfile,
  type UserProfile,
} from '../services/user_service.js';

export const authRouter = Router();

/**
 * Maps Firebase Auth error codes to safe API errors.
 * Login errors stay generic so they do not reveal whether an email exists.
 */
function mapFirebaseAuthError(err: unknown): ApiError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/email-already-exists':
      return new ApiError(409, 'email_in_use', 'An account with this email already exists');
    case 'auth/invalid-password':
    case 'auth/weak-password':
      return new ApiError(400, 'weak_password', 'Password must be at least 8 characters');
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return new ApiError(401, 'invalid_credentials', 'Incorrect email or password');
    case 'auth/invalid-id-token':
    case 'auth/id-token-expired':
      return new ApiError(401, 'invalid_token', 'Firebase session is invalid or expired');
    case 'auth/too-many-requests':
      return new ApiError(429, 'too_many_requests', 'Too many attempts. Try again later');
    default:
      return new ApiError(400, 'auth_error', 'Authentication failed');
  }
}

function sessionResponse(profile: UserProfile) {
  const env = getEnv();
  const sessionToken = signSessionToken({
    sub: profile.uid,
    email: profile.email,
    role: profile.role,
  });

  return {
    ok: true as const,
    data: {
      sessionToken,
      sessionExpiresInMs: tokenMaxAgeMs(env.JWT_EXPIRES_IN),
      user: profile,
    },
  };
}

/**
 * POST /api/auth/session
 *
 * Exchanges a verified Firebase ID token for an API session without creating
 * or modifying a Firestore profile. All app data access uses this API session.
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
    const sessionToken = signSessionToken({
      sub: decoded.uid,
      email: decoded.email,
      role: profile?.role ?? 'user',
      displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
      photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      provider: decoded.firebase?.sign_in_provider,
    });

    res.json({
      ok: true,
      data: {
        sessionToken,
        sessionExpiresInMs: tokenMaxAgeMs(getEnv().JWT_EXPIRES_IN),
        profile,
      },
    });
  }),
);

/**
 * POST /api/auth/register
 *
 * Creates the Firebase Auth user and the matching Firestore profile.
 * The app is expected to sign in with Firebase Auth afterwards to obtain
 * its own ID token (keeps the password out of subsequent requests).
 */
authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const input = RegisterSchema.parse(req.body);

    let userRecord;
    try {
      userRecord = await firebaseAuth().createUser({
        email: input.email,
        password: input.password,
        displayName: input.displayName,
        emailVerified: false,
      });
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }

    const profile = await ensureUserProfile({
      uid: userRecord.uid,
      email: input.email,
      displayName: input.displayName,
    });

    res.status(201).json(sessionResponse(profile));
  }),
);

/**
 * POST /api/auth/login
 *
 * The Flutter app signs in with the Firebase Auth SDK (email/password),
 * then sends the resulting **Firebase ID token** here as `idToken`.
 * This endpoint verifies it, syncs the Firestore profile, and returns a
 * backend session JWT for calling the rest of the API.
 */
authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const idToken = (req.body as { idToken?: unknown }).idToken;
    if (typeof idToken !== 'string' || idToken.length < 20) {
      throw new ApiError(
        400,
        'id_token_required',
        'Send the Firebase ID token from the app as `idToken`',
      );
    }

    let decoded;
    try {
      decoded = await firebaseAuth().verifyIdToken(idToken, true);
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

    res.json(sessionResponse(profile));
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

    res.json(sessionResponse(profile));
  }),
);

/** POST /api/auth/logout — the app drops its session token; endpoint exists for symmetry. */
authRouter.post(
  '/logout',
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: { loggedOut: true } });
  }),
);
