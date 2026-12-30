import type { UserRecord } from 'firebase-admin/auth';

import { ApiError } from '../lib/errors.js';
import { firebaseAuth } from '../lib/firebase.js';
import { createSessionRecord } from '../lib/session_store.js';
import { signSessionToken, tokenMaxAgeMs } from '../lib/session.js';
import { getEnv } from '../lib/env.js';
import { autoJoinOfficialGroups } from './chat_service.js';
import type {
  CreateUserProfileInput,
  RegisterWithProfileInput,
} from '../schemas/auth_schemas.js';
import {
  createIncompleteProfile,
  createUserProfile,
  ensureUserProfile,
  getUserProfile,
  type UserProfile,
} from './user_service.js';

/**
 * Account lifecycle operations. All Firebase Auth and Firestore access runs
 * here through the trusted Admin SDK — the app never handles passwords or
 * writes profile data directly.
 */

export interface IssuedSession {
  sessionToken: string;
  sessionExpiresInMs: number;
  user: UserProfile;
}

/** Maps Firebase Auth error codes to safe API errors without leaking account existence. */
export function mapFirebaseAuthError(err: unknown): ApiError {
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
    case 'auth/invalid-email':
      return new ApiError(400, 'invalid_email', 'That email address looks invalid');
    case 'auth/user-disabled':
      return new ApiError(403, 'account_disabled', 'This account has been disabled');
    case 'auth/too-many-requests':
      return new ApiError(429, 'too_many_requests', 'Too many attempts. Try again later');
    default:
      return new ApiError(400, 'auth_error', 'Authentication failed');
  }
}

/** Signs a session JWT and records it server-side so it can be revoked. */
export async function issueSession(profile: UserProfile): Promise<IssuedSession> {
  const env = getEnv();
  const maxAgeMs = tokenMaxAgeMs(env.JWT_EXPIRES_IN);
  const expiresAt = Date.now() + maxAgeMs;
  const jti = await createSessionRecord(profile.uid, expiresAt);

  const sessionToken = signSessionToken({
    sub: profile.uid,
    jti,
    email: profile.email,
    role: profile.role,
    displayName: profile.displayName || undefined,
    photoUrl: profile.profileImageUrl || undefined,
    provider: profile.provider,
  });

  return { sessionToken, sessionExpiresInMs: maxAgeMs, user: profile };
}

/**
 * Creates the Firebase Auth account **and** the player profile.
 *
 * The profile (with transactional username reservation) is created first-class;
 * if it fails for any reason after the Auth user exists, the Auth user is
 * deleted so a failed registration never leaves an orphan account behind.
 */
export async function registerAccount(input: RegisterWithProfileInput): Promise<IssuedSession> {
  const email = input.email.trim().toLowerCase();

  let userRecord: UserRecord;
  try {
    userRecord = await firebaseAuth().createUser({
      email,
      password: input.password,
      displayName: input.realName,
      emailVerified: false,
    });
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }

  try {
    const profileInput: CreateUserProfileInput = {
      realName: input.realName,
      username: input.username,
      ign: input.ign,
      gameUid: input.gameUid,
      gameRegion: input.gameRegion,
      profileImageUrl: input.profileImageUrl ?? '',
    };
    const profile = await createUserProfile(userRecord.uid, email, profileInput);
    // Admin-controlled automatic membership in official chat groups (non-fatal).
    await autoJoinOfficialGroups(userRecord.uid).catch(() => undefined);
    return issueSession(profile);
  } catch (err) {
    // Compensation: never leave an Auth account without its profile.
    await firebaseAuth()
      .deleteUser(userRecord.uid)
      .catch(() => undefined);
    throw err;
  }
}

/**
 * Verifies email/password credentials with the Admin SDK and returns a session.
 *
 * Uses the Identity Toolkit REST `accounts:signInWithPassword` endpoint because
 * firebase-admin does not expose a password sign-in helper. The API key is
 * project configuration (not a secret); the password only travels
 * app → backend → Google over TLS.
 */
export async function loginWithPassword(
  email: string,
  password: string,
): Promise<IssuedSession> {
  const normalizedEmail = email.trim().toLowerCase();
  const apiKey = getEnv().FIREBASE_WEB_API_KEY;
  if (!apiKey) {
    throw new ApiError(503, 'login_unavailable', 'Password sign-in is not configured');
  }

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: normalizedEmail,
        password,
        returnSecureToken: true,
      }),
    },
  );

  const payload = (await response.json().catch(() => null)) as
    | { localId?: string; idToken?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !payload?.localId || !payload.idToken) {
    const message = payload?.error?.message ?? '';
    if (
      message.startsWith('INVALID_PASSWORD') ||
      message.startsWith('EMAIL_NOT_FOUND') ||
      message.startsWith('INVALID_LOGIN_CREDENTIALS') ||
      message.startsWith('INVALID_EMAIL')
    ) {
      throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password');
    }
    if (message.startsWith('USER_DISABLED')) {
      throw new ApiError(403, 'account_disabled', 'This account has been disabled');
    }
    if (message.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      throw new ApiError(429, 'too_many_requests', 'Too many attempts. Try again later');
    }
    throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password');
  }

  const uid = payload.localId;
  // The password check already succeeded at Identity Toolkit, so a failure to
  // verify the returned token is a server-side problem (revoked service-account
  // key, quota, clock skew, network) — never "wrong password". Surface it
  // instead of swallowing it into the misleading invalid_credentials error.
  let decoded: Awaited<ReturnType<ReturnType<typeof firebaseAuth>['verifyIdToken']>>;
  try {
    decoded = await firebaseAuth().verifyIdToken(payload.idToken, true);
  } catch (err) {
    console.error('[auth] verifyIdToken failed after valid password sign-in:', err);
    const raw = err instanceof Error ? err.message : String(err);
    if (/invalid_grant|Invalid JWT Signature|invalid_client|unauthorized_client/i.test(raw)) {
      throw new ApiError(
        503,
        'auth_unavailable',
        'Login is temporarily unavailable: the server Firebase credentials are invalid or revoked.',
      );
    }
    if (/RESOURCE_EXHAUSTED|Quota exceeded|quota exceeded/i.test(raw)) {
      throw new ApiError(503, 'service_busy', 'The server is busy right now. Please try again shortly.');
    }
    throw new ApiError(503, 'auth_unavailable', 'Login is temporarily unavailable. Please try again shortly.');
  }
  if (!decoded || decoded.uid !== uid) {
    throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password');
  }

  const profile = await ensureUserProfile({
    uid,
    email: decoded.email ?? normalizedEmail,
    displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
    photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
    provider: decoded.firebase?.sign_in_provider,
  });

  if (!profile.isActive) {
    throw new ApiError(403, 'account_disabled', 'This account has been disabled');
  }

  return issueSession(profile);
}

/**
 * Sends a password-reset email through Firebase.
 *
 * The Admin SDK identifies the account (and ignores unknown emails) while the
 * Identity Toolkit sends the email using the project's reset template. The
 * result is identical whether or not the address is registered, so callers
 * cannot enumerate accounts.
 */
export async function requestPasswordReset(email: string): Promise<{ sent: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();

  let exists = true;
  try {
    await firebaseAuth().getUserByEmail(normalizedEmail);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'auth/user-not-found') exists = false;
    else if (code === 'auth/invalid-email') {
      throw new ApiError(400, 'invalid_email', 'That email address looks invalid');
    } else {
      throw mapFirebaseAuthError(err);
    }
  }

  if (exists) {
    await sendPasswordResetEmail(normalizedEmail);
  }
  return { sent: true };
}

/** Triggers Firebase's built-in password reset email (Identity Toolkit REST). */
async function sendPasswordResetEmail(email: string): Promise<void> {
  const apiKey = getEnv().FIREBASE_WEB_API_KEY;
  if (!apiKey) {
    // Without a web API key there is no way to deliver the email. Fail loudly
    // in development so misconfiguration is caught immediately.
    throw new ApiError(503, 'reset_unavailable', 'Password reset email is not configured');
  }

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
    },
  );

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    const message = payload?.error?.message ?? '';
    if (message.startsWith('EMAIL_NOT_FOUND')) return;
    if (message.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      throw new ApiError(429, 'too_many_requests', 'Too many attempts. Try again later');
    }
    throw new ApiError(502, 'email_delivery_failed', 'Could not send the reset email');
  }
}

/**
 * Re-authentication check for sensitive actions (account deletion).
 *
 * Verifies the account's password against Identity Toolkit without issuing a
 * new session, and confirms the verified uid matches the signed-in session so
 * a password belonging to a different account can never be accepted.
 */
export async function verifyPasswordForSession(uid: string, password: string): Promise<void> {
  if (!password || password.length < 6) {
    throw new ApiError(400, 'password_required', 'Enter your current password to continue');
  }
  const apiKey = getEnv().FIREBASE_WEB_API_KEY;
  if (!apiKey) {
    throw new ApiError(503, 'login_unavailable', 'Password sign-in is not configured');
  }
  let email: string | undefined;
  try {
    email = (await firebaseAuth().getUser(uid)).email ?? undefined;
  } catch {
    throw new ApiError(404, 'user_not_found', 'Account not found');
  }
  if (!email) {
    throw new ApiError(400, 'password_not_supported', 'This account does not use a password. Sign in with its provider to continue.');
  }
  // Same Identity Toolkit credential check as login, but no session is issued.
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password, returnSecureToken: true }),
    },
  );
  const payload = (await response.json().catch(() => null)) as
    | { localId?: string; error?: { message?: string } }
    | null;
  if (!response.ok || !payload?.localId) {
    const message = payload?.error?.message ?? '';
    if (message.startsWith('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      throw new ApiError(429, 'too_many_requests', 'Too many attempts. Try again later');
    }
    throw new ApiError(401, 'invalid_credentials', 'Incorrect password');
  }
  if (payload.localId !== uid) {
    throw new ApiError(401, 'invalid_credentials', 'Incorrect password');
  }
}

/** Creates an incomplete profile for an authenticated account (recovery path). */
export async function ensureIncompleteProfile(
  uid: string,
  email: string,
): Promise<UserProfile> {
  const existing = await getUserProfile(uid);
  if (existing) return existing;
  return createIncompleteProfile(uid, email);
}
