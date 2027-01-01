import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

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
import { registerForPushNotifications } from '../services/pushNotifications';
import { executeSystemNotificationAction } from '../services/notificationActions';
import * as Notifications from 'expo-notifications';
import { registerChatPushToken } from '../services/chatService';
import { chatRealtime, type RealtimeEvent } from '../services/chatRealtime';
import {
  navigateToAnnouncement,
  navigateToConversation,
  navigateToIncomingCall,
  navigateToMatchDetail,
  navigateToNotificationPreferences,
} from '../navigation/navigationRef';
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
  /** Present when the backend could not load the signed-in user's profile (no cached profile). */
  profileError: string | null;
  /** Transient, non-blocking notice for a refresh failure (shown as a top bubble for ~2s). */
  profileNotice: string | null;
  /** Clears the transient profile notice. */
  clearProfileNotice: () => void;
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
   * Google sign-in (returning users) → resolves null when signed in.
   * Returns a Google prefill object when the account is new/incomplete, so the
   * caller can open the Register screen to finish the profile.
   * Resolves to null if the user simply closed the account chooser.
   */
  signInWithGoogle: () => Promise<GooglePrefill | null>;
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
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const clearProfileNotice = useCallback(() => setProfileNotice(null), []);

  const profile = profileState?.profile ?? null;
  const sessionUid = profileState?.uid ?? null;
  const isAuthenticated = profileState !== null;
  const isProfileLoading = false;

  // Register for community push notifications once a session exists.
  useEffect(() => {
    if (!sessionUid) return;
    void registerForPushNotifications().then((token) => {
      if (token) void registerChatPushToken(token).catch(() => undefined);
    }).catch((error: unknown) => console.warn('[push] setup failed:', error));
    // Keep the real-time chat socket connected so incoming calls/messages reach
    // the app even when the Chats tab is not focused.
    chatRealtime.connect();
    return () => {
      chatRealtime.disconnect();
    };
  }, [sessionUid]);

  // Push-notification tap routing: open the right screen based on the payload.
  // Works for taps while the app is running and for the cold-start launch tap.
  useEffect(() => {
    if (!sessionUid) return;
    const handledResponses = new Set<string>();

    const route = (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response) return;
      const responseKey = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handledResponses.has(responseKey)) return;
      handledResponses.add(responseKey);
      const data = (response?.notification.request.content.data ?? {}) as Record<string, unknown>;
      const type = String(data.type ?? '');
      const actionId = String(response?.actionIdentifier ?? '');
      const str = (key: string) => (typeof data[key] === 'string' ? String(data[key]) : '');
      if (['decline_call', 'reply_message', 'react_like', 'react_love', 'like_message'].includes(actionId)) {
        if (AppState.currentState === 'active') {
          void executeSystemNotificationAction(
            actionId,
            data,
            response.userText,
            false,
            response.notification.request.identifier,
          ).catch((error: unknown) => console.warn('[push] foreground notification action failed:', error));
        }
        return;
      }
      // Invalid/expired actions simply do nothing (no match/announcement data).
      if (type === 'incoming_call' && str('callId')) {
        // Notification action buttons (Accept / Decline).
        navigateToIncomingCall({
          callId: str('callId'),
          kind: str('callKind') === 'video' ? 'video' : 'voice',
          isGroup: str('isGroup') === '1',
          conversationId: str('conversationId'),
          role: 'callee',
          peerName: str('callerName') || 'FFx Axis user',
          peerAvatar: str('callerAvatar') || undefined,
          autoAccept: actionId === 'accept_call',
        });
        return;
      }
      if ((type === 'chat_message' || type === 'missed_call') && str('conversationId')) {
        navigateToConversation({
          conversationId: str('conversationId'),
          title: str('groupName') || str('senderName') || 'Chat',
          otherUserId: str('senderId') || undefined,
          otherUserAvatar: str('senderAvatar') || undefined,
          isGroup: str('isGroup') === '1',
        });
        return;
      }
      // Group events → open the relevant group (conversation) screen.
      if (
        ['group_message', 'group_announcement', 'group_match_shared', 'group_join_approved', 'group_join_rejected', 'group_member', 'group_join_request'].includes(type) &&
        str('conversationId')
      ) {
        navigateToConversation({
          conversationId: str('conversationId'),
          title: str('groupName') || 'Group',
          isGroup: true,
        });
        return;
      }
      if (type === 'match' && str('matchId')) {
        navigateToMatchDetail(str('matchId'));
        return;
      }
      if (type === 'community_announcement' && str('announcementId')) {
        navigateToAnnouncement(str('announcementId'));
        return;
      }
      if (type === 'community_announcement') {
        navigateToNotificationPreferences();
      }
    };

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      route(response);
    });

    // Handle the tap that launched the app from a cold start (once).
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) route(response);
      })
      .catch(() => undefined);

    return () => {
      sub.remove();
    };
  }, [sessionUid]);

  // App-wide incoming call listener: opens the Call screen (ringing UI) no
  // matter which tab/screen is focused when a call arrives.
  useEffect(() => {
    if (!sessionUid) return;
    const handledRef = new Set<string>();

    const showIncomingCall = (params: {
      callId: string;
      kind: 'voice' | 'video';
      isGroup: boolean;
      conversationId: string;
      peerName?: string;
      peerAvatar?: string;
    }) => {
      if (!params.callId || handledRef.has(params.callId)) return;
      if (navigateToIncomingCall({
        ...params,
        role: 'callee',
      })) handledRef.add(params.callId);
    };

    const routeCall = (call: CallSession) => {
      if (!call || call.callerId === sessionUid) return;
      showIncomingCall({
        callId: call.id,
        kind: call.kind,
        isGroup: call.isGroup,
        conversationId: call.conversationId,
        peerName: call.callerName ?? 'FFx Axis user',
        peerAvatar: call.callerAvatar,
      });
    };

    const unsubscribe = chatRealtime.addListener((event: RealtimeEvent) => {
      if (event.type !== 'call' || event.event !== 'ringing') return;
      routeCall(event.call as CallSession);
    });
    const notificationSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data;
      if (!data || data.type !== 'incoming_call') return;
      const value = (key: string) => typeof data[key] === 'string' ? String(data[key]) : '';
      showIncomingCall({
        callId: value('callId'),
        kind: value('callKind') === 'video' ? 'video' : 'voice',
        isGroup: value('isGroup') === '1',
        conversationId: value('conversationId'),
        peerName: value('callerName') || 'FFx Axis user',
        peerAvatar: value('callerAvatar') || undefined,
      });
    });

    // Slow safety-net poll for incoming ringing calls (live delivery is via the
    // WebSocket, which Render supports). This only catches a missed ringing event.
    const poll = setInterval(() => {
      import('../services/chatService')
        .then((svc) => svc.fetchCallHistory())
        .then((calls) => {
          const ringing = calls.find((c) => c.status === 'ringing' && c.callerId !== sessionUid);
          if (ringing) routeCall(ringing);
        })
        .catch(() => undefined);
    }, 15000);

    return () => {
      clearInterval(poll);
      unsubscribe();
      notificationSubscription.remove();
    };
  }, [sessionUid]);

  // App-wide match notification listener: a match notification opens the
  // corresponding match details page (deduped so the same notification does not
  // navigate twice in a row).
  useEffect(() => {
    if (!sessionUid) return;
    let lastKey = '';
    const unsubscribe = chatRealtime.addListener((event: RealtimeEvent) => {
      if (event.type !== 'match' || event.event !== 'notification' || !event.matchId) return;
      const key = `${event.matchId}|${event.title ?? ''}|${event.body ?? ''}`;
      if (key === lastKey) return;
      lastKey = key;
      navigateToMatchDetail(event.matchId);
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
            // A cached profile exists → don't block the whole app. Show a short
            // top bubble instead (e.g. when the backend hits a Firestore quota limit).
            setProfileNotice(friendlyAuthError(err));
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
   * Google sign-in. Returning users load their existing profile. A brand-new
   * Google account is NOT auto-provisioned here: the caller navigates to the
   * Register screen with a Google prefill so the user fills the remaining
   * profile fields on the same register page (email prefilled, no password).
   * Returns the Google identity when the account is new, or null when signed in.
   */
  const signInWithGoogle = useCallback(async (): Promise<GooglePrefill | null> => {
    setIsGoogleSignInPending(true);
    try {
      const { isNewUser, user } = await signInWithGoogleAuth();
      if (isNewUser) {
        // Drop the temporary session so the app stays on the auth stack while
        // the Register screen finishes the profile.
        await clearBackendSession().catch(() => undefined);
        setProfileState(null);
        setProfileError(null);
        return {
          uid: user.uid,
          displayName: user.displayName ?? '',
          email: user.email ?? '',
          photoUrl: user.photoURL ?? '',
        };
      }
      const session = await exchangeFirebaseSession();
      const current = session.user;
      // A Google account that exists but has an incomplete profile is routed to
      // the register form as well (no password required).
      if (!current.profileCompleted) {
        return {
          uid: current.uid,
          displayName: user.displayName ?? current.realName ?? '',
          email: user.email ?? current.email ?? '',
          photoUrl: user.photoURL ?? current.profileImageUrl ?? '',
        };
      }
      setProfileState({ uid: current.uid, profile: current });
      setProfileError(null);
      return null;
    } catch (err) {
      if (err instanceof GoogleSignInCancelledError) return null;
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
        setProfileNotice(null);
      }
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        void clearBackendSession();
        setProfileState(null);
        return;
      }
      // Cached profile exists → show a brief top bubble instead of blocking the app.
      setProfileNotice(friendlyAuthError(err));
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
      profileNotice,
      clearProfileNotice,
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
      profileNotice,
      clearProfileNotice,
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
