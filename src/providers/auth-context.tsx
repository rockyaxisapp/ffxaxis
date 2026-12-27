import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  GoogleSignInCancelledError,
  exchangeFirebaseSession,
  registerWithEmail,
  sendPasswordResetEmail,
  signInWithEmail,
  signInWithGoogleAuth,
  signOutAuth,
} from '../services/authService';
import {
  createGoogleUserProfile,
  createIncompleteProfile,
  createUserProfile,
  getUserProfile as fetchUserProfile,
  UsernameTakenError,
} from '../services/userService';
import {
  ApiClientError,
  clearBackendSession,
  getSessionUser,
  restoreBackendSession,
  updateStoredUser,
} from '../services/apiClient';
import { friendlyAuthError } from '../utils/errors';
import { configureNotificationHandler, registerForPushNotifications } from '../services/pushNotifications';
import { registerChatPushToken } from '../services/chatService';
import { chatRealtime, type RealtimeEvent } from '../services/chatRealtime';
import { navigateToIncomingCall } from '../navigation/navigationRef';
import type { CallSession } from '../types/chat';
import type { LoginInput, RegisterInput } from '../types/auth';
import type { UserProfile } from '../types/user';

/**
 * Auth state is driven by the backend session (issued by the API and stored
 * in secure storage). Email/password login, registration and password reset
 * all run server-side through the Admin SDK; the app never handles Firebase
 * client auth state for those flows.
 */

export interface AuthContextValue {
  /** True when a backend session exists and its profile is loaded. */
  isAuthenticated: boolean;
  /** Backend profile for the signed-in user, or null. */
  profile: UserProfile | null;
  /** True during the initial session restoration (splash screen). */
  isRestoring: boolean;
  /** True while the backend profile is being fetched. */
  isProfileLoading: boolean;
  /** Present when the backend could not load the signed-in user's profile. */
  profileError: string | null;
  /** Keeps the registration form open while a Google profile is being completed. */
  isGoogleRegistrationPending: boolean;
  /** Keeps auth navigation mounted while a new email account is being created. */
  isRegistrationPending: boolean;
  /** Keeps auth navigation mounted while Google login provisions a new profile. */
  isGoogleSignInPending: boolean;
  /** True if the user has no completed profile (needs to finish sign-up). */
  needsProfile: boolean;
  signIn: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  /**
   * Google sign-in (returning users). Resolves to `false` when the user
   * simply closed the account chooser.
   */
  signInWithGoogle: () => Promise<boolean>;
  /**
   * Google register: authenticates with Google and returns the account's
   * Google identity so the registration form can be prefilled and the user
   * completes the remaining fields before creating the profile.
   * Resolves to `null` if the user cancelled.
   */
  signInWithGoogleForRegister: () => Promise<GooglePrefill | null>;
  /** Completes a registration that was started with Google. */
  completeGoogleRegistration: (input: RegisterInput) => Promise<void>;
  /** Creates a minimal incomplete profile for an orphaned Auth account. */
  continueIncompleteRegistration: () => Promise<UserProfile>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

export interface GooglePrefill {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
}

interface ProfileState {
  uid: string;
  profile: UserProfile | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profileState, setProfileState] = useState<ProfileState | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [isGoogleRegistrationPending, setIsGoogleRegistrationPending] = useState(false);
  const [isRegistrationPending, setIsRegistrationPending] = useState(false);
  const [isGoogleSignInPending, setIsGoogleSignInPending] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const profile = profileState?.profile ?? null;
  const sessionUid = profileState?.uid ?? null;
  const isAuthenticated = profileState !== null;
  const isProfileLoading = false;

  // Register for community push notifications once a session exists.
  useEffect(() => {
    if (!sessionUid) return;
    configureNotificationHandler();
    void registerForPushNotifications().then((token) => {
      if (token) void registerChatPushToken(token).catch(() => undefined);
    });
    // Keep the real-time chat socket connected so incoming calls/messages reach
    // the app even when the Chats tab is not focused.
    chatRealtime.connect();
    return () => {
      chatRealtime.disconnect();
    };
  }, [sessionUid]);

  // App-wide incoming call listener: opens the Call screen (ringing UI) no
  // matter which tab/screen is focused when a call arrives.
  useEffect(() => {
    if (!sessionUid) return;
    const unsubscribe = chatRealtime.addListener((event: RealtimeEvent) => {
      if (event.type !== 'call' || event.event !== 'ringing') return;
      const call = event.call as CallSession;
      if (!call || call.callerId === sessionUid) return;
      navigateToIncomingCall({
        callId: call.id,
        kind: call.kind,
        isGroup: call.isGroup,
        conversationId: call.conversationId,
        role: 'callee',
        peerName: call.callerName ?? 'FFx Axis user',
      });
    });
    return unsubscribe;
  }, [sessionUid]);

  // Restore the persisted backend session once on launch, then verify the
  // profile against the backend (so revoked/expired tokens are caught).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await restoreBackendSession();
      const stored = getSessionUser();
      if (cancelled) return;

      if (stored) {
        setProfileState({ uid: stored.uid, profile: stored });
        setIsRestoring(false);
        void fetchUserProfile()
          .then((next) => {
            if (cancelled) return;
            if (next) {
              setProfileState({ uid: next.uid, profile: next });
              setProfileError(null);
            }
          })
          .catch((err) => {
            if (cancelled) return;
            // A rejected session means the stored token is no longer valid.
            if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
              void clearBackendSession();
              setProfileState(null);
              return;
            }
            setProfileError(friendlyAuthError(err));
          });
      } else {
        setIsRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (input: LoginInput) => {
    try {
      const next = await signInWithEmail(input);
      setProfileState({ uid: next.uid, profile: next });
      setProfileError(null);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  /**
   * Google sign-in. A first-time Google account gets a backend profile
   * created automatically (unique username derived from the account name);
   * returning users just load their existing profile.
   */
  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setIsGoogleSignInPending(true);
    try {
      const { isNewUser } = await signInWithGoogleAuth();
      const session = await exchangeFirebaseSession();

      let current = session.user;
      if (isNewUser || !current.profileCompleted) {
        const created = await createGoogleUserProfile();
        current = created;
        await updateStoredUser(created);
      }
      setProfileState({ uid: current.uid, profile: current });
      setProfileError(null);
      return true;
    } catch (err) {
      if (err instanceof GoogleSignInCancelledError) return false;
      throw new Error(friendlyAuthError(err));
    } finally {
      setIsGoogleSignInPending(false);
    }
  }, []);

  /**
   * Google register: sign in with Google only — the profile is created later
   * by `completeGoogleRegistration` once the user fills the form. Returns the
   * Google identity so the form can be prefilled (null if cancelled).
   */
  const signInWithGoogleForRegister = useCallback(async (): Promise<GooglePrefill | null> => {
    setIsGoogleRegistrationPending(true);
    try {
      const { user: googleUser } = await signInWithGoogleAuth();
      const session = await exchangeFirebaseSession();
      return {
        uid: session.user.uid,
        displayName: googleUser.displayName ?? session.user.realName ?? '',
        email: googleUser.email ?? session.user.email ?? '',
        photoUrl: googleUser.photoURL ?? session.user.profileImageUrl ?? '',
      };
    } catch (err) {
      setIsGoogleRegistrationPending(false);
      if (err instanceof GoogleSignInCancelledError) return null;
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  /** Creates the backend profile for a Google account that just completed the form. */
  const completeGoogleRegistration = useCallback(async (input: RegisterInput) => {
    if (!getSessionUser()) {
      setIsGoogleRegistrationPending(false);
      throw new Error('Google session expired. Please sign in again.');
    }

    try {
      const created = await createUserProfile(input);
      await updateStoredUser(created);
      setProfileState({ uid: created.uid, profile: created });
      setProfileError(null);
      setIsGoogleRegistrationPending(false);
    } catch (err) {
      if (err instanceof UsernameTakenError) {
        throw new Error('That username is already taken. Please choose another.');
      }
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  /**
   * Registers an email account: the backend creates the Firebase Auth user
   * and the Firestore profile together (rolling the user back on failure).
   */
  const register = useCallback(async (input: RegisterInput) => {
    setIsRegistrationPending(true);
    try {
      const created = await registerWithEmail(input);
      setProfileState({ uid: created.uid, profile: created });
      setProfileError(null);
    } finally {
      setIsRegistrationPending(false);
    }
  }, []);

  const continueIncompleteRegistration = useCallback(async () => {
    const incomplete = await createIncompleteProfile();
    await updateStoredUser(incomplete);
    setProfileState({ uid: incomplete.uid, profile: incomplete });
    return incomplete;
  }, []);

  const signOut = useCallback(async () => {
    await signOutAuth();
    setProfileState(null);
    setProfileError(null);
    setIsGoogleRegistrationPending(false);
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(email);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!sessionUid) return;
    setProfileError(null);
    try {
      const next = await fetchUserProfile();
      if (next) {
        await updateStoredUser(next);
        setProfileState({ uid: next.uid, profile: next });
      }
    } catch (err) {
      setProfileError(friendlyAuthError(err));
    }
  }, [sessionUid]);

  const needsProfile = isAuthenticated && !profileError && !profile?.profileCompleted;

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated,
      profile,
      isRestoring,
      isProfileLoading,
      profileError,
      isGoogleRegistrationPending,
      isRegistrationPending,
      isGoogleSignInPending,
      needsProfile,
      signIn,
      register,
      signInWithGoogle,
      signInWithGoogleForRegister,
      completeGoogleRegistration,
      continueIncompleteRegistration,
      signOut,
      requestPasswordReset,
      refreshProfile,
    }),
    [
      isAuthenticated,
      profile,
      isRestoring,
      isProfileLoading,
      profileError,
      isGoogleRegistrationPending,
      isRegistrationPending,
      isGoogleSignInPending,
      needsProfile,
      signIn,
      register,
      signInWithGoogle,
      signInWithGoogleForRegister,
      completeGoogleRegistration,
      continueIncompleteRegistration,
      signOut,
      requestPasswordReset,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
