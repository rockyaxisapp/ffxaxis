import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing } from '../../theme/tokens';

const LOGIN_ART = require('../../../assets/images/auth-bg-login.jpg');
const REGISTER_ART = require('../../../assets/images/auth-bg-register.jpg');

/**
 * Design reference: both background images are 738 × 1600 (a 9:19.5 phone).
 */
export const DESIGN_WIDTH = 738;
export const DESIGN_HEIGHT = 1600;

const BG_FILL = '#05070F';

/**
 * Maps design-space coordinates (738 × 1600, the background images' own pixel
 * space) to dp on the current device.
 *
 * The background **stretches to fill the whole screen** on any device or
 * emulator: it is scaled independently on x and y so it always reaches every
 * edge (no letterbox, no dark tail). UI dimensions use the **width** scale to
 * preserve their proportions; vertical artwork coordinates use the rendered
 * height so they stay aligned with the image on different aspect ratios.
 */
export function useDesignScale() {
  const { width, height } = useWindowDimensions();

  /** Width-fit scale — used to size UI elements (keeps aspect ratio). */
  const scale = width / DESIGN_WIDTH;
  const artUnitY = height / DESIGN_HEIGHT;
  const artWidth = width;
  const artHeight = height;
  const left = 0;
  const top = 0;

  return {
    width,
    height,
    /** 1 design px → dp. */
    scale,
    /** Alias kept for existing call sites. */
    unit: scale,
    artUnit: scale,
    /** Vertical artwork coordinate → dp. */
    artUnitY,
    artWidth,
    artHeight,
    /** Where the artwork starts (dp). */
    left,
    top,
    /** Space (dp) left under the artwork on taller screens. */
    bottomSpace: Math.max(0, height - artHeight),
    /** Converts a design-space box to an absolute dp box on screen. */
    box: (x: number, y: number, w: number, h: number) => ({
      position: 'absolute' as const,
      left: left + x * scale,
      top: top + y * artUnitY,
      width: w * scale,
      height: h * artUnitY,
    }),
  };
}

/**
 * Full-screen background for the auth screens.
 *
 * The whole artwork is always visible (no dark scrim, no crop): top artwork,
 * framed panel and bottom footer. The UI is rendered on top as a native layer
 * positioned with `useDesignScale()`.
 * `onBack` renders the back arrow over the artwork (top-left).
 */
export function AuthBackdrop({
  children,
  variant = 'login',
  onBack,
}: {
  children: ReactNode;
  variant?: 'login' | 'register';
  onBack?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { artWidth, artHeight, left, top } = useDesignScale();

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.fill} />
      <Image
        source={variant === 'login' ? LOGIN_ART : REGISTER_ART}
        style={{
          position: 'absolute',
          left,
          top,
          width: artWidth,
          height: artHeight,
        }}
        resizeMode="stretch"
      />
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={12}
          style={[styles.backBtn, { top: insets.top + spacing.sm, left: spacing.lg + Math.max(0, left) }]}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color={colors.white} />
        </Pressable>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG_FILL },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: BG_FILL },

  backBtn: {
    position: 'absolute',
    zIndex: 10,
    width: 36,
    height: 36,  
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(153, 104, 255, 0.48)',
    backgroundColor: 'rgba(10, 8, 28, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
