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
import { navigationTheme } from './navigationTheme';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const NAV_STATE_KEY = 'ffx.navigationState';
const appBackground = require('../../assets/images/app-background.jpeg');

function MainApp() {
  return (
    <ImageBackground source={appBackground} resizeMode="cover" style={styles.background}>
      <MainTabs />
    </ImageBackground>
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
    user,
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
    !user ||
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
          DeviceSpecs: 'device',
          Store: 'store',
          Community: 'community',
          Chats: 'chats',
          Advanced: 'advanced',
        },
      },
    },
  },
};
