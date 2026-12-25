import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, font, spacing } from '../../theme/tokens';

/**
 * FFx Axis brand lockup (top of the auth screens): the blue→purple emblem
 * above the wordmark, matching the reference logo.
 */
export function AuthLogo({
  subtitle = 'Free Fire Community & Gaming Tools',
  size = 'md',
}: {
  subtitle?: string;
  size?: 'md' | 'lg';
}) {
  const big = size === 'lg';

  return (
    <View style={styles.wrap}>
      <LinearGradient
        colors={[colors.authBlue, colors.authBlueDeep, colors.authPurpleDeep]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[styles.emblem, big && styles.emblemBig]}
      >
        <Ionicons name="flash" size={big ? 38 : 32} color={colors.white} />
        <View style={styles.crown}>
          <Ionicons name="diamond" size={12} color={colors.white} />
        </View>
      </LinearGradient>

      <Text style={[styles.wordmark, big && styles.wordmarkBig]}>
        FFX <Text style={styles.wordmarkAccent}>AXIS</Text>
      </Text>
      <View style={styles.taglineRow}>
        <View style={styles.dash} />
        <Text style={[styles.subtitle, big && styles.subtitleBig]}>{subtitle}</Text>
        <View style={styles.dash} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 4 },
  emblem: {
    width: 60,
    height: 60,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.4)',
    shadowColor: colors.authPurple,
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  emblemBig: { width: 64, height: 64, borderRadius: 20 },
  crown: { position: 'absolute', top: 6, right: 9 },
  wordmark: {
    color: colors.white,
    fontFamily: font.extrabold,
    fontSize: 22,
    letterSpacing: 1.5,
    marginTop: 4,
  },
  wordmarkBig: { fontSize: 25 },
  wordmarkAccent: { color: colors.authBlue },
  taglineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  dash: { width: 14, height: 1.5, backgroundColor: 'rgba(255,255,255,0.45)', borderRadius: 1 },
  subtitle: {
    color: 'rgba(255,255,255,0.75)',
    fontFamily: font.medium,
    fontSize: 11.5,
  },
  subtitleBig: { fontSize: 12.5 },
});
