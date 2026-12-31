import { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  ImageBackground,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, radius, spacing, typography } from '../theme/tokens';

const APP_BACKGROUND = require('../../assets/images/app-background.jpeg');
const APP_LOGO = require('../../assets/images/app-logo.jpeg');

/**
 * Branded splash screen.
 *
 * Uses the same app artwork background as the rest of the app
 * (assets/images/app-background.jpeg) with a dark scrim for readability, and the
 * FFx Axis logo (assets/images/app-logo.jpeg) centred with an intro + glow +
 * float animation. Sized responsively from the window dimensions so it looks
 * right on phones and tablets, in portrait and landscape.
 */
export default function SplashScreen({ message = 'Preparing your arena…' }: { message?: string }) {
  const { width, height } = useWindowDimensions();
  const anim = useRef(new Animated.Value(0)).current; // intro 0→1
  const pulse = useRef(new Animated.Value(0)).current; // glow 0↔1
  const float = useRef(new Animated.Value(0)).current; // gentle float 0↔1
  const bar = useRef(new Animated.Value(0)).current; // loading bar sweep 0→1

  useEffect(() => {
    const intro = Animated.timing(anim, {
      toValue: 1,
      duration: 700,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    const barLoop = Animated.loop(
      Animated.timing(bar, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    intro.start();
    pulseLoop.start();
    floatLoop.start();
    barLoop.start();
    return () => {
      pulseLoop.stop();
      floatLoop.stop();
      barLoop.stop();
    };
  }, [anim, pulse, float, bar]);

  // Responsive sizing: logo is 38% of the shorter side, clamped to a sane range.
  const shortSide = Math.min(width, height);
  const logoSize = useMemo(() => Math.max(120, Math.min(shortSide * 0.42, 260)), [shortSide]);
  const loaderWidth = Math.max(140, Math.min(width * 0.46, 260));

  const logoScale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] });
  const logoOpacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const logoY = anim.interpolate({ inputRange: [0, 1], outputRange: [18, 0] });
  const floatY = float.interpolate({ inputRange: [0, 1], outputRange: [-3, 3] });
  const copyOpacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const copyY = anim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.15] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.75] });
  const barTranslate = bar.interpolate({ inputRange: [0, 1], outputRange: [-loaderWidth, loaderWidth] });

  return (
    <ImageBackground source={APP_BACKGROUND} resizeMode="cover" style={styles.root}>
      <View style={styles.scrim} pointerEvents="none" />
      <LinearGradient
        colors={['rgba(5, 7, 13, 0.15)', 'rgba(5, 7, 13, 0.55)', colors.bg]}
        locations={[0, 0.55, 1]}
        style={styles.gradient}
        pointerEvents="none"
      />

      <View style={styles.center}>
        <View style={styles.logoStage}>
          <Animated.View
            style={[
              styles.glow,
              { width: logoSize * 1.4, height: logoSize * 1.4, borderRadius: logoSize * 0.7 },
              { transform: [{ scale: glowScale }], opacity: glowOpacity },
            ]}
          />
          <Animated.View
            style={{ transform: [{ scale: logoScale }, { translateY: logoY }, { translateY: floatY }], opacity: logoOpacity }}
          >
            <Image
              source={APP_LOGO}
              style={{ width: logoSize, height: logoSize, borderRadius: radius.xl }}
              resizeMode="contain"
              accessibilityLabel="FFx Axis logo"
            />
          </Animated.View>
        </View>

        <Animated.View style={{ alignItems: 'center', opacity: copyOpacity, transform: [{ translateY: copyY }] }}>
          <Text style={styles.brand}>FFx AXIS</Text>
          <Text style={styles.tagline}>Free Fire esports · Squads · Community</Text>
        </Animated.View>
      </View>

      <View style={styles.bottom}>
        <View style={[styles.loaderTrack, { width: loaderWidth }]}>
          <Animated.View style={[styles.loaderBar, { transform: [{ translateX: barTranslate }] }]} />
        </View>
        <Text style={styles.message}>{message}</Text>
      </View>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5, 7, 13, 0.66)' },
  gradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  logoStage: { alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', backgroundColor: 'rgba(56, 182, 255, 0.26)' },
  brand: {
    color: colors.white,
    fontSize: typography.display.fontSize + 2,
    fontWeight: '800',
    letterSpacing: 3,
    marginTop: spacing.xl,
    textAlign: 'center',
  },
  tagline: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: typography.small.fontSize,
    fontWeight: '500',
    marginTop: spacing.sm,
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  bottom: { position: 'absolute', bottom: 56, left: 0, right: 0, alignItems: 'center', paddingHorizontal: spacing.xl },
  loaderTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
  },
  loaderBar: { width: 70, height: 4, borderRadius: 2, backgroundColor: colors.primaryBright },
  message: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
});