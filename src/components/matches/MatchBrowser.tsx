import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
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

import { EsportsScaffold } from '../esports/EsportsScaffold';
import { MatchCard } from './MatchCard';
import { useToast } from '../esports/Toast';
import { ApiClientError } from '../../services/apiClient';
import { chatRealtime } from '../../services/chatRealtime';
import { fetchMyTeam } from '../../services/esportsService';
import { fetchCompetitionTypes, fetchMatches, fetchMyMatches, fetchSavedMatchIds, registerTeamForMatch } from '../../services/matchesService';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { MainStackParamList } from '../../navigation/types';
import type { CompetitionTypeInfo, MatchSummary } from '../../types/matches';
import type { MyTeam } from '../../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList>;

type MatchTab = 'active' | 'playing' | 'expired' | 'success';

const STATUS_TABS: { id: MatchTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'active', label: 'Active', icon: 'flash-outline' },
  { id: 'playing', label: 'Playing', icon: 'radio-outline' },
  { id: 'expired', label: 'Expired', icon: 'time-outline' },
  { id: 'success', label: 'Success', icon: 'trophy-outline' },
];

const ESPORTS_CATEGORIES: { id: string; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'mtn', label: 'MTN' },
  { id: 'htn', label: 'HTN' },
  { id: 'true-adam', label: 'True Adam' },
  { id: 'nepal-best', label: 'Nepal Best' },
];

const GAME_MODES: { id: string; label: string }[] = [
  { id: 'battle_royale', label: 'Battle Royale' },
  { id: 'clash_squad', label: 'Clash Squad' },
  { id: 'lone_wolf', label: 'Lone Wolf' },
  { id: 'craftland', label: 'Craftland' },
];

const MAPS: { id: string; label: string }[] = [
  { id: 'bermuda', label: 'Bermuda' },
  { id: 'nexterra', label: 'Nexterra' },
  { id: 'purgatory', label: 'Purgatory' },
  { id: 'kalahari', label: 'Kalahari' },
  { id: 'solara', label: 'Solara' },
];

const TEAM_MODES: { id: string; label: string }[] = [
  { id: 'solo', label: 'Solo' },
  { id: 'duo', label: 'Duo' },
  { id: 'squad', label: 'Squad' },
];

const SORTS: { id: 'recent' | 'soon' | 'updated' | 'most_joined'; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'soon', label: 'Starting soon' },
  { id: 'updated', label: 'Updated' },
  { id: 'most_joined', label: 'Most joined' },
];

export interface MatchFilters {
  /** eSports match category (Normal .. Nepal Best) or admin custom category. */
  categoryId: string;
  competitionType: string;
  gameMode: string;
  map: string;
  teamMode: string;
  when: '' | 'upcoming' | 'playing' | 'past';
  registration: '' | 'open' | 'closed';
  availableSlots: boolean;
  unlimited: boolean;
  date: string;
  timeFrom: string;
  timeTo: string;
  sort: 'recent' | 'soon' | 'updated' | 'most_joined';
  q: string;
}

const EMPTY_FILTERS: MatchFilters = {
  categoryId: '',
  competitionType: '',
  gameMode: '',
  map: '',
  teamMode: '',
  when: '',
  registration: '',
  availableSlots: false,
  unlimited: false,
  date: '',
  timeFrom: '',
  timeTo: '',
  sort: 'recent',
  q: '',
};

/**
 * Shared match browser used by both eSports Matches and Competitive Matches.
 * Reuses the same MatchCard and match detail navigation; eSports adds a
 * category row auto-selected from the user's team rank; both support filters,
 * time ranges and a Saved (bookmark) view.
 */
export function MatchBrowser({
  classification,
  title,
  subtitle,
  leadingIcon,
  advancedFilters = false,
}: {
  classification: 'esports' | 'competitive';
  title: string;
  subtitle: string;
  leadingIcon: keyof typeof Ionicons.glyphMap;
  advancedFilters?: boolean;
}) {
  const navigation = useNavigation<Nav>();
  const { showToast } = useToast();
  const [tab, setTab] = useState<MatchTab>('active');
  const [showSaved, setShowSaved] = useState(false);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [savedMatches, setSavedMatches] = useState<MatchSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  /** Match ids the user has joined (active registration) → Join button shows "Joined". */
  const [joinedIds, setJoinedIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<MatchFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [competitionTypes, setCompetitionTypes] = useState<CompetitionTypeInfo[]>([]);
  const [teamCategory, setTeamCategory] = useState<string>('');
  const [myTeams, setMyTeams] = useState<MyTeam[]>([]);
  const [teamLoaded, setTeamLoaded] = useState(false);
  const [initialised, setInitialised] = useState(false);
  const requestRef = useRef(0);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.categoryId) n += 1;
    if (filters.competitionType) n += 1;
    if (filters.gameMode) n += 1;
    if (filters.map) n += 1;
    if (filters.teamMode) n += 1;
    if (filters.when) n += 1;
    if (filters.registration) n += 1;
    if (filters.availableSlots) n += 1;
    if (filters.unlimited) n += 1;
    if (filters.date) n += 1;
    if (filters.timeFrom || filters.timeTo) n += 1;
    if (filters.q.trim()) n += 1;
    return n;
  }, [filters]);

  // Default feed setup: eSports auto-selects the user's single team category; competitive loads types.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (classification === 'esports') {
        try {
          const my = await fetchMyTeam();
          if (!alive) return;
          setMyTeams(my.team ? [my.team] : []);
          if (my.team?.categoryId) {
            setTeamCategory(my.team.categoryId);
            setFilters((f) => ({ ...f, categoryId: my.team!.categoryId }));
          }
          setTeamLoaded(true);
        } catch {
          if (alive) setTeamLoaded(true);
        }
      } else {
        fetchCompetitionTypes().then((t) => alive && setCompetitionTypes(t)).catch(() => undefined);
      }
      if (alive) setInitialised(true);
    })();
    return () => {
      alive = false;
    };
  }, [classification]);

  const buildParams = useCallback(
    (status: MatchTab, cursor?: string) => {
      const params: Parameters<typeof fetchMatches>[0] = { classification, status, cursor };
      if (classification === 'esports') {
        if (filters.categoryId) params.categoryId = filters.categoryId;
      } else {
        if (filters.competitionType) params.competitionType = filters.competitionType;
      }
      if (filters.gameMode) params.gameMode = filters.gameMode;
      if (filters.map) params.map = filters.map;
      if (filters.teamMode) params.teamMode = filters.teamMode;
      if (filters.when) params.when = filters.when;
      if (filters.registration) params.registration = filters.registration;
      if (filters.availableSlots) params.availableSlots = 'true';
      if (filters.unlimited) params.unlimited = 'true';
      if (filters.date) params.date = filters.date;
      if (filters.timeFrom) (params as Record<string, unknown>).timeFrom = filters.timeFrom;
      if (filters.timeTo) (params as Record<string, unknown>).timeTo = filters.timeTo;
      if (filters.q.trim()) params.q = filters.q.trim();
      params.sort = filters.sort;
      return params;
    },
    [classification, filters],
  );

  const load = useCallback(
    async (status: MatchTab, isRefresh = false) => {
      const requestId = ++requestRef.current;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const { cachedGet } = await import('../../services/dataCache');
        const params = buildParams(status);
        const cacheKey = `matchlist:${classification}:${status}:${JSON.stringify(params)}`;
        const [pageResult, joined] = await Promise.all([
          // Cache match lists briefly so navigating back to the browser doesn't refetch.
          cachedGet(cacheKey, () => fetchMatches(params, isRefresh), { ttlMs: 30_000, force: isRefresh }),
          // Joined matches → the Join button shows "Joined" (active registrations).
          fetchMyMatches({ tab: 'all' }, isRefresh)
            .then((res) => new Set(res.entries.filter((e) => e.registration && !['cancelled', 'rejected', 'disqualified'].includes(e.registration.status)).map((e) => e.match.id)))
            .catch(() => new Set<string>()),
        ]);
        const page = pageResult.data;
        if (requestId !== requestRef.current) return;
        setMatches(page.matches);
        setNextCursor(page.nextCursor);
        setJoinedIds(joined);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setMatches([]);
        setNextCursor(null);
        setError(err instanceof Error ? err.message : 'Could not load matches.');
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [buildParams],
  );

  const loadSaved = useCallback(async (forceRefresh = false) => {
    try {
      const ids = await fetchSavedMatchIds(forceRefresh);
      if (ids.length === 0) {
        setSavedMatches([]);
        return;
      }
      // Fetch each saved match via search by title isn't reliable → use detail.
      const details = await Promise.all(ids.slice(0, 30).map((id) => import('../../services/matchesService').then((m) => m.fetchMatchDetail(id, forceRefresh).then((d) => d.match).catch(() => null))));
      setSavedMatches(details.filter((m): m is MatchSummary => Boolean(m && m.classification === classification)));
    } catch {
      setSavedMatches([]);
    }
  }, [classification]);

  useEffect(() => {
    if (!initialised) return undefined;
    const timer = setTimeout(() => void load(tab), 0);
    return () => clearTimeout(timer);
  }, [load, tab, initialised]);

  useFocusEffect(
    useCallback(() => {
      if (!initialised) return undefined;
      void load(tab, false);
      void loadSaved();
      return undefined;
    }, [load, tab, initialised, loadSaved]),
  );

  useEffect(() => {
    const unsubscribe = chatRealtime.addListener((event: unknown) => {
      const e = event as { type?: string };
      if (e?.type === 'match' || e?.type === 'match:counters') void load(tab, true);
    });
    return unsubscribe;
  }, [load, tab]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchMatches(buildParams(tab, nextCursor));
      setMatches((current) => {
        const ids = new Set(current.map((m) => m.id));
        return [...current, ...page.matches.filter((m) => !ids.has(m.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more matches.');
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, tab, buildParams]);

  const join = async (match: MatchSummary) => {
    setJoiningId(match.id);
    try {
      await registerTeamForMatch(match.id);
      showToast(match.registrationType === 'individual' ? 'Registered!' : 'Team registered!', 'checkmark-circle');
      // Optimistically mark joined so the Join button switches to "Joined" immediately.
      setJoinedIds((prev) => new Set(prev).add(match.id));
      await load(tab, true);
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : 'Could not join this match.', 'alert-circle');
    } finally {
      setJoiningId(null);
    }
  };

  const openWatchLive = (match: MatchSummary) => {
    const link = [...match.socialLinks, ...match.buttons].find(
      (l) => l.visible !== false && /watch|live|stream/i.test(`${l.title} ${l.platform}`) && /^https?:\/\//i.test(l.url),
    );
    if (link) void Linking.openURL(link.url).catch(() => showToast('Could not open the live link', 'alert-circle'));
  };

  const setFilter = <K extends keyof MatchFilters>(key: K, value: MatchFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const visibleMatches = showSaved ? savedMatches : matches;

  return (
    <EsportsScaffold
      title={title}
      subtitle={subtitle}
      leadingIcon={leadingIcon}
      trailing={
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => {
              setShowSaved((v) => !v);
              if (!showSaved) void loadSaved();
            }}
            style={[styles.filterBtn, showSaved && styles.filterBtnActive]}
            accessibilityRole="button"
            accessibilityLabel="Show saved matches"
          >
            <Ionicons name={showSaved ? 'bookmark' : 'bookmark-outline'} size={19} color={showSaved ? colors.white : colors.primaryBright} />
          </Pressable>
          <Pressable
            onPress={() => setFiltersOpen((v) => !v)}
            style={styles.filterBtn}
            accessibilityRole="button"
            accessibilityLabel="Toggle filters"
          >
            <Ionicons name="options-outline" size={19} color={colors.primaryBright} />
            {activeFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => (showSaved ? void loadSaved(true) : void load(tab, true))} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />}
      >
        {/* Status tabs: Active / Playing / Expired / Success */}
        <View style={styles.tabs}>
          {STATUS_TABS.map((t) => {
            const selected = !showSaved && tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => { setShowSaved(false); setTab(t.id); }}
                style={({ pressed }) => [styles.tab, selected && styles.tabSelected, pressed && { opacity: 0.85 }]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${t.label} matches`}
              >
                <Ionicons name={t.icon} size={14} color={selected ? colors.white : colors.textMuted} />
                <Text style={[styles.tabText, selected && styles.tabTextSelected]} numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* eSports category row — just below status tabs. Browsing is always allowed,
            even with no team. The user's own team category (when they have one) is
            auto-selected; other categories can be browsed but may not grant registration. */}
        {classification === 'esports' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {ESPORTS_CATEGORIES.map((c) => {
              const active = filters.categoryId === c.id;
              const isTeamRank = teamCategory === c.id;
              const teamTierIdx = ESPORTS_CATEGORIES.findIndex((x) => x.id === teamCategory);
              const catIdx = ESPORTS_CATEGORIES.findIndex((x) => x.id === c.id);
              // Above the team's rank = browse-only (registration will be blocked by eligibility).
              const browseOnly = teamTierIdx >= 0 && catIdx > teamTierIdx;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setFilter('categoryId', active ? '' : c.id)}
                  style={[styles.catChip, active && styles.catChipActive, browseOnly && styles.catChipLocked]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${c.label} matches${browseOnly ? ' (browse only)' : ''}`}
                >
                  {isTeamRank ? <Ionicons name="shield-checkmark" size={11} color={active ? colors.white : colors.success} /> : null}
                  {browseOnly ? <Ionicons name="eye-outline" size={10} color={colors.textFaint} /> : null}
                  <Text style={[styles.catChipText, active && styles.catChipTextActive, browseOnly && styles.catChipTextLocked]}>{c.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        {classification === 'esports' && teamCategory ? (
          <Text style={styles.rankHint}>
            Auto-selected from your team rank: {ESPORTS_CATEGORIES.find((c) => c.id === teamCategory)?.label ?? 'Normal'}. You can browse other categories, but you can only register for matches your team is eligible for.
          </Text>
        ) : null}
        {classification === 'esports' && teamLoaded && myTeams.length === 0 ? (
          <View style={styles.noTeamBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="people-outline" size={28} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>Join or create a team to play</Text>
            <Text style={styles.emptyText}>
              You can browse every eSports match below. To register, you&apos;ll need an active team whose category matches the match.
            </Text>
            <Pressable
              onPress={() => navigation.navigate('EsportsTeams')}
              style={styles.emptyClearBtn}
              accessibilityRole="button"
              accessibilityLabel="Find or create a team"
            >
              <Text style={styles.emptyClearText}>Go to Teams</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Filter panel (both eSports and Competitive) */}
        {filtersOpen ? (
          <View style={styles.filterPanel}>
            <TextInput
              value={filters.q}
              onChangeText={(v) => setFilter('q', v)}
              placeholder="Search match title, competition or organizer"
              placeholderTextColor={colors.textFaint}
              style={styles.searchInput}
              autoCorrect={false}
              returnKeyType="search"
              maxLength={80}
            />
            {classification === 'competitive' ? (
              <>
                <Text style={styles.filterLabel}>COMPETITION TYPE</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  <FilterChip label="All" active={!filters.competitionType} onPress={() => setFilter('competitionType', '')} />
                  {competitionTypes.map((t) => (
                    <FilterChip key={t.id} label={t.label} active={filters.competitionType === t.id} onPress={() => setFilter('competitionType', filters.competitionType === t.id ? '' : t.id)} />
                  ))}
                </ScrollView>
              </>
            ) : (
              <>
                <Text style={styles.filterLabel}>MATCH CATEGORY</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {(() => {
                    return (
                      <>
                        <FilterChip label="All" active={!filters.categoryId} onPress={() => setFilter('categoryId', '')} />
                        {ESPORTS_CATEGORIES.map((c) => (
                          <FilterChip
                            key={c.id}
                            label={c.id === teamCategory ? `${c.label} (your rank)` : c.label}
                            active={filters.categoryId === c.id}
                            onPress={() => setFilter('categoryId', filters.categoryId === c.id ? '' : c.id)}
                          />
                        ))}
                      </>
                    );
                  })()}
                </ScrollView>
              </>
            )}
            <Text style={styles.filterLabel}>WHEN / SCHEDULE</Text>
            <View style={styles.chipWrap}>
              {(['', 'upcoming', 'playing', 'past'] as const).map((w) => (
                <FilterChip key={w || 'any'} label={w === '' ? 'Any time' : w === 'upcoming' ? 'Upcoming' : w === 'playing' ? 'Playing now' : 'Past'} active={filters.when === w} onPress={() => setFilter('when', w)} />
              ))}
            </View>
            <View style={styles.rangeRow}>
              <View style={styles.rangeField}>
                <Text style={styles.rangeLabel}>Date</Text>
                <TextInput value={filters.date} onChangeText={(v) => setFilter('date', v)} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textFaint} style={styles.rangeInput} maxLength={10} />
              </View>
              <View style={styles.rangeField}>
                <Text style={styles.rangeLabel}>From</Text>
                <TextInput value={filters.timeFrom} onChangeText={(v) => setFilter('timeFrom', v)} placeholder="HH:MM" placeholderTextColor={colors.textFaint} style={styles.rangeInput} maxLength={5} />
              </View>
              <View style={styles.rangeField}>
                <Text style={styles.rangeLabel}>To</Text>
                <TextInput value={filters.timeTo} onChangeText={(v) => setFilter('timeTo', v)} placeholder="HH:MM" placeholderTextColor={colors.textFaint} style={styles.rangeInput} maxLength={5} />
              </View>
            </View>
            <Text style={styles.filterLabel}>GAME MODE</Text>
            <View style={styles.chipWrap}>
              {GAME_MODES.map((g) => (
                <FilterChip key={g.id} label={g.label} active={filters.gameMode === g.id} onPress={() => setFilter('gameMode', filters.gameMode === g.id ? '' : g.id)} />
              ))}
            </View>
            <Text style={styles.filterLabel}>MAP</Text>
            <View style={styles.chipWrap}>
              {MAPS.map((m) => (
                <FilterChip key={m.id} label={m.label} active={filters.map === m.id} onPress={() => setFilter('map', filters.map === m.id ? '' : m.id)} />
              ))}
            </View>
            <Text style={styles.filterLabel}>TEAM CONFIGURATION</Text>
            <View style={styles.chipWrap}>
              {TEAM_MODES.map((t) => (
                <FilterChip key={t.id} label={t.label} active={filters.teamMode === t.id} onPress={() => setFilter('teamMode', filters.teamMode === t.id ? '' : t.id)} />
              ))}
            </View>
            <Text style={styles.filterLabel}>REGISTRATION</Text>
            <View style={styles.chipWrap}>
              {(['', 'open', 'closed'] as const).map((r) => (
                <FilterChip key={r || 'any'} label={r === '' ? 'Any' : r === 'open' ? 'Registration open' : 'Registration closed'} active={filters.registration === r} onPress={() => setFilter('registration', r)} />
              ))}
              <FilterChip label="Slots available" active={filters.availableSlots} onPress={() => setFilter('availableSlots', !filters.availableSlots)} />
              <FilterChip label="Unlimited reg." active={filters.unlimited} onPress={() => setFilter('unlimited', !filters.unlimited)} />
            </View>
            <Text style={styles.filterLabel}>SORT BY</Text>
            <View style={styles.chipWrap}>
              {SORTS.map((s) => (
                <FilterChip key={s.id} label={s.label} active={filters.sort === s.id} onPress={() => setFilter('sort', s.id)} />
              ))}
            </View>
            <View style={styles.filterActions}>
              <Pressable onPress={() => setFilters(EMPTY_FILTERS)} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear all filters">
                <Ionicons name="close-circle-outline" size={15} color={colors.textMuted} />
                <Text style={styles.clearBtnText}>Clear all</Text>
              </Pressable>
              <Pressable onPress={() => { setFiltersOpen(false); void load(tab); }} style={styles.applyBtn} accessibilityRole="button" accessibilityLabel="Apply filters">
                <Ionicons name="checkmark" size={16} color={colors.white} />
                <Text style={styles.applyBtnText}>Apply</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {showSaved ? (
          <View style={styles.savedHead}>
            <Ionicons name="bookmark" size={14} color={colors.warning} />
            <Text style={styles.savedHeadText}>Saved matches ({savedMatches.length})</Text>
          </View>
        ) : null}

        {error && !showSaved ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => void load(tab)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retry">
              <Ionicons name="refresh-outline" size={17} color={colors.danger} />
            </Pressable>
          </View>
        ) : null}

        {loading && !showSaved ? (
          <View style={styles.list}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.skeleton}>
                <View style={styles.skeletonCover} />
                <View style={styles.skeletonBody}>
                  <View style={styles.skeletonLine} />
                  <View style={[styles.skeletonLine, { width: '60%' }]} />
                </View>
              </View>
            ))}
          </View>
        ) : visibleMatches.length === 0 && !error ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name={showSaved ? 'bookmark-outline' : STATUS_TABS.find((t) => t.id === tab)?.icon ?? 'calendar-outline'} size={30} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>
              {showSaved ? 'No saved matches' : activeFilterCount > 0 ? 'No matches match your filters' : `No ${tab} matches`}
            </Text>
            <Text style={styles.emptyText}>
              {showSaved
                ? 'Tap the bookmark icon on a match detail page to save it here.'
                : activeFilterCount > 0
                  ? 'Try clearing some filters or searching with a different term.'
                  : tab === 'active'
                    ? 'New matches open for registration will appear here.'
                    : tab === 'playing'
                      ? 'Matches currently live will appear here.'
                      : tab === 'expired'
                        ? 'Matches that ended without a result will appear here.'
                        : 'Completed matches and their winners will appear here.'}
            </Text>
            {activeFilterCount > 0 && !showSaved ? (
              <Pressable onPress={() => setFilters(EMPTY_FILTERS)} style={styles.emptyClearBtn} accessibilityRole="button" accessibilityLabel="Clear filters">
                <Text style={styles.emptyClearText}>Clear all filters</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.list}>
            {visibleMatches.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                onPress={() => navigation.navigate('MatchDetail', { matchId: match.id })}
                onJoin={!showSaved && tab === 'active' ? () => void join(match) : undefined}
                onWatchLive={() => openWatchLive(match)}
                joining={joiningId === match.id}
                joined={joinedIds.has(match.id)}
              />
            ))}
            {nextCursor && !showSaved ? (
              <Pressable
                onPress={() => void loadMore()}
                disabled={loadingMore}
                style={({ pressed }) => [styles.loadMore, pressed && { opacity: 0.75 }]}
                accessibilityRole="button"
                accessibilityLabel="Load more matches"
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={colors.primaryBright} />
                ) : (
                  <>
                    <Ionicons name="chevron-down" size={17} color={colors.primaryBright} />
                    <Text style={styles.loadMoreText}>Load more matches</Text>
                  </>
                )}
              </Pressable>
            ) : null}
          </View>
        )}
        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  headerActions: { flexDirection: 'row', gap: 6 },
  filterBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: 'rgba(5, 10, 20, 0.32)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: { backgroundColor: colors.primary, borderColor: colors.primaryBright },
  filterBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.bg,
  },
  filterBadgeText: { color: colors.white, fontSize: 9, fontWeight: '800' },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 42,
    borderRadius: radius.md,
    backgroundColor: 'rgba(13, 17, 25, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 4,
  },
  tabSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryBright,
    shadowColor: colors.primary,
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  tabText: { flexShrink: 1, color: colors.textMuted, fontSize: 11.5, fontWeight: '800' },
  tabTextSelected: { color: colors.white },
  chipRow: { gap: spacing.sm, paddingRight: spacing.md },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(13, 17, 25, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  catChipActive: { backgroundColor: colors.primary, borderColor: colors.primaryBright },
  catChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '800' },
  catChipTextActive: { color: colors.white },
  catChipLocked: { opacity: 0.4 },
  catChipTextLocked: { color: colors.textFaint },
  rankHint: { color: colors.textFaint, fontSize: 11, fontWeight: '600', paddingHorizontal: 2 },
  noTeamBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.7)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  filterPanel: {
    backgroundColor: 'rgba(13, 17, 25, 0.96)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  searchInput: {
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '500',
  },
  filterLabel: { color: colors.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1, marginTop: spacing.xs },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rangeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  rangeField: { flex: 1, gap: 3 },
  rangeLabel: { color: colors.textFaint, fontSize: 10, fontWeight: '700' },
  rangeInput: {
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primaryBright },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: colors.white },
  filterActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  clearBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  clearBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  applyBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  applyBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  savedHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 2 },
  savedHeadText: { color: colors.warning, fontSize: 12, fontWeight: '800' },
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
  list: { gap: spacing.md },
  skeleton: {
    backgroundColor: 'rgba(13, 17, 25, 0.96)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  skeletonCover: { height: 148, backgroundColor: 'rgba(255,255,255,0.05)' },
  skeletonBody: { padding: spacing.md, gap: spacing.sm },
  skeletonLine: { height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.07)', width: '85%' },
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
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  emptyClearBtn: { marginTop: spacing.sm, paddingHorizontal: spacing.lg, height: 40, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, alignItems: 'center', justifyContent: 'center' },
  emptyClearText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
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