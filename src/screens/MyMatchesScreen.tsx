import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { MatchCard } from '../components/matches/MatchCard';
import { chatRealtime } from '../services/chatRealtime';
import { fetchMyMatches } from '../services/matchesService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MyMatchEntry } from '../types/matches';

type Nav = NativeStackNavigationProp<MainStackParamList, 'MyMatches'>;

type Tab = 'all' | 'upcoming' | 'live' | 'waitlist' | 'pending' | 'completed' | 'cancelled';

const TABS: { id: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'all', label: 'All', icon: 'apps-outline' },
  { id: 'upcoming', label: 'Upcoming', icon: 'calendar-outline' },
  { id: 'live', label: 'Live', icon: 'radio-outline' },
  { id: 'waitlist', label: 'Waitlist', icon: 'hourglass-outline' },
  { id: 'completed', label: 'Completed', icon: 'trophy-outline' },
  { id: 'cancelled', label: 'Cancelled', icon: 'close-circle-outline' },
];

function regStatusLabel(status: string | undefined, matchStatus: string): { label: string; color: string } {
  if (status === 'confirmed') return { label: matchStatus === 'success' ? 'COMPLETED' : 'CONFIRMED', color: colors.success };
  if (status === 'waitlisted') return { label: 'WAITLISTED', color: colors.warning };
  if (status === 'pending') return { label: 'PENDING APPROVAL', color: colors.primaryBright };
  if (status === 'cancelled') return { label: 'CANCELLED', color: colors.textMuted };
  if (status === 'rejected') return { label: 'REJECTED', color: colors.danger };
  if (status === 'disqualified') return { label: 'DISQUALIFIED', color: colors.danger };
  return { label: 'REGISTERED', color: colors.success };
}

function MatchLifecyclePill({ status }: { status: string }) {
  const color =
    status === 'active' ? colors.success : status === 'playing' ? colors.danger : status === 'success' ? colors.warning : colors.textMuted;
  const label = status === 'playing' ? 'LIVE' : status.toUpperCase();
  return (
    <View style={[styles.lifecyclePill, { borderColor: `${color}77`, backgroundColor: `${color}1F` }]}>
      <Text style={[styles.lifecycleText, { color }]}>{label}</Text>
    </View>
  );
}

/**
 * My Matches — every match the authenticated user has joined across all
 * competition types (eSports + competitive), using registration records as the
 * source of truth. Preserves history even when a match is removed from listings.
 */
export default function MyMatchesScreen() {
  const navigation = useNavigation<Nav>();
  const [tab, setTab] = useState<Tab>('all');
  const [entries, setEntries] = useState<MyMatchEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(
    async (nextTab: Tab, isRefresh = false, query = '') => {
      const requestId = ++requestRef.current;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const { cachedGet } = await import('../services/dataCache');
        // Cache the My Matches page by tab/query for a short TTL: focus back-and-forth
        // serves stale data instantly; pull-to-refresh forces a fresh fetch.
        const key = `mymatches:${nextTab}:${query.trim()}`;
        const result = await cachedGet(
          key,
          () => fetchMyMatches({ tab: nextTab, q: query.trim() || undefined }, isRefresh),
          { ttlMs: 30_000, force: isRefresh },
        );
        const data = result.data;
        if (requestId !== requestRef.current) return;
        setEntries(data.entries);
        setTotal(data.total);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setEntries([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : 'Could not load your matches.');
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      void load(tab, false, q);
      return undefined;
    }, [load, tab, q]),
  );

  useEffect(() => {
    const unsubscribe = chatRealtime.addListener((event: unknown) => {
      const e = event as { type?: string };
      if (e?.type === 'match' || e?.type === 'match:counters') void load(tab, true, q);
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderEntry = (entry: MyMatchEntry) => {
    const reg = entry.registration;
    const st = regStatusLabel(reg?.status, entry.match.status);
    const isTeam = (reg?.registrationType ?? entry.match.registrationType ?? 'team') === 'team';
    const roster = reg?.roster ?? [];
    return (
      <View key={entry.match.id} style={styles.entryWrap}>
        <View style={styles.entryBadges}>
          <MatchLifecyclePill status={entry.match.status} />
          <View style={[styles.regPill, { borderColor: `${st.color}77`, backgroundColor: `${st.color}1F` }]}>
            <Text style={[styles.regPillText, { color: st.color }]}>{st.label}</Text>
          </View>
          {isTeam ? (
            <View style={styles.typePill}>
              <Ionicons name="people-outline" size={10} color={colors.primaryBright} />
              <Text style={styles.typePillText}>TEAM</Text>
            </View>
          ) : (
            <View style={styles.typePill}>
              <Ionicons name="person-outline" size={10} color={colors.accent} />
              <Text style={styles.typePillText}>SOLO</Text>
            </View>
          )}
        </View>

        <MatchCard match={entry.match} onPress={() => navigation.navigate('MatchDetail', { matchId: entry.match.id })} />

        {/* Registration details */}
        <View style={styles.regCard}>
          {isTeam ? (
            <>
              <Text style={styles.regTitle}>
                {reg?.teamName || 'Your team'}
                {reg?.teamIdCode ? <Text style={styles.regCode}> · {reg.teamIdCode}</Text> : null}
              </Text>
              <Text style={styles.regMeta} numberOfLines={1}>
                Leader @{reg?.leaderName || '—'} · {roster.length} players
              </Text>
              {roster.length > 0 ? (
                <View style={styles.rosterWrap}>
                  {roster.map((p) => (
                    <View key={p.uid} style={styles.rosterChip}>
                      <Text style={styles.rosterChipText} numberOfLines={1}>
                        @{p.username || p.ign || 'player'}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.regMeta}>
              Individual registration · {reg?.status ? reg.status.replace(/_/g, ' ') : 'registered'}
            </Text>
          )}
          {entry.match.winner ? (
            <View style={styles.winnerRow}>
              <Ionicons name="trophy" size={13} color={colors.warning} />
              <Text style={styles.winnerText} numberOfLines={1}>
                Winner: {entry.match.winner.teamName}
              </Text>
            </View>
          ) : null}
          {entry.canViewCredentials && entry.roomId ? (
            <View style={styles.credBox}>
              <View style={styles.credRow}>
                <Ionicons name="key-outline" size={12} color={colors.success} />
                <Text style={styles.credLabel}>ROOM CREDENTIALS</Text>
              </View>
              <Text style={styles.credValue} selectable>
                Room ID: <Text style={styles.credStrong}>{entry.roomId}</Text>
              </Text>
              {entry.roomPassword ? (
                <Text style={styles.credValue} selectable>
                  Password: <Text style={styles.credStrong}>{entry.roomPassword}</Text>
                </Text>
              ) : null}
            </View>
          ) : entry.canViewCredentials ? (
            <View style={styles.credRow}>
              <Ionicons name="key-outline" size={12} color={colors.success} />
              <Text style={styles.credText}>Room credentials will appear here once released</Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <EsportsScaffold title="My Matches" subtitle="Every match you've joined" leadingIcon="person-circle-outline">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(tab, true, q)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />}
      >
        <View style={styles.searchBox}>
          <Ionicons name="search" size={17} color={colors.textMuted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search by match title"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            maxLength={80}
          />
          {q ? (
            <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={17} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {TABS.map((t) => {
            const selected = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                style={[styles.tab, selected && styles.tabSelected]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${t.label} matches`}
              >
                <Ionicons name={t.icon} size={13} color={selected ? colors.white : colors.textMuted} />
                <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={styles.countText}>{loading ? 'Loading…' : `${total} match${total === 1 ? '' : 'es'}`}</Text>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => void load(tab, true, q)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retry">
              <Ionicons name="refresh-outline" size={17} color={colors.danger} />
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : entries.length === 0 && !error ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="trophy-outline" size={30} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>
              {q.trim() ? 'No matches found' : tab === 'all' ? 'No matches joined yet' : `No ${tab} matches`}
            </Text>
            <Text style={styles.emptyText}>
              {tab === 'all'
                ? 'Join a match from eSports Matches or Competitive Matches — it will appear here automatically.'
                : 'Try another tab or clear the search.'}
            </Text>
            <View style={styles.emptyActions}>
              <Pressable onPress={() => navigation.navigate('EsportsMatches')} style={styles.emptyBtn} accessibilityRole="button" accessibilityLabel="Browse eSports Matches">
                <Ionicons name="calendar-outline" size={15} color={colors.primaryBright} />
                <Text style={styles.emptyBtnText}>eSports Matches</Text>
              </Pressable>
              <Pressable onPress={() => navigation.navigate('CompetitiveMatches')} style={styles.emptyBtn} accessibilityRole="button" accessibilityLabel="Browse Competitive Matches">
                <Ionicons name="trophy-outline" size={15} color={colors.primaryBright} />
                <Text style={styles.emptyBtnText}>Competitive Matches</Text>
              </Pressable>
              <Pressable onPress={() => navigation.navigate('CreatorMatches')} style={styles.emptyBtn} accessibilityRole="button" accessibilityLabel="Browse Creators Matches">
                <Ionicons name="people-circle-outline" size={15} color={colors.primaryBright} />
                <Text style={styles.emptyBtnText}>Creators Matches</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.list}>{entries.map(renderEntry)}</View>
        )}
        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 46,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body.fontSize, fontWeight: '500', paddingVertical: 0 },
  tabRow: { gap: spacing.sm, paddingRight: spacing.lg },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(13, 17, 25, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  tabSelected: { backgroundColor: colors.primary, borderColor: colors.primaryBright },
  tabText: { color: colors.textMuted, fontSize: 12, fontWeight: '800' },
  tabTextSelected: { color: colors.white },
  countText: { color: colors.textFaint, fontSize: 11, fontWeight: '700', paddingLeft: 2 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(255, 77, 106, 0.1)', borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '600' },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl, backgroundColor: 'rgba(13, 17, 25, 0.7)', borderRadius: radius.xl, borderWidth: 1, borderColor: colors.surfaceBorder },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  emptyActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.md, height: 40, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
  emptyBtnText: { color: colors.primaryBright, fontSize: 12, fontWeight: '700' },
  list: { gap: spacing.lg },
  entryWrap: { gap: spacing.xs },
  entryBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingLeft: 2 },
  lifecyclePill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  lifecycleText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  regPill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  regPillText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  typePill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2 },
  typePillText: { color: colors.textMuted, fontSize: 8.5, fontWeight: '800' },
  regCard: {
    marginTop: 6,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    gap: 4,
  },
  regTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  regCode: { color: colors.primaryBright, fontSize: 11, fontWeight: '700' },
  regMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  rosterWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 },
  rosterChip: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2 },
  rosterChipText: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  winnerRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  winnerText: { flex: 1, color: colors.warning, fontSize: 11.5, fontWeight: '800' },
  credRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  credText: { flex: 1, color: colors.success, fontSize: 10.5, fontWeight: '700' },
  credBox: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(47, 224, 140, 0.3)',
    backgroundColor: 'rgba(47, 224, 140, 0.08)',
    gap: 2,
  },
  credLabel: { color: colors.success, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  credValue: { color: colors.text, fontSize: 12.5, fontWeight: '600' },
  credStrong: { color: colors.white, fontWeight: '800' },
});