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

import { AuthProvider } from './src/providers/auth-context';
import { RootNavigator } from './src/navigation/RootNavigator';
import { AppDialogProvider } from './src/components/AppDialog';
import { TopNoticeBubble } from './src/components/TopNoticeBubble';
import { AppUpdateGate } from './src/components/AppUpdateGate';
import { InCallBanner } from './src/components/InCallBanner';
import { InAppChatNotification } from './src/components/InAppChatNotification';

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

  // No branded splash: render the app immediately (the login/auth flow is the
  // first screen when signed out). Fonts load in the background and re-render.
  void fontsLoaded;
  void fontError;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <AppDialogProvider>
          <StatusBar style="light" />
          <RootNavigator />
          <TopNoticeBubble />
          <AppUpdateGate />
          <InCallBanner />
          <InAppChatNotification />
        </AppDialogProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

RNStatusBar.setBarStyle('light-content');
