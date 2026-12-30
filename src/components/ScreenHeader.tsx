import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, radius, spacing, typography } from '../theme/tokens';
import { useAuth } from '../hooks/useAuth';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onSignOut?: () => void;
  showSignOut?: boolean;
  leadingIcon?: keyof typeof Ionicons.glyphMap;
  titleColor?: string;
  subtitleColor?: string;
  brandedHeader?: boolean;
  insideScrollView?: boolean;
  brandedBackAction?: {
    onPress: () => void;
    accessibilityLabel: string;
  };
  brandedTrailingIcon?: keyof typeof Ionicons.glyphMap | null;
  /** Hide the trailing badge entirely (e.g. on the Posts screen). */
  hideBrandedTrailing?: boolean;
  brandedAction?: {
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
    accessibilityLabel: string;
    showIndicator?: boolean;
  };
}

/** Top bar shared by the five main tab screens. */
export function ScreenHeader({
  title,
  subtitle,
  onSignOut,
  showSignOut = true,
  leadingIcon,
  titleColor,
  subtitleColor,
  brandedHeader = false,
  insideScrollView = false,
  brandedBackAction,
  brandedTrailingIcon,
  hideBrandedTrailing = false,
  brandedAction,
}: ScreenHeaderProps) {
  const { signOut } = useAuth();
  const handleSignOut = onSignOut ?? signOut;

  if (brandedHeader) {
    return (
      <LinearGradient
        colors={['rgba(24, 75, 135, 0.62)', 'rgba(11, 18, 33, 0.96)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.brandWrap, insideScrollView && styles.brandWrapInsideScroll]}
      >
        {brandedBackAction ? (
          <Pressable
            onPress={brandedBackAction.onPress}
            style={({ pressed }) => [styles.brandBackButton, pressed && { opacity: 0.72 }]}
            accessibilityRole="button"
            accessibilityLabel={brandedBackAction.accessibilityLabel}
          >
            <Ionicons name="arrow-back" size={20} color={colors.white} />
          </Pressable>
        ) : null}
        <LinearGradient
          colors={['#38B6FF', '#1E67D7']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.brandIcon}
        >
          <Ionicons name={leadingIcon ?? 'game-controller'} size={25} color={colors.white} />
        </LinearGradient>
        <View style={styles.brandCopy}>
          <Text style={styles.brandTitle}>{title}</Text>
          {subtitle ? <Text style={styles.brandSubtitle}>{subtitle}</Text> : null}
        </View>
        {brandedAction ? (
          <Pressable
            onPress={brandedAction.onPress}
            style={({ pressed }) => [
              styles.brandBadge,
              styles.brandActionBadge,
              pressed && { opacity: 0.72 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={brandedAction.accessibilityLabel}
          >
            <Ionicons name={brandedAction.icon} size={19} color={colors.primaryBright} />
            {brandedAction.showIndicator ? <View style={styles.brandBadgeDot} /> : null}
          </Pressable>
        ) : hideBrandedTrailing ? null : (
          <View style={styles.brandBadge}>
            <Ionicons
              name={brandedTrailingIcon ?? 'sparkles'}
              size={17}
              color={brandedTrailingIcon ? colors.primaryBright : colors.accent}
            />
          </View>
        )}
      </LinearGradient>
    );
  }

  return (
    <View style={styles.row}>
      {leadingIcon ? (
        <View style={styles.leadingIcon}>
          <Ionicons name={leadingIcon} size={22} color={colors.primaryBright} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, titleColor ? { color: titleColor } : null]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.subtitle, subtitleColor ? { color: subtitleColor } : null]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {showSignOut ? (
        <Pressable
          onPress={handleSignOut}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  brandWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(82, 171, 255, 0.32)',
    overflow: 'hidden',
  },
  brandWrapInsideScroll: { marginHorizontal: 0, marginTop: 0, marginBottom: 0 },
  brandBackButton: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(5, 10, 20, 0.28)',
  },
  brandIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  brandCopy: { flex: 1, gap: 1 },
  brandTitle: { color: '#F6FAFF', fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: 0.2 },
  brandSubtitle: { color: '#B9D9F3', fontSize: typography.tiny.fontSize, fontWeight: '600' },
  brandBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 209, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 209, 255, 0.22)',
  },
  brandActionBadge: { width: 44, height: 44, borderRadius: radius.md },
  brandBadgeDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.danger,
    borderWidth: 1,
    borderColor: '#0B1221',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  leadingIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800', letterSpacing: 0.3 },
  subtitle: { color: colors.textMuted, fontSize: typography.small.fontSize, marginTop: 2 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
