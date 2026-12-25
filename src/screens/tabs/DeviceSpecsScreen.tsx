import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../../components/ui';
import { PlaceholderBadge, TabPage } from '../../components/PlaceholderScreen';
import { useAuth } from '../../hooks/useAuth';
import { colors, radius, spacing, typography } from '../../theme/tokens';

const SPEC_CARDS: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [
  { icon: 'phone-portrait-outline', label: 'Device', value: 'Detection pending' },
  { icon: 'hardware-chip-outline', label: 'Processor & GPU', value: 'Detection pending' },
  { icon: 'layers-outline', label: 'RAM & Storage', value: 'Detection pending' },
  { icon: 'scan-outline', label: 'Screen & refresh rate', value: 'Detection pending' },
  { icon: 'logo-android', label: 'Android version', value: 'Detection pending' },
];

const RECOMMENDATIONS: { icon: keyof typeof Ionicons.glyphMap; title: string; hint: string }[] = [
  { icon: 'speedometer-outline', title: 'Recommended sensitivity', hint: 'Personalised for your device' },
  { icon: 'resize-outline', title: 'Recommended DPI', hint: 'Optimal drag & touch response' },
  { icon: 'color-palette-outline', title: 'In-game graphics', hint: 'Balanced quality and FPS' },
  { icon: 'hand-left-outline', title: 'Touch & performance', hint: 'Device-specific tuning tips' },
];

/** Tab 1 — Device Specifications (Phase 1: UI shell + placeholders). */
export default function DeviceSpecsScreen() {
  const { profile } = useAuth();
  const playerName = profile?.ign || profile?.username || 'Player';

  return (
    <TabPage title="Device Specifications" subtitle={`Your device, optimized for Free Fire`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.welcome}>
          <View style={styles.welcomeHead}>
            <Text style={styles.welcomeTitle}>Welcome to FFx Axis</Text>
            <PlaceholderBadge label="Device detection coming soon" />
          </View>
          <Text style={styles.welcomeBody}>
            Hey {playerName} — soon FFx Axis will read your device specs and recommend the best
            Free Fire sensitivity, DPI and graphics settings for you.
          </Text>
        </Card>

        <Text style={styles.sectionTitle}>Device overview</Text>
        <View style={styles.grid}>
          {SPEC_CARDS.map((item) => (
            <Card key={item.label} style={styles.specCard}>
              <View style={styles.specIcon}>
                <Ionicons name={item.icon} size={20} color={colors.primaryBright} />
              </View>
              <Text style={styles.specLabel}>{item.label}</Text>
              <Text style={styles.specValue}>{item.value}</Text>
            </Card>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Recommended settings</Text>
        <Card style={styles.recList}>
          {RECOMMENDATIONS.map((item, index) => (
            <View
              key={item.title}
              style={[styles.recRow, index < RECOMMENDATIONS.length - 1 && styles.recRowDivider]}
            >
              <View style={styles.recIcon}>
                <Ionicons name={item.icon} size={18} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.recTitle}>{item.title}</Text>
                <Text style={styles.recHint}>{item.hint}</Text>
              </View>
              <Ionicons name="lock-closed-outline" size={16} color={colors.textFaint} />
            </View>
          ))}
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
  welcome: { gap: spacing.sm },
  welcomeHead: { gap: spacing.sm },
  welcomeTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  welcomeBody: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
  },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  specCard: { width: '48%', padding: spacing.lg, gap: spacing.xs },
  specIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  specLabel: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  specValue: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  recList: { paddingVertical: spacing.sm },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  recRowDivider: { borderBottomWidth: 1, borderBottomColor: colors.surfaceBorder },
  recIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '700' },
  recHint: { color: colors.textFaint, fontSize: typography.small.fontSize, marginTop: 2 },
});
