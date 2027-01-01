import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BannerCarousel } from '../../components/home/BannerCarousel';
import { useAuth } from '../../hooks/useAuth';
import { apiRequest } from '../../services/apiClient';
import { fetchMyTeam } from '../../services/esportsService';
import { fetchMatches } from '../../services/matchesService';
import { fetchNotificationPrefs } from '../../services/notificationPrefsService';
import { colors, radius, shadow, spacing, typography } from '../../theme/tokens';
import type { MainStackParamList } from '../../navigation/types';
import type { MyTeam } from '../../types/esports';
import type { MatchSummary } from '../../types/matches';

type Nav = NativeStackNavigationProp<MainStackParamList>;

interface HomeFeed {
  latestAnnouncement: { id: string; title: string; body: string; imageUrl: string; createdAt: string | null } | null;
  freeSensi: { id: string; title: string; description: string; coverImageUrl: string; price: number; downloadUrl: string } | null;
  trendingPosts: { id: string; content: string; authorName: string; authorAvatar: string; likeCount: number; commentCount: number; createdAt: string | null }[];
  nepalBestTeams: { id: string; name: string; teamIdCode: string; ranking: number | null; leaderName: string; leaderAvatar: string; memberCount: number }[];
}

const ESPORTS_TIER_ORDER: Record<string, number> = { normal: 0, mtn: 1, htn: 2, 'true-adam': 3, 'nepal-best': 4 };
function isTierEligible(matchCategoryId: string, teamCategoryId: string): boolean {
  const matchTier = ESPORTS_TIER_ORDER[matchCategoryId] ?? 0;
  const teamTier = ESPORTS_TIER_ORDER[teamCategoryId] ?? 0;
  return matchTier <= teamTier;
}

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.floor((Date.now() - then) / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString();
}

function SectionTitle({ title, onMore, moreLabel = 'See all' }: { title: string; onMore?: () => void; moreLabel?: string }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionLabel}>{title}</Text>
      {onMore ? (
        <Pressable onPress={onMore} hitSlop={8} accessibilityRole="button" accessibilityLabel={moreLabel}>
          <Text style={styles.sectionLink}>{moreLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function EmptyHint({ icon, text, cta, onCta }: { icon: keyof typeof Ionicons.glyphMap; text: string; cta?: string; onCta?: () => void }) {
  return (
    <View style={styles.emptyHint}>
      <Ionicons name={icon} size={16} color={colors.textFaint} />
      <Text style={styles.emptyHintText}>{text}</Text>
      {cta ? (
        <Pressable onPress={onCta} hitSlop={6} accessibilityRole="button" accessibilityLabel={cta}>
          <Text style={styles.emptyHintCta}>{cta}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Tab 1 — Home. Dashboard order:
 * welcome → banner carousel → profile completion (if needed) → team banner →
 * my matches → community posts → eSports matches → competitive matches →
 * Nepal Best leaderboard → free sensitivity.
 */
export default function HomeScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [myTeam, setMyTeam] = useState<MyTeam | null>(null);
  const [esportsMatches, setEsportsMatches] = useState<MatchSummary[]>([]);
  const [competitiveMatches, setCompetitiveMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasUnreadNotifs, setHasUnreadNotifs] = useState(false);
  const lastLoadedAtRef = useRef(0);
  const loadInProgressRef = useRef(false);

  const load = useCallback(async (isRefresh = false) => {
    if (loadInProgressRef.current) return;
    if (!isRefresh && Date.now() - lastLoadedAtRef.current < 30_000) return;
    loadInProgressRef.current = true;
    if (isRefresh) setRefreshing(true);
    try {
      const [homeFeed, teamRes, compPage] = await Promise.all([
        apiRequest<HomeFeed>('/api/home', { forceRefresh: isRefresh }).catch(() => null),
        fetchMyTeam(isRefresh).catch(() => ({ team: null, invitationsPending: 0 })),
        fetchMatches({ status: 'active', classification: 'competitive', limit: 10 }, isRefresh).catch(() => ({ matches: [], nextCursor: null })),
      ]);
      const team = teamRes.team;
      const esportsPage = await fetchMatches({
        status: 'active',
        classification: 'esports',
        limit: 20,
      }, isRefresh).catch(() => ({ matches: [], nextCursor: null }));
      setFeed(homeFeed);
      setMyTeam(team);
      // The backend already enforces team-rank eligibility on the eSports feed; keep a local guard too.
      const eligibleEsports = team?.categoryId
        ? esportsPage.matches.filter((m) => isTierEligible(m.categoryId ?? '', team.categoryId))
        : esportsPage.matches;
      setEsportsMatches(eligibleEsports.slice(0, 4));
      setCompetitiveMatches(compPage.matches.slice(0, 4));
      lastLoadedAtRef.current = Date.now();

      // Notification bell indicator: any preference turned off or master off shows a dot? We use
      // the presence of preference state only as a subtle setup hint — unread chat notifications
      // are tracked separately; here we keep the bell clean unless prefs are disabled.
      fetchNotificationPrefs(isRefresh)
        .then((p) => {
          const allOn = p.master && p.esportsMatches && p.chatMessages;
          setHasUnreadNotifs(!allOn);
        })
        .catch(() => undefined);
    } finally {
      setLoading(false);
      setRefreshing(false);
      loadInProgressRef.current = false;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return undefined;
    }, [load]),
  );

  const displayName = profile?.realName || profile?.ign || profile?.username || 'Player';
  const initial = displayName.charAt(0).toUpperCase();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Profile completion bubble — shown only when core details are missing:
  // Game Name (IGN), Game UID, Game Region and Real Name.
  const missingIgn = !(profile?.ign ?? '').trim();
  const missingUid = !(profile?.gameUid ?? '').trim();
  const missingRegion = !(profile?.gameRegion ?? '').trim();
  const missingRealName = !(profile?.realName ?? '').trim();
  const missingCount = [missingIgn, missingUid, missingRegion, missingRealName].filter(Boolean).length;
  const showProfileBubble = Boolean(profile) && missingCount > 0;

  const nepalBest = feed?.nepalBestTeams ?? [];
  const topTeam = nepalBest[0] ?? null;
  const posts = feed?.trendingPosts ?? [];
  const nextMatch = esportsMatches[0] ?? competitiveMatches[0] ?? null;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} />
        }
      >
        {/* 1. Welcome section */}
        <LinearGradient
          colors={['rgba(24, 75, 135, 0.94)', 'rgba(11, 18, 33, 0.98)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroTop}>
            <View style={styles.avatar}>
              {profile?.profileImageUrl ? (
                <Image source={{ uri: profile.profileImageUrl }} style={styles.avatarImg} />
              ) : (
                <Text style={styles.avatarText}>{initial}</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.greeting}>{greeting}</Text>
              <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
              <Text style={styles.handle} numberOfLines={1}>@{profile?.username || 'player'}</Text>
            </View>
            <Pressable
              onPress={() => navigation.navigate('NotificationPreferences')}
              style={({ pressed }) => [styles.bellBtn, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
              accessibilityLabel="Notification preferences"
            >
              <Ionicons name="notifications-outline" size={21} color={colors.white} />
              {hasUnreadNotifs ? <View style={styles.bellDot} /> : null}
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('AppSettings')}
              style={({ pressed }) => [styles.settingsBtn, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
              accessibilityLabel="Settings"
            >
              <Ionicons name="settings-outline" size={20} color={colors.white} />
            </Pressable>
          </View>
          <View style={styles.heroBody}>
            <Text style={styles.heroTitle}>Welcome to FFx Axis</Text>
            <Text style={styles.heroSub}>
              Build your squad, climb from Normal to Nepal Best and represent Nepal in Free Fire esports.
            </Text>
          </View>
        </LinearGradient>

        {/* 2. Automatic banner carousel */}
        <BannerCarousel />

        {/* 3. Profile completion bubble (shown when core info or extra profile details are missing) */}
        {showProfileBubble ? (
          <View style={styles.completeCard}>
            <View style={styles.completeHeader}>
              <View style={styles.completeIcon}>
                <Ionicons name="person-add-outline" size={20} color={colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.completeTitle}>Complete Your Profile</Text>
                <Text style={styles.completeSub}>Add your game details so teams and players can find you.</Text>
              </View>
              <View style={styles.completeBadge}>
                <Text style={styles.completeBadgeText}>{missingCount} missing</Text>
              </View>
            </View>
            <View style={styles.missingRow}>
              <View style={[styles.missingChip, !missingIgn && styles.missingChipDone]}>
                <Ionicons name={missingIgn ? 'alert-circle-outline' : 'checkmark-circle'} size={12} color={missingIgn ? colors.warning : colors.success} />
                <Text style={[styles.missingText, !missingIgn && { color: colors.success }]}>Game Name</Text>
              </View>
              <View style={[styles.missingChip, !missingUid && styles.missingChipDone]}>
                <Ionicons name={missingUid ? 'alert-circle-outline' : 'checkmark-circle'} size={12} color={missingUid ? colors.warning : colors.success} />
                <Text style={[styles.missingText, !missingUid && { color: colors.success }]}>Game UID</Text>
              </View>
            </View>
            <View style={styles.missingRow}>
              <View style={[styles.missingChip, !missingRegion && styles.missingChipDone]}>
                <Ionicons name={missingRegion ? 'alert-circle-outline' : 'checkmark-circle'} size={12} color={missingRegion ? colors.warning : colors.success} />
                <Text style={[styles.missingText, !missingRegion && { color: colors.success }]}>Game Region</Text>
              </View>
              <View style={[styles.missingChip, !missingRealName && styles.missingChipDone]}>
                <Ionicons name={missingRealName ? 'alert-circle-outline' : 'checkmark-circle'} size={12} color={missingRealName ? colors.warning : colors.success} />
                <Text style={[styles.missingText, !missingRealName && { color: colors.success }]}>Real Name</Text>
              </View>
            </View>
            <Pressable
              onPress={() => navigation.navigate('EditProfile')}
              style={({ pressed }) => [styles.completeBtn, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel="Complete profile"
            >
              <Text style={styles.completeBtnText}>Complete Profile</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.white} />
            </Pressable>
          </View>
        ) : null}

        {/* 4. Your team (or "you don't have a team" banner) */}
        {myTeam ? (
          <Pressable
            onPress={() => navigation.navigate('MyTeam')}
            style={({ pressed }) => [styles.teamBanner, pressed && { opacity: 0.88 }]}
            accessibilityRole="button"
            accessibilityLabel="Open my team"
          >
            <View style={styles.teamBannerIcon}>
              <Ionicons name="shield-checkmark" size={22} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.teamBannerTitle} numberOfLines={1}>{myTeam.name}</Text>
              <Text style={styles.teamBannerSub} numberOfLines={1}>
                {myTeam.categoryName}
                {myTeam.ranking !== null ? ` · Rank #${myTeam.ranking}` : ''} · {myTeam.memberCount}/4 players ·{' '}
                {myTeam.myRole === 'leader' ? 'Leader' : 'Member'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => navigation.navigate('EsportsTeams')}
            style={({ pressed }) => [styles.teamBanner, styles.teamBannerEmpty, pressed && { opacity: 0.88 }]}
            accessibilityRole="button"
            accessibilityLabel="Create a team"
          >
            <View style={styles.teamBannerIcon}>
              <Ionicons name="add-circle-outline" size={22} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.teamBannerTitle}>You don&apos;t have a team yet</Text>
              <Text style={styles.teamBannerSub}>Create your squad in Normal to start climbing the ranks.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>
        )}

        {/* 5. My Matches banner */}
        <Pressable
          onPress={() => navigation.navigate('MyMatches')}
          style={({ pressed }) => [styles.joinedCard, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityLabel="Open My Matches"
        >
          <LinearGradient
            colors={['rgba(56,182,255,0.22)', 'rgba(13,17,25,0.96)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.joinedInner}
          >
            <View style={styles.joinedIcon}>
              <Ionicons name="trophy" size={20} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.joinedTitle}>My Matches</Text>
              <Text style={styles.joinedSub} numberOfLines={1}>
                {nextMatch ? `Next up: ${nextMatch.title}` : 'Your joined matches appear here automatically'}
              </Text>
            </View>
            <View style={styles.joinedArrow}>
              <Ionicons name="arrow-forward" size={16} color={colors.white} />
            </View>
          </LinearGradient>
        </Pressable>

        {/* 6. Community — latest announcement + community posts */}
        {loading && !feed ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.primaryBright} />
            <Text style={styles.loadingText}>Loading your feed…</Text>
          </View>
        ) : null}

        {feed?.latestAnnouncement ? (
          <Pressable
            onPress={() => navigation.navigate('AnnouncementDetail', { announcementId: feed.latestAnnouncement!.id })}
            style={({ pressed }) => [styles.announcementCard, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel={feed.latestAnnouncement.title}
          >
            {feed.latestAnnouncement.imageUrl ? (
              <Image source={{ uri: feed.latestAnnouncement.imageUrl }} style={styles.announcementImg} />
            ) : null}
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.announcementHead}>
                <Ionicons name="megaphone" size={13} color={colors.warning} />
                <Text style={styles.announcementTitle} numberOfLines={1}>{feed.latestAnnouncement.title}</Text>
              </View>
              <Text style={styles.announcementBody} numberOfLines={2}>{feed.latestAnnouncement.body}</Text>
              {feed.latestAnnouncement.createdAt ? (
                <Text style={styles.announcementTime}>{timeAgo(feed.latestAnnouncement.createdAt)}</Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
          </Pressable>
        ) : null}

        <SectionTitle title="COMMUNITY POSTS" onMore={() => navigation.navigate('PostsFeed', { initialScope: 'all' })} />
        {posts.length > 0 ? (
          posts.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => navigation.navigate('PostsFeed', { initialScope: 'all' })}
              style={({ pressed }) => [styles.postCard, pressed && { opacity: 0.9 }]}
              accessibilityRole="button"
              accessibilityLabel={`Post by ${p.authorName}`}
            >
              <View style={styles.postTop}>
                <View style={styles.postAvatar}>
                  {p.authorAvatar ? (
                    <Image source={{ uri: p.authorAvatar }} style={styles.postAvatarImg} />
                  ) : (
                    <Text style={styles.postAvatarText}>{p.authorName.charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <Text style={styles.postAuthor} numberOfLines={1}>{p.authorName}</Text>
                <View style={styles.postLike}>
                  <Ionicons name="heart" size={12} color={colors.danger} />
                  <Text style={styles.postLikeText}>{p.likeCount}</Text>
                </View>
                <View style={styles.postComment}>
                  <Ionicons name="chatbubble-outline" size={12} color={colors.textMuted} />
                  <Text style={styles.postLikeText}>{p.commentCount}</Text>
                </View>
              </View>
              <Text style={styles.postContent} numberOfLines={2}>{p.content}</Text>
            </Pressable>
          ))
        ) : (
          <EmptyHint icon="chatbubbles-outline" text="No community posts yet." cta="Open Posts" onCta={() => navigation.navigate('PostsFeed', { initialScope: 'all' })} />
        )}

        {/* 7. eSports match highlights */}
        <SectionTitle title="ESPORTS MATCHES" onMore={() => navigation.navigate('EsportsMatches')} />
        {esportsMatches.length > 0 ? (
          <View style={styles.matchList}>
            {esportsMatches.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => navigation.navigate('MatchDetail', { matchId: m.id })}
                style={({ pressed }) => [styles.matchCard, pressed && { opacity: 0.88 }]}
                accessibilityRole="button"
                accessibilityLabel={m.title}
              >
                <View style={styles.matchCoverWrap}>
                  {m.coverImageUrl ? (
                    <Image source={{ uri: m.coverImageUrl }} style={styles.matchCover} />
                  ) : (
                    <View style={[styles.matchCover, styles.matchCoverFallback]}>
                      <Ionicons name="game-controller" size={22} color={colors.primaryBright} />
                    </View>
                  )}
                  <View style={styles.matchCatBadge}>
                    <Text style={styles.matchCatText}>{m.categoryName || 'eSports'}</Text>
                  </View>
                </View>
                <View style={styles.matchBody}>
                  <Text style={styles.matchTitle} numberOfLines={1}>{m.title}</Text>
                  <Text style={styles.matchMeta} numberOfLines={1}>
                    {m.schedule?.matchDate ? `${m.schedule.matchDate}${m.schedule.startTime ? ` · ${m.schedule.startTime}` : ''}` : 'Schedule TBA'}
                    {m.registeredTeams > 0 ? ` · ${m.registeredTeams} teams` : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
              </Pressable>
            ))}
          </View>
        ) : (
          <EmptyHint
            icon="calendar-outline"
            text="No eSports matches open right now."
            cta="Browse all"
            onCta={() => navigation.navigate('EsportsMatches')}
          />
        )}

        {/* 8. Competitive match highlights */}
        <SectionTitle title="COMPETITIVE MATCHES" onMore={() => navigation.navigate('CompetitiveMatches')} />
        {competitiveMatches.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            {competitiveMatches.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => navigation.navigate('MatchDetail', { matchId: m.id })}
                style={({ pressed }) => [styles.compCard, pressed && { opacity: 0.88 }]}
                accessibilityRole="button"
                accessibilityLabel={m.title}
              >
                {m.coverImageUrl ? (
                  <Image source={{ uri: m.coverImageUrl }} style={styles.compCover} />
                ) : (
                  <View style={[styles.compCover, styles.matchCoverFallback]}>
                    <Ionicons name="ribbon" size={22} color={colors.warning} />
                  </View>
                )}
                <Text style={styles.compTitle} numberOfLines={1}>{m.title}</Text>
                <Text style={styles.compMeta} numberOfLines={1}>
                  {m.competitionType || 'Competitive'}
                  {m.registeredTeams > 0 ? ` · ${m.registeredTeams} teams` : ''}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <EmptyHint icon="ribbon-outline" text="No competitive matches open right now." cta="Open" onCta={() => navigation.navigate('CompetitiveMatches')} />
        )}

        {/* 9. Team & leaderboard highlights */}
        <SectionTitle title="NEPAL BEST LEADERBOARD" onMore={() => navigation.navigate('EsportsTeams')} />
        {topTeam ? (
          <Pressable
            onPress={() => navigation.navigate('EsportsTeams')}
            style={({ pressed }) => [styles.championCard, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel={`Nepal Best #1 ${topTeam.name}`}
          >
            <LinearGradient
              colors={['rgba(255,182,72,0.35)', 'rgba(40,26,8,0.95)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.championInner}
            >
              <View style={styles.championAvatar}>
                {topTeam.leaderAvatar ? (
                  <Image source={{ uri: topTeam.leaderAvatar }} style={styles.championAvatarImg} />
                ) : (
                  <Text style={styles.championAvatarText}>{(topTeam.name || '?').charAt(0).toUpperCase()}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.championRankRow}>
                  <Ionicons name="trophy" size={12} color={colors.warning} />
                  <Text style={styles.championRank}>NEPAL BEST #{topTeam.ranking ?? 1}</Text>
                </View>
                <Text style={styles.championName} numberOfLines={1}>{topTeam.name}</Text>
                <Text style={styles.championMeta} numberOfLines={1}>
                  {topTeam.leaderName ? `@${topTeam.leaderName}` : ''} · {topTeam.memberCount} players
                </Text>
              </View>
            </LinearGradient>
          </Pressable>
        ) : (
          <EmptyHint icon="trophy-outline" text="No Nepal Best teams ranked yet." cta="View Leaderboard" onCta={() => navigation.navigate('EsportsTeams')} />
        )}
        {nepalBest.length > 1 ? (
          <View style={styles.rankList}>
            {nepalBest.slice(1, 4).map((t) => (
              <Pressable
                key={t.id}
                onPress={() => navigation.navigate('EsportsTeams')}
                style={({ pressed }) => [styles.rankRow, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
                accessibilityLabel={t.name}
              >
                <Text style={styles.rankNum}>#{t.ranking ?? '—'}</Text>
                <View style={styles.rankAvatar}>
                  {t.leaderAvatar ? <Image source={{ uri: t.leaderAvatar }} style={styles.rankAvatarImg} /> : null}
                </View>
                <Text style={styles.rankName} numberOfLines={1}>{t.name}</Text>
                <Text style={styles.rankMeta} numberOfLines={1}>{t.leaderName ? `@${t.leaderName}` : ''}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* 10. Free sensitivity */}
        {feed?.freeSensi ? (
          <>
            <SectionTitle title="FREE SENSITIVITY" onMore={() => navigation.navigate('MainTabs', { screen: 'Store' })} moreLabel="Open" />
            <Pressable
              onPress={() => navigation.navigate('MainTabs', { screen: 'Store' })}
              style={({ pressed }) => [styles.sensiCard, pressed && { opacity: 0.9 }]}
              accessibilityRole="button"
              accessibilityLabel={feed.freeSensi.title}
            >
              {feed.freeSensi.coverImageUrl ? (
                <Image source={{ uri: feed.freeSensi.coverImageUrl }} style={styles.sensiImg} />
              ) : (
                <View style={[styles.sensiImg, styles.sensiImgFallback]}>
                  <Ionicons name="game-controller" size={24} color={colors.success} />
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.sensiBadge}>
                  <Text style={styles.sensiBadgeText}>FREE</Text>
                </View>
                <Text style={styles.sensiTitle} numberOfLines={1}>{feed.freeSensi.title}</Text>
                <Text style={styles.sensiSub} numberOfLines={2}>{feed.freeSensi.description}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.success} />
            </Pressable>
          </>
        ) : null}

        <View style={styles.footerNote}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textFaint} />
          <Text style={styles.footerText}>Room credentials appear only for registered teams after release.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl, gap: spacing.md },

  // Hero
  hero: { borderRadius: radius.xl, borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.3)', padding: spacing.lg, gap: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(56, 182, 255, 0.45)',
  },
  avatarImg: { width: 48, height: 48 },
  avatarText: { color: colors.primaryBright, fontSize: 19, fontWeight: '800' },
  greeting: { color: '#B9D9F3', fontSize: 12, fontWeight: '600' },
  name: { color: '#F6FAFF', fontSize: 18, fontWeight: '800', marginTop: 1 },
  handle: { color: '#8FC3EE', fontSize: 11.5, fontWeight: '600' },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  bellDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  settingsBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  heroBody: { gap: 4 },
  heroTitle: { color: colors.white, fontSize: 21, fontWeight: '800', letterSpacing: 0.2 },
  heroSub: { color: '#C9DEF5', fontSize: typography.small.fontSize, fontWeight: '500', lineHeight: 19 },

  // Profile completion bubble
  completeCard: {
    backgroundColor: 'rgba(255, 182, 72, 0.1)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.4)',
    padding: spacing.sm + 2,
    gap: spacing.sm,
    ...shadow.card,
  },
  completeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  completeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 182, 72, 0.18)',
  },
  completeBadgeText: { color: colors.warning, fontSize: 9.5, fontWeight: '800' },
  completeIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: 'rgba(255, 182, 72, 0.16)', alignItems: 'center', justifyContent: 'center' },
  completeTitle: { color: colors.warning, fontSize: 13.5, fontWeight: '800' },
  completeSub: { color: colors.textMuted, fontSize: 11, fontWeight: '600', marginTop: 1, lineHeight: 14 },
  missingRow: { flexDirection: 'row', gap: 6 },
  missingChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: radius.md - 4,
    backgroundColor: 'rgba(13, 17, 25, 0.7)',
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.3)',
  },
  missingChipDone: { borderColor: 'rgba(47, 224, 140, 0.35)' },
  missingText: { color: colors.warning, fontSize: 10, fontWeight: '700' },
  completeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    borderRadius: radius.md - 4,
    backgroundColor: colors.warning,
  },
  completeBtnText: { color: '#1C1405', fontSize: 12.5, fontWeight: '800' },

  // Team banner
  teamBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.3)',
    padding: spacing.md,
  },
  teamBannerEmpty: { borderColor: 'rgba(47, 224, 140, 0.3)' },
  teamBannerIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  teamBannerTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  teamBannerSub: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  loadingText: { color: colors.textMuted, fontSize: typography.small.fontSize },

  // Section headers
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs, paddingHorizontal: 2 },
  sectionLabel: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1 },
  sectionLink: { color: colors.primaryBright, fontSize: 12, fontWeight: '800' },
  emptyHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(13, 17, 25, 0.6)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyHintText: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  emptyHintCta: { color: colors.primaryBright, fontSize: 12, fontWeight: '800' },

  // Announcement
  announcementCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.3)',
    padding: spacing.md,
  },
  announcementImg: { width: 58, height: 58, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  announcementHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  announcementTitle: { flex: 1, color: colors.warning, fontSize: 13.5, fontWeight: '800' },
  announcementBody: { color: colors.textMuted, fontSize: 12, fontWeight: '500', lineHeight: 17 },
  announcementTime: { color: colors.textFaint, fontSize: 10.5, fontWeight: '600' },

  // eSports match list
  matchList: { gap: spacing.sm },
  matchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.sm,
  },
  matchCoverWrap: { width: 78, height: 56, borderRadius: radius.md, overflow: 'hidden' },
  matchCover: { width: 78, height: 56, backgroundColor: colors.surfaceRaised },
  matchCoverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  matchCatBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    backgroundColor: 'rgba(5, 10, 20, 0.82)',
    borderRadius: radius.sm,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  matchCatText: { color: colors.white, fontSize: 8.5, fontWeight: '800' },
  matchBody: { flex: 1, gap: 3 },
  matchTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  matchMeta: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },

  // Competitive horizontal cards
  hScroll: { gap: spacing.sm, paddingRight: spacing.sm },
  compCard: {
    width: 168,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.sm,
    gap: 5,
  },
  compCover: { width: '100%', height: 88, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  compTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  compMeta: { color: colors.textMuted, fontSize: 10.5, fontWeight: '600' },

  // My matches
  joinedCard: { borderRadius: radius.xl, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.35)' },
  joinedInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  joinedIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  joinedTitle: { color: colors.white, fontSize: 16, fontWeight: '800' },
  joinedSub: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  joinedArrow: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },

  // Leaderboard
  championCard: { borderRadius: radius.xl, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255, 182, 72, 0.5)' },
  championInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  championAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255, 182, 72, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 182, 72, 0.7)',
  },
  championAvatarImg: { width: 50, height: 50 },
  championAvatarText: { color: colors.warning, fontSize: 20, fontWeight: '800' },
  championRankRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  championRank: { color: colors.warning, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  championName: { color: colors.white, fontSize: 17, fontWeight: '800', marginTop: 1 },
  championMeta: { color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '600' },
  rankList: { backgroundColor: 'rgba(13, 17, 25, 0.94)', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, padding: spacing.xs },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  rankNum: { color: colors.warning, fontSize: 13, fontWeight: '800', width: 32 },
  rankAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  rankAvatarImg: { width: 28, height: 28 },
  rankName: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '700' },
  rankMeta: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },

  // Community posts
  postCard: { backgroundColor: 'rgba(13, 17, 25, 0.94)', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, padding: spacing.md, gap: 6 },
  postTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  postAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  postAvatarImg: { width: 28, height: 28 },
  postAvatarText: { color: colors.primaryBright, fontSize: 12, fontWeight: '800' },
  postAuthor: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  postLike: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  postComment: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  postLikeText: { color: colors.textMuted, fontSize: 11.5, fontWeight: '700' },
  postContent: { color: colors.textMuted, fontSize: 12.5, fontWeight: '500', lineHeight: 18 },

  // Free sensi
  sensiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(47, 224, 140, 0.3)',
    padding: spacing.md,
  },
  sensiImg: { width: 70, height: 70, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  sensiImgFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(47, 224, 140, 0.12)' },
  sensiBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(47, 224, 140, 0.16)', borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2 },
  sensiBadgeText: { color: colors.success, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  sensiTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800', marginTop: 2 },
  sensiSub: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', lineHeight: 16 },

  footerNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: spacing.sm },
  footerText: { color: colors.textFaint, fontSize: 11, fontWeight: '600' },
});