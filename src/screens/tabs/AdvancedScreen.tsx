import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../../components/ui';
import { TabPage } from '../../components/PlaceholderScreen';
import { useAuth } from '../../hooks/useAuth';
import { colors, radius, spacing, typography } from '../../theme/tokens';

const SHORTCUTS: { icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { icon: 'search-outline', label: 'Search Players' },
  { icon: 'location-outline', label: 'Nearby Players' },
  { icon: 'person-outline', label: 'Player Profiles' },
  { icon: 'color-palette-outline', label: 'Custom HUD' },
  { icon: 'shield-outline', label: 'Find Guild' },
  { icon: 'people-outline', label: 'Find Teammates' },
  { icon: 'storefront-outline', label: 'Marketplace' },
  { icon: 'game-controller-outline', label: 'Open Free Fire' },
  { icon: 'share-social-outline', label: 'Join Us' },
  { icon: 'settings-outline', label: 'App Settings' },
  { icon: 'help-circle-outline', label: 'Help & Support' },
];

/** Tab 5 — Advanced (expandable hub of modules). */
export default function AdvancedScreen() {
  const { profile } = useAuth();

  return (
    <TabPage title="Advanced" subtitle="Tools, profiles and more">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(profile?.realName || profile?.username || '?').charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.realName || 'FFx Axis Player'}
            </Text>
            <Text style={styles.handle} numberOfLines={1}>
              @{profile?.username || 'player'} · IGN {profile?.ign || '—'}
            </Text>
          </View>
          <View style={styles.rolePill}>
            <Text style={styles.roleText}>{profile?.role ?? 'user'}</Text>
          </View>
        </Card>

        <Text style={styles.sectionTitle}>Explore</Text>
        <View style={styles.grid}>
          {SHORTCUTS.map((item) => (
            <Pressable
              key={item.label}
              style={({ pressed }) => [styles.shortcut, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <View style={styles.shortcutIcon}>
                <Ionicons name={item.icon} size={22} color={colors.primaryBright} />
              </View>
              <Text style={styles.shortcutLabel}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        <Card style={styles.note}>
          <Ionicons name="construct-outline" size={18} color={colors.textMuted} />
          <Text style={styles.noteText}>
            These modules are UI placeholders. Each one will be built in upcoming phases.
          </Text>
        </Card>
      </ScrollView>
    </TabPage>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.primaryBright, fontSize: 19, fontWeight: '800' },
  name: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  handle: { color: colors.textMuted, fontSize: typography.small.fontSize, marginTop: 2 },
  rolePill: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  roleText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  shortcut: {
    width: '31%',
    minWidth: 100,
    aspectRatio: 0.92,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
  },
  shortcutIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutLabel: {
    color: colors.text,
    fontSize: typography.tiny.fontSize,
    fontWeight: '700',
    textAlign: 'center',
  },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  noteText: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize },
});
