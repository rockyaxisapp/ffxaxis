import type { ReactNode } from 'react';
import { ImageBackground, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '../theme/tokens';

const CHAT_BACKGROUND = require('../../assets/images/app-background.jpeg');

/**
 * Shared background for all chat screens — the FFx Axis app artwork with a
 * subtle dark scrim so message bubbles and cards stay readable.
 */
export function ChatBackground({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <ImageBackground source={CHAT_BACKGROUND} resizeMode="cover" style={[styles.bg, style]}>
      <View style={styles.scrim} pointerEvents="none" />
      {children}
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: colors.bg },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(5, 7, 13, 0.72)',
  },
});
