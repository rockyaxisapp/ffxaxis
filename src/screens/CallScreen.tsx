import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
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
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList, 'Call'>;
type Route = RouteProp<MainStackParamList, 'Call'>;

type Phase = 'ringing' | 'connecting' | 'active' | 'ended' | 'failed';

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function CallScreen() {
  const { showDialog } = useAppDialog();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const {
    callId,
    kind,
    isGroup,
    role,
    token: initialToken,
    url: initialUrl,
    peerName,
  } = route.params;

  const [phase, setPhase] = useState<Phase>(role === 'callee' ? 'ringing' : 'connecting');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(kind === 'video');
  const [speakerOn, setSpeakerOn] = useState(kind === 'video');
  const [sharing, setSharing] = useState(false);
  const [participants, setParticipants] = useState(1);
  const [videoTracks, setVideoTracks] = useState<CallVideoTrack[]>([]);
  const [quality, setQuality] = useState<'excellent' | 'good' | 'poor' | 'unknown'>('unknown');
  const [activeSpeaker, setActiveSpeaker] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const handleRef = useRef<CallProviderHandle | null>(null);
  const mountedRef = useRef(true);

  const cleanup = useCallback(async () => {
    const handle = handleRef.current;
    handleRef.current = null;
    if (handle) {
      await handle.disconnect().catch(() => undefined);
    }
    // Also clear the global active-call holder (explicit end/reject).
    const { endActiveCall } = await import('../services/callController');
    await endActiveCall();
  }, []);

  const leave = useCallback(
    async (action: 'reject' | 'end') => {
      await callAction(callId, action).catch(() => undefined);
      // Do NOT automatically navigate away - let the call continue in background
      // or handle exit explicitly. Just cleanup the provider handle.
      await cleanup();
    },
    [callId, cleanup],
  );

  /** Joins the LiveKit room once we have a token + permissions. */
  const join = useCallback(
    async (url: string, token: string) => {
      setPhase('connecting');
      setStatusMessage(null);
      const allowed = await requestCallPermissions(kind);
      if (!allowed) {
        setPhase('failed');
        setStatusMessage('Microphone/camera permission is required for calls.');
        return;
      }
      try {
        const handle = await joinCall(
          { url, token, kind, startCameraOn: kind === 'video' },
          {
            onParticipants: (count) => {
              if (mountedRef.current) setParticipants(count);
            },
            onVideoTracks: (tracks) => {
              if (mountedRef.current) setVideoTracks(tracks);
            },
            onActiveSpeaker: (identity) => {
              if (mountedRef.current) setActiveSpeaker(identity);
            },
            onConnectionQuality: (q) => {
              if (mountedRef.current) setQuality(q);
            },
            onDisconnected: () => {
              if (mountedRef.current) {
                setPhase('ended');
                // Do NOT auto-navigate - call continues in background
                // navigation.goBack();
              }
            },
          },
        );
        if (!mountedRef.current) {
          await handle.disconnect().catch(() => undefined);
          return;
        }
        handleRef.current = handle;
        // Keep the handle alive across screen unmounts (background call).
        const { setActiveCall } = await import('../services/callController');
        setActiveCall(callId, handle);
        setVideoTracks(handle.getVideoTracks());
        setPhase('active');
        if (speakerOn) await handle.setSpeakerEnabled(true).catch(() => undefined);
      } catch (err) {
        if (!mountedRef.current) return;
        setPhase('failed');
        setStatusMessage(err instanceof Error ? err.message : 'Could not join the call.');
      }
    },
    [kind, navigation, speakerOn],
  );

  // Caller: join immediately with the token from /api/calls.
  useEffect(() => {
    mountedRef.current = true;
    const run = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!mountedRef.current) return;
      // Re-attach to an already-active call (the user navigated away and came back).
      const { getActiveCall } = await import('../services/callController');
      const existing = getActiveCall();
      if (existing && existing.callId === callId && existing.handle) {
        handleRef.current = existing.handle;
        setVideoTracks(existing.handle.getVideoTracks());
        setPhase('active');
        return;
      }
      if (role === 'caller' && initialToken && initialUrl) {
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

  // Duration timer.
  useEffect(() => {
    if (phase !== 'active') return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Callee: accept → fetch token → join.
  const accept = async () => {
    setPhase('connecting');
    try {
      await callAction(callId, 'accept');
      const result = await getCallToken(callId);
      await join(result.token.url, result.token.token);
    } catch (err) {
      setPhase('failed');
      setStatusMessage(err instanceof Error ? err.message : 'Could not accept the call.');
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
    setMuted(next);
    await handleRef.current?.setMicrophoneEnabled(!next).catch(() => undefined);
  };
  const toggleCamera = async () => {
    const next = !cameraOn;
    setCameraOn(next);
    if (handleRef.current) {
      await handleRef.current.setCameraEnabled(next).catch(() => undefined);
    }
  };
  const toggleSpeaker = async () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    await handleRef.current?.setSpeakerEnabled(next).catch(() => undefined);
  };
  const switchCamera = async () => {
    await handleRef.current?.switchCamera().catch(() => undefined);
  };
  const toggleShare = async () => {
    if (Platform.OS !== 'android') return;
    if (sharing) {
      try {
        await handleRef.current?.stopScreenShare();
        setSharing(false);
      } catch (err) {
        showDialog(
          'Screen sharing',
          err instanceof Error ? err.message : 'Screen sharing could not be stopped.',
        );
      }
    } else {
      try {
        await handleRef.current?.startScreenShare();
        setSharing(true);
      } catch (err) {
        showDialog(
          'Screen sharing',
          err instanceof Error ? err.message : 'Screen sharing could not be started.',
        );
      }
    }
  };

  const remoteVideoTracks = videoTracks
    .filter((track) => !track.isLocal)
    .sort((a, b) => Number(b.source === 'screen_share') - Number(a.source === 'screen_share'));
  const localCameraTrack = videoTracks.find(
    (track) => track.isLocal && track.source === 'camera',
  );
  const callVideoTracks = isGroup
    ? [...videoTracks].sort(
        (a, b) => Number(b.source === 'screen_share') - Number(a.source === 'screen_share'),
      )
    : remoteVideoTracks.length > 0
      ? remoteVideoTracks
      : localCameraTrack
        ? [localCameraTrack]
        : [];
  const isGallery = isGroup && callVideoTracks.length > 1;

  if (phase === 'ringing' && role === 'callee') {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <View style={styles.ringingAvatar}>
            <Ionicons name={kind === 'video' ? 'videocam' : 'call'} size={44} color={colors.white} />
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
                    <LiveVideoTile track={item.track} isLocal={item.isLocal} />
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
                <LiveVideoTile track={localCameraTrack.track} isLocal />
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
  isLocal,
}: {
  track: CallVideoTrack['track'];
  isLocal: boolean;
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
      videoTrack={track}
      style={styles.videoView}
      objectFit="cover"
      mirror={isLocal}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#03060E' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  ringingAvatar: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
