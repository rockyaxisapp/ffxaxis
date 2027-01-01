import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { fetchMyTeamHistory } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { QualificationHistoryEntry } from '../types/esports';

function formatDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ' · ' +
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Qualification History — the recorded promotions, demotions and ranking changes for my team. */
export default function TeamHistoryScreen() {
  const [history, setHistory] = useState<QualificationHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setHistory(await fetchMyTeamHistory(isRefresh));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load qualification history.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return undefined;
    }, [load]),
  );

  return (
    <EsportsScaffold title="Qualification History" subtitle="Promotions & ranking changes">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />
        }
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : error ? (
          <View style={styles.emptyBox}>
            <Ionicons name="alert-circle-outline" size={28} color={colors.danger} />
            <Text style={styles.emptyTitle}>Could not load history</Text>
            <Text style={styles.emptyText}>{error}</Text>
          </View>
        ) : history.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="trending-up-outline" size={30} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>No qualification history yet</Text>
            <Text style={styles.emptyText}>
              Promotions, demotions and ranking changes made by FFx Axis administrators will appear here.
            </Text>
          </View>
        ) : (
          <View style={styles.timeline}>
            {history.map((entry, index) => {
              const created = entry.previousCategoryId === '' && entry.previousCategoryName === '';
              const moved = entry.previousCategoryId !== entry.newCategoryId;
              const rankingChanged = entry.previousRanking !== entry.newRanking;
              return (
                <View key={entry.id} style={styles.timelineRow}>
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, created && styles.timelineDotCreated]}>
                      <Ionicons
                        name={created ? 'flag-outline' : moved ? 'arrow-up-circle' : 'trophy-outline'}
                        size={13}
                        color={colors.white}
                      />
                    </View>
                    {index < history.length - 1 ? <View style={styles.timelineLine} /> : null}
                  </View>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>
                      {created
                        ? `Created in ${entry.newCategoryName}`
                        : `${entry.previousCategoryName || '—'} → ${entry.newCategoryName}`}
                    </Text>
                    {!created && (rankingChanged || moved) ? (
                      <View style={styles.changeRow}>
                        {moved ? (
                          <View style={styles.changePill}>
                            <Ionicons name="swap-horizontal" size={11} color={colors.primaryBright} />
                            <Text style={styles.changeText}>
                              {entry.previousCategoryName || '—'} → {entry.newCategoryName}
                            </Text>
                          </View>
                        ) : null}
                        {rankingChanged ? (
                          <View style={styles.changePill}>
                            <Ionicons name="podium-outline" size={11} color={colors.warning} />
                            <Text style={styles.changeText}>
                              Rank {entry.previousRanking ?? '—'} → {entry.newRanking ?? '—'}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                    {entry.reason ? <Text style={styles.reason}>“{entry.reason}”</Text> : null}
                    <Text style={styles.date}>{formatDate(entry.createdAt)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.8)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  timeline: { gap: 0 },
  timelineRow: { flexDirection: 'row', gap: spacing.md },
  timelineRail: { width: 28, alignItems: 'center' },
  timelineDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDotCreated: { backgroundColor: colors.success },
  timelineLine: { flex: 1, width: 2, backgroundColor: colors.surfaceBorder, marginVertical: 4 },
  card: {
    flex: 1,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    gap: 6,
    marginBottom: spacing.md,
  },
  cardTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  changeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  changePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  changeText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  reason: { color: colors.text, fontSize: 12.5, fontWeight: '600', fontStyle: 'italic' },
  date: { color: colors.textFaint, fontSize: 10.5, fontWeight: '700' },
});