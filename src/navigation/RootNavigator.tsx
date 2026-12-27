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
import CustomHudScreen from '../screens/CustomHudScreen';
import JoinUsScreen from '../screens/JoinUsScreen';
import SupportScreen from '../screens/SupportScreen';
import AnnouncementDetailScreen from '../screens/AnnouncementDetailScreen';
import CreatorProfileScreen from '../screens/CreatorProfileScreen';
import ConversationScreen from '../screens/ConversationScreen';
import NewChatScreen from '../screens/NewChatScreen';
import NewGroupScreen from '../screens/NewGroupScreen';
import GroupInfoScreen from '../screens/GroupInfoScreen';
import UserProfileScreen from '../screens/UserProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import SearchPlayersScreen from '../screens/SearchPlayersScreen';
import NearbyPlayersScreen from '../screens/NearbyPlayersScreen';
import FindTeammatesScreen from '../screens/FindTeammatesScreen';
import PublicProfileScreen from '../screens/PublicProfileScreen';
import CallScreen from '../screens/CallScreen';
import { navigationTheme } from './navigationTheme';
import { navigationRef } from './navigationRef';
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
        name="Call"
        component={CallScreen}
        options={{ headerShown: false, animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: '#03060E' } }}
      />
    </MainStack.Navigator>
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
  const navStateRef = useRef<PartialState<NavigationState> | undefined>(undefined);

  // Restore the saved navigation state once (keeps the last tab on relaunch).
  useEffect(() => {
    AsyncStorage.getItem(NAV_STATE_KEY)
      .then((raw) => {
        if (raw) setInitialState(JSON.parse(raw) as PartialState<NavigationState>);
      })
      .catch(() => undefined)
      .finally(() => setIsStateRestored(true));
  }, []);

  const persistState = (state: NavigationState | undefined) => {
    if (state) {
      navStateRef.current = state as unknown as PartialState<NavigationState>;
    }
  };

  const onReady = () => {
    if (navStateRef.current) {
      AsyncStorage.setItem(NAV_STATE_KEY, JSON.stringify(navStateRef.current)).catch(
        () => undefined,
      );
    }
  };

  if (isRestoring || !isStateRestored) {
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
        initialState={initialState}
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
    return <SplashScreen message="Loading your profile…" />;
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
              DeviceSpecs: 'device',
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
          CreatorProfile: 'creator/:creatorId',
        },
      },
    },
  },
};
