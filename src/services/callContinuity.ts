import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

import type { EventSubscription } from 'expo-modules-core';

interface CallContinuityModule {
  startCall: (callId: string, kind: 'voice' | 'video', peerName: string, cameraEnabled: boolean) => Promise<void>;
  updateCall: (muted: boolean, cameraEnabled: boolean) => Promise<void>;
  stopCall: () => Promise<void>;
  isPictureInPicture: () => boolean;
  addListener: <K extends keyof CallContinuityEvents>(
    eventName: K,
    listener: CallContinuityEvents[K],
  ) => EventSubscription;
}

interface CallContinuityEvents {
  onPictureInPictureModeChanged: (event: { active: boolean }) => void;
  onCallNotificationAction: (event: { action: 'end' | 'open' }) => void;
}

let nativeModule: CallContinuityModule | null = null;

function getNativeModule(): CallContinuityModule | null {
  if (Platform.OS !== 'android') return null;
  if (!nativeModule) {
    nativeModule = requireOptionalNativeModule<CallContinuityModule>('CallContinuity');
  }
  return nativeModule;
}

export async function startCallContinuity(
  callId: string,
  kind: 'voice' | 'video',
  peerName: string,
): Promise<void> {
  const module = getNativeModule();
  if (Platform.OS !== 'android') return;
  if (!module) {
    throw new Error('Background call support is missing from this app build. Install a new Android build to continue.');
  }
  await module.startCall(callId, kind, peerName, kind === 'video');
}

export async function updateCallContinuity(muted: boolean, cameraEnabled: boolean): Promise<void> {
  const module = getNativeModule();
  if (module) await module.updateCall(muted, cameraEnabled);
}

export async function stopCallContinuity(): Promise<void> {
  const module = getNativeModule();
  if (module) await module.stopCall();
}

export function isPictureInPicture(): boolean {
  return getNativeModule()?.isPictureInPicture() ?? false;
}

export function addCallContinuityListener<K extends keyof CallContinuityEvents>(
  eventName: K,
  listener: CallContinuityEvents[K],
) {
  return getNativeModule()?.addListener(eventName, listener) ?? { remove() {} };
}
