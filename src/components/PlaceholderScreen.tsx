import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from './ScreenHeader';
import { colors, radius, spacing, typography } from '../theme/tokens';

/** Page shell used by every main tab (header + scrollable body). */
export function TabPage({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title={title} subtitle={subtitle} />
      {children}
    </SafeAreaView>
  );
}

/** A "coming soon" tag used on Phase 1 placeholder cards. */
export function PlaceholderBadge({ label = 'Coming soon' }: { label?: string }) {
  return (
    <View style={styles.badge}>
      <View style={styles.dot} />
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primaryBright },
  badgeText: {
    color: colors.primaryBright,
    fontSize: typography.tiny.fontSize,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
