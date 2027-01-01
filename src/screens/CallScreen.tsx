import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../components/AppDialog';
import {
  callAction,
  getCallToken,
} from '../services/chatService';
import {
  joinCall,
  requestCallPermissions,
  type CallVideoTrack,
  type CallProviderHandle,
} from '../services/callProvider';
import {
  clearActiveCall,
  claimCallSlot,
  endActiveCall,
  getActiveCall,
  releaseCallSlot,
  reserveActiveCall,
  setActiveCall,
  updateActiveCallControls,
} from '../services/callController';
import {
  addCallContinuityListener,
  isPictureInPicture,
  startCallContinuity,
  updateCallContinuity,
} from '../services/callContinuity';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';

type Route = RouteProp<MainStackParamList, 'Call'>;

type Phase = 'ringing' | 'connecting' | 'active' | 'ended' | 'failed';

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function CallScreen() {
  const { showDialog } = useAppDialog();
  const route = useRoute<Route>();
  const {
    callId,
    kind,
    isGroup,
    conversationId,
    role,
    token: initialToken,
    url: initialUrl,
    peerName,
    peerAvatar,
  } = route.params;

  const activeCall = getActiveCall();
  const savedControls = activeCall?.callId === callId ? activeCall.controls : null;
  const [phase, setPhase] = useState<Phase>(role === 'callee' ? 'ringing' : 'connecting');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(savedControls?.muted ?? false);
  const [cameraOn, setCameraOn] = useState(savedControls?.cameraOn ?? kind === 'video');
  const [speakerOn, setSpeakerOn] = useState(savedControls?.speakerOn ?? kind === 'video');
  const [sharing, setSharing] = useState(savedControls?.sharing ?? false);
  const [participants, setParticipants] = useState(1);
  const [videoTracks, setVideoTracks] = useState<CallVideoTrack[]>([]);
  const [quality, setQuality] = useState<'excellent' | 'good' | 'poor' | 'unknown'>('unknown');
  const [activeSpeaker, setActiveSpeaker] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [inPictureInPicture, setInPictureInPicture] = useState(isPictureInPicture);
  const handleRef = useRef<CallProviderHandle | null>(null);
  const mountedRef = useRef(true);
  const acceptingRef = useRef(false);

  const cleanup = useCallback(async () => {
    handleRef.current = null;
    try {
      await endActiveCall(callId);
    } catch (err) {
      console.warn('[call] cleanup failed:', err);
    }
  }, [callId]);

  const leave = useCallback(
    async (action: 'reject' | 'end') => {
      try {
        await callAction(callId, action);
      } catch (err) {
        showDialog('Call', err instanceof Error ? err.message : 'The call action could not be completed.');
      }
      await cleanup();
      setPhase('ended');
    },
    [callId, cleanup, showDialog],
  );

  /** Joins the LiveKit room once we have a token + permissions. */
  const join = useCallback(
    async (url: string, token: string) => {
      setPhase('connecting');
      setStatusMessage(null);
      try {
        const allowed = await requestCallPermissions(kind);
        if (!allowed) throw new Error('Microphone/camera permission is required for calls.');
        const reservedCall = getActiveCall();
        if (!reservedCall || reservedCall.callId !== callId) {
          throw new Error('This call has already ended or another call is active.');
        }
        await startCallContinuity(callId, kind, peerName ?? 'FFx Axis user');
        const handle = await joinCall(
          { url, token, kind, startCameraOn: kind === 'video' },
          {
            onParticipants: (count) => {
              if (mountedRef.current) setParticipants(count);
            },
            onVideoTracks: (tracks) => {
              if (mountedRef.current) setVideoTracks(tracks);
            },
            onScreenShareChanged: (enabled) => {
              updateActiveCallControls(callId, { sharing: enabled });
              if (mountedRef.current) setSharing(enabled);
            },
            onActiveSpeaker: (identity) => {
              if (mountedRef.current) setActiveSpeaker(identity);
            },
            onConnectionQuality: (q) => {
              if (mountedRef.current) setQuality(q);
            },
            onDisconnected: () => {
              clearActiveCall(callId);
              if (mountedRef.current) {
                setPhase('ended');
                setVideoTracks([]);
              }
            },
          },
        );
        if (getActiveCall()?.callId !== callId) {
          await handle.disconnect();
          return;
        }
        handleRef.current = handle;
        const callReserved = setActiveCall(callId, handle, {
          kind,
          isGroup,
          conversationId,
          role,
          peerName,
        });
        if (!callReserved) {
          await handle.disconnect();
          throw new Error('You are already in another call.');
        }
        await updateCallContinuity(muted, cameraOn);
        if (speakerOn) await handle.setSpeakerEnabled(true);
        if (mountedRef.current) {
          setVideoTracks(handle.getVideoTracks());
          setSeconds(Math.floor((Date.now() - (getActiveCall()?.startedAt ?? Date.now())) / 1000));
          setPhase('active');
        }
      } catch (err) {
        releaseCallSlot();
        await callAction(callId, 'end').catch((cleanupError) => {
          console.warn('[call] failed to end call after join failure:', cleanupError);
        });
        await endActiveCall(callId).catch((cleanupError) => {
          console.warn('[call] failed to clean up after join failure:', cleanupError);
        });
        if (!mountedRef.current) return;
        setPhase('failed');
        setStatusMessage(err instanceof Error ? err.message : 'Could not join the call.');
      }
    },
    [callId, cameraOn, conversationId, isGroup, kind, muted, peerName, role, speakerOn],
  );

  // Caller: join immediately with the token from /api/calls.
  useEffect(() => {
    mountedRef.current = true;
    const metadata = {
      kind,
      isGroup,
      conversationId,
      role,
      peerName,
    };
    const run = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!mountedRef.current) return;
      // Re-attach to an already-active call (the user navigated away and came back).
      const existing = getActiveCall();
      if (existing && existing.callId === callId && existing.handle) {
        handleRef.current = existing.handle;
        setVideoTracks(existing.handle.getVideoTracks());
        setSharing(existing.handle.isScreenSharing());
        setSeconds(Math.floor((Date.now() - existing.startedAt) / 1000));
        setPhase('active');
        return;
      }
      if (existing && existing.callId !== callId) {
        setPhase('failed');
        setStatusMessage('End your current call before joining another one.');
        return;
      }
      if (role === 'caller' && initialToken && initialUrl) {
        reserveActiveCall(callId, metadata);
        await join(initialUrl, initialToken);
      }
    };
    void run();
    return () => {
      mountedRef.current = false;
      // IMPORTANT: do NOT disconnect here — navigating away (back/home/tabs) must
      // keep the call running. The call is only ended via the explicit End button
      // or when the call disconnects remotely; the handle lives in callController.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const subscription = addCallContinuityListener('onPictureInPictureModeChanged', ({ active }) => {
      setInPictureInPicture(active);
    });
    return () => subscription.remove();
  }, []);

  // Duration timer.
  useEffect(() => {
    if (phase !== 'active') return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Callee: accept → fetch token → join.
  const accept = async () => {
    if (acceptingRef.current) return;
    const currentCall = getActiveCall();
    if (!claimCallSlot() && currentCall?.callId !== callId) {
      setPhase('failed');
      setStatusMessage('End your current call before accepting another one.');
      return;
    }
    acceptingRef.current = true;
    setPhase('connecting');
    try {
      await callAction(callId, 'accept');
      if (!reserveActiveCall(callId, {
        kind,
        isGroup,
        conversationId,
        role,
        peerName,
      })) {
        throw new Error('End your current call before accepting another one.');
      }
      const result = await getCallToken(callId);
      await join(result.token.url, result.token.token);
    } catch (err) {
      releaseCallSlot();
      await callAction(callId, 'end').catch((cleanupError) => {
        console.warn('[call] failed to end call after acceptance failure:', cleanupError);
      });
      setPhase('failed');
      setStatusMessage(err instanceof Error ? err.message : 'Could not accept the call.');
    } finally {
      acceptingRef.current = false;
    }
  };

  // Auto-accept when the user tapped the "Accept" action on the incoming-call
  // notification (opens the app straight into the call).
  const autoAcceptRef = useRef(false);
  useEffect(() => {
    if (!route.params.autoAccept || role !== 'callee' || autoAcceptRef.current) return;
    autoAcceptRef.current = true;
    void accept();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMute = async () => {
    const next = !muted;
    try {
      if (!handleRef.current) throw new Error('The call is not connected yet.');
      await handleRef.current.setMicrophoneEnabled(!next);
      updateActiveCallControls(callId, { muted: next });
      setMuted(next);
      await updateCallContinuity(next, cameraOn);
    } catch (err) {
      showDialog('Microphone', err instanceof Error ? err.message : 'The microphone could not be changed.');
    }
  };
  const toggleCamera = async () => {
    const next = !cameraOn;
    try {
      if (!handleRef.current) throw new Error('The call is not connected yet.');
      await handleRef.current.setCameraEnabled(next);
      updateActiveCallControls(callId, { cameraOn: next });
      setCameraOn(next);
      await updateCallContinuity(muted, next);
    } catch (err) {
      showDialog('Camera', err instanceof Error ? err.message : 'The camera could not be changed.');
    }
  };
  const toggleSpeaker = async () => {
    const next = !speakerOn;
    try {
      if (!handleRef.current) throw new Error('The call is not connected yet.');
      await handleRef.current.setSpeakerEnabled(next);
      updateActiveCallControls(callId, { speakerOn: next });
      setSpeakerOn(next);
    } catch (err) {
      showDialog('Speaker', err instanceof Error ? err.message : 'The audio output could not be changed.');
    }
  };
  const switchCamera = async () => {
    try {
      if (!handleRef.current) throw new Error('The call is not connected yet.');
      await handleRef.current.switchCamera();
    } catch (err) {
      showDialog('Camera', err instanceof Error ? err.message : 'The camera could not be switched.');
    }
  };
  const toggleShare = async () => {
    if (Platform.OS !== 'android') return;
    const handle = handleRef.current;
    if (!handle) {
      showDialog('Screen sharing', 'The call is not connected yet.');
      return;
    }
    if (sharing) {
      try {
        await handle.stopScreenShare();
        setSharing(false);
      } catch (err) {
        showDialog(
          'Screen sharing',
          err instanceof Error ? err.message : 'Screen sharing could not be stopped.',
        );
      }
    } else {
      try {
        await handle.startScreenShare();
        setSharing(true);
      } catch (err) {
        showDialog(
          'Screen sharing',
          err instanceof Error ? err.message : 'Screen sharing could not be started.',
        );
      }
    }
  };

  const displayVideoTracks = videoTracks.filter(
    (track) => !(track.isLocal && track.source === 'screen_share'),
  );
  const remoteVideoTracks = displayVideoTracks
    .filter((track) => !track.isLocal)
    .sort((a, b) => Number(b.source === 'screen_share') - Number(a.source === 'screen_share'));
  const localCameraTrack = displayVideoTracks.find(
    (track) => track.isLocal && track.source === 'camera',
  );
  const callVideoTracks = isGroup
    ? [...displayVideoTracks].sort(
        (a, b) => Number(b.source === 'screen_share') - Number(a.source === 'screen_share'),
      )
    : remoteVideoTracks.some((track) => track.source === 'screen_share')
      ? remoteVideoTracks.filter((track) => track.source === 'screen_share')
      : remoteVideoTracks.length > 0
        ? remoteVideoTracks
        : localCameraTrack
          ? [localCameraTrack]
          : [];
  const isGallery = isGroup && callVideoTracks.length > 1;
  const pipVideoTrack = callVideoTracks[0];

  if (inPictureInPicture && phase === 'active') {
    return (
      <View style={styles.pipRoot}>
        {pipVideoTrack ? (
          <LiveVideoTile
            track={pipVideoTrack.track}
            mirror={pipVideoTrack.mirror}
            objectFit={pipVideoTrack.source === 'screen_share' ? 'contain' : 'cover'}
          />
        ) : (
          <View style={styles.pipFallback}>
            <Ionicons name="videocam" size={28} color={colors.white} />
            <Text style={styles.pipPeerName} numberOfLines={1}>{peerName ?? 'Video call'}</Text>
          </View>
        )}
        <View style={styles.pipControls}>
          <Pressable
            onPress={() => void toggleMute()}
            style={styles.pipButton}
            accessibilityLabel={muted ? 'Unmute' : 'Mute'}
          >
            <Ionicons name={muted ? 'mic-off' : 'mic'} size={18} color={colors.white} />
          </Pressable>
          <Pressable
            onPress={() => void leave('end')}
            style={[styles.pipButton, styles.pipEndButton]}
            accessibilityLabel="End call"
          >
            <Ionicons name="call" size={18} color={colors.white} style={{ transform: [{ rotate: '135deg' }] }} />
          </Pressable>
        </View>
      </View>
    );
  }

  if (phase === 'ringing' && role === 'callee') {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <View style={styles.ringingAvatar}>
            {peerAvatar ? (
              <Image source={{ uri: peerAvatar }} style={styles.ringingAvatarImage} />
            ) : (
              <Ionicons name={kind === 'video' ? 'videocam' : 'call'} size={44} color={colors.white} />
            )}
          </View>
          <Text style={styles.peerName}>{peerName ?? 'FFx Axis user'}</Text>
          <Text style={styles.ringingText}>
            Incoming {kind === 'video' ? 'video' : 'voice'} call {isGroup ? '· group' : ''}
          </Text>
          <View style={styles.ringingActions}>
            <Pressable onPress={() => void leave('reject')} style={[styles.circleBtn, styles.declineBtn]}>
              <Ionicons name="close" size={30} color={colors.white} />
            </Pressable>
            <Pressable onPress={() => void accept()} style={[styles.circleBtn, styles.acceptBtn]}>
              <Ionicons name={kind === 'video' ? 'videocam' : 'call'} size={28} color={colors.white} />
            </Pressable>
          </View>
          <Text style={styles.hint}>Mic and camera permissions will be requested when you accept.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.callTop}>
        <Text style={styles.peerName}>{peerName ?? 'Call'}</Text>
        <Text style={styles.callStatus}>
          {phase === 'active'
            ? formatDuration(seconds)
            : phase === 'connecting'
              ? 'Connecting…'
              : phase === 'ended'
                ? 'Call ended'
                : phase === 'failed'
                  ? 'Call failed'
                  : ''}
        </Text>
        {phase === 'active' ? (
          <View style={styles.metaRow}>
            <View style={[styles.qualityDot, { backgroundColor: qualityColor(quality) }]} />
            <Text style={styles.metaText}>
              {isGroup ? `${participants} participants` : participants > 1 ? 'Connected' : 'Connecting'}{' '}
              · {kind === 'video' ? 'Video' : 'Voice'}
            </Text>
          </View>
        ) : null}
        {activeSpeaker && isGroup ? <Text style={styles.metaText}>Speaking: {activeSpeaker}</Text> : null}
      </View>

      <View style={styles.videoArea}>
        {phase === 'connecting' ? <ActivityIndicator color={colors.primaryBright} size="large" /> : null}
        {phase === 'failed' ? (
          <>
            <Ionicons name="alert-circle-outline" size={46} color={colors.danger} />
            <Text style={styles.statusMessage}>{statusMessage ?? 'Could not start the call.'}</Text>
          </>
        ) : null}
        {phase === 'active' ? (
          <>
            {callVideoTracks.length > 0 ? (
              <View style={[styles.videoGrid, isGallery && styles.videoGridGallery]}>
                {callVideoTracks.map((item) => (
                  <View
                    key={`${item.participantId}:${item.source}`}
                    style={[styles.videoTile, isGallery && styles.videoTileGallery]}
                  >
                    <LiveVideoTile
                      track={item.track}
                      mirror={item.mirror}
                      objectFit={item.source === 'screen_share' ? 'contain' : 'cover'}
                    />
                    <View style={styles.videoNamePill}>
                      <Text style={styles.videoName} numberOfLines={1}>
                        {item.isLocal ? 'You' : item.participantName}
                        {item.source === 'screen_share' ? ' · sharing' : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <>
                <View style={styles.ringingAvatar}>
                  <Ionicons
                    name={kind === 'video' ? 'videocam' : 'call'}
                    size={40}
                    color={colors.white}
                  />
                </View>
                <Text style={styles.videoHint}>
                  {kind === 'video'
                    ? cameraOn
                      ? 'Waiting for video…'
                      : 'Camera is off'
                    : 'Voice call in progress'}
                </Text>
              </>
            )}
            {sharing ? (
              <View style={styles.shareIndicator}>
                <Ionicons name="desktop-outline" size={16} color={colors.success} />
                <Text style={styles.shareText}>Screen sharing active</Text>
              </View>
            ) : null}
            {!isGroup && remoteVideoTracks.length > 0 && localCameraTrack ? (
              <View style={styles.localPreview}>
                <LiveVideoTile track={localCameraTrack.track} mirror={localCameraTrack.mirror} />
              </View>
            ) : null}
          </>
        ) : null}
      </View>

      <View style={styles.controls}>
        {phase === 'active' ? (
          <>
            <ControlButton
              icon={muted ? 'mic-off' : 'mic'}
              label={muted ? 'Unmute' : 'Mute'}
              active={muted}
              onPress={() => void toggleMute()}
            />
            {kind === 'video' ? (
              <ControlButton
                icon={cameraOn ? 'videocam' : 'videocam-off'}
                label={cameraOn ? 'Camera' : 'Cam off'}
                active={!cameraOn}
                onPress={() => void toggleCamera()}
              />
            ) : null}
            <ControlButton
              icon={speakerOn ? 'volume-high' : 'volume-mute'}
              label="Speaker"
              active={!speakerOn}
              onPress={() => void toggleSpeaker()}
            />
            {kind === 'video' ? (
              <ControlButton icon="camera-reverse-outline" label="Flip" onPress={() => void switchCamera()} />
            ) : null}
            {Platform.OS === 'android' ? (
              <ControlButton
                icon={sharing ? 'desktop' : 'desktop-outline'}
                label={sharing ? 'Stop share' : 'Share'}
                active={sharing}
                onPress={() => void toggleShare()}
              />
            ) : null}
          </>
        ) : null}
        <Pressable
          onPress={() => void leave('end')}
          style={[styles.circleBtn, styles.declineBtn, { marginLeft: spacing.sm }]}
          accessibilityLabel="End call"
        >
          <Ionicons name="call" size={28} color={colors.white} style={{ transform: [{ rotate: '135deg' }] }} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function qualityColor(quality: string): string {
  if (quality === 'excellent') return colors.success;
  if (quality === 'good') return colors.primaryBright;
  if (quality === 'poor') return colors.danger;
  return colors.textFaint;
}

function ControlButton({
  icon,
  label,
  active,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.control} accessibilityLabel={label}>
      <View style={[styles.controlCircle, active && styles.controlCircleActive]}>
        <Ionicons name={icon} size={22} color={active ? colors.white : colors.text} />
      </View>
      <Text style={styles.controlLabel}>{label}</Text>
    </Pressable>
  );
}

function LiveVideoTile({
  track,
  mirror,
  objectFit = 'cover',
}: {
  track: CallVideoTrack['track'];
  mirror: boolean;
  objectFit?: 'cover' | 'contain';
}) {
  if (Platform.OS === 'web') {
    return (
      <View style={styles.videoUnsupported}>
        <Ionicons name="videocam-off-outline" size={24} color={colors.textMuted} />
      </View>
    );
  }

  // Keep the native WebRTC view out of the web runtime; native video tracks
  // are rendered by LiveKit's React Native view on Android and iOS.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { VideoView } = require('@livekit/react-native') as typeof import('@livekit/react-native');
  return (
    <VideoView
      key={track.mediaStreamTrack.id}
      videoTrack={track}
      style={styles.videoView}
      objectFit={objectFit}
      mirror={mirror}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#03060E' },
  pipRoot: { flex: 1, backgroundColor: '#03060E', overflow: 'hidden' },
  pipFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceRaised,
  },
  pipPeerName: { color: colors.white, fontSize: 13, fontWeight: '700', maxWidth: '80%' },
  pipControls: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    flexDirection: 'row',
    gap: 8,
  },
  pipButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  pipEndButton: { backgroundColor: colors.danger },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  ringingAvatar: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ringingAvatarImage: { width: '100%', height: '100%' },
  peerName: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800', textAlign: 'center' },
  ringingText: { color: colors.textMuted, fontSize: typography.body.fontSize },
  ringingActions: { flexDirection: 'row', gap: spacing.xxl, marginTop: spacing.xl },
  hint: { color: colors.textFaint, fontSize: typography.tiny.fontSize, textAlign: 'center', marginTop: spacing.lg },
  callTop: { alignItems: 'center', paddingTop: spacing.xl, gap: 4 },
  callStatus: { color: colors.primaryBright, fontSize: typography.body.fontSize, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  qualityDot: { width: 8, height: 8, borderRadius: 4 },
  metaText: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  videoArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    position: 'relative',
    padding: spacing.md,
  },
  videoGrid: { flex: 1, width: '100%', gap: spacing.sm },
  videoGridGallery: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center' },
  videoTile: {
    flex: 1,
    minHeight: 240,
    overflow: 'hidden',
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  videoTileGallery: { flexGrow: 0, flexBasis: '48%', height: 230, minHeight: 180 },
  videoView: { ...StyleSheet.absoluteFill },
  videoNamePill: {
    position: 'absolute',
    left: spacing.sm,
    bottom: spacing.sm,
    maxWidth: '90%',
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  videoName: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  videoUnsupported: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  statusMessage: { color: colors.danger, fontSize: typography.small.fontSize, textAlign: 'center', paddingHorizontal: spacing.xl },
  videoHint: { color: colors.textMuted, fontSize: typography.small.fontSize },
  shareIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(47, 224, 140, 0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  shareText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  localPreview: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    width: 90,
    height: 120,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.md,
  },
  control: { alignItems: 'center', gap: 5, width: 64 },
  controlCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlCircleActive: { backgroundColor: colors.primary },
  controlLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '600', textAlign: 'center' },
  circleBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: { backgroundColor: colors.danger },
  acceptBtn: { backgroundColor: colors.success },
});
