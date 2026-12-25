import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, font, radius, spacing } from '../../theme/tokens';

const GOOGLE_G = require('../../../assets/images/google-g.png');

type IoniconName = keyof typeof Ionicons.glyphMap;

interface GradientButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  large?: boolean;
  /** "blue" = Login (blue gradient), "violet" = Create Account (cyan → blue → violet). */
  tone?: 'blue' | 'violet';
}

/** Main CTA with a trailing arrow, matching the reference gradient buttons. */
export function GradientButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  compact = false,
  large = false,
  tone = 'blue',
}: GradientButtonProps) {
  const isDisabled = disabled || loading;

  const palette: [string, string, ...string[]] =
    tone === 'violet'
      ? ['#0098FA', '#0180FD', '#0B3CFC', '#4512F9', '#7610FB']
      : ['#0A7BFF', '#0552FE', '#0044F8', '#014DFF'];

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.ctaWrap,
        pressed && { transform: [{ scale: 0.985 }], opacity: 0.94 },
        isDisabled && { opacity: 0.6 },
      ]}
    >
      <LinearGradient
        colors={palette}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.cta, compact && styles.ctaCompact, large && styles.ctaLarge]}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <View style={styles.ctaContent}>
            <Text style={styles.ctaLabel}>{label}</Text>
            <Ionicons name="arrow-forward" size={20} color={colors.white} />
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );
}

/** The real multicolour Google G, extracted from the reference design. */
function GoogleG({ size = 22 }: { size?: number }) {
  return <Image source={GOOGLE_G} style={{ width: size, height: size }} resizeMode="contain" />;
}

interface OutlineButtonProps {
  label: string;
  onPress: () => void;
  icon?: IoniconName;
  iconColor?: string;
  loading?: boolean;
  disabled?: boolean;
}

/** Dark outlined button (Create New Account). */
export function OutlineButton({
  label,
  onPress,
  icon,
  iconColor = colors.white,
  loading = false,
  disabled = false,
}: OutlineButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.outline,
        pressed && { opacity: 0.8 },
        isDisabled && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <View style={styles.ctaContent}>
          {icon ? <Ionicons name={icon} size={20} color={iconColor} /> : null}
          <Text style={styles.outlineLabel}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Outlined "Continue with Google" with the multicolour G. */
export function GoogleButton({
  onPress,
  loading = false,
  label = 'Continue with Google',
}: {
  onPress: () => void;
  loading?: boolean;
  label?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityState={{ busy: loading }}
      style={({ pressed }) => [
        styles.outline,
        pressed && { opacity: 0.8 },
        loading && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <View style={styles.ctaContent}>
          <GoogleG size={22} />
          <Text style={styles.outlineLabel}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** "──────── OR ────────" divider. */
export function OrDivider({ label = 'OR' }: { label?: string }) {
  return (
    <View style={styles.orRow}>
      <View style={styles.orLine} />
      <Text style={styles.orText}>{label}</Text>
      <View style={styles.orLine} />
    </View>
  );
}

/** Footer lockup: "— FFx Axis —" in bold brush-style blue, as in both references. */
export function AuthFooterWordmark() {
  return (
    <View style={styles.footerRow}>
      <View style={styles.footerLine} />
      <Text style={styles.footerWord}>FFx Axis</Text>
      <View style={styles.footerLine} />
    </View>
  );
}

const styles = StyleSheet.create({
  ctaWrap: {
    borderRadius: radius.lg,
    shadowColor: colors.authBlue,
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  cta: {
    height: 44,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  ctaCompact: { height: 40 },
  ctaLarge: { height: 48 },
  ctaContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ctaLabel: {
    color: colors.white,
    fontFamily: font.bold,
    fontSize: 17,
    letterSpacing: 0.3,
  },
  outline: {
    height: 42,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: 'rgba(255,255,255,0.045)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  outlineLabel: {
    color: colors.white,
    fontFamily: font.semibold,
    fontSize: 15,
  },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.18)' },
  orText: {
    color: colors.authPlaceholder,
    fontFamily: font.semibold,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  footerLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  footerWord: {
    color: colors.authBlue,
    fontFamily: font.extrabold,
    fontSize: 24,
    fontStyle: 'italic',
    letterSpacing: 0.5,
  },
});
