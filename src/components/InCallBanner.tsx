import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing } from '../theme/tokens';
import { navigateToCall, navigationRef } from '../navigation/navigationRef';
import { endActiveCall, getActiveCall } from '../services/callController';
import { callAction } from '../services/chatService';
import { addCallContinuityListener } from '../services/callContinuity';
import { useAppDialog } from './AppDialog';

/**
 * Persistent "in call" banner shown at the top of the app when a call is active
 * and the Call screen is not focused (the user navigated back/home). Tapping it
 * returns to the call; the End button ends the call from anywhere.
 */
export function InCallBanner() {
  const { showDialog } = useAppDialog();
  const insets = useSafeAreaInsets();
  const [activeCall, setActiveCall] = useState(getActiveCall());
  const [seconds, setSeconds] = useState(0);
  const [routeName, setRouteName] = useState<string | undefined>();
  const [ending, setEnding] = useState(false);
  const endingRef = useRef(false);

  const endCall = useCallback(async (callId: string) => {
    if (endingRef.current) return;
    endingRef.current = true;
    setEnding(true);
    try {
      await callAction(callId, 'end');
    } catch (err) {
      showDialog('End call', err instanceof Error ? err.message : 'The call could not be ended on the server.');
    } finally {
      try {
        await endActiveCall(callId);
      } catch (err) {
        showDialog('Call cleanup', err instanceof Error ? err.message : 'The call audio could not be stopped.');
      }
      setActiveCall(null);
      endingRef.current = false;
      setEnding(false);
    }
  }, [showDialog]);

  // Poll the controller a few times per second to reflect active/ended state.
  useEffect(() => {
    const refresh = () => {
      const active = getActiveCall();
      setActiveCall(active);
      setSeconds(active ? Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000)) : 0);
      setRouteName(navigationRef.getCurrentRoute()?.name);
    };
    refresh();
    const timer = setInterval(refresh, 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const subscription = addCallContinuityListener('onCallNotificationAction', ({ action }) => {
      const active = getActiveCall();
      if (!active) return;
      if (action === 'end') void endCall(active.callId);
      if (action === 'open') navigateToCall({ callId: active.callId, ...active.metadata });
    });
    return () => subscription.remove();
  }, [endCall]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const active = getActiveCall();
      if (state === 'background' && active?.metadata.kind === 'video' &&
        navigationRef.getCurrentRoute()?.name !== 'Call') {
        navigateToCall({ callId: active.callId, ...active.metadata });
      }
    });
    return () => subscription.remove();
  }, []);

  // Hide while the call screen itself is visible.
  if (!activeCall || routeName === 'Call') return null;

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <Pressable
      onPress={() => navigateToCall({
        callId: activeCall.callId,
        ...activeCall.metadata,
      })}
      style={[styles.banner, { top: insets.top + 6 }]}
      accessibilityRole="button"
      accessibilityLabel="Return to call"
    >
      <View style={styles.dot} />
      <Text style={styles.text}>
        {activeCall.metadata.kind === 'video' ? 'Video call' : 'Voice call'} · {mm}:{ss}
      </Text>
      <Pressable
        onPress={async (e) => {
          e.stopPropagation?.();
          await endCall(activeCall.callId);
        }}
        style={styles.endBtn}
        accessibilityRole="button"
        accessibilityLabel="End call"
      >
        <Text style={styles.endText}>{ending ? '…' : 'End'}</Text>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 9999,
    elevation: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(30, 142, 90, 0.96)',
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#B6FFDA' },
  text: { flex: 1, color: colors.white, fontWeight: '800', fontSize: 13 },
  endBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: '#D93A3A' },
  endText: { color: colors.white, fontWeight: '800', fontSize: 12.5 },
});