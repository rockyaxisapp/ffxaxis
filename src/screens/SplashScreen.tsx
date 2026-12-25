import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, typography } from '../theme/tokens';

/**
 * Branded splash screen shown while Firebase restores the session.
 * Logo placeholder + pulsing glow + loading bar.
 */
export default function SplashScreen({ message = 'Preparing your arena…' }: { message?: string }) {
  const [pulse] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    pulseLoop.start();

    const progressLoop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1600,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    );
    progressLoop.start();

    return () => {
      pulseLoop.stop();
      progressLoop.stop();
    };
  }, [pulse, progress]);

  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] });
  const barTranslate = progress.interpolate({ inputRange: [0, 1], outputRange: [-120, 120] });

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={[colors.primary, '#0A4FA8', colors.bg]}
        locations={[0, 0.45, 1]}
        style={styles.gradient}
        pointerEvents="none"
      />
      <View style={styles.center}>
        <Animated.View
          style={[
            styles.logoGlow,
            { transform: [{ scale: glowScale }], opacity: glowOpacity },
          ]}
        />
        <View style={styles.logo}>
          <Ionicons name="flash" size={44} color={colors.white} />
        </View>
        <Text style={styles.brand}>FFx AXIS</Text>
        <Text style={styles.tagline}>Free Fire tools · Community · Gaming</Text>
      </View>

      <View style={styles.bottom}>
        <View style={styles.loaderTrack}>
          <Animated.View
            style={[styles.loaderBar, { transform: [{ translateX: barTranslate }] }]}
          />
        </View>
        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  gradient: { position: 'absolute', top: 0, left: 0, right: 0, height: '70%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  logoGlow: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: colors.primaryBright,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    color: colors.white,
    fontSize: typography.display.fontSize + 4,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: spacing.xl,
  },
  tagline: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: typography.small.fontSize,
    fontWeight: '500',
    marginTop: spacing.sm,
  },
  bottom: { alignItems: 'center', paddingBottom: spacing.xxxl, paddingHorizontal: spacing.xl },
  loaderTrack: {
    width: 140,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  loaderBar: { width: 60, height: 4, borderRadius: 2, backgroundColor: colors.primaryBright },
  message: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    marginTop: spacing.lg,
  },
});
