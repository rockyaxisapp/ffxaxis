import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { colors, radius, spacing } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import { navigationRef } from '../navigation/navigationRef';
import { getActiveCall } from '../services/callController';

/**
 * Persistent "in call" banner shown at the top of the app when a call is active
 * and the Call screen is not focused (the user navigated back/home). Tapping it
 * returns to the call; the End button ends the call from anywhere.
 */
export function InCallBanner() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const [callId, setCallId] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [routeName, setRouteName] = useState<string | undefined>();
  const [ending, setEnding] = useState(false);

  // Poll the controller a few times per second to reflect active/ended state.
  useEffect(() => {
    const refresh = () => {
      const active = getActiveCall();
      setCallId(active?.callId ?? null);
      setRouteName(navigationRef.getCurrentRoute()?.name);
    };
    refresh();
    const timer = setInterval(refresh, 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!callId) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [callId]);

  // Hide while the call screen itself is visible.
  if (!callId || routeName === 'Call') return null;

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <Pressable
      onPress={() => navigation.navigate('Call', { callId, role: 'caller', kind: 'voice', isGroup: false, conversationId: '' })}
      style={[styles.banner, { top: insets.top + 6 }]}
      accessibilityRole="button"
      accessibilityLabel="Return to call"
    >
      <View style={styles.dot} />
      <Text style={styles.text}>In call · {mm}:{ss}</Text>
      <Pressable
        onPress={async (e) => {
          e.stopPropagation?.();
          if (ending) return;
          setEnding(true);
          const { endActiveCall } = await import('../services/callController');
          const { callAction } = await import('../services/chatService');
          await callAction(callId, 'end').catch(() => undefined);
          await endActiveCall().catch(() => undefined);
          setCallId(null);
          setEnding(false);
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