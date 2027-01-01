import { Platform, PermissionsAndroid } from 'react-native';
import type { VideoTrack } from 'livekit-client';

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
  onVideoTracks?: (tracks: CallVideoTrack[]) => void;
  onScreenShareChanged?: (enabled: boolean) => void;
  onActiveSpeaker?: (identity: string | null) => void;
  onConnectionQuality?: (quality: ConnectionQuality) => void;
  onDisconnected?: (reason?: string) => void;
}

export interface CallVideoTrack {
  participantId: string;
  participantName: string;
  source: 'camera' | 'screen_share';
  isLocal: boolean;
  mirror: boolean;
  track: VideoTrack;
}

export interface CallProviderHandle {
  setMicrophoneEnabled: (enabled: boolean) => Promise<void>;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  setSpeakerEnabled: (enabled: boolean) => Promise<void>;
  switchCamera: () => Promise<void>;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  isScreenSharing: () => boolean;
  getVideoTracks: () => CallVideoTrack[];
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
  let cameraEnabled = options.kind === 'video' || options.startCameraOn;
  let cameraBeforeShare = false;
  let cameraFacingMode: 'user' | 'environment' = 'user';
  let mediaOperation: Promise<void> = Promise.resolve();

  const runMediaOperation = (operation: () => Promise<void>): Promise<void> => {
    const result = mediaOperation.then(operation, operation);
    mediaOperation = result.then(() => undefined, () => undefined);
    return result;
  };

  const getVideoTracks = (): CallVideoTrack[] => {
    const participants = [
      {
        participant: room.localParticipant,
        isLocal: true,
        publications: Array.from(room.localParticipant.trackPublications.values()),
      },
      ...Array.from(room.remoteParticipants.values()).map((participant) => ({
        participant,
        isLocal: false,
        publications: Array.from(participant.trackPublications.values()),
      })),
    ];

    return participants.flatMap(({ participant, isLocal, publications }) =>
      publications.flatMap((publication) => {
        const track = publication.videoTrack;
        if (!track || track.isMuted || (publication.source !== lk.Track.Source.Camera &&
          publication.source !== lk.Track.Source.ScreenShare)) {
          return [];
        }
        return [{
          participantId: participant.identity,
          participantName: participant.name || participant.identity,
          source: publication.source === lk.Track.Source.ScreenShare ? 'screen_share' as const : 'camera' as const,
          isLocal,
          mirror: isLocal && publication.source === lk.Track.Source.Camera && cameraFacingMode === 'user',
          track,
        }];
      }),
    );
  };
  const publishVideoTracks = () => {
    const tracks = getVideoTracks();
    events.onVideoTracks?.(tracks);
    const sharing = tracks.some((track) => track.isLocal && track.source === 'screen_share');
    if (screenSharing !== sharing) {
      screenSharing = sharing;
      events.onScreenShareChanged?.(sharing);
    }
  };

  const normalizeQuality = (quality: string | undefined): ConnectionQuality => {
    if (quality === 'excellent' || quality === 'good' || quality === 'poor') return quality;
    return 'unknown';
  };

  room.on(lk.RoomEvent.ParticipantConnected, () => {
    events.onParticipants(room.remoteParticipants.size + 1);
    publishVideoTracks();
  });
  room.on(lk.RoomEvent.ParticipantDisconnected, () => {
    events.onParticipants(room.remoteParticipants.size + 1);
    publishVideoTracks();
  });
  room.on(lk.RoomEvent.TrackSubscribed, publishVideoTracks);
  room.on(lk.RoomEvent.TrackUnsubscribed, publishVideoTracks);
  room.on(lk.RoomEvent.TrackPublished, publishVideoTracks);
  room.on(lk.RoomEvent.TrackUnpublished, publishVideoTracks);
  room.on(lk.RoomEvent.LocalTrackPublished, publishVideoTracks);
  room.on(lk.RoomEvent.LocalTrackUnpublished, publishVideoTracks);
  room.on(lk.RoomEvent.TrackMuted, publishVideoTracks);
  room.on(lk.RoomEvent.TrackUnmuted, publishVideoTracks);
  room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers: { identity?: string }[]) => {
    events.onActiveSpeaker?.(speakers?.[0]?.identity ?? null);
  });
  room.on(lk.RoomEvent.ConnectionQualityChanged, (quality: string) => {
    events.onConnectionQuality?.(normalizeQuality(quality));
  });
  room.on(lk.RoomEvent.Disconnected, (reason?: unknown) => {
    events.onDisconnected?.(typeof reason === 'string' ? reason : 'disconnected');
  });

  let connectionTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      room.connect(resolveLiveKitUrl(options.url), options.token),
      new Promise<never>((_, reject) => {
        connectionTimeout = setTimeout(
          () => reject(new Error('Could not connect to the call server. Check your connection and try again.')),
          20_000,
        );
      }),
    ]);
  } catch (error) {
    await room.disconnect().catch(() => undefined);
    throw error;
  } finally {
    if (connectionTimeout) clearTimeout(connectionTimeout);
  }
  const localParticipant = room.localParticipant;
  try {
    events.onParticipants(room.remoteParticipants.size + 1);
    await localParticipant.setMicrophoneEnabled(true);
    if (options.kind === 'video' || options.startCameraOn) {
      await localParticipant.setCameraEnabled(true);
    }
    publishVideoTracks();
    await livekitRn.AudioSession.startAudioSession();
  } catch (error) {
    await room.disconnect().catch(() => undefined);
    await livekitRn.AudioSession.stopAudioSession?.().catch(() => undefined);
    throw error;
  }

  const handle: CallProviderHandle = {
    async setMicrophoneEnabled(enabled) {
      await localParticipant.setMicrophoneEnabled(enabled);
    },
    async setCameraEnabled(enabled) {
      await runMediaOperation(async () => {
        await localParticipant.setCameraEnabled(enabled, { facingMode: cameraFacingMode });
        if (enabled) {
          const cameraTrack = localParticipant.getTrackPublication(lk.Track.Source.Camera)?.videoTrack;
          if (!cameraTrack) {
            throw new Error('The camera track could not be enabled.');
          }
          if (
            !cameraEnabled ||
            cameraTrack.mediaStreamTrack.readyState !== 'live' ||
            cameraTrack.mediaStreamTrack.muted
          ) {
            await cameraTrack.restartTrack({ facingMode: cameraFacingMode });
          }
        }
        cameraEnabled = enabled;
        if (screenSharing) cameraBeforeShare = enabled;
        publishVideoTracks();
      });
    },
    async setSpeakerEnabled(enabled) {
      if (Platform.OS === 'ios') {
        await livekitRn.AudioSession.selectAudioOutput(enabled ? 'force_speaker' : 'default');
        return;
      }
      if (enabled) {
        await livekitRn.AudioSession.selectAudioOutput('speaker');
        return;
      }
      const outputs = await livekitRn.AudioSession.getAudioOutputs();
      const candidates = ['bluetooth', 'headset', 'earpiece'];
      const preferred = candidates
        .map((candidate) => outputs.find((id) => id.toLowerCase().includes(candidate)))
        .find((id): id is string => Boolean(id));
      if (!preferred) {
        throw new Error('No earpiece, headset, or Bluetooth output is available.');
      }
      await livekitRn.AudioSession.selectAudioOutput(preferred);
    },
    async switchCamera() {
      await runMediaOperation(async () => {
        const cameraTrack = localParticipant.getTrackPublication(lk.Track.Source.Camera)?.videoTrack;
        if (!cameraTrack) {
          throw new Error('Camera switching is not supported on this device.');
        }
        const previousFacingMode = cameraFacingMode;
        const nextFacingMode = previousFacingMode === 'user' ? 'environment' : 'user';
        try {
          await cameraTrack.restartTrack({ facingMode: nextFacingMode });
          cameraFacingMode = nextFacingMode;
        } catch (switchError) {
          try {
            await cameraTrack.restartTrack({ facingMode: previousFacingMode });
          } catch (restoreError) {
            const restoreMessage = restoreError instanceof Error ? restoreError.message : String(restoreError);
            throw new Error(`Camera switch failed and the previous camera could not be restored: ${restoreMessage}`);
          }
          throw switchError;
        } finally {
          publishVideoTracks();
        }
      });
    },
    async startScreenShare() {
      await runMediaOperation(async () => {
        if (screenSharing) return;
        // LiveKit RN exposes Android MediaProjection through getDisplayMedia.
        const devices = (globalThis as { navigator?: { mediaDevices?: { getDisplayMedia?: unknown } } }).navigator
          ?.mediaDevices;
        if (!devices || typeof devices.getDisplayMedia !== 'function') {
          throw new Error('Screen sharing is not supported on this device build.');
        }
        const wasCameraOn = cameraEnabled;
        await localParticipant.setScreenShareEnabled(true);
        screenSharing = true;
        cameraBeforeShare = wasCameraOn;
        events.onScreenShareChanged?.(true);
        publishVideoTracks();
      });
    },
    async stopScreenShare() {
      await runMediaOperation(async () => {
        const restoreCamera = cameraBeforeShare;
        await localParticipant.setScreenShareEnabled(false);
        screenSharing = false;
        events.onScreenShareChanged?.(false);
        publishVideoTracks();
        if (restoreCamera) {
          const previousCamera = localParticipant.getTrackPublication(lk.Track.Source.Camera)?.videoTrack;
          if (previousCamera) {
            await localParticipant.unpublishTrack(previousCamera);
          }
          await localParticipant.setCameraEnabled(true, { facingMode: cameraFacingMode });
          const cameraTrack = localParticipant.getTrackPublication(lk.Track.Source.Camera)?.videoTrack;
          if (!cameraTrack) {
            cameraBeforeShare = false;
            throw new Error('The camera track could not be republished after screen sharing.');
          }
          cameraEnabled = true;
          publishVideoTracks();
        }
        cameraBeforeShare = false;
      });
    },
    isScreenSharing: () => screenSharing,
    getVideoTracks,
    async disconnect() {
      await runMediaOperation(async () => {
        try {
          if (screenSharing) await localParticipant.setScreenShareEnabled(false).catch(() => undefined);
        } finally {
          await room.disconnect();
          await livekitRn.AudioSession.stopAudioSession?.().catch(() => undefined);
        }
      });
    },
  };

  return handle;
}
