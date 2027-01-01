import { useEffect, useRef, useState } from 'react';
import {
  NavigationContainer,
  type LinkingOptions,
  type NavigationState,
  type PartialState,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageBackground, StyleSheet } from 'react-native';

import { useAuth } from '../hooks/useAuth';
import SplashScreen from '../screens/SplashScreen';
import ProfileSetupScreen from '../screens/ProfileSetupScreen';
import ProfileLoadErrorScreen from '../screens/ProfileLoadErrorScreen';
import { AuthStack } from './AuthStack';
import { MainTabs } from './MainTabs';
import ProductDetailScreen from '../screens/ProductDetailScreen';
import PostsFeedScreen from '../screens/PostsFeedScreen';
import AppSettingsScreen from '../screens/AppSettingsScreen';
import NotificationPreferencesScreen from '../screens/NotificationPreferencesScreen';
import CustomHudScreen from '../screens/CustomHudScreen';
import JoinUsScreen from '../screens/JoinUsScreen';
import SupportScreen from '../screens/SupportScreen';
import AnnouncementDetailScreen from '../screens/AnnouncementDetailScreen';
import CreatorProfileScreen from '../screens/CreatorProfileScreen';
import ConversationScreen from '../screens/ConversationScreen';
import NewChatScreen from '../screens/NewChatScreen';
import NewGroupScreen from '../screens/NewGroupScreen';
import GroupInfoScreen from '../screens/GroupInfoScreen';
import GroupDiscoveryScreen from '../screens/GroupDiscoveryScreen';
import ShareMatchScreen from '../screens/ShareMatchScreen';
import UserProfileScreen from '../screens/UserProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import SearchPlayersScreen from '../screens/SearchPlayersScreen';
import NearbyPlayersScreen from '../screens/NearbyPlayersScreen';
import FindTeammatesScreen from '../screens/FindTeammatesScreen';
import PublicProfileScreen from '../screens/PublicProfileScreen';
import CallScreen from '../screens/CallScreen';
import EsportsTeamsScreen from '../screens/EsportsTeamsScreen';
import CreateTeamScreen from '../screens/CreateTeamScreen';
import TeamPreviewScreen from '../screens/TeamPreviewScreen';
import MyTeamScreen from '../screens/MyTeamScreen';
import EditTeamScreen from '../screens/EditTeamScreen';
import InvitePlayerScreen from '../screens/InvitePlayerScreen';
import TeamInvitationsScreen from '../screens/TeamInvitationsScreen';
import TeamIdDisplayScreen from '../screens/TeamIdDisplayScreen';
import TeamHistoryScreen from '../screens/TeamHistoryScreen';
import MatchesScreen from '../screens/MatchesScreen';
import CompetitiveMatchesScreen from '../screens/CompetitiveMatchesScreen';
import CreatorMatchesScreen from '../screens/CreatorMatchesScreen';
import CreatorMatchCreateScreen from '../screens/CreatorMatchCreateScreen';
import CreatorMatchManageScreen from '../screens/CreatorMatchManageScreen';
import MyMatchesScreen from '../screens/MyMatchesScreen';
import MatchDetailScreen from '../screens/MatchDetailScreen';
import MatchResultScreen from '../screens/MatchResultScreen';
import LegalScreen from '../screens/LegalScreen';
import { ToastProvider } from '../components/esports/Toast';
import { navigationTheme } from './navigationTheme';
import { flushPendingNavigation, navigationRef } from './navigationRef';
import type { MainStackParamList, RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const MainStack = createNativeStackNavigator<MainStackParamList>();
const NAV_STATE_KEY = 'ffx.navigationState';
const appBackground = require('../../assets/images/app-background.jpeg');

/**
 * Signed-in area: the five fixed tabs plus pushed detail screens
 * (ProductDetail) that cover the tab bar when open.
 */
function MainApp() {
  return (
    <ToastProvider>
      <MainStack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <MainStack.Screen name="MainTabs">
        {() => (
          <ImageBackground source={appBackground} resizeMode="cover" style={styles.background}>
            <MainTabs />
          </ImageBackground>
        )}
      </MainStack.Screen>
      <MainStack.Screen
        name="ProductDetail"
        component={ProductDetailScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="PostsFeed"
        component={PostsFeedScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="AppSettings"
        component={AppSettingsScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="NotificationPreferences"
        component={NotificationPreferencesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CustomHud"
        component={CustomHudScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="JoinUs"
        component={JoinUsScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="Support"
        component={SupportScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="AnnouncementDetail"
        component={AnnouncementDetailScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CreatorProfile"
        component={CreatorProfileScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="Conversation"
        component={ConversationScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="NewChat"
        component={NewChatScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="NewGroup"
        component={NewGroupScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="GroupInfo"
        component={GroupInfoScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="GroupDiscovery"
        component={GroupDiscoveryScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="ShareMatch"
        component={ShareMatchScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="UserProfile"
        component={UserProfileScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="EditProfile"
        component={EditProfileScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="SearchPlayers"
        component={SearchPlayersScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="NearbyPlayers"
        component={NearbyPlayersScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="FindTeammates"
        component={FindTeammatesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="EsportsTeams"
        component={EsportsTeamsScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CreateTeam"
        component={CreateTeamScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="TeamPreview"
        component={TeamPreviewScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="MyTeam"
        component={MyTeamScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="EditTeam"
        component={EditTeamScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="InvitePlayer"
        component={InvitePlayerScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="TeamInvitations"
        component={TeamInvitationsScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="TeamIdDisplay"
        component={TeamIdDisplayScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="TeamHistory"
        component={TeamHistoryScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="EsportsMatches"
        component={MatchesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CompetitiveMatches"
        component={CompetitiveMatchesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CreatorMatches"
        component={CreatorMatchesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CreatorMatchCreate"
        component={CreatorMatchCreateScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="CreatorMatchManage"
        component={CreatorMatchManageScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="MyMatches"
        component={MyMatchesScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="MatchDetail"
        component={MatchDetailScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="MatchResult"
        component={MatchResultScreen}
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      />
      <MainStack.Screen
        name="Legal"
        options={{ contentStyle: { backgroundColor: '#05070D' } }}
      >
        {(props) => <LegalScreen variant={(props.route.params as { variant: 'privacy' | 'terms' }).variant} />}
      </MainStack.Screen>
      <MainStack.Screen
        name="Call"
        component={CallScreen}
        options={{ headerShown: false, animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: '#03060E' } }}
      />
      </MainStack.Navigator>
    </ToastProvider>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1 },
});

/**
 * Root switch:
 *   restoring             → Splash
 *   signed out            → Auth stack (Login / Register / Forgot password)
 *   Google registration   → Auth stack until the complete profile is saved
 *   signed in, no profile → ProfileSetup (finishes incomplete registration)
 *   signed in + profile   → Main (5 fixed tabs)
 */
export function RootNavigator() {
  const {
    isAuthenticated,
    isRestoring,
    isProfileLoading,
    profileError,
    isGoogleRegistrationPending,
    isRegistrationPending,
    isGoogleSignInPending,
    needsProfile,
    refreshProfile,
    signOut,
  } = useAuth();

  const [initialState, setInitialState] = useState<PartialState<NavigationState> | undefined>();
  const [isStateRestored, setIsStateRestored] = useState(false);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const navStateRef = useRef<PartialState<NavigationState> | undefined>(undefined);

  // Keep the branded splash visible for a short minimum so the logo animation
  // is seen (prevents a jarring flash when restore finishes instantly).
  useEffect(() => {
    const t = setTimeout(() => setMinSplashDone(true), 900);
    return () => clearTimeout(t);
  }, []);

  // Restore the saved navigation state once — but only when the app was last
  // on the main tab root. Never restore pushed detail screens (e.g. a Privacy
  // screen) or the auth stack, so the app always opens cleanly on Home.
  useEffect(() => {
    AsyncStorage.getItem(NAV_STATE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as PartialState<NavigationState>;
        const main = parsed?.routes?.find((r) => r.name === 'Main');
        const mainState = main?.state as { routes?: { name: string }[]; index?: number } | undefined;
        const routes = mainState?.routes ?? [];
        const isMainRoot = routes.length === 1 && routes[0]?.name === 'MainTabs';
        if (parsed?.routes?.[0]?.name === 'Main' && isMainRoot) {
          setInitialState(parsed);
        } else {
          // Drop stale state (pushed detail screens / auth stack) so the app opens on Home.
          void AsyncStorage.removeItem(NAV_STATE_KEY).catch(() => undefined);
        }
      })
      .catch(() => undefined)
      .finally(() => setIsStateRestored(true));
  }, []);

  const persistState = (state: NavigationState | undefined) => {
    if (!state) return;
    // Only persist the main tab root; detail screens are transient.
    const root = state.routes?.[0];
    const inner = (state.routes?.[state.index ?? 0]?.state as { routes?: { name: string }[] } | undefined)?.routes;
    const atRoot = root?.name === 'Main' && state.routes.length === 1;
    if (!atRoot) return;
    const timerState = inner && inner.length === 1 && inner[0]?.name === 'MainTabs' ? state : undefined;
    if (timerState) navStateRef.current = timerState as unknown as PartialState<NavigationState>;
  };

  const onReady = () => {
    flushPendingNavigation();
    if (navStateRef.current) {
      AsyncStorage.setItem(NAV_STATE_KEY, JSON.stringify(navStateRef.current)).catch(
        () => undefined,
      );
    }
  };

  // Branded splash while the session is restored (usually a few hundred ms).
  // Once done, signed-out users go straight to Login; signed-in users to Main.
  if (isRestoring || !isStateRestored || !minSplashDone) {
    return <SplashScreen />;
  }

  const mainInitialState = initialState?.routes?.some((route) => route.name === 'Main')
    ? initialState
    : undefined;

  if (
    !isAuthenticated ||
    isGoogleRegistrationPending ||
    isRegistrationPending ||
    isGoogleSignInPending
  ) {
    return (
      <NavigationContainer
        key="auth"
        theme={navigationTheme}
        onStateChange={persistState}
        onReady={onReady}
      >
        <Stack.Navigator screenOptions={{ headerShown: false, animation: 'fade' }}>
          <Stack.Screen name="Auth" component={AuthStack} />
        </Stack.Navigator>
      </NavigationContainer>
    );
  }

  if (isProfileLoading) {
    return null;
  }

  if (profileError) {
    return (
      <ProfileLoadErrorScreen
        message={profileError}
        onRetry={() => {
          void refreshProfile();
        }}
        onSignOut={() => {
          void signOut();
        }}
      />
    );
  }

  if (needsProfile) {
    return <ProfileSetupScreen />;
  }

  return (
    <NavigationContainer
      key="main"
      ref={navigationRef}
      theme={navigationTheme}
      initialState={mainInitialState}
      onStateChange={persistState}
      onReady={onReady}
    >
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'fade',
          contentStyle: { backgroundColor: 'transparent' },
        }}
      >
        <Stack.Screen name="Main" component={MainApp} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** Deep-link configuration (uses the app scheme `ffxaxis`). */
export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['ffxaxis://'],
  config: {
    screens: {
      Auth: {
        screens: {
          Login: 'login',
          Register: 'register',
          ForgotPassword: 'forgot-password',
        },
      },
      Main: {
        screens: {
          MainTabs: {
            screens: {
              DeviceSpecs: 'home',
              Store: 'store',
              Community: 'community',
              Chats: 'chats',
              Advanced: 'advanced',
            },
          },
          ProductDetail: 'product/:productId',
          CustomHud: 'custom-hud',
          JoinUs: 'join-us',
          Support: 'support',
          AnnouncementDetail: 'notice/:announcementId',
          NotificationPreferences: 'notification-preferences',
          CreatorProfile: 'creator/:creatorId',
          EsportsTeams: 'esports-teams',
          EsportsMatches: 'esports-matches',
          CompetitiveMatches: 'competitive-matches',
          MyMatches: 'my-matches',
          MatchDetail: 'esports-matches/:matchId',
          MatchResult: 'esports-matches/:matchId/result',
          Legal: 'legal/:variant',
          TeamInvitations: 'team-invitations',
        },
      },
    },
  },
};
