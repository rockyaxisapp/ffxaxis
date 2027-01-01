import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useAppDialog } from '../components/AppDialog';
import { useImageViewer } from '../components/ImageViewer';
import { ChatBackground } from '../components/ChatBackground';
import { ScreenHeader } from '../components/ScreenHeader';
import { FeedPostCard, ProfileAvatar, type CommentThreadState } from '../components/feed/FeedPostCard';
import { PostComposerSheet, type MediaDraft } from '../components/feed/PostComposerSheet';
import { CATEGORY_META } from '../components/feed/feedUi';
import { useAuth } from '../hooks/useAuth';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import type { MainStackParamList } from '../navigation/types';
import {
  FEED_PAGE_SIZE,
  addFeedComment,
  createFeedPost,
  deleteFeedPost,
  fetchFeedCommentReplies,
  fetchFeedComments,
  fetchFeedPosts,
  toggleFeedPostLike,
  updateFeedPost,
  uploadFeedMedia,
} from '../services/feedService';
import { createPrivateConversation } from '../services/chatService';
import {
  FEED_CATEGORY_IDS,
  FEED_CATEGORY_LABELS,
  type FeedAttachment,
  type FeedCategoryId,
  type FeedComment,
  type FeedPost,
  type FeedScope,
} from '../types/feed';
import { colors, radius, spacing, typography } from '../theme/tokens';

type Nav = NativeStackNavigationProp<MainStackParamList, 'PostsFeed'>;
type FeedRoute = RouteProp<MainStackParamList, 'PostsFeed'>;

function emptyThreadState(): CommentThreadState {
  return { replies: {}, open: {}, loading: {}, error: {}, replyingTo: null, replyDraft: '', replyError: null, replySending: false };
}

export default function PostsFeedScreen() {
  const stackNavigation = useNavigation<Nav>();
  const route = useRoute<FeedRoute>();
  // The screen is mounted both as a main tab ("Gaming Posts") and as a pushed stack screen
  // (from the Advanced menu). A tab root has no parent stack navigator, so there is no back.
  const navState = (stackNavigation as unknown as {
    getState?: () => { type?: string } | undefined;
  }).getState?.();
  const inTab = (navState?.type ?? '') === 'tab';
  const { profile } = useAuth();
  const { showDialog } = useAppDialog();
  const imageViewer = useImageViewer();
  const { width: screenWidth } = useWindowDimensions();
  const mediaWidth = Math.max(220, Math.min(screenWidth - 72, 400));

  // Feed / filter state
  const [scope, setScope] = useState<FeedScope>(route.params?.initialScope === 'mine' ? 'mine' : 'all');
  const [category, setCategory] = useState<FeedCategoryId | null>(null);
  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebouncedValue(searchText.trim(), 350);

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Composer sheet (shared for create + edit)
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetMode, setSheetMode] = useState<'create' | 'edit'>('create');
  const [editingPost, setEditingPost] = useState<FeedPost | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);

  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  // Comments state
  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [commentsTotal, setCommentsTotal] = useState(0);
  const [commentCursor, setCommentCursor] = useState<string | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [loadingOlderComments, setLoadingOlderComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [thread, setThread] = useState<CommentThreadState>(emptyThreadState());

  const feedRequestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const lastLoadedFeedRef = useRef<{ key: string; at: number } | null>(null);

  const loadFeed = useCallback(
    async (refresh = false) => {
      const key = `${scope}|${category ?? ''}|${debouncedSearch}`;
      const lastLoaded = lastLoadedFeedRef.current;
      if (!refresh && lastLoaded?.key === key && Date.now() - lastLoaded.at < 30_000) return;
      const requestId = ++feedRequestRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setFeedError(null);
      try {
        const pageData = await fetchFeedPosts({
          scope,
          category: category ?? undefined,
          q: debouncedSearch || undefined,
          limit: FEED_PAGE_SIZE,
        }, undefined, refresh);
        if (requestId !== feedRequestRef.current) return;
        setPosts(pageData.items);
        setNextCursor(pageData.nextCursor);
        setTotal(pageData.total);
        setHasMore(pageData.hasMore || Boolean(pageData.nextCursor));
        lastLoadedFeedRef.current = { key, at: Date.now() };
      } catch (error) {
        if (requestId !== feedRequestRef.current) return;
        setFeedError(error instanceof Error ? error.message : 'Could not load the feed.');
      } finally {
        if (requestId === feedRequestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [scope, category, debouncedSearch],
  );

  // Reload whenever a filter changes and whenever the screen regains focus.
  useFocusEffect(
    useCallback(() => {
      void loadFeed();
    }, [loadFeed]),
  );

  const loadMorePosts = async () => {
    if (!nextCursor || loadingMoreRef.current || loading) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setFeedError(null);
    try {
      const pageData = await fetchFeedPosts(
        {
          scope,
          category: category ?? undefined,
          q: debouncedSearch || undefined,
          limit: FEED_PAGE_SIZE,
        },
        nextCursor,
      );
      setPosts((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...pageData.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(pageData.nextCursor);
      setHasMore(pageData.hasMore || Boolean(pageData.nextCursor));
      setTotal(pageData.total);
    } catch (error) {
      setFeedError(error instanceof Error ? error.message : 'Could not load more posts.');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };



const uploadDrafts = async (drafts: MediaDraft[]): Promise<FeedAttachment[]> => {
  const result: FeedAttachment[] = [];
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index]!;
    if (draft.attachment) {
      result.push(draft.attachment);
      continue;
    }
    setUploadStatus(`Uploading ${index + 1} of ${drafts.length}...`);
    result.push(
      await uploadFeedMedia({ uri: draft.uri, name: draft.name, type: draft.mimeType }),
    );
  }
  return result;
};

const openCreate = () => {
  setSheetMode('create');
  setEditingPost(null);
  setComposerError(null);
  setUploadStatus('');
  setSheetVisible(true);
};

const startEditing = (post: FeedPost) => {
  setSheetMode('edit');
  setEditingPost(post);
  setComposerError(null);
  setUploadStatus('');
  setOpenCommentsFor(null);
  setSheetVisible(true);
};

const closeSheet = () => {
  if (busy) return;
  setSheetVisible(false);
  setComposerError(null);
  setUploadStatus('');
};

const submitSheet = async (payload: {
  title: string;
  description: string;
  category: FeedCategoryId;
  isPrivate: boolean;
  media: MediaDraft[];
}) => {
  setBusy(true);
  setComposerError(null);
  setNotice(null);
  try {
    const attachments = await uploadDrafts(payload.media);

    if (sheetMode === 'edit' && editingPost) {
      setUploadStatus('Saving changes...');
      const updated = await updateFeedPost(editingPost.id, {
        title: payload.title,
        description: payload.description,
        category: payload.category,
        isPrivate: payload.isPrivate,
        attachments,
      });
      setSheetVisible(false);
      setNotice(updated.isPrivate ? 'Post updated  -  only you can see it now.' : 'Post updated.');
      void loadFeed(true);
      return;
    }

    setUploadStatus('Publishing your post...');
    const result = await createFeedPost({
      title: payload.title,
      description: payload.description,
      category: payload.category,
      isPrivate: payload.isPrivate,
      attachments,
    });
    setSheetVisible(false);
    setNotice(
      result.post.isPrivate
        ? 'Private post saved  -  find it under My Posts.'
        : 'Your post is live in the feed.',
    );
    // Show the new post right away, then sync counts with the server.
    setPosts((current) =>
      scope === 'all' && result.post.isPrivate
        ? current
        : [result.post, ...current.filter((item) => item.id !== result.post.id)],
    );
    void loadFeed(true);
  } catch (error) {
    setComposerError(error instanceof Error ? error.message : 'Could not save your post.');
  } finally {
    setBusy(false);
    setUploadStatus('');
  }
};

const togglePrivate = async (post: FeedPost) => {
  if (mutating) return;
  setMutating(true);
  try {
    const updated = await updateFeedPost(post.id, { isPrivate: !post.isPrivate });
    setPosts((current) =>
      current.map((item) =>
        item.id === updated.id ? { ...updated, likedByMe: item.likedByMe } : item,
      ),
    );
    setNotice(updated.isPrivate ? 'Post is now private  -  only you can see it.' : 'Post is now public.');
    // Made private while browsing "For You"  ->  it no longer belongs in this tab.
    if (scope === 'all' && updated.isPrivate) {
      setPosts((current) => current.filter((item) => item.id !== updated.id));
    }
    void loadFeed(true);
  } catch (error) {
    showDialog('Could not update privacy', error instanceof Error ? error.message : 'Try again.');
  } finally {
    setMutating(false);
  }
};

const confirmDelete = (post: FeedPost) => {
  showDialog(
    'Delete post?',
    'This removes the post, its media references and all comments permanently.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setMutating(true);
          void deleteFeedPost(post.id)
            .then(() => {
              setPosts((current) => current.filter((item) => item.id !== post.id));
              if (openCommentsFor === post.id) setOpenCommentsFor(null);
              setNotice('Post deleted.');
              void loadFeed(true);
            })
            .catch((error: unknown) => {
              showDialog('Could not delete post', error instanceof Error ? error.message : 'Try again.');
            })
            .finally(() => setMutating(false));
        },
      },
    ],
  );
};

const onLike = async (post: FeedPost) => {
  if (likeBusyId) return;
  setLikeBusyId(post.id);
  try {
    const result = await toggleFeedPostLike(post.id);
    setPosts((current) =>
      current.map((item) =>
        item.id === post.id ? { ...item, likedByMe: result.liked, likeCount: result.likeCount } : item,
      ),
    );
  } catch (error) {
    showDialog('Could not update like', error instanceof Error ? error.message : 'Try again.');
  } finally {
    setLikeBusyId(null);
  }
};

/* ---------------- Comments + replies ---------------- */

const resetThread = () => setThread(emptyThreadState());

const toggleComments = async (postId: string) => {
  if (openCommentsFor === postId) {
    setOpenCommentsFor(null);
    setComments([]);
    setCommentCursor(null);
    resetThread();
    return;
  }
  setOpenCommentsFor(postId);
  setComments([]);
  setCommentCursor(null);
  setCommentError(null);
  resetThread();
  setCommentsLoading(true);
  try {
    const pageData = await fetchFeedComments(postId);
    setComments(pageData.items);
    setCommentsTotal(pageData.total);
    setCommentCursor(pageData.nextCursor);
  } catch (error) {
    setCommentError(error instanceof Error ? error.message : 'Could not load comments.');
  } finally {
    setCommentsLoading(false);
  }
};

const loadOlderComments = async () => {
  if (!openCommentsFor || !commentCursor || loadingOlderComments) return;
  setLoadingOlderComments(true);
  setCommentError(null);
  try {
    const pageData = await fetchFeedComments(openCommentsFor, commentCursor);
    setComments((current) => [...pageData.items, ...current]);
    setCommentCursor(pageData.nextCursor);
  } catch (error) {
    setCommentError(error instanceof Error ? error.message : 'Could not load older comments.');
  } finally {
    setLoadingOlderComments(false);
  }
};

const submitComment = async () => {
  const body = commentDraft.trim();
  if (!openCommentsFor || !body || commentSending) return;
  setCommentSending(true);
  setCommentError(null);
  try {
    const { comment } = await addFeedComment(openCommentsFor, body);
    setComments((current) => [...current, comment]);
    setCommentsTotal((n) => n + 1);
    setCommentDraft('');
    setPosts((current) =>
      current.map((post) =>
        post.id === openCommentsFor ? { ...post, commentCount: post.commentCount + 1 } : post,
      ),
    );
  } catch (error) {
    setCommentError(error instanceof Error ? error.message : 'Could not add comment.');
  } finally {
    setCommentSending(false);
  }
};

const loadReplies = useCallback(async (postId: string, commentId: string) => {
  setThread((t) => ({ ...t, loading: { ...t.loading, [commentId]: true }, error: { ...t.error, [commentId]: null } }));
  try {
    const replies = await fetchFeedCommentReplies(postId, commentId);
    setThread((t) => ({ ...t, replies: { ...t.replies, [commentId]: replies } }));
  } catch (error) {
    setThread((t) => ({
      ...t,
      error: { ...t.error, [commentId]: error instanceof Error ? error.message : 'Could not load replies.' },
    }));
  } finally {
    setThread((t) => ({ ...t, loading: { ...t.loading, [commentId]: false } }));
  }
}, []);

const toggleReplies = (commentId: string) => {
  const postId = openCommentsFor;
  if (!postId) return;
  const isOpen = thread.open[commentId] === true;
  if (isOpen) {
    setThread((t) => ({
      ...t,
      open: { ...t.open, [commentId]: false },
      replyingTo: t.replyingTo === commentId ? null : t.replyingTo,
      replyError: t.replyingTo === commentId ? null : t.replyError,
    }));
    return;
  }
  setThread((t) => ({ ...t, open: { ...t.open, [commentId]: true }, replyError: null }));
  // Load once; subsequent opens use the cached replies (no extra reads).
  if (!thread.replies[commentId] || thread.error[commentId]) {
    void loadReplies(postId, commentId);
  }
};

const startReply = (commentId: string) => {
  setThread((t) => ({ ...t, replyingTo: commentId, replyDraft: '', replyError: null }));
};

const cancelReply = () => setThread((t) => ({ ...t, replyingTo: null, replyDraft: '', replyError: null }));

const submitReply = async (commentId: string) => {
  const postId = openCommentsFor;
  const body = thread.replyDraft.trim();
  if (!postId || !body || thread.replySending) return;
  setThread((t) => ({ ...t, replySending: true, replyError: null }));
  try {
    const { comment: reply, parentReplyCount } = await addFeedComment(postId, body, commentId);
    setThread((t) => ({
      ...t,
      replySending: false,
      replyingTo: null,
      replyDraft: '',
      replyError: null,
      open: { ...t.open, [commentId]: true },
      replies: { ...t.replies, [commentId]: [...(t.replies[commentId] ?? []), reply] },
    }));
    setComments((current) =>
      current.map((c) =>
        c.id === commentId
          ? { ...c, replyCount: parentReplyCount ?? c.replyCount + 1 }
          : c,
      ),
    );
    setCommentsTotal((n) => n + 1);
    setPosts((current) =>
      current.map((post) =>
        post.id === postId ? { ...post, commentCount: post.commentCount + 1 } : post,
      ),
    );
  } catch (error) {
    setThread((t) => ({
      ...t,
      replySending: false,
      replyError: error instanceof Error ? error.message : 'Could not post reply.',
    }));
  }
};

/* ---------------- Navigation / helpers ---------------- */

const openProfile = (uid: string) => stackNavigation.navigate('PublicProfile', { uid });

const messageAuthor = async (post: FeedPost) => {
  setFeedError(null);
  try {
    const conversation = await createPrivateConversation(post.authorId);
    stackNavigation.navigate('Conversation', {
      conversationId: conversation.conversationId,
      title: post.authorName,
      otherUserId: post.authorId,
      otherUserAvatar: post.authorAvatarUrl || undefined,
      isGroup: false,
    });
  } catch (error) {
    showDialog('Could not start chat', error instanceof Error ? error.message : 'Try again.');
  }
};

const openMedia = async (url: string) => {
  // Images open in the in-app viewer instead of the browser; non-images still link.
  const isImage = /\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(url) || /res\.cloudinary\.com\/.*\/image\//i.test(url);
  if (isImage) {
    imageViewer.open(url, 'Photo');
    return;
  }
  try {
    await Linking.openURL(url);
  } catch (error) {
    showDialog('Could not open media', error instanceof Error ? error.message : 'Try again.');
  }
};

const hasActiveFilters = Boolean(category || searchText.trim());
const clearFilters = () => {
  setCategory(null);
  setSearchText('');
};

const ownName = profile?.realName || profile?.username || 'Your profile';

return (
  <>
  <ChatBackground>
    <SafeAreaView style={styles.root} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadFeed(true)}
              tintColor={colors.primaryBright}
            />
          }
        >
          <ScreenHeader
            title="Gaming Posts"
            subtitle="Share Your Moments Together!"
            leadingIcon="game-controller-outline"
            showSignOut={false}
            brandedHeader
            insideScrollView
            hideBrandedTrailing
            brandedBackAction={
              inTab
                ? undefined
                : {
                    onPress: () => stackNavigation.goBack(),
                    accessibilityLabel: 'Go back',
                  }
            }
          />
          {/* Quick composer bar */}
          <Pressable
            onPress={openCreate}
            style={({ pressed }) => [styles.quickComposer, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Start a post"
          >
            <ProfileAvatar imageUrl={profile?.profileImageUrl} name={ownName} size={36} />
            <View style={styles.quickComposerCopy}>
              <Text style={styles.quickComposerPlaceholder}>What&apos;s on your mind, gamer?</Text>
              <Text style={styles.quickComposerHint}>Posts stay live until you delete or make them private</Text>
            </View>
            <View style={styles.quickComposerIcon}>
              <Ionicons name="add" size={19} color={colors.white} />
            </View>
          </Pressable>

          {/* Tabs: For You / My Posts */}
          <View style={styles.scopeTabs}>
            {(
              [
                { id: 'all' as FeedScope, label: 'For You', icon: 'sparkles-outline' as const },
                { id: 'mine' as FeedScope, label: 'My Posts', icon: 'person-outline' as const },
              ]
            ).map((tab) => {
              const active = scope === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setScope(tab.id)}
                  style={[styles.scopeTab, active && styles.scopeTabActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons name={tab.icon} size={14} color={active ? colors.white : colors.textMuted} />
                  <Text style={[styles.scopeTabText, active && styles.scopeTabTextActive]} numberOfLines={1}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Search */}
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color={colors.textMuted} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search posts"
              placeholderTextColor={colors.textFaint}
              style={styles.searchInput}
              maxLength={80}
              returnKeyType="search"
              accessibilityLabel="Search posts"
            />
            {searchText ? (
              <Pressable onPress={() => setSearchText('')} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={17} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {/* Category chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipStrip}>
            <Pressable
              onPress={() => setCategory(null)}
              style={[styles.chip, !category && styles.chipAllActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: !category }}
              accessibilityLabel="All categories"
            >
              <Text style={[styles.chipText, !category && { color: colors.primaryBright }]}>All</Text>
            </Pressable>
            {FEED_CATEGORY_IDS.map((id) => {
              const meta = CATEGORY_META[id];
              const active = category === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => setCategory(active ? null : id)}
                  style={[styles.chip, active && { backgroundColor: meta.tint, borderColor: meta.color }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={FEED_CATEGORY_LABELS[id]}
                >
                  <Ionicons name={meta.icon} size={13} color={active ? meta.color : colors.textMuted} />
                  <Text style={[styles.chipText, active && { color: meta.color }]}>
                    {FEED_CATEGORY_LABELS[id]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {notice ? (
            <View style={styles.notice}>
              <Ionicons name="checkmark-circle" size={17} color={colors.success} />
              <Text style={styles.noticeText}>{notice}</Text>
              <Pressable onPress={() => setNotice(null)} accessibilityRole="button" accessibilityLabel="Dismiss notice">
                <Ionicons name="close" size={15} color={colors.success} />
              </Pressable>
            </View>
          ) : null}
          {feedError ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{feedError}</Text>
              <Pressable onPress={() => void loadFeed(true)} style={styles.retryButton}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Feed list */}
          {loading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={colors.primaryBright} />
              <Text style={styles.mutedText}>Loading posts...</Text>
            </View>
          ) : posts.length === 0 && !feedError ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name={hasActiveFilters ? 'search-outline' : 'chatbubbles-outline'}
                  size={26}
                  color={colors.primaryBright}
                />
              </View>
              <Text style={styles.emptyTitle}>
                {scope === 'mine'
                  ? hasActiveFilters
                    ? 'No posts match your search'
                    : 'You have not posted yet'
                  : hasActiveFilters
                    ? 'No posts match your search'
                    : 'Your feed starts here'}
              </Text>
              <Text style={[styles.mutedText, { textAlign: 'center' }]}>
                {scope === 'mine'
                  ? 'Share your first post  -  it stays live until you delete it or make it private.'
                  : hasActiveFilters
                    ? 'Try a different keyword or category.'
                    : 'Be the first to share something with the community.'}
              </Text>
              {hasActiveFilters ? (
                <Pressable onPress={clearFilters} style={styles.emptyButton}>
                  <Text style={styles.emptyButtonText}>Clear search</Text>
                </Pressable>
              ) : (
                <Pressable onPress={openCreate} style={styles.emptyButton}>
                  <Text style={styles.emptyButtonText}>Create a post</Text>
                </Pressable>
              )}
            </View>
          ) : (
            posts.map((post) => (
              <FeedPostCard
                key={post.id}
                post={post}
                currentUid={profile?.uid}
                currentUserName={ownName}
                currentUserAvatarUrl={profile?.profileImageUrl}
                mediaWidth={mediaWidth}
                commentsOpen={openCommentsFor === post.id}
                comments={comments}
                commentsTotal={commentsTotal}
                commentCursor={commentCursor}
                commentsLoading={commentsLoading}
                loadingOlderComments={loadingOlderComments}
                commentDraft={commentDraft}
                commentSending={commentSending}
                commentError={commentError}
                thread={thread}
                likeBusy={likeBusyId === post.id}
                mutating={mutating}
                onLike={() => void onLike(post)}
                onToggleComments={() => void toggleComments(post.id)}
                onLoadOlderComments={() => void loadOlderComments()}
                onCommentDraftChange={setCommentDraft}
                onSubmitComment={() => void submitComment()}
                onToggleReplies={toggleReplies}
                onStartReply={startReply}
                onCancelReply={cancelReply}
                onReplyDraftChange={(value) => setThread((t) => ({ ...t, replyDraft: value, replyError: null }))}
                onSubmitReply={(commentId) => void submitReply(commentId)}
                onMessageAuthor={() => void messageAuthor(post)}
                onOpenProfile={openProfile}
                onOpenMedia={(url) => void openMedia(url)}
                onEdit={() => startEditing(post)}
                onDelete={() => confirmDelete(post)}
                onTogglePrivate={() => void togglePrivate(post)}
              />
            ))
          )}

          {/* Pagination footer */}
          {!loading && posts.length > 0 ? (
            <View style={styles.pager}>
              <Text style={styles.pagerSummary}>
                Showing {posts.length}{total > posts.length ? ` of ${total}` : ''} {total === 1 ? 'post' : 'posts'}
              </Text>
              {hasMore && nextCursor ? (
                <Pressable
                  onPress={() => void loadMorePosts()}
                  disabled={loadingMore}
                  style={({ pressed }) => [
                    styles.loadMoreButton,
                    pressed && styles.pressed,
                    loadingMore && styles.buttonDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Load next page of posts"
                >
                  {loadingMore ? (
                    <ActivityIndicator size="small" color={colors.primaryBright} />
                  ) : (
                    <Ionicons name="chevron-down-circle-outline" size={18} color={colors.primaryBright} />
                  )}
                  <Text style={styles.loadMoreText}>{loadingMore ? 'Loading...' : 'Load more posts'}</Text>
                </Pressable>
              ) : (
                <View style={styles.endOfFeed}>
                  <Ionicons name="checkmark-done-outline" size={15} color={colors.textFaint} />
                  <Text style={styles.endOfFeedText}>You&apos;re all caught up</Text>
                </View>
              )}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <PostComposerSheet
        key={`${sheetMode}-${editingPost?.id ?? 'new'}-${sheetVisible ? 'open' : 'closed'}`}
        visible={sheetVisible}
        mode={sheetMode}
        post={editingPost}
        authorName={ownName}
        authorAvatarUrl={profile?.profileImageUrl}
        busy={busy}
        statusText={uploadStatus}
        error={composerError}
        onClose={closeSheet}
        onSubmit={(payload) => void submitSheet(payload)}
      />
    </SafeAreaView>
  </ChatBackground>
  {imageViewer.modal}
</>
);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },

  quickComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    paddingLeft: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: 'rgba(10, 20, 34, 0.94)',
  },
  quickComposerCopy: { flex: 1, gap: 1 },
  quickComposerPlaceholder: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  quickComposerHint: { color: colors.textFaint, fontSize: 10, fontWeight: '600' },
  quickComposerIcon: { width: 36, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },

  scopeTabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(10, 14, 22, 0.9)',
  },
  scopeTab: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radius.md, paddingHorizontal: 6 },
  scopeTabActive: { backgroundColor: colors.primary },
  scopeTabText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  scopeTabTextActive: { color: colors.white },

  searchBox: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.small.fontSize, paddingVertical: 0 },

  chipStrip: { gap: spacing.sm, paddingRight: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(20, 26, 37, 0.9)',
  },
  chipAllActive: { backgroundColor: colors.primarySoft, borderColor: 'rgba(56, 182, 255, 0.45)' },
  chipText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },

  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: 'rgba(47, 224, 140, 0.1)' },
  noticeText: { flex: 1, color: colors.success, fontSize: typography.small.fontSize, fontWeight: '700' },
  errorCard: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255,77,106,0.28)', backgroundColor: 'rgba(255,77,106,0.08)' },
  retryButton: { alignSelf: 'flex-start', paddingVertical: spacing.xs },
  retryText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  errorText: { color: colors.danger, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  mutedText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },

  loadingState: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
  emptyState: { alignItems: 'center', gap: spacing.sm, padding: spacing.xxl, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: 'rgba(13,17,25,0.92)' },
  emptyIcon: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.primarySoft },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  emptyButton: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary, marginTop: spacing.xs },
  emptyButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },

  pager: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  pagerSummary: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  loadMoreButton: {
    width: '100%',
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.3)',
    backgroundColor: 'rgba(13,17,25,0.92)',
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  endOfFeed: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  endOfFeedText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  buttonDisabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
});
