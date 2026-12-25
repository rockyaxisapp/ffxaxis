import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';

import {
  GoogleSignInCancelledError,
  createAuthAccount,
  getCurrentAuthUser,
  sendPasswordResetEmail,
  signInWithEmail,
  signInWithGoogleAuth,
  signOutAuth,
  subscribeToAuthState,
} from '../services/authService';
import {
  createGoogleUserProfile,
  createIncompleteProfile,
  createUserProfile,
  getUserProfile,
  UsernameTakenError,
} from '../services/userService';
import { clearBackendSession } from '../services/apiClient';
import { friendlyAuthError } from '../utils/errors';
import type { LoginInput, RegisterInput } from '../types/auth';
import type { UserProfile } from '../types/user';

export interface AuthContextValue {
  /** Firebase Auth user, or null when signed out. */
  user: User | null;
  /** Backend profile for [user], or null while loading / if missing. */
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
  const [user, setUser] = useState<User | null>(null);
  const [profileState, setProfileState] = useState<ProfileState | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [isGoogleRegistrationPending, setIsGoogleRegistrationPending] = useState(false);
  const [isRegistrationPending, setIsRegistrationPending] = useState(false);
  const [isGoogleSignInPending, setIsGoogleSignInPending] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Restore Firebase Auth, then use the backend for all profile data.
  useEffect(() => {
    const unsubscribe = subscribeToAuthState((nextUser) => {
      setUser(nextUser);
      setProfileError(null);
      if (!nextUser) {
        clearBackendSession();
        setProfileState(null);
      }
      setIsRestoring(false);
    });
    return unsubscribe;
  }, []);

  // Load the authenticated profile whenever the Firebase user changes.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const uid = user.uid;

    getUserProfile()
      .then((next) => {
        if (!cancelled) {
          setProfileState({ uid, profile: next });
          setProfileError(null);
        }
      })
      .catch((err) => {
        console.warn('[auth] failed to load profile:', err?.code ?? err);
        if (!cancelled) {
          setProfileState({ uid, profile: null });
          setProfileError(friendlyAuthError(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Derived values — no synchronous setState inside effects.
  const profile = user && profileState && profileState.uid === user.uid ? profileState.profile : null;
  const isProfileLoading = user !== null && (!profileState || profileState.uid !== user.uid);

  const signIn = useCallback(async (input: LoginInput) => {
    try {
      await signInWithEmail(input);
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
      const { user: googleUser, isNewUser } = await signInWithGoogleAuth();

      const existing = await getUserProfile();
      if (isNewUser || !existing) {
        const created = await createGoogleUserProfile();
        setProfileState({ uid: googleUser.uid, profile: created });
      } else {
        setProfileState({ uid: googleUser.uid, profile: existing });
      }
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
      return {
        uid: googleUser.uid,
        displayName: googleUser.displayName ?? '',
        email: googleUser.email ?? '',
        photoUrl: googleUser.photoURL ?? '',
      };
    } catch (err) {
      setIsGoogleRegistrationPending(false);
      if (err instanceof GoogleSignInCancelledError) return null;
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  /** Creates the backend profile for a Google account that just completed the form. */
  const completeGoogleRegistration = useCallback(async (input: RegisterInput) => {
    const authUser = getCurrentAuthUser();
    if (!authUser) {
      setIsGoogleRegistrationPending(false);
      throw new Error('Google session expired. Please sign in again.');
    }

    try {
      const created = await createUserProfile(input);
      setProfileState({ uid: authUser.uid, profile: created });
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
   * Registers a Firebase Auth user, then asks the backend to create the
   * profile and reserve its username atomically.
   */
  const register = useCallback(async (input: RegisterInput) => {
    setIsRegistrationPending(true);
    try {
      let authUser: User;
      try {
        authUser = await createAuthAccount(input);
      } catch (err) {
        throw new Error(friendlyAuthError(err));
      }

      try {
        const created = await createUserProfile(input);
        setProfileState({ uid: authUser.uid, profile: created });
        setProfileError(null);
      } catch (err) {
        if (err instanceof UsernameTakenError) {
          await signOutAuth().catch(() => undefined);
          throw new Error('That username is already taken. Please choose another.');
        }
        // Leave an explicit incomplete profile so the account is not orphaned.
        try {
          const incomplete = await createIncompleteProfile();
          setProfileState({ uid: authUser.uid, profile: incomplete });
        } catch {
          await signOutAuth().catch(() => undefined);
        }
        throw new Error(friendlyAuthError(err));
      }
    } finally {
      setIsRegistrationPending(false);
    }
  }, []);

  const continueIncompleteRegistration = useCallback(async () => {
    if (!user) throw new Error('Not signed in');
    const incomplete = await createIncompleteProfile();
    setProfileState({ uid: user.uid, profile: incomplete });
    return incomplete;
  }, [user]);

  const signOut = useCallback(async () => {
    await signOutAuth();
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(email);
    } catch (err) {
      throw new Error(friendlyAuthError(err));
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    setProfileError(null);
    try {
      const next = await getUserProfile();
      setProfileState({ uid: user.uid, profile: next });
    } catch (err) {
      setProfileState({ uid: user.uid, profile: null });
      setProfileError(friendlyAuthError(err));
    }
  }, [user]);

  const needsProfile =
    Boolean(user) && !isProfileLoading && !profileError && !profile?.profileCompleted;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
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
      user,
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
