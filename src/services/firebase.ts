import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, initializeAuth, type Auth } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Firebase configuration for the FFx Axis Android app.
 *
 * Values mirror `google-services.json` (project rockyaxisapp-ff). They are
 * not secrets — Firebase client config is public by design.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyDHSd-McJu0tJEgyTNtgnndXRc3l_L7H9M',
  appId: '1:766005147936:android:34e4cb88fe8d8407337f45',
  messagingSenderId: '766005147936',
  projectId: 'rockyaxisapp-ff',
  storageBucket: 'rockyaxisapp-ff.firebasestorage.app',
} as const;

/** Singleton Firebase app (safe to call from any module). */
export function getFirebaseApp() {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

/**
 * Auth instance with persistent sessions.
 *
 * React Native needs AsyncStorage-backed persistence explicitly; `getAuth()`
 * alone keeps the session in memory only. `getReactNativePersistence` is
 * exported by the React Native build of `@firebase/auth` (resolved by Metro
 * through the `react-native` condition).
 */
let _auth: Auth | null = null;

export function getFirebaseAuth(): Auth {
  if (_auth) return _auth;

  const app = getFirebaseApp();

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getReactNativePersistence } = require('@firebase/auth') as {
      getReactNativePersistence: (storage: unknown) => import('firebase/auth').Persistence;
    };
    _auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    // Already initialized (fast refresh) — reuse the existing instance.
    _auth = getAuth(app);
  }

  return _auth;
}
