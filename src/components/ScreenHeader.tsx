import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, typography } from '../theme/tokens';
import { useAuth } from '../hooks/useAuth';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onSignOut?: () => void;
}

/** Top bar shared by the five main tab screens. */
export function ScreenHeader({ title, subtitle, onSignOut }: ScreenHeaderProps) {
  const { signOut } = useAuth();
  const handleSignOut = onSignOut ?? signOut;

  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <Pressable
        onPress={handleSignOut}
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }]}
      >
        <Ionicons name="log-out-outline" size={20} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  title: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800' },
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
