import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../../components/ui';
import { PlaceholderBadge, TabPage } from '../../components/PlaceholderScreen';
import { colors, radius, spacing, typography } from '../../theme/tokens';

const CATEGORIES = [
  'All',
  'Free sensitivity',
  'Premium sensitivity',
  'Regedit files',
  'Free Fire tools',
  'Custom HUD',
  'Guides',
] as const;

/** Tab 2 — Sensi & Regedit Store (Phase 1: UI shell + placeholders). */
export default function StoreScreen() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');

  return (
    <TabPage title="Sensi & Regedit Store" subtitle="Tools and configs for your setup">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search tools, sensi configs, HUDs…"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <Ionicons
              name="close-circle"
              size={18}
              color={colors.textMuted}
              onPress={() => setQuery('')}
            />
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {CATEGORIES.map((item) => {
            const active = category === item;
            return (
              <Text
                key={item}
                onPress={() => setCategory(item)}
                style={[styles.chip, active && styles.chipActive]}
              >
                {item}
              </Text>
            );
          })}
        </ScrollView>

        <Text style={styles.sectionTitle}>Free resources</Text>
        {[1, 2].map((n) => (
          <Card key={n} style={styles.itemCard}>
            <View style={styles.thumb}>
              <Ionicons name="game-controller-outline" size={26} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.itemTitle}>Free sensitivity config #{n}</Text>
              <Text style={styles.itemSub}>Sensitivity · Preview coming soon</Text>
              <PlaceholderBadge label="Free" />
            </View>
          </Card>
        ))}

        <Text style={styles.sectionTitle}>Premium products</Text>
        {[1, 2].map((n) => (
          <Card key={n} style={styles.itemCard}>
            <View style={[styles.thumb, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="diamond-outline" size={26} color={colors.accent} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.itemTitle}>Premium bundle #{n}</Text>
              <Text style={styles.itemSub}>Premium · Purchase coming soon</Text>
              <PlaceholderBadge label="Premium" />
            </View>
          </Card>
        ))}

        <Card style={styles.note}>
          <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
          <Text style={styles.noteText}>
            The full store — downloads, purchases and creator listings — arrives in Phase 2.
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body.fontSize },
  chips: { gap: spacing.sm, paddingVertical: 2 },
  chip: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    fontWeight: '600',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  chipActive: {
    color: colors.white,
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '700' },
  itemCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  thumb: {
    width: 62,
    height: 62,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '700' },
  itemSub: { color: colors.textFaint, fontSize: typography.small.fontSize },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  noteText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
  },
});
