import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '../components/ScreenHeader';
import {
  addComment,
  deleteComment,
  editComment,
  fetchAnnouncement,
  fetchMoreComments,
  fetchReplies,
  reportComment,
  setAnnouncementReaction,
  toggleCommentLike,
} from '../services/communityService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  REACTION_LABELS,
  type Announcement,
  type Comment,
  type CommunitySettings,
  type ReactionType,
} from '../types/community';

type Nav = NativeStackNavigationProp<MainStackParamList, 'AnnouncementDetail'>;
type Route = RouteProp<MainStackParamList, 'AnnouncementDetail'>;

const REACTION_ORDER: ReactionType[] = ['like', 'love', 'fire', 'interesting', 'support'];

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

function linkLabel(url: string): string {
  if (url.startsWith('ffxaxis://')) return url.replace('ffxaxis://', 'FFx Axis: ');
  return url.replace(/^https?:\/\//, '').slice(0, 40);
}

export default function AnnouncementDetailScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { announcementId } = route.params;

  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentCursor, setCommentCursor] = useState<string | null>(null);
  const [settings, setSettings] = useState<CommunitySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; username: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [replies, setReplies] = useState<Record<string, Comment[]>>({});
  const [openReplies, setOpenReplies] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const detail = await fetchAnnouncement(announcementId);
      setAnnouncement(detail.announcement);
      setMyReaction(detail.myReaction);
      setComments(detail.comments);
      setCommentCursor(detail.nextCursor);
      setSettings(detail.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this notice.');
    } finally {
      setLoading(false);
    }
  }, [announcementId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const openLink = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Cannot open link', url);
    }
  }, []);

  const onReact = async (type: ReactionType) => {
    if (!announcement) return;
    setBusy(`react-${type}`);
    try {
      const result = await setAnnouncementReaction(announcement.id, myReaction === type ? null : type);
      setMyReaction(result.myReaction);
      setAnnouncement({ ...announcement, reactionCounts: result.reactionCounts });
    } catch (err) {
      Alert.alert('Reaction failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(null);
    }
  };

  const submitComment = async () => {
    if (!announcement) return;
    const body = newComment.trim();
    if (!body) return;
    setBusy('comment');
    try {
      if (editingId) {
        const updated = await editComment(editingId, body);
        setComments((prev) => prev.map((c) => (c.id === editingId ? { ...c, body: updated.body } : c)));
        setEditingId(null);
        setEditBody('');
        setNewComment('');
        return;
      }
      const created = await addComment(announcement.id, body, replyTo?.id ?? null);
      if (replyTo) {
        setReplies((prev) => ({ ...prev, [replyTo.id]: [...(prev[replyTo.id] ?? []), created] }));
        setComments((prev) =>
          prev.map((c) => (c.id === replyTo.id ? { ...c, replyCount: c.replyCount + 1 } : c)),
        );
        setOpenReplies((prev) => ({ ...prev, [replyTo.id]: true }));
        setReplyTo(null);
      } else {
        setComments((prev) => [created, ...prev]);
        setAnnouncement({ ...announcement, commentCount: announcement.commentCount + 1 });
      }
      setNewComment('');
    } catch (err) {
      Alert.alert('Could not post comment', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(null);
    }
  };

  const onDeleteComment = (comment: Comment) => {
    Alert.alert('Delete comment', 'This will remove the comment and its replies.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteComment(comment.id);
            setComments((prev) => prev.filter((c) => c.id !== comment.id));
          } catch (err) {
            Alert.alert('Delete failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
    ]);
  };

  const onLikeComment = async (comment: Comment) => {
    try {
      const result = await toggleCommentLike(comment.id);
      const apply = (list: Comment[]) =>
        list.map((c) => (c.id === comment.id ? { ...c, likedByMe: result.liked, likeCount: result.likeCount } : c));
      setComments(apply);
      setReplies((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, apply(v)])));
    } catch (err) {
      Alert.alert('Like failed', err instanceof Error ? err.message : 'Try again');
    }
  };

  const onReportComment = (comment: Comment) => {
    Alert.alert('Report comment', 'Report this comment to the FFx Axis moderators?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: async () => {
          try {
            await reportComment(comment.id, 'spam');
            Alert.alert('Reported', 'Thanks — our moderators will review this comment.');
          } catch (err) {
            Alert.alert('Report failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
    ]);
  };

  const loadReplies = async (commentId: string) => {
    if (openReplies[commentId]) {
      setOpenReplies((prev) => ({ ...prev, [commentId]: false }));
      return;
    }
    setBusy(`replies-${commentId}`);
    try {
      const list = await fetchReplies(commentId);
      setReplies((prev) => ({ ...prev, [commentId]: list }));
      setOpenReplies((prev) => ({ ...prev, [commentId]: true }));
    } catch (err) {
      Alert.alert('Could not load replies', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(null);
    }
  };

  const loadMoreComments = async () => {
    if (!commentCursor) return;
    setBusy('more-comments');
    try {
      const page = await fetchMoreComments(announcementId, commentCursor);
      setComments((prev) => [...prev, ...page.comments]);
      setCommentCursor(page.nextCursor);
    } catch (err) {
      Alert.alert('Could not load comments', err instanceof Error ? err.message : 'Try again');
    } finally {
      setBusy(null);
    }
  };

  if (loading && !announcement) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Notice" subtitle="Loading…" />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </SafeAreaView>
    );
  }

  if (!announcement) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Notice" subtitle="Unavailable" />
        <View style={styles.center}>
          <Ionicons name="megaphone-outline" size={40} color={colors.textFaint} />
          <Text style={styles.errorText}>{error ?? 'This notice is no longer available.'}</Text>
          <Text style={styles.backText} onPress={() => navigation.goBack()}>
            Go back
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const commentsEnabled =
    announcement.commentsEnabled && (settings?.commentsGloballyEnabled ?? true);
  const reactionsEnabled =
    announcement.reactionsEnabled && (settings?.reactionsGloballyEnabled ?? true);
  const allowedReactions = settings?.allowedReactionTypes ?? REACTION_ORDER;

  const renderComment = (comment: Comment, isReply = false) => {
    const open = openReplies[comment.id];
    const thread = replies[comment.id] ?? [];
    return (
      <View key={comment.id} style={[styles.comment, isReply && styles.reply]}>
        <View style={styles.commentAvatar}>
          {comment.author.avatar ? (
            <Image source={{ uri: comment.author.avatar }} style={styles.commentAvatarImage} />
          ) : (
            <Text style={styles.commentAvatarText}>
              {(comment.author.realName || comment.author.username || '?').charAt(0).toUpperCase()}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.commentHead}>
            <Text style={styles.commentUser} numberOfLines={1}>
              @{comment.author.username}
            </Text>
            <Text style={styles.commentTime}>{timeAgo(comment.createdAt)}</Text>
          </View>

          {editingId === comment.id ? (
            <View style={styles.editBox}>
              <TextInput
                value={editBody}
                onChangeText={setEditBody}
                style={styles.commentInput}
                multiline
              />
              <View style={styles.editActions}>
                <Pressable
                  onPress={() => {
                    setEditingId(null);
                    setEditBody('');
                    setNewComment('');
                  }}
                >
                  <Text style={styles.actionMuted}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setNewComment(editBody);
                    void (async () => {
                      const body = editBody.trim();
                      if (!body) return;
                      setBusy('comment');
                      try {
                        const updated = await editComment(comment.id, body);
                        setComments((p) => p.map((c) => (c.id === comment.id ? { ...c, body: updated.body } : c)));
                        setReplies((p) =>
                          Object.fromEntries(
                            Object.entries(p).map(([k, v]) => [
                              k,
                              v.map((c) => (c.id === comment.id ? { ...c, body: updated.body } : c)),
                            ]),
                          ),
                        );
                        setEditingId(null);
                        setEditBody('');
                        setNewComment('');
                      } catch (err) {
                        Alert.alert('Edit failed', err instanceof Error ? err.message : 'Try again');
                      } finally {
                        setBusy(null);
                      }
                    })();
                  }}
                >
                  <Text style={styles.actionPrimary}>Save</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text style={styles.commentBody}>{comment.body}</Text>
          )}

          <View style={styles.commentActions}>
            <Pressable onPress={() => void onLikeComment(comment)} style={styles.actionBtn}>
              <Ionicons
                name={comment.likedByMe ? 'heart' : 'heart-outline'}
                size={14}
                color={comment.likedByMe ? colors.danger : colors.textFaint}
              />
              <Text style={[styles.actionText, comment.likedByMe && { color: colors.danger }]}>
                {comment.likeCount}
              </Text>
            </Pressable>

            {!isReply ? (
              <Pressable onPress={() => void loadReplies(comment.id)} style={styles.actionBtn}>
                <Ionicons name="chatbubble-outline" size={13} color={colors.textFaint} />
                <Text style={styles.actionText}>{comment.replyCount} replies</Text>
              </Pressable>
            ) : null}

            {!isReply && commentsEnabled ? (
              <Pressable
                onPress={() => {
                  setReplyTo({ id: comment.id, username: comment.author.username });
                  setEditingId(null);
                }}
                style={styles.actionBtn}
              >
                <Ionicons name="return-up-back-outline" size={14} color={colors.textFaint} />
                <Text style={styles.actionText}>Reply</Text>
              </Pressable>
            ) : null}

            {comment.isMine ? (
              <>
                {!isReply ? (
                  <Pressable
                    onPress={() => {
                      setEditingId(comment.id);
                      setEditBody(comment.body);
                    }}
                    style={styles.actionBtn}
                  >
                    <Ionicons name="create-outline" size={14} color={colors.textFaint} />
                    <Text style={styles.actionText}>Edit</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => onDeleteComment(comment)} style={styles.actionBtn}>
                  <Ionicons name="trash-outline" size={13} color={colors.danger} />
                </Pressable>
              </>
            ) : (
              <Pressable onPress={() => onReportComment(comment)} style={styles.actionBtn}>
                <Ionicons name="flag-outline" size={13} color={colors.textFaint} />
                <Text style={styles.actionText}>Report</Text>
              </Pressable>
            )}
          </View>

          {!isReply && open ? (
            <View style={styles.repliesBox}>
              {thread.length === 0 && busy === `replies-${comment.id}` ? (
                <ActivityIndicator color={colors.primaryBright} />
              ) : null}
              {thread.map((reply) => renderComment(reply, true))}
              {thread.length === 0 && busy !== `replies-${comment.id}` ? (
                <Text style={styles.noReplies}>No replies yet</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title="Notice" subtitle={announcement.categoryName || ''} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {announcement.coverImage ? (
          <Image source={{ uri: announcement.coverImage }} style={styles.cover} resizeMode="cover" />
        ) : null}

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
            <Text style={styles.categoryBadgeText}>{announcement.categoryName || announcement.categoryId}</Text>
          </View>
        </View>

        <Text style={styles.title}>{announcement.title}</Text>

        <View style={styles.authorRow}>
          <View style={styles.authorAvatar}>
            {announcement.authorAvatar ? (
              <Image source={{ uri: announcement.authorAvatar }} style={styles.authorAvatarImage} />
            ) : (
              <Ionicons
                name={announcement.authorRole === 'admin' ? 'shield-checkmark' : 'person'}
                size={16}
                color={colors.white}
              />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.authorNameRow}>
              <Text style={styles.authorName}>{announcement.authorName}</Text>
              {announcement.authorVerified ? (
                <Ionicons name="checkmark-circle" size={15} color={colors.primaryBright} />
              ) : null}
            </View>
            <Text style={styles.authorMeta}>
              {announcement.authorRole === 'admin' ? 'FFx Axis Team' : 'Official Creator'} ·{' '}
              {timeAgo(announcement.publishedAt ?? announcement.createdAt)}
            </Text>
          </View>
          <Pressable
            onPress={() => openLink('ffxaxis://community')}
            style={styles.followPill}
            accessibilityLabel="Follow"
          >
            <Text style={styles.followText}>Official</Text>
          </Pressable>
        </View>

        <Text style={styles.description}>{announcement.description}</Text>

        {/* Media gallery */}
        {announcement.media.length > 0 ? (
          <View style={styles.mediaList}>
            {announcement.media.map((item, index) => (
              <Pressable
                key={`${item.url}-${index}`}
                onPress={() => openLink(item.url)}
                style={styles.mediaItem}
              >
                {item.type === 'image' ? (
                  <Image source={{ uri: item.url }} style={styles.mediaImage} resizeMode="cover" />
                ) : (
                  <View style={styles.videoBox}>
                    <Ionicons name="play-circle" size={40} color={colors.white} />
                    <Text style={styles.videoLabel}>Video</Text>
                  </View>
                )}
                {item.caption ? <Text style={styles.mediaCaption}>{item.caption}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* External links */}
        {announcement.externalLinks.map((link) => (
          <Pressable key={link.url} onPress={() => void openLink(link.url)} style={styles.linkRow}>
            <Ionicons name="link-outline" size={16} color={colors.primaryBright} />
            <Text style={styles.linkText} numberOfLines={1}>
              {link.label} — {linkLabel(link.url)}
            </Text>
          </Pressable>
        ))}

        {/* Action / download / product buttons */}
        {[...announcement.actionButtons, ...announcement.downloadButtons, ...announcement.productLinks].map(
          (button, index) => (
            <Pressable
              key={`${button.label}-${index}`}
              onPress={() => void openLink(button.url)}
              style={[
                styles.actionButton,
                button.style === 'primary' && styles.actionButtonPrimary,
              ]}
            >
              <Ionicons
                name={
                  button.style === 'download'
                    ? 'download-outline'
                    : button.style === 'product'
                      ? 'cart-outline'
                      : 'open-outline'
                }
                size={16}
                color={button.style === 'primary' ? colors.white : colors.primaryBright}
              />
              <Text
                style={[styles.actionButtonText, button.style === 'primary' && { color: colors.white }]}
              >
                {button.label}
              </Text>
            </Pressable>
          ),
        )}

        {/* Reactions */}
        {reactionsEnabled ? (
          <View style={styles.reactionsBox}>
            <Text style={styles.sectionLabel}>Reactions</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.reactionsRow}>
              {REACTION_ORDER.filter((type) => allowedReactions.includes(type)).map((type) => {
                const meta = REACTION_LABELS[type];
                const active = myReaction === type;
                const count = announcement.reactionCounts[type] ?? 0;
                return (
                  <Pressable
                    key={type}
                    onPress={() => void onReact(type)}
                    disabled={busy === `react-${type}`}
                    style={[styles.reactionPill, active && styles.reactionPillActive]}
                  >
                    <Ionicons
                      name={meta.icon as keyof typeof Ionicons.glyphMap}
                      size={16}
                      color={active ? colors.white : colors.textMuted}
                    />
                    <Text style={[styles.reactionLabel, active && { color: colors.white }]}>{meta.label}</Text>
                    <Text style={[styles.reactionCount, active && { color: colors.white }]}>{count}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Comments */}
        <View style={styles.commentsSection}>
          <Text style={styles.sectionLabel}>Comments ({announcement.commentCount})</Text>

          {commentsEnabled ? (
            <View style={styles.composer}>
              {replyTo ? (
                <View style={styles.replyBanner}>
                  <Text style={styles.replyBannerText}>Replying to @{replyTo.username}</Text>
                  <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
                    <Ionicons name="close" size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              ) : null}
              <TextInput
                value={newComment}
                onChangeText={setNewComment}
                placeholder={replyTo ? `Reply to @${replyTo.username}…` : 'Write a comment…'}
                placeholderTextColor={colors.textFaint}
                style={styles.commentInput}
                multiline
                maxLength={1000}
              />
              <Pressable
                onPress={() => void submitComment()}
                disabled={busy === 'comment' || !newComment.trim()}
                style={[styles.postBtn, (!newComment.trim() || busy === 'comment') && { opacity: 0.5 }]}
              >
                <Text style={styles.postBtnText}>{busy === 'comment' ? 'Posting…' : 'Post'}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.commentsDisabled}>
              <Ionicons name="lock-closed-outline" size={15} color={colors.textMuted} />
              <Text style={styles.commentsDisabledText}>Comments are disabled for this notice.</Text>
            </View>
          )}

          {comments.map((comment) => renderComment(comment))}

          {comments.length === 0 ? (
            <Text style={styles.noComments}>No comments yet. Be the first to comment.</Text>
          ) : null}

          {commentCursor ? (
            <Pressable onPress={() => void loadMoreComments()} disabled={busy === 'more-comments'} style={styles.loadMore}>
              {busy === 'more-comments' ? (
                <ActivityIndicator color={colors.primaryBright} />
              ) : (
                <Text style={styles.loadMoreText}>Load more comments</Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  backText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  cover: { width: '100%', height: 190, borderRadius: radius.lg, backgroundColor: colors.surface },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  pinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 182, 72, 0.14)',
    borderRadius: radius.pill,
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
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  featuredBadgeText: { color: colors.accent, fontSize: 10, fontWeight: '800' },
  categoryBadge: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  categoryBadgeText: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  title: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800', lineHeight: 30 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  authorAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  authorAvatarImage: { width: 36, height: 36, borderRadius: 18 },
  authorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  authorName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  authorMeta: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  followPill: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.4)',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  followText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  description: { color: colors.text, fontSize: typography.body.fontSize, lineHeight: 23 },
  mediaList: { gap: spacing.md },
  mediaItem: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface },
  mediaImage: { width: '100%', height: 200 },
  videoBox: {
    width: '100%',
    height: 190,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.surfaceRaised,
  },
  videoLabel: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '700' },
  mediaCaption: { color: colors.textMuted, fontSize: typography.tiny.fontSize, padding: spacing.md },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
  },
  linkText: { flex: 1, color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '600' },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  actionButtonPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionButtonText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  reactionsBox: { gap: spacing.sm, marginTop: spacing.xs },
  sectionLabel: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  reactionsRow: { gap: spacing.sm },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  reactionPillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  reactionLabel: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  reactionCount: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  commentsSection: { gap: spacing.sm, marginTop: spacing.md },
  composer: { gap: spacing.sm, marginTop: spacing.xs },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  replyBannerText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  commentInput: {
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.small.fontSize,
    textAlignVertical: 'top',
  },
  postBtn: {
    alignSelf: 'flex-end',
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  postBtnText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  commentsDisabled: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  commentsDisabledText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  comment: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  reply: { backgroundColor: colors.surfaceRaised, marginTop: spacing.sm },
  commentAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  commentAvatarImage: { width: 32, height: 32, borderRadius: 16 },
  commentAvatarText: { color: colors.primaryBright, fontSize: 13, fontWeight: '800' },
  commentHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  commentUser: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  commentTime: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  commentBody: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 19, marginTop: 4 },
  commentActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '600' },
  actionPrimary: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  actionMuted: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '600' },
  editBox: { gap: spacing.sm, marginTop: spacing.sm },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.lg },
  repliesBox: { marginTop: spacing.xs, paddingLeft: spacing.xs },
  noReplies: { color: colors.textFaint, fontSize: typography.tiny.fontSize, paddingVertical: spacing.sm },
  noComments: { color: colors.textFaint, fontSize: typography.small.fontSize, paddingVertical: spacing.md },
  loadMore: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    marginTop: spacing.sm,
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
});
