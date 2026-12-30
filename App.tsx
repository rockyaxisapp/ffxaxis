import { useEffect } from 'react';
import { BackHandler, StatusBar as RNStatusBar } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  Poppins_800ExtraBold,
} from '@expo-google-fonts/poppins';
import * as SplashScreen from 'expo-splash-screen';

import { AuthProvider } from './src/providers/auth-context';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AppDialogProvider } from './src/components/AppDialog';
import { TopNoticeBubble } from './src/components/TopNoticeBubble';
import AppSplash from './src/screens/SplashScreen';

// Keep the native splash visible until the Poppins fonts are ready.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  });

  // Android hardware back button — React Navigation handles the stacks;
  // returning false lets the system default (exit) run at the root.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => false);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return <AppSplash message="Loading…" />;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <AppDialogProvider>
          <StatusBar style="light" />
          <RootNavigator />
          <TopNoticeBubble />
        </AppDialogProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

RNStatusBar.setBarStyle('light-content');
