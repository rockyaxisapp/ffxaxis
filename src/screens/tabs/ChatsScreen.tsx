import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '../../components/ScreenHeader';
import { useChats, type ChatFilter } from '../../hooks/useChats';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { MainStackParamList } from '../../navigation/types';
import type { ConversationSummary, PresenceState } from '../../types/chat';

type Nav = NativeStackNavigationProp<MainStackParamList>;

const FILTERS: { key: ChatFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'groups', label: 'Groups' },
];

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(then).toLocaleDateString();
}

interface Row {
  conversation: ConversationSummary;
  section: 'pinned' | 'global' | 'featured' | 'recent';
}

function Avatar({ conversation, size = 52 }: { conversation: ConversationSummary; size?: number }) {
  const radiusHalf = size / 2;
  const style = { width: size, height: size, borderRadius: radiusHalf };
  if (conversation.picture) {
    return <Image source={{ uri: conversation.picture }} style={style} />;
  }
  if (conversation.type === 'group') {
    return (
      <View style={[style, styles.avatarFallback, { backgroundColor: 'rgba(168, 85, 247, 0.22)' }]}>
        <Ionicons name="people" size={size * 0.44} color={colors.authPurple} />
      </View>
    );
  }
  const initial = (conversation.title || '?').charAt(0).toUpperCase();
  return (
    <View style={[style, styles.avatarFallback]}>
      <Text style={[styles.avatarInitial, { fontSize: size * 0.38 }]}>{initial}</Text>
    </View>
  );
}

export default function ChatsScreen() {
  const navigation = useNavigation<Nav>();
  const {
    filtered,
    presence,
    loading,
    refreshing,
    error,
    filter,
    setFilter,
    search,
    setSearch,
    refresh,
    markRead,
    settings,
    incomingCall,
    clearIncomingCall,
  } = useChats();

  const [seenOnFocus, setSeenOnFocus] = useState(false);

  // Navigate to the call screen when an incoming call rings.
  useEffect(() => {
    if (!incomingCall) return;
    const call = incomingCall;
    clearIncomingCall();
    navigation.navigate('Call', {
      callId: call.id,
      kind: call.kind,
      isGroup: call.isGroup,
      conversationId: call.conversationId,
      role: 'callee',
      peerName: call.callerName ?? call.conversationId,
    });
  }, [incomingCall, clearIncomingCall, navigation]);

  // Refresh the list whenever the tab regains focus (e.g. back from a chat).
  useFocusEffect(
    useCallback(() => {
      if (seenOnFocus) refresh();
      setSeenOnFocus(true);
    }, [refresh, seenOnFocus]),
  );

  const rows = useMemo<Row[]>(() => {
    const pinned: Row[] = [];
    const global: Row[] = [];
    const featured: Row[] = [];
    const recent: Row[] = [];
    for (const conversation of filtered) {
      if (conversation.pinned) pinned.push({ conversation, section: 'pinned' });
      else if (conversation.isGloballyPinned) global.push({ conversation, section: 'global' });
      else if (conversation.isFeatured && conversation.isOfficial) featured.push({ conversation, section: 'featured' });
      else recent.push({ conversation, section: 'recent' });
    }
    return [...pinned, ...global, ...featured, ...recent];
  }, [filtered]);

  const openConversation = (conversation: ConversationSummary) => {
    markRead(conversation.id);
    navigation.navigate('Conversation', { conversationId: conversation.id, title: conversation.title });
  };

  const presenceFor = (conversation: ConversationSummary): PresenceState | null =>
    conversation.otherUser ? presence[conversation.otherUser.uid] ?? null : null;

  const renderSectionHeader = (section: Row['section']) => {
    if (section === 'pinned') {
      return (
        <View style={styles.sectionHead}>
          <Ionicons name="pin" size={13} color={colors.primaryBright} />
          <Text style={styles.sectionTitle}>Your pinned</Text>
        </View>
      );
    }
    if (section === 'global') {
      return (
        <View style={styles.sectionHead}>
          <Ionicons name="megaphone" size={13} color={colors.warning} />
          <Text style={[styles.sectionTitle, { color: colors.warning }]}>Pinned by FFx Axis</Text>
        </View>
      );
    }
    if (section === 'featured') {
      return (
        <View style={styles.sectionHead}>
          <Ionicons name="star" size={13} color={colors.accent} />
          <Text style={[styles.sectionTitle, { color: colors.accent }]}>Official groups</Text>
        </View>
      );
    }
    return (
      <View style={styles.sectionHead}>
        <Ionicons name="chatbubbles-outline" size={13} color={colors.textMuted} />
        <Text style={styles.sectionTitle}>Recent</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Chats" subtitle="Private and group conversations" />

      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search conversations"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
          />
          {search.length > 0 ? (
            <Ionicons name="close-circle" size={18} color={colors.textMuted} onPress={() => setSearch('')} />
          ) : null}
        </View>
        <Pressable
          onPress={() => navigation.navigate('NewChat')}
          style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.7 }]}
          accessibilityLabel="New message"
        >
          <Ionicons name="create-outline" size={21} color={colors.primaryBright} />
        </Pressable>
        <Pressable
          onPress={() => navigation.navigate('NewGroup')}
          style={({ pressed }) => [styles.toolBtn, styles.toolBtnAccent, pressed && { opacity: 0.7 }]}
          accessibilityLabel="Create group"
        >
          <Ionicons name="people-outline" size={21} color={colors.white} />
        </Pressable>
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((item) => {
          const active = filter === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setFilter(item.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={refresh} hitSlop={8}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && rows.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
          <Text style={styles.loadingText}>Loading chats…</Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.conversation.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryBright} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="chatbubbles-outline" size={36} color={colors.primaryBright} />
              </View>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.emptyBody}>
                {search || filter !== 'all'
                  ? 'Try a different search or filter.'
                  : 'Start a private chat or create a group. Voice, video calls and screen sharing are available inside conversations.'}
              </Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const prev = rows[index - 1];
            const showHeader = !prev || prev.section !== item.section;
            const conversation = item.conversation;
            const presenceState = presenceFor(conversation);
            const online = presenceState?.online === true;
            const last = conversation.lastMessage;
            const preview = last
              ? last.type === 'text'
                ? last.text
                : last.type === 'audio'
                  ? '🎤 Voice message'
                  : last.type === 'image'
                    ? '📷 Photo'
                    : last.type === 'video'
                      ? '🎬 Video'
                      : last.type === 'file'
                        ? '📎 File'
                        : last.text
              : conversation.type === 'group'
                ? 'Tap to open the group'
                : 'Start chatting';

            return (
              <View>
                {showHeader ? renderSectionHeader(item.section) : null}
                <Pressable
                  onPress={() => openConversation(conversation)}
                  style={({ pressed }) => [
                    styles.row,
                    conversation.pinned && styles.rowPinned,
                    conversation.isGloballyPinned && !conversation.pinned && styles.rowGlobal,
                    pressed && { opacity: 0.8 },
                  ]}
                  accessibilityRole="button"
                >
                  <View style={styles.avatarWrap}>
                    <Avatar conversation={conversation} />
                    {online ? <View style={styles.onlineDot} /> : null}
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={styles.rowTop}>
                      <View style={styles.titleRow}>
                        {conversation.isOfficial ? (
                          <Ionicons name="shield-checkmark" size={13} color={colors.primaryBright} />
                        ) : null}
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {conversation.title}
                        </Text>
                      </View>
                      <Text style={styles.rowTime}>
                        {timeAgo(last?.createdAt ?? conversation.lastActivityAt)}
                      </Text>
                    </View>

                    <View style={styles.rowBottom}>
                      <Text style={styles.rowPreview} numberOfLines={1}>
                        {last && last.type !== 'text' ? '' : ''}
                        {last && conversation.type === 'group' && last.senderName
                          ? `${last.senderName}: `
                          : ''}
                        {preview}
                      </Text>
                      <View style={styles.rowMeta}>
                        {conversation.pinned ? (
                          <Ionicons name="pin" size={13} color={colors.primaryBright} />
                        ) : null}
                        {conversation.isGloballyPinned ? (
                          <Ionicons name="megaphone" size={13} color={colors.warning} />
                        ) : null}
                        {conversation.muted ? (
                          <Ionicons name="notifications-off-outline" size={13} color={colors.textFaint} />
                        ) : null}
                        {conversation.unreadCount > 0 ? (
                          <View style={styles.unreadBadge}>
                            <Text style={styles.unreadText}>
                              {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>
                </Pressable>
              </View>
            );
          }}
        />
      )}

      {settings && !settings.messagingEnabled ? (
        <View style={styles.noticeBar}>
          <Ionicons name="information-circle-outline" size={15} color={colors.warning} />
          <Text style={styles.noticeText}>Messaging is temporarily disabled by the FFx Axis team.</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.small.fontSize },
  toolBtn: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnAccent: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  filterChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  filterChipTextActive: { color: colors.white },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  retryText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  loadingText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  listContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md, marginBottom: spacing.xs },
  sectionTitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '800', letterSpacing: 0.3 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowPinned: { borderColor: 'rgba(56, 182, 255, 0.45)' },
  rowGlobal: { borderColor: 'rgba(255, 182, 72, 0.5)', backgroundColor: 'rgba(255, 182, 72, 0.06)' },
  avatarWrap: { position: 'relative' },
  avatarFallback: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: colors.primaryBright, fontWeight: '800' },
  onlineDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 },
  rowTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '700', flexShrink: 1 },
  rowTime: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 3 },
  rowPreview: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  empty: { alignItems: 'center', paddingVertical: spacing.xxxl, gap: spacing.md },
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
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    backgroundColor: 'rgba(255, 182, 72, 0.12)',
  },
  noticeText: { flex: 1, color: colors.warning, fontSize: typography.tiny.fontSize, fontWeight: '600' },
});
