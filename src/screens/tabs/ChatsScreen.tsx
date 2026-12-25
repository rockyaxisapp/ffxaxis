import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../../components/ui';
import { TabPage } from '../../components/PlaceholderScreen';
import { colors, radius, spacing, typography } from '../../theme/tokens';

/** Tab 4 — Chats (Phase 1: search + empty state; conversations arrive later). */
export default function ChatsScreen() {
  const [query, setQuery] = useState('');

  return (
    <TabPage title="Chats" subtitle="Private and group conversations">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search conversations"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
          />
        </View>

        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Ionicons name="chatbubbles-outline" size={36} color={colors.primaryBright} />
          </View>
          <Text style={styles.emptyTitle}>No conversations yet</Text>
          <Text style={styles.emptyBody}>
            Private chats, groups, voice &amp; video calls and screen sharing are coming soon.
            You&apos;ll see your conversations here once the Chats module launches.
          </Text>
        </View>

        <Card style={styles.note}>
          <Ionicons name="time-outline" size={18} color={colors.textMuted} />
          <Text style={styles.noteText}>
            Messaging and calls are planned for a later phase.
          </Text>
        </Card>
      </ScrollView>
    </TabPage>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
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
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxxl,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyBody: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  noteText: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize },
});
