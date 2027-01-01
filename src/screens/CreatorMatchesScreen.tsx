import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  fetchCreatorMatches,
  fetchMyCreatorMatches,
  fetchCreatorMatchConfig,
  type CreatorMatchSummary,
} from '../services/creatorMatchService';

type Nav = NativeStackNavigationProp<MainStackParamList>;

type Tab = 'all' | 'mine';

export default function CreatorMatchesScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const [tab, setTab] = useState<Tab>('all');
  const [all, setAll] = useState<CreatorMatchSummary[]>([]);
  const [mine, setMine] = useState<CreatorMatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [canCreate, setCanCreate] = useState(true);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [a, m, cfg] = await Promise.all([
        fetchCreatorMatches().catch(() => []),
        fetchMyCreatorMatches().catch(() => []),
        fetchCreatorMatchConfig().catch(() => null),
      ]);
      setAll(a);
      setMine(m);
      if (cfg) setCanCreate(cfg.enabled !== false);
    } catch (err) {
      showDialog('Could not load creator matches', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showDialog]);

  useEffect(() => { void load(); }, [load]);

  const data = tab === 'all' ? all : mine;

  return (
    <EsportsScaffold title="Creators Matches" subtitle="Matches hosted by FFx Axis players" leadingIcon="people-circle-outline">
      <View style={styles.tabs}>
        <Pressable style={[styles.tab, tab === 'all' && styles.tabActive]} onPress={() => setTab('all')}>
          <Text style={[styles.tabText, tab === 'all' && styles.tabTextActive]}>All Creator Matches</Text>
        </Pressable>
        <Pressable style={[styles.tab, tab === 'mine' && styles.tabActive]} onPress={() => setTab('mine')}>
          <Text style={[styles.tabText, tab === 'mine' && styles.tabTextActive]}>My Matches</Text>
        </Pressable>
        {canCreate ? (
          <Pressable style={styles.createBtn} onPress={() => navigation.navigate('CreatorMatchCreate' as never)}>
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={styles.createBtnText}>Create</Text>
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={data}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} />}
        ListEmptyComponent={loading ? <ActivityIndicator color={colors.primaryBright} style={{ marginTop: 32 }} /> : <Text style={styles.empty}>{tab === 'all' ? 'No creator matches yet.' : 'You have not created any matches yet.'}</Text>}
        renderItem={({ item }) => (
          <Pressable style={styles.card} onPress={() => navigation.navigate('MatchDetail', { matchId: item.id })}>
            <View style={styles.cardHead}>
              <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
              <View style={styles.badge}><Text style={styles.badgeText}>{item.competitionType || 'Creator'}</Text></View>
            </View>
            <Text style={styles.meta} numberOfLines={1}>
              {item.schedule?.matchDate ? `${item.schedule.matchDate}${item.schedule.startTime ? ` · ${item.schedule.startTime}` : ''}` : 'Schedule TBA'}
              {item.registeredPlayers ? ` · ${item.registeredPlayers} players` : ''}
              {item.registeredTeams ? ` · ${item.registeredTeams} teams` : ''}
            </Text>
            <Text style={styles.creator} numberOfLines={1}>Hosted by {item.creatorName || 'Player'} · {item.status}</Text>
            {tab === 'mine' ? (
              <Pressable
                style={styles.manageBtn}
                onPress={(e) => { e.stopPropagation?.(); navigation.navigate('CreatorMatchManage', { matchId: item.id, title: item.title, status: item.status }); }}
              >
                <Text style={styles.manageBtnText}>Manage · credentials & result</Text>
              </Pressable>
            ) : null}
          </Pressable>
        )}
      />
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  tab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.06)' },
  tabActive: { backgroundColor: colors.primaryBright },
  tabText: { color: colors.textMuted, fontWeight: '700', fontSize: 12.5 },
  tabTextActive: { color: colors.white },
  createBtn: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primaryBright, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill },
  createBtnText: { color: colors.white, fontWeight: '800', fontSize: 12.5 },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(56,182,255,0.15)', padding: spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.text, fontWeight: '800', fontSize: typography.small.fontSize, flex: 1 },
  badge: { backgroundColor: 'rgba(56,182,255,0.18)', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: colors.primaryBright, fontSize: 10.5, fontWeight: '800' },
  meta: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 6 },
  creator: { color: colors.textFaint, fontSize: typography.tiny.fontSize, marginTop: 2 },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 32 },
  manageBtn: { marginTop: 8, backgroundColor: 'rgba(56,182,255,0.15)', borderRadius: radius.pill, paddingVertical: 8, alignItems: 'center' },
  manageBtnText: { color: colors.primaryBright, fontWeight: '800', fontSize: 12.5 },
});