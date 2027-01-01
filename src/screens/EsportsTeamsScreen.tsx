import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { TeamCard } from '../components/esports/TeamCard';
import { fetchMyTeam, fetchTeamCategories, fetchTeamsInCategory } from '../services/esportsService';
import { useAuth } from '../hooks/useAuth';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MyTeam, TeamCard as TeamCardModel, TeamCategory } from '../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList, 'EsportsTeams'>;

const TAB_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  normal: 'people-outline',
  mtn: 'trending-up-outline',
  htn: 'flame-outline',
  'true-adam': 'shield-outline',
  'nepal-best': 'trophy-outline',
};

function tabIcon(category: TeamCategory): keyof typeof Ionicons.glyphMap {
  if (TAB_ICONS[category.id]) return TAB_ICONS[category.id]!;
  return category.rankingEnabled ? 'trophy-outline' : 'people-outline';
}

/**
 * Esports Teams LeaderBoard — the main page.
 * Categories are loaded from the backend (never hardcoded). All categories
 * fit on one screen as compact tabs; team counts are shown under the section
 * header beside the team board, not inside the tabs.
 */
export default function EsportsTeamsScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const [categories, setCategories] = useState<TeamCategory[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [teams, setTeams] = useState<TeamCardModel[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myTeam, setMyTeam] = useState<MyTeam | null>(null);
  const [invitationsPending, setInvitationsPending] = useState(0);

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === activeCategoryId) ?? null,
    [categories, activeCategoryId],
  );

  const loadCategories = useCallback(async (forceRefresh = false) => {
    const list = await fetchTeamCategories(forceRefresh);
    setCategories(list);
    setActiveCategoryId((current) => {
      if (current && list.some((c) => c.id === current)) return current;
      return list[0]?.id ?? null;
    });
    return list;
  }, []);

  const loadTeams = useCallback(async (categoryId: string, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoadingTeams(true);
    setError(null);
    try {
      const page = await fetchTeamsInCategory(categoryId, undefined, undefined, isRefresh);
      setTeams(page.teams);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setTeams([]);
      setNextCursor(null);
      setError(err instanceof Error ? err.message : 'Could not load teams.');
    } finally {
      setLoadingTeams(false);
      setRefreshing(false);
    }
  }, []);

  const loadMyTeam = useCallback(async (forceRefresh = false) => {
    try {
      const result = await fetchMyTeam(forceRefresh);
      setMyTeam(result.team);
      setInvitationsPending(result.invitationsPending);
    } catch {
      // Not fatal for the public board.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list] = await Promise.all([loadCategories(), loadMyTeam()]);
        if (!alive) return;
        if (list[0]) setActiveCategoryId((current) => current ?? list[0]!.id);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load team sections.');
      } finally {
        if (alive) setLoadingCategories(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadCategories, loadMyTeam]);

  useFocusEffect(
    useCallback(() => {
      void loadMyTeam();
      void loadCategories().catch(() => undefined);
      return undefined;
    }, [loadCategories, loadMyTeam]),
  );

  useEffect(() => {
    if (activeCategoryId) void loadTeams(activeCategoryId);
  }, [activeCategoryId, loadTeams]);

  const refresh = useCallback(() => {
    void loadMyTeam(true);
    void loadCategories(true).catch(() => undefined);
    if (activeCategoryId) void loadTeams(activeCategoryId, true);
  }, [activeCategoryId, loadCategories, loadMyTeam, loadTeams]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || !activeCategoryId || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchTeamsInCategory(activeCategoryId, nextCursor);
      setTeams((current) => {
        const ids = new Set(current.map((t) => t.id));
        return [...current, ...page.teams.filter((t) => !ids.has(t.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more teams.');
    } finally {
      setLoadingMore(false);
    }
  }, [activeCategoryId, loadingMore, nextCursor]);

  const canCreateHere = Boolean(activeCategory?.createEligible);
  const ranked = Boolean(activeCategory?.rankingEnabled);
  const teamCount = activeCategory?.teamCount ?? teams.length;

  return (
    <EsportsScaffold
      title="Esports Teams LeaderBoard"
      subtitle="Nepalese Free Fire squads by tier"
      trailing={
        <Pressable
          onPress={() => navigation.navigate('TeamInvitations')}
          style={styles.headerAction}
          accessibilityRole="button"
          accessibilityLabel="Team invitations"
        >
          <Ionicons name="mail-unread-outline" size={19} color={colors.primaryBright} />
          {invitationsPending > 0 ? (
            <View style={styles.badgeDot}>
              <Text style={styles.badgeDotText}>{invitationsPending > 9 ? '9+' : invitationsPending}</Text>
            </View>
          ) : null}
        </Pressable>
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primaryBright}
            colors={[colors.primaryBright]}
          />
        }
      >
        {/* My team / invitations banner */}
        {myTeam || invitationsPending > 0 ? (
          <Pressable
            onPress={() => (myTeam ? navigation.navigate('MyTeam') : navigation.navigate('TeamInvitations'))}
            style={({ pressed }) => [styles.banner, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={myTeam ? 'Open my team' : 'Open team invitations'}
          >
            <View style={styles.bannerIcon}>
              <Ionicons
                name={myTeam ? 'shield-checkmark-outline' : 'mail-unread-outline'}
                size={18}
                color={colors.primaryBright}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {myTeam
                  ? `${myTeam.name} · ${myTeam.categoryName}`
                  : `${invitationsPending} team invitation${invitationsPending === 1 ? '' : 's'} waiting`}
              </Text>
              <Text style={styles.bannerSub} numberOfLines={1}>
                {myTeam
                  ? myTeam.myRole === 'leader'
                    ? 'You are the team leader — manage your squad'
                    : 'You are a member of this team'
                  : 'Accept or reject invitations from team leaders'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>
        ) : null}

        {/* Section header (rank / bio box) */}
        {activeCategory ? (
          <View style={styles.sectionCard}>
            <View style={styles.sectionTopRow}>
              <View style={styles.sectionIconWrap}>
                <Ionicons name={tabIcon(activeCategory)} size={20} color={colors.primaryBright} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle} numberOfLines={1}>
                  {activeCategory.name}
                </Text>
                <View style={styles.sectionMetaRow}>
                  <Text style={styles.sectionMeta}>
                    {activeCategory.rankingEnabled
                      ? `Ranked 1–${activeCategory.rankingLimit ?? activeCategory.teamLimit ?? '—'}`
                      : 'No ranking'}
                  </Text>
                  <View style={styles.dot} />
                  <Text style={styles.sectionMeta}>
                    {activeCategory.teamLimit !== null
                      ? `Limit ${teamCount}/${activeCategory.teamLimit}`
                      : 'Unlimited teams'}
                  </Text>
                </View>
              </View>
              {canCreateHere ? (
                <Pressable
                  onPress={() => {
                    if (!myTeam) navigation.navigate('CreateTeam');
                  }}
                  disabled={Boolean(myTeam)}
                  style={({ pressed }) => [
                    styles.createPlus,
                    myTeam && styles.createPlusDisabled,
                    pressed && !myTeam && { opacity: 0.8 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Create a team in Normal"
                >
                  <Ionicons name="add" size={26} color={colors.white} />
                </Pressable>
              ) : null}
            </View>

            {activeCategory.description ? (
              <Text style={styles.sectionDesc}>{activeCategory.description}</Text>
            ) : null}

            <View style={styles.boardHead}>
              <View style={styles.boardHeadLeft}>
                <Ionicons name="people-outline" size={14} color={colors.primaryBright} />
                <Text style={styles.boardHeadTitle}>
                  {ranked ? 'LEADERBOARD' : 'TEAM BOARD'}
                </Text>
              </View>
              <View style={styles.countPill}>
                <Ionicons name="albums-outline" size={12} color={colors.primaryBright} />
                <Text style={styles.countPillText}>
                  {teamCount} {teamCount === 1 ? 'team' : 'teams'}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* Compact category bubbles — right after the section (rank / bio) box */}
        {loadingCategories ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : categories.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="trophy-outline" size={28} color={colors.primaryBright} />
            <Text style={styles.emptyTitle}>No team sections yet</Text>
            <Text style={styles.emptyText}>Sections are configured by the FFx Axis team.</Text>
          </View>
        ) : (
          <View style={styles.categoryRow}>
            {categories.map((category) => {
              const selected = category.id === activeCategoryId;
              return (
                <Pressable
                  key={category.id}
                  onPress={() => setActiveCategoryId(category.id)}
                  style={({ pressed }) => [
                    styles.categoryChip,
                    selected && styles.categoryChipSelected,
                    pressed && { opacity: 0.85 },
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={category.name}
                >
                  <Ionicons
                    name={tabIcon(category)}
                    size={14}
                    color={selected ? colors.white : colors.primaryBright}
                  />
                  <Text
                    style={[styles.categoryChipText, selected && styles.categoryChipTextSelected]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}
                  >
                    {category.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Helpful guidance in Normal */}
        {canCreateHere && myTeam ? (
          <Pressable
            onPress={() => navigation.navigate('MyTeam')}
            style={({ pressed }) => [styles.infoBox, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
            accessibilityLabel="Open my team"
          >
            <Ionicons name="information-circle-outline" size={16} color={colors.primaryBright} />
            <Text style={styles.infoText}>
              You already belong to a team. One player can only be in one active team — manage it in My Team.
            </Text>
          </Pressable>
        ) : canCreateHere && !myTeam && profile ? (
          <Text style={styles.hintText}>
            Tap the + button to create your squad. A team needs exactly four eligible players.
          </Text>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={refresh} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retry">
              <Ionicons name="refresh-outline" size={17} color={colors.danger} />
            </Pressable>
          </View>
        ) : null}

        {/* Team cards */}
        {loadingTeams ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : teams.length === 0 && !error ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="people-outline" size={28} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>No teams in {activeCategory?.name ?? 'this section'} yet</Text>
            <Text style={styles.emptyText}>
              {canCreateHere
                ? 'Be the first squad on the board. Tap + to create your team.'
                : 'Administrators promote qualifying teams into this section.'}
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {teams.map((team, index) => (
              <TeamCard
                key={team.id}
                team={team}
                position={ranked ? index + 1 : null}
                highlight={myTeam?.id === team.id}
              />
            ))}
          </View>
        )}

        {nextCursor ? (
          <Pressable
            onPress={() => void loadMore()}
            disabled={loadingMore}
            style={({ pressed }) => [styles.loadMore, pressed && { opacity: 0.75 }]}
            accessibilityRole="button"
            accessibilityLabel="Load more teams"
          >
            {loadingMore ? (
              <ActivityIndicator size="small" color={colors.primaryBright} />
            ) : (
              <>
                <Ionicons name="chevron-down" size={17} color={colors.primaryBright} />
                <Text style={styles.loadMoreText}>Load more teams</Text>
              </>
            )}
          </Pressable>
        ) : null}

        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  headerAction: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: 'rgba(5, 10, 20, 0.32)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.bg,
  },
  badgeDotText: { color: colors.white, fontSize: 9, fontWeight: '800' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 144, 255, 0.1)',
    borderColor: 'rgba(56, 182, 255, 0.32)',
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  bannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  bannerSub: { color: colors.textMuted, fontSize: 11, fontWeight: '600', marginTop: 1 },
  categoryRow: { flexDirection: 'row', gap: 6 },
  categoryChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 42,
    paddingHorizontal: 4,
    borderRadius: radius.md,
    backgroundColor: 'rgba(13, 17, 25, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  categoryChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryBright,
    shadowColor: colors.primary,
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  categoryChipText: { flexShrink: 1, color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.1 },
  categoryChipTextSelected: { color: colors.white },
  sectionCard: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    padding: spacing.md,
    gap: spacing.sm,
  },
  sectionTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sectionIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800', letterSpacing: 0.2 },
  sectionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  sectionMeta: { color: colors.textFaint, fontSize: 10.5, fontWeight: '700' },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textFaint },
  createPlus: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    shadowColor: colors.primary,
    shadowOpacity: 0.55,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  createPlusDisabled: { opacity: 0.35 },
  sectionDesc: { color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 18 },
  boardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.surfaceBorder,
  },
  boardHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  boardHeadTitle: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  countPillText: { color: colors.primaryBright, fontSize: 11, fontWeight: '800' },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(30, 144, 255, 0.08)',
    borderColor: 'rgba(56, 182, 255, 0.2)',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  infoText: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  hintText: { color: colors.textFaint, fontSize: 12, fontWeight: '600', paddingHorizontal: 2 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(255, 77, 106, 0.1)',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '600' },
  center: { paddingVertical: spacing.xxl, alignItems: 'center', justifyContent: 'center' },
  emptyBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.7)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  list: { gap: spacing.md },
  loadMore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  loadMoreText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
});