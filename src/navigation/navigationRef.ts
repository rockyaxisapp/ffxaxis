import { createNavigationContainerRef } from '@react-navigation/native';

import type { MainStackParamList, RootStackParamList } from './types';

/**
 * Global navigation ref — lets app-wide services (e.g. the incoming-call
 * listener in the auth provider) open a screen from any focused tab.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Opens the Call screen for an incoming call, wherever the user currently is. */
export function navigateToIncomingCall(params: MainStackParamList['Call']): boolean {
  if (!navigationRef.isReady()) return false;
  navigationRef.navigate('Main', {
    screen: 'Call',
    params,
  } as never);
  return true;
}
