import {
  GoogleAuthProvider,
  getAdditionalUserInfo,
  signInWithCredential,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';

import { getFirebaseAuth } from './firebase';
import {
  apiRequest,
  clearBackendSession,
  setBackendSession,
  type BackendSession,
} from './apiClient';
import type { LoginInput, RegisterInput } from '../types/auth';
import type { UserProfile } from '../types/user';

/**
 * Auth service — all account lifecycle calls go through the backend API.
 *
 * The backend (Admin SDK) verifies credentials, creates accounts, sends
 * password-reset emails and issues revocable session tokens. The app only
 * uses the Firebase client SDK for Google sign-in, where Google requires a
 * client-side credential exchange.
 */

/** Thrown when the user dismisses the Google account chooser. */
export class GoogleSignInCancelledError extends Error {
  constructor() {
    super('Google sign-in was cancelled');
    this.name = 'GoogleSignInCancelledError';
  }
}

export interface GoogleAuthResult {
  user: User;
  /** True the first time this Google account signs in to FFx Axis. */
  isNewUser: boolean;
}

/** Email/password sign-in through the backend (Admin SDK verified). */
export async function signInWithEmail(input: LoginInput): Promise<UserProfile> {
  const session = await apiRequest<BackendSession>('/api/auth/login', {
    method: 'POST',
    body: {
      email: input.email.trim().toLowerCase(),
      password: input.password,
    },
    authenticated: false,
  });
  await setBackendSession(session);
  return session.user;
}

/**
 * Creates the Firebase Auth account and profile server-side in one call.
 * If the profile cannot be created, the backend rolls the Auth account back.
 */
export async function registerWithEmail(input: RegisterInput): Promise<UserProfile> {
  const session = await apiRequest<BackendSession>('/api/auth/register', {
    method: 'POST',
    body: {
      email: input.email.trim().toLowerCase(),
      password: input.password,
      realName: input.realName,
      username: input.username,
      ign: input.ign,
      gameUid: input.gameUid,
      gameRegion: input.gameRegion,
      profileImageUrl: input.profileImageUrl ?? '',
    },
    authenticated: false,
  });
  await setBackendSession(session);
  return session.user;
}

/** Sends the password-reset email through the backend (Admin SDK). */
export async function sendPasswordResetEmail(email: string): Promise<void> {
  await apiRequest<{ sent: boolean }>('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: email.trim().toLowerCase() },
    authenticated: false,
  });
}

/** Revokes the backend session and signs out of Google (if applicable). */
export async function signOutAuth(): Promise<void> {
  try {
    await apiRequest<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' });
  } catch {
    // Even if the network call fails, the local session is dropped below.
  }
  await clearBackendSession();
  try {
    await GoogleSignin.signOut();
  } catch {
    // Google sign-out is best-effort.
  }
  try {
    await firebaseSignOut(getFirebaseAuth());
  } catch {
    // Firebase client sign-out is best-effort.
  }
}

/** Configures the native Google Sign-In module (idempotent). */
export function configureGoogleSignIn(): void {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  GoogleSignin.configure({
    webClientId: webClientId || undefined,
    offlineAccess: false,
  });
}

/**
 * Native Google account chooser → Google ID token → Firebase credential.
 * Register and login share this flow: `isNewUser` tells the caller whether
 * the backend must create a profile.
 */
export async function signInWithGoogleAuth(): Promise<GoogleAuthResult> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) {
    // Native Google Sign-In needs an OAuth 2.0 Web client ID from the same Firebase
    // project (and a matching Android client with the app's SHA-1 in Google Cloud).
    // Without it Google returns DEVELOPER_ERROR.
    throw new Error(
      'Google sign-in is not configured yet. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and add the Android OAuth client in Firebase/Google Cloud.',
    );
  }
  configureGoogleSignIn();

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();

    if (isCancelledResponse(response)) {
      throw new GoogleSignInCancelledError();
    }

    const idToken = response.data?.idToken;
    if (!idToken) {
      throw new Error(
        'Google did not return an ID token. Check the web client ID configuration.',
      );
    }

    const credential = GoogleAuthProvider.credential(idToken);
    const userCredential = await signInWithCredential(getFirebaseAuth(), credential);
    const info = getAdditionalUserInfo(userCredential);

    return { user: userCredential.user, isNewUser: info?.isNewUser ?? false };
  } catch (err) {
    if (err instanceof GoogleSignInCancelledError) throw err;
    if (isErrorWithCode(err) && err.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new GoogleSignInCancelledError();
    }
    if (isErrorWithCode(err) && err.code === '10') {
      // Android DEVELOPER_ERROR (status code 10): OAuth client / SHA-1 mismatch.
      throw new Error(
        'Google sign-in is not configured for this build. The Android OAuth client (package com.axis.ffx + signing SHA-1) and Web client ID must be added in Firebase/Google Cloud, then rebuild the app.',
      );
    }
    throw err;
  }
}

/** Exchanges the current Firebase ID token (Google sign-in) for a backend session. */
export async function exchangeFirebaseSession(): Promise<BackendSession> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Google sign-in did not complete. Please try again.');
  const idToken = await user.getIdToken(true);
  const session = await apiRequest<BackendSession>('/api/auth/session', {
    method: 'POST',
    body: { idToken },
    authenticated: false,
  });
  await setBackendSession(session);
  return session;
}
