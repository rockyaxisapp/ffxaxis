import { Platform, PermissionsAndroid } from 'react-native';

/**
 * Calling provider abstraction.
 *
 * The Call screen only talks to this module — it never imports LiveKit
 * directly. The backend hands the app a short-lived `url` + `token`; this
 * module wraps the LiveKit React Native SDK and returns a normalized handle.
 * Swapping providers later means re-implementing this file only.
 *
 * The LiveKit SDK is lazy-loaded so the app still boots if the native WebRTC
 * module is unavailable (e.g. an older build).
 */
export type CallKind = 'voice' | 'video';

export interface CallProviderJoinOptions {
  url: string;
  token: string;
  kind: CallKind;
  startCameraOn: boolean;
}

export type ConnectionQuality = 'excellent' | 'good' | 'poor' | 'unknown';

export interface CallProviderEvents {
  onParticipants: (count: number) => void;
  onActiveSpeaker?: (identity: string | null) => void;
  onConnectionQuality?: (quality: ConnectionQuality) => void;
  onDisconnected?: (reason?: string) => void;
}

export interface CallProviderHandle {
  setMicrophoneEnabled: (enabled: boolean) => Promise<void>;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  setSpeakerEnabled: (enabled: boolean) => Promise<void>;
  switchCamera: () => Promise<void>;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  isScreenSharing: () => boolean;
  disconnect: () => Promise<void>;
}

/** Requests microphone (and camera, for video calls) permission. */
export async function requestCallPermissions(kind: CallKind): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const permissions: string[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
  if (kind === 'video') permissions.push(PermissionsAndroid.PERMISSIONS.CAMERA);
  const results = await PermissionsAndroid.requestMultiple(permissions as never);
  return permissions.every(
    (p) => results[p as keyof typeof results] === PermissionsAndroid.RESULTS.GRANTED,
  );
}

/**
 * In development the backend advertises LiveKit as ws://localhost:7880, but the
 * Android emulator cannot reach the host's localhost — its alias is 10.0.2.2.
 * Rewrite only loopback hosts in dev builds; production URLs are untouched.
 */
function resolveLiveKitUrl(url: string): string {
  if (!__DEV__) return url;
  if (Platform.OS === 'android' && /^(wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url)) {
    return url.replace(/^(wss?):\/\/(localhost|127\.0\.0\.1)/i, '$1://10.0.2.2');
  }
  return url;
}

/** LiveKit room join + track controls. */
export async function joinCall(
  options: CallProviderJoinOptions,
  events: CallProviderEvents,
): Promise<CallProviderHandle> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const livekitRn = require('@livekit/react-native') as typeof import('@livekit/react-native');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const lk = require('livekit-client') as typeof import('livekit-client');

  livekitRn.registerGlobals();

  const room = new lk.Room({
    adaptiveStream: true,
    dynacast: true,
  });

  let screenSharing = false;

  const normalizeQuality = (quality: string | undefined): ConnectionQuality => {
    if (quality === 'excellent' || quality === 'good' || quality === 'poor') return quality;
    return 'unknown';
  };

  room.on(lk.RoomEvent.ParticipantConnected, () => {
    events.onParticipants(room.remoteParticipants.size + 1);
  });
  room.on(lk.RoomEvent.ParticipantDisconnected, () => {
    events.onParticipants(room.remoteParticipants.size + 1);
  });
  room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers: { identity?: string }[]) => {
    events.onActiveSpeaker?.(speakers?.[0]?.identity ?? null);
  });
  room.on(lk.RoomEvent.ConnectionQualityChanged, (quality: string) => {
    events.onConnectionQuality?.(normalizeQuality(quality));
  });
  room.on(lk.RoomEvent.Disconnected, (reason?: unknown) => {
    events.onDisconnected?.(typeof reason === 'string' ? reason : 'disconnected');
  });

  await room.connect(resolveLiveKitUrl(options.url), options.token);
  events.onParticipants(room.remoteParticipants.size + 1);

  const localParticipant = room.localParticipant;
  await localParticipant.setMicrophoneEnabled(true);
  if (options.kind === 'video' || options.startCameraOn) {
    await localParticipant.setCameraEnabled(true);
  }

  // Prefer routing audio to the speaker for video calls.
  try {
    await livekitRn.AudioSession.startAudioSession?.();
  } catch {
    // Audio session is started by the SDK on connect; best-effort.
  }

  const handle: CallProviderHandle = {
    async setMicrophoneEnabled(enabled) {
      await localParticipant.setMicrophoneEnabled(enabled);
    },
    async setCameraEnabled(enabled) {
      await localParticipant.setCameraEnabled(enabled);
    },
    async setSpeakerEnabled(enabled) {
      // LiveKit RN's AudioSession exposes a list of outputs (speaker, earpiece,
      // headset, bluetooth). Prefer speaker or fall back to earpiece/headset.
      try {
        const outputs = await livekitRn.AudioSession.getAudioOutputs();
        const preferred = enabled
          ? outputs.find((id) => id.toLowerCase().includes('speaker'))
          : outputs.find((id) => id.toLowerCase().includes('earpiece') || id.toLowerCase().includes('headset'));
        if (preferred) await livekitRn.AudioSession.selectAudioOutput(preferred);
      } catch {
        // Platform default audio routing remains.
      }
    },
    async switchCamera() {
      const track = localParticipant.getTrackPublication(lk.Track.Source.Camera)?.track;
      const videoTrack = track as unknown as { switchCamera?: () => Promise<void> } | undefined;
      if (videoTrack?.switchCamera) await videoTrack.switchCamera();
    },
    async startScreenShare() {
      await localParticipant.setScreenShareEnabled(true);
      screenSharing = true;
    },
    async stopScreenShare() {
      await localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      screenSharing = false;
    },
    isScreenSharing: () => screenSharing,
    async disconnect() {
      try {
        if (screenSharing) await localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      } finally {
        await room.disconnect();
        await livekitRn.AudioSession.stopAudioSession?.().catch(() => undefined);
      }
    },
  };

  return handle;
}
