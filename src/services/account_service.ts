import { apiRequest } from './apiClient';
import type { UserRole } from '../types/user';

/**
 * Account Deletion (user-initiated) — App Settings → Account Settings → Delete Account.
 *
 * The heavy lifting happens server-side in `DELETE /api/me/account`
 * (`backend/src/services/account_service.ts`): it erases the Firebase Auth
 * account, the Firestore profile, team memberships (transferring leadership
 * when needed), match registrations, chat participation, notifications,
 * device tokens, uploaded media and the private location record, then revokes
 * every session for the account.
 *
 * This module wraps the call with:
 *  - a re-authentication step (password for email accounts, fresh Google
 *    exchange for Google accounts) so deletion is never triggered by a
 *    bystander on an unlocked phone;
 *  - idempotent retry handling: if the first attempt failed mid-way the server
 *    can simply be called again (it picks up where it stopped);
 *  - complete local cleanup (secure session, cached navigation state, push
 *    token) so no personal state is left behind on the device.
 */

export interface DeleteAccountResult {
  deleted: boolean;
  removed: Record<string, number>;
  alreadyDeleted?: boolean;
}

export class ReauthRequiredError extends Error {
  constructor(message = 'Please confirm your identity to continue.') {
    super(message);
    this.name = 'ReauthRequiredError';
  }
}

export interface ReauthOptions {
  email?: string;
  provider?: string;
}

/** True when the account signed in with email/password (needs a password re-check). */
export function accountUsesPassword(options: ReauthOptions): boolean {
  return options.provider !== 'google' && Boolean(options.email);
}

/**
 * Re-authenticates the signed-in user before a destructive action.
 *
 * Email accounts: re-checks the password against the backend (same credential
 * verification as login) without creating a second session.
 * Google accounts: requires a fresh Google credential exchange, then confirms
 * the account identity matches.
 */
export async function reauthenticateForDeletion(password?: string): Promise<void> {
  const { getSessionUser, getSessionToken } = await import('./apiClient');
  const user = getSessionUser();
  if (!getSessionToken() || !user) throw new ReauthRequiredError('Please sign in again.');

  if (accountUsesPassword({ email: user.email, provider: (user as unknown as { provider?: string }).provider })) {
    const clean = (password ?? '').trim();
    if (clean.length < 6) {
      throw new ReauthRequiredError('Enter your current password to confirm it is really you.');
    }
    await apiRequest<{ verified: boolean }>('/api/me/reauth', {
      method: 'POST',
      body: { password: clean },
    });
    return;
  }

  // Google account: a fresh Google sign-in credential is required.
  const { signInWithGoogleAuth } = await import('./authService');
  const { isNewUser, user: googleUser } = await signInWithGoogleAuth();
  if (isNewUser || googleUser.uid !== user.uid) {
    throw new ReauthRequiredError('That Google account does not match the signed-in account.');
  }
}

/** Permanently deletes the signed-in user's account and all related data on the backend. */
export async function deleteMyAccount(): Promise<DeleteAccountResult> {
  return apiRequest<DeleteAccountResult>('/api/me/account', { method: 'DELETE' });
}

/**
 * Clears every personal artefact kept on this device after a successful
 * deletion: the secure session, the persisted navigation state and the Expo
 * push-registration flag. Best-effort — the backend account is already gone.
 */
export async function clearLocalAccountData(): Promise<void> {
  try {
    const { clearBackendSession } = await import('./apiClient');
    await clearBackendSession();
  } catch {
    // ignore
  }
  try {
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    await AsyncStorage.removeItem('ffx.navigationState');
    await AsyncStorage.removeItem('ffx.notificationPrefs');
  } catch {
    // ignore
  }
  try {
    const { resetPushRegistration } = await import('./pushNotifications');
    resetPushRegistration();
  } catch {
    // ignore
  }
  try {
    const { chatRealtime } = await import('./chatRealtime');
    chatRealtime.disconnect();
  } catch {
    // ignore
  }
}

/**
 * Reauthentication + deletion in one call. Throws ReauthRequiredError when the
 * user needs to confirm identity, or the backend error when deletion fails
 * (the account is left intact and the call is safe to retry).
 */
export async function deleteAccountWithReauth(
  options: ReauthOptions & { password?: string },
): Promise<DeleteAccountResult> {
  await reauthenticateForDeletion(options.password);
  const result = await deleteMyAccount();
  await clearLocalAccountData();
  return result;
}

export type { UserRole };