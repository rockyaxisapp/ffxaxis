import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { MatchCard } from '../components/matches/MatchCard';
import { PlayerSelectionModal, type SelectablePlayer } from '../components/matches/PlayerSelectionModal';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { colors, radius, spacing } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  fetchCreatorMatches,
  fetchMyCreatorMatches,
  fetchCreatorMatchConfig,
  type CreatorMatchSummary,
} from '../services/creatorMatchService';
import { fetchMyMatches, registerTeamForMatch, cancelMatchRegistration } from '../services/matchesService';
import { ApiClientError } from '../services/apiClient';
import { fetchMyTeam } from '../services/esportsService';

type Nav = NativeStackNavigationProp<MainStackParamList>;
type Tab = 'all' | 'mine';

/** Same feed card as eSports/Competitive (MatchCard), with Join/Joined on creator matches. */
export default function CreatorMatchesScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>('all');
  const [all, setAll] = useState<CreatorMatchSummary[]>([]);
  const [mine, setMine] = useState<CreatorMatchSummary[]>([]);
  const [joinedIds, setJoinedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [canCreate, setCanCreate] = useState(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ required: number; match: CreatorMatchSummary } | null>(null);
  const [teamPlayers, setTeamPlayers] = useState<SelectablePlayer[]>([]);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [a, m, cfg, myMatches] = await Promise.all([
        fetchCreatorMatches().catch(() => []),
        fetchMyCreatorMatches().catch(() => []),
        fetchCreatorMatchConfig().catch(() => null),
        fetchMyMatches({ tab: 'all' }).catch(() => ({ entries: [] as { match: { id: string }; registration: { status?: string } | null }[], total: 0 })),
      ]);
      setAll(a);
      setMine(m);
      if (cfg) setCanCreate(cfg.enabled !== false);
      const joined = new Set<string>();
      (myMatches.entries ?? []).forEach((e) => {
        const st = e.registration?.status ?? 'confirmed';
        if (!['cancelled', 'rejected', 'disqualified'].includes(st)) joined.add(e.match.id);
      });
      setJoinedIds(joined);
    } catch (err) {
      showDialog('Could not load creator matches', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showDialog]);

  useEffect(() => { void load(); }, [load]);

  const register = async (match: CreatorMatchSummary, playerUids?: string[]) => {
    setJoiningId(match.id);
    try {
      await registerTeamForMatch(match.id, playerUids ? { playerUids } : undefined);
      showToast('Registered!', 'checkmark-circle');
      setJoinedIds((prev) => new Set(prev).add(match.id));
      await load(true);
    } catch (err) {
      showDialog('Could not join match', err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : 'Try again.');
    } finally {
      setJoiningId(null);
    }
  };

  const join = async (match: CreatorMatchSummary) => {
    // Solo → register directly. Duo/Squad → pick exactly N players from the team.
    if (match.registrationType === 'individual') {
      await register(match);
      return;
    }
    const required = Number((match as unknown as { config?: { team?: { players?: number } } }).config?.team?.players ?? 4);
    try {
      const res = await fetchMyTeam();
      const roster: SelectablePlayer[] = (res.team?.members ?? []).map((m) => ({
        uid: m.uid, username: m.username, realName: m.realName, ign: m.ign, gameUid: m.gameUid, avatar: m.avatar, role: m.role,
      }));
      if (roster.length < required) {
        showDialog('Team too small', `You need at least ${required} team members to register for this match.`);
        return;
      }
      setTeamPlayers(roster);
      setPicker({ required, match });
    } catch (err) {
      showDialog('Could not load your team', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const leave = (match: CreatorMatchSummary) => {
    showDialog('Leave match?', 'You will be removed from this match. You can leave only before 60 minutes of the match start time.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave match',
        style: 'destructive',
        onPress: async () => {
          try {
            await cancelMatchRegistration(match.id);
            setJoinedIds((prev) => { const n = new Set(prev); n.delete(match.id); return n; });
            showToast('You left the match');
            await load(true);
          } catch (err) {
            showDialog('Could not leave', err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : 'Try again.');
          }
        },
      },
    ]);
  };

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
          <View>
            <MatchCard
              match={item}
              onPress={() => navigation.navigate('MatchDetail', { matchId: item.id })}
              onJoin={item.status === 'active' ? () => void join(item) : undefined}
              joining={joiningId === item.id}
              joined={joinedIds.has(item.id)}
            />
            <View style={styles.cardFooter}>
              <Text style={styles.creator} numberOfLines={1}>Hosted by {item.creatorName || 'Player'}</Text>
              {joinedIds.has(item.id) ? (
                <Pressable onPress={() => leave(item)} style={styles.leaveBtn}>
                  <Text style={styles.leaveBtnText}>Leave</Text>
                </Pressable>
              ) : null}
              {tab === 'mine' ? (
                <Pressable
                  onPress={() => navigation.navigate('CreatorMatchManage', { matchId: item.id, title: item.title, status: item.status })}
                  style={styles.manageBtn}
                >
                  <Text style={styles.manageBtnText}>Manage</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
      />

      {picker ? (
        <PlayerSelectionModal
          visible
          players={teamPlayers}
          required={picker.required}
          title={picker.required === 2 ? 'Select 2 players (Duo)' : `Select ${picker.required} players (Squad)`}
          onCancel={() => setPicker(null)}
          onConfirm={(uids) => { const m = picker.match; setPicker(null); void register(m, uids); }}
        />
      ) : null}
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
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 6, marginBottom: spacing.sm, paddingHorizontal: 4 },
  creator: { color: colors.textFaint, fontSize: 11.5, flex: 1 },
  leaveBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: 'rgba(217,58,58,0.2)' },
  leaveBtnText: { color: '#FF8A8A', fontWeight: '800', fontSize: 11.5 },
  manageBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: 'rgba(56,182,255,0.15)' },
  manageBtnText: { color: colors.primaryBright, fontWeight: '800', fontSize: 11.5 },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 32 },
});