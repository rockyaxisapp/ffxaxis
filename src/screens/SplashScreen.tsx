import { useEffect, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, radius, spacing, typography } from '../theme/tokens';

const splashLogo = require('../../assets/splash-icon.png');

/**
 * Branded splash screen shown while the session restores and fonts load.
 * Uses the FFx Axis app artwork (assets/splash-icon.png) with a pulsing glow,
 * brand wordmark and an animated loading bar — matches the native splash.
 */
export default function SplashScreen({ message = 'Preparing your arena…' }: { message?: string }) {
  const [pulse] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(0));
  const [intro] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    pulseLoop.start();

    const progressLoop = Animated.loop(
      Animated.timing(progress, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    progressLoop.start();

    Animated.timing(intro, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    return () => {
      pulseLoop.stop();
      progressLoop.stop();
    };
  }, [pulse, progress, intro]);

  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.1] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.28, 0.62] });
  const barTranslate = progress.interpolate({ inputRange: [0, 1], outputRange: [-120, 120] });
  const logoScale = intro.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] });
  const logoOpacity = intro.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const copyTranslate = intro.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={['rgba(24, 75, 135, 0.55)', 'rgba(8, 14, 26, 0.95)', colors.bg]}
        locations={[0, 0.5, 1]}
        style={styles.gradient}
      />
      {/* soft radial-looking glow behind the logo */}
      <Animated.View style={[styles.glow, { transform: [{ scale: glowScale }], opacity: glowOpacity }]} />

      <View style={styles.center}>
        <Animated.View style={{ transform: [{ scale: logoScale }], opacity: logoOpacity }}>
          <View style={styles.logoFrame}>
            <Image source={splashLogo} style={styles.logo} resizeMode="contain" />
          </View>
        </Animated.View>

        <Animated.View style={{ alignItems: 'center', transform: [{ translateY: copyTranslate }] }}>
          <Text style={styles.brand}>FFx AXIS</Text>
          <Text style={styles.tagline}>Free Fire esports · Squads · Community</Text>
        </Animated.View>
      </View>

      <View style={styles.bottom}>
        <View style={styles.loaderTrack}>
          <Animated.View style={[styles.loaderBar, { transform: [{ translateX: barTranslate }] }]} />
        </View>
        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  gradient: { position: 'absolute', top: 0, left: 0, right: 0, height: '62%' },
  glow: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(56, 182, 255, 0.22)',
  },
  center: { alignItems: 'center', paddingHorizontal: spacing.xl, marginTop: -40 },
  logoFrame: {
    width: 150,
    height: 150,
    borderRadius: radius.xl + 8,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(56, 182, 255, 0.5)',
    backgroundColor: '#0B1221',
    shadowColor: '#38B6FF',
    shadowOpacity: 0.5,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 10 },
    elevation: 16,
  },
  logo: { width: 150, height: 150 },
  brand: {
    color: colors.white,
    fontSize: typography.display.fontSize + 2,
    fontWeight: '800',
    letterSpacing: 3,
    marginTop: spacing.xl,
  },
  tagline: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: typography.small.fontSize,
    fontWeight: '500',
    marginTop: spacing.sm,
    letterSpacing: 0.3,
  },
  bottom: { position: 'absolute', bottom: 64, alignItems: 'center', paddingHorizontal: spacing.xl },
  loaderTrack: {
    width: 150,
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