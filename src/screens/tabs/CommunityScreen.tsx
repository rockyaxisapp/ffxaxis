import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../../components/AppDialog';
import { Card } from '../../components/ui';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useCommunity } from '../../hooks/useCommunity';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchNotificationPreferences,
  setAnnouncementReaction,
  updateNotificationPreferences,
} from '../../services/communityService';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { MainStackParamList } from '../../navigation/types';
import type { Announcement, NotificationPreferences, ReactionType } from '../../types/community';

type Nav = NativeStackNavigationProp<MainStackParamList>;

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString();
}

function totalReactions(reactionCounts: Record<string, number>): number {
  return Object.values(reactionCounts).reduce((sum, n) => sum + (Number(n) || 0), 0);
}

function AnnouncementCard({
  announcement,
  onPress,
  highlighted,
  reaction,
  reactionCounts,
  reactionsEnabled,
  reacting,
  currentUid,
  currentAvatar,
  onReact,
}: {
  announcement: Announcement;
  onPress: () => void;
  highlighted?: boolean;
  reaction: ReactionType | null;
  reactionCounts: Record<string, number>;
  reactionsEnabled: boolean;
  reacting: boolean;
  currentUid?: string;
  currentAvatar?: string;
  onReact: () => void;
}) {
  const reactions = totalReactions(reactionCounts);
  const authorAvatar = announcement.authorId === currentUid
    ? currentAvatar || announcement.authorAvatar
    : announcement.authorAvatar;
  return (
    <View style={[styles.card, highlighted && styles.cardHighlighted]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [pressed && { opacity: 0.84 }]}
        accessibilityRole="button"
        accessibilityLabel={`Open notice: ${announcement.title}`}
      >
        {announcement.coverImage ? (
          <Image source={{ uri: announcement.coverImage }} style={styles.cardCover} resizeMode="cover" />
        ) : null}

        <View style={styles.cardBody}>
          <View style={styles.badgeRow}>
            {announcement.isPinned ? (
              <View style={styles.pinBadge}>
                <Ionicons name="pin" size={11} color={colors.warning} />
                <Text style={styles.pinBadgeText}>PINNED</Text>
              </View>
            ) : null}
            {announcement.isFeatured ? (
              <View style={styles.featuredBadge}>
                <Ionicons name="star" size={11} color={colors.accent} />
                <Text style={styles.featuredBadgeText}>FEATURED</Text>
              </View>
            ) : null}
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryBadgeText} numberOfLines={1}>
                {announcement.categoryName || announcement.categoryId}
              </Text>
            </View>
          </View>

          <Text style={styles.cardTitle} numberOfLines={2}>
            {announcement.title}
          </Text>
          <Text style={styles.cardDescription} numberOfLines={3}>
            {announcement.description}
          </Text>

          <View style={styles.authorRow}>
            <View style={styles.avatar}>
              {authorAvatar ? (
                <Image source={{ uri: authorAvatar }} style={styles.avatarImage} />
              ) : (
                <Ionicons
                  name={announcement.authorRole === 'admin' ? 'shield-checkmark' : 'person'}
                  size={14}
                  color={colors.white}
                />
              )}
            </View>
            <Text style={styles.authorName} numberOfLines={1}>
              {announcement.authorName}
            </Text>
            {announcement.authorVerified ? (
              <Ionicons name="checkmark-circle" size={14} color={colors.primaryBright} />
            ) : null}
            <Text style={styles.dot}>·</Text>
            <Text style={styles.time}>{timeAgo(announcement.publishedAt ?? announcement.createdAt)}</Text>
          </View>
        </View>
      </Pressable>

      <View style={styles.cardFooter}>
        <View style={styles.statsRow}>
          <Ionicons name="eye-outline" size={14} color={colors.textFaint} />
          <Text style={styles.statText}>{announcement.views}</Text>
          <Ionicons name="chatbubble-outline" size={13} color={colors.textFaint} />
          <Text style={styles.statText}>{announcement.commentCount}</Text>
          <View style={styles.statsSpacer} />
          {reactionsEnabled ? (
            <Pressable
              onPress={onReact}
              disabled={reacting}
              style={({ pressed }) => [styles.inlineReaction, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={reaction === 'love' ? 'Remove heart reaction' : 'React with heart'}
            >
              {reacting ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Ionicons
                  name={reaction === 'love' ? 'heart' : 'heart-outline'}
                  size={17}
                  color={reaction === 'love' ? colors.danger : colors.textMuted}
                />
              )}
              <Text style={[styles.statText, reaction === 'love' && styles.heartCountActive]}>
                {reactions}
              </Text>
            </Pressable>
          ) : (
            <>
              <Ionicons name="heart-outline" size={14} color={colors.textFaint} />
              <Text style={styles.statText}>{reactions}</Text>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

export default function CommunityScreen() {
  const { showDialog } = useAppDialog();
  const { profile } = useAuth();
  const navigation = useNavigation<Nav>();
  const {
    announcements,
    featured,
    pinned,
    categories,
    settings,
    loading,
    refreshing,
    loadingMore,
    error,
    search,
    setSearch,
    category,
    setCategory,
    refresh,
    loadMore,
    hasMore,
  } = useCommunity();

  const [showAll, setShowAll] = useState(false);
  const [seenAt] = useState(() => Date.now());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [reactionStates, setReactionStates] = useState<
    Record<string, { myReaction: ReactionType | null; reactionCounts: Record<string, number> }>
  >({});
  const [reactingId, setReactingId] = useState<string | null>(null);

  const reactToAnnouncement = useCallback(async (announcement: Announcement) => {
    if (
      !announcement.reactionsEnabled ||
      settings?.reactionsGloballyEnabled === false ||
      reactingId === announcement.id
    ) return;
    const currentReaction =
      reactionStates[announcement.id]?.myReaction ?? announcement.myReaction ?? null;
    setReactingId(announcement.id);
    try {
      const result = await setAnnouncementReaction(
        announcement.id,
        currentReaction === 'love' ? null : 'love',
      );
      setReactionStates((prev) => ({ ...prev, [announcement.id]: result }));
    } catch (err) {
      showDialog('Reaction failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setReactingId(null);
    }
  }, [reactionStates, reactingId, settings?.reactionsGloballyEnabled, showDialog]);

  const handleRefresh = useCallback(() => {
    setReactionStates({});
    refresh();
  }, [refresh]);

  const openPrefs = useCallback(async () => {
    setPrefsOpen((open) => !open);
    if (!prefs) {
      try {
        setPrefs(await fetchNotificationPreferences());
      } catch {
        // Preferences are optional UI; ignore load failure.
      }
    }
  }, [prefs]);

  const togglePref = useCallback(
    async (key: keyof NotificationPreferences) => {
      if (!prefs) return;
      const next = { ...prefs, [key]: !prefs[key] };
      setPrefs(next);
      try {
        setPrefs(await updateNotificationPreferences({ [key]: next[key] }));
      } catch {
        setPrefs(prefs);
      }
    },
    [prefs],
  );
  const hasNew = announcements.some((a) => {
    if (!a.publishedAt) return false;
    return seenAt - new Date(a.publishedAt).getTime() < 24 * 60 * 60 * 1000;
  });

  const openAnnouncement = useCallback(
    (id: string) => navigation.navigate('AnnouncementDetail', { announcementId: id }),
    [navigation],
  );
  const renderAnnouncementCard = (item: Announcement, highlighted = false) => {
    const localReaction = reactionStates[item.id];
    return (
      <AnnouncementCard
        key={item.id}
        announcement={item}
        highlighted={highlighted}
        onPress={() => openAnnouncement(item.id)}
        reaction={localReaction?.myReaction ?? item.myReaction ?? null}
        reactionCounts={localReaction?.reactionCounts ?? item.reactionCounts}
        reactionsEnabled={item.reactionsEnabled && (settings?.reactionsGloballyEnabled ?? true)}
        reacting={reactingId === item.id}
        currentUid={profile?.uid}
        currentAvatar={profile?.profileImageUrl}
        onReact={() => void reactToAnnouncement(item)}
      />
    );
  };

  const pinnedIds = new Set(pinned.map((a) => a.id));
  const latest = announcements.filter((a) => !pinnedIds.has(a.id));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primaryBright} />
        }
      >
        <ScreenHeader
          title="Notice"
          subtitle="Official notices & announcements"
          leadingIcon="megaphone"
          brandedHeader
          insideScrollView
          brandedAction={{
            icon: 'notifications-outline',
            onPress: () => { void openPrefs(); },
            accessibilityLabel: 'Notification preferences',
            showIndicator: hasNew,
          }}
        />
        {prefsOpen ? (
          <Card style={styles.prefsCard}>
            <Text style={styles.prefsTitle}>Notification preferences</Text>
            {prefs ? (
              (
                [
                  ['newAnnouncements', 'New announcements'],
                  ['importantNotices', 'Important notices'],
                  ['commentReplies', 'Replies to my comments'],
                  ['commentReactions', 'Reactions to my comments'],
                  ['adminMessages', 'Admin messages'],
                ] as [keyof NotificationPreferences, string][]
              ).map(([key, label]) => (
                <Pressable key={key} onPress={() => void togglePref(key)} style={styles.prefRow}>
                  <Text style={styles.prefLabel}>{label}</Text>
                  <View style={[styles.prefToggle, prefs[key] && styles.prefToggleOn]}>
                    <View style={[styles.prefKnob, prefs[key] && styles.prefKnobOn]} />
                  </View>
                </Pressable>
              ))
            ) : (
              <ActivityIndicator color={colors.primaryBright} />
            )}
          </Card>
        ) : null}

        {/* Search */}
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search notices and announcements…"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            returnKeyType="search"
          />
          {search.length > 0 ? (
            <Ionicons name="close-circle" size={18} color={colors.textMuted} onPress={() => setSearch('')} />
          ) : null}
        </View>

        {/* Category chips */}
        {categories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable
              onPress={() => setCategory(null)}
              style={[styles.chip, category === null && styles.chipActive]}
            >
              <Text style={[styles.chipText, category === null && styles.chipTextActive]}>All</Text>
            </Pressable>
            {categories.map((item) => {
              const active = category === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setCategory(active ? null : item.id)}
                  style={[styles.chip, active && { backgroundColor: item.color, borderColor: item.color }]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={refresh} style={styles.retryBtn}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading && announcements.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={colors.primaryBright} />
            <Text style={styles.loadingText}>Loading notices…</Text>
          </View>
        ) : null}

        {/* Pinned */}
        {pinned.length > 0 ? (
          <View>
            <Text style={styles.sectionTitle}>Pinned</Text>
            {pinned.map((item) => renderAnnouncementCard(item, true))}
          </View>
        ) : null}

        {/* Featured */}
        {featured.length > 0 && !showAll ? (
          <View>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Featured</Text>
              <Pressable onPress={() => setShowAll(true)} hitSlop={8}>
                <Text style={styles.sectionLink}>See all</Text>
              </Pressable>
            </View>
            {featured.slice(0, 3).map((item) => renderAnnouncementCard(item))}
          </View>
        ) : null}

        {/* Latest */}
        <View>
          <Text style={styles.sectionTitle}>{showAll ? 'All notices' : 'Latest notices'}</Text>
          {latest.length === 0 && !loading ? (
            <View style={styles.emptyBox}>
              <Ionicons name="megaphone-outline" size={34} color={colors.textFaint} />
              <Text style={styles.emptyTitle}>No notices yet</Text>
              <Text style={styles.emptyText}>
                {search || category
                  ? 'Try a different search or category.'
                  : 'Official notices from FFx Axis will appear here.'}
              </Text>
            </View>
          ) : (
            latest.map((item) => renderAnnouncementCard(item))
          )}
        </View>

        {hasMore ? (
          <Pressable onPress={loadMore} disabled={loadingMore} style={styles.loadMoreBtn}>
            {loadingMore ? (
              <ActivityIndicator color={colors.primaryBright} />
            ) : (
              <Text style={styles.loadMoreText}>Load more notices</Text>
            )}
          </Pressable>
        ) : null}

        <Text style={styles.footnote}>
          FFx Axis Notice · updates appear without an app update.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  prefsCard: { gap: spacing.xs, padding: spacing.md, backgroundColor: colors.surface },
  prefsTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800', marginBottom: 4 },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  prefLabel: { color: colors.textMuted, fontSize: typography.small.fontSize },
  prefToggle: {
    width: 40,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceBorder,
    padding: 2,
    justifyContent: 'center',
  },
  prefToggleOn: { backgroundColor: colors.primary },
  prefKnob: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.white,
  },
  prefKnobOn: { alignSelf: 'flex-end' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: 'rgba(10, 19, 33, 0.92)',
    paddingHorizontal: spacing.lg,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.small.fontSize },
  chips: { gap: spacing.sm, paddingVertical: 2 },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(93, 122, 161, 0.32)',
    backgroundColor: 'rgba(11, 19, 33, 0.88)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  chipTextActive: { color: colors.white },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  retryBtn: { paddingHorizontal: spacing.md, paddingVertical: 4 },
  retryText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
  loadingBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  loadingText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  sectionLink: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  card: {
    backgroundColor: 'rgba(10, 18, 31, 0.96)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.42)',
    marginBottom: spacing.lg,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  cardHighlighted: { borderColor: 'rgba(255, 182, 72, 0.54)' },
  cardCover: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.surfaceRaised },
  cardBody: { padding: spacing.lg, gap: spacing.sm },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  pinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 182, 72, 0.14)',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.28)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  pinBadgeText: { color: colors.warning, fontSize: 10, fontWeight: '800' },
  featuredBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(0, 209, 255, 0.24)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  featuredBadgeText: { color: colors.accent, fontSize: 10, fontWeight: '800' },
  categoryBadge: {
    backgroundColor: 'rgba(83, 142, 202, 0.13)',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(110, 166, 225, 0.22)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    maxWidth: 180,
  },
  categoryBadgeText: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  cardTitle: { color: '#F3F7FF', fontSize: typography.body.fontSize, fontWeight: '800', lineHeight: 22 },
  cardDescription: { color: '#B9C8DC', fontSize: typography.small.fontSize, lineHeight: 20 },
  cardFooter: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(151, 174, 207, 0.2)',
  },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 24, height: 24, borderRadius: 12 },
  authorName: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '700', maxWidth: 130 },
  dot: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  time: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 2, minHeight: 34 },
  statsSpacer: { flex: 1 },
  inlineReaction: {
    minWidth: 48,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(104, 132, 168, 0.24)',
    backgroundColor: 'rgba(17, 27, 44, 0.8)',
    paddingHorizontal: spacing.sm,
  },
  heartCountActive: { color: colors.danger },
  statText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, marginRight: spacing.sm },
  emptyBox: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.sm },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  loadMoreBtn: {
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  footnote: {
    color: colors.textFaint,
    fontSize: typography.tiny.fontSize,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
});
