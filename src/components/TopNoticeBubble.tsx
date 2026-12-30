import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../hooks/useAuth';
import { colors, radius, spacing } from '../theme/tokens';

/**
 * Global top-of-screen bubble for transient errors (e.g. backend/Firestore
 * quota limits during a profile refresh). It never blocks the app — it fades in
 * at the top, sits for ~2 seconds, then fades out automatically.
 */
export function TopNoticeBubble() {
  const { profileNotice, clearProfileNotice } = useAuth();
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-16)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!profileNotice) return;
    if (timer.current) clearTimeout(timer.current);
    opacity.setValue(0);
    translateY.setValue(-16);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(translateY, { toValue: 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
    timer.current = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start(() => {
        clearProfileNotice();
      });
    }, 2000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [profileNotice, opacity, translateY, clearProfileNotice]);

  if (!profileNotice) return null;

  return (
    <View pointerEvents="none" style={[styles.host, { top: insets.top + spacing.sm }]}>
      <Animated.View
        style={[styles.bubble, { opacity, transform: [{ translateY }] }]}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
      >
        <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
        <Text style={styles.text} numberOfLines={2}>
          {profileNotice}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    zIndex: 2000,
    elevation: 20,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: 420,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(28, 20, 8, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.45)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  text: { flexShrink: 1, color: colors.text, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
});