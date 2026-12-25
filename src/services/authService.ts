import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  onAuthStateChanged,
  sendPasswordResetEmail as firebaseSendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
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
import type { LoginInput, RegisterInput } from '../types/auth';

/** Subscribes to Firebase Auth state changes (persisted session restored). */
export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebaseAuth(), callback);
}

/** Returns the currently signed-in Firebase user, if any. */
export function getCurrentAuthUser(): User | null {
  return getFirebaseAuth().currentUser;
}

export async function signInWithEmail(input: LoginInput): Promise<User> {
  const credential = await signInWithEmailAndPassword(
    getFirebaseAuth(),
    input.email.trim().toLowerCase(),
    input.password,
  );
  return credential.user;
}

/**
 * Creates the Firebase Auth account only.
 * The profile document is written by `createUserProfile` (transactional
 * username reservation). If that fails, the caller cleans up so no orphan
 * account is left behind.
 */
export async function createAuthAccount(input: RegisterInput): Promise<User> {
  const credential = await createUserWithEmailAndPassword(
    getFirebaseAuth(),
    input.email.trim().toLowerCase(),
    input.password,
  );
  return credential.user;
}

export async function signOutAuth(): Promise<void> {
  await firebaseSignOut(getFirebaseAuth());
  try {
    await GoogleSignin.signOut();
  } catch {
    // Google sign-out is best-effort after Firebase has signed out.
  }
}

export async function sendPasswordResetEmail(email: string): Promise<void> {
  await firebaseSendPasswordResetEmail(getFirebaseAuth(), email.trim().toLowerCase());
}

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

/** Configures the native Google Sign-In module (idempotent). */
export function configureGoogleSignIn(): void {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  GoogleSignin.configure({
    // Required on Android to obtain an ID token. Falls back to the web client
    // from google-services.json when not set explicitly.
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
    throw err;
  }
}
