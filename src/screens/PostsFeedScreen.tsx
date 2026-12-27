import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useAppDialog } from '../components/AppDialog';
import { ChatBackground } from '../components/ChatBackground';
import { ScreenHeader } from '../components/ScreenHeader';
import { useAuth } from '../hooks/useAuth';
import type { MainStackParamList } from '../navigation/types';
import { addFeedComment, createFeedPost, fetchFeedComments, fetchFeedPosts, toggleFeedPostLike, uploadFeedMedia } from '../services/feedService';
import { createPrivateConversation } from '../services/chatService';
import type { FeedAttachment, FeedComment, FeedPost } from '../types/feed';
import { colors, radius, spacing, typography } from '../theme/tokens';

type Nav = NativeStackNavigationProp<MainStackParamList, 'PostsFeed'>;
const MAX_ATTACHMENTS = 4;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

function mediaType(asset: ImagePicker.ImagePickerAsset): 'image' | 'video' {
  return asset.type === 'video' || (asset.mimeType ?? '').startsWith('video/') ? 'video' : 'image';
}

function assetName(asset: ImagePicker.ImagePickerAsset): string {
  return asset.fileName || `${mediaType(asset)} attachment`;
}

function formatTime(value: string | null): string {
  if (!value) return 'Just now';
  const date = new Date(value);
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function timeRemaining(value: string | null): string {
  if (!value) return '24h post';
  const milliseconds = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return 'Expiring';
  const hours = Math.floor(milliseconds / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.ceil(milliseconds / 60_000))}m left`;
  return `${hours}h left`;
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes < 1) return '';
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ProfileAvatar({
  imageUrl,
  name,
  size = 42,
}: {
  imageUrl?: string | null;
  name?: string | null;
  size?: number;
}) {
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
        !imageUrl && styles.avatarFallback,
      ]}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={{ width: size, height: size }} />
      ) : (
        <Text style={styles.avatarInitial}>{(name || 'P').charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

function FeedMedia({
  attachment,
  width,
  onOpen,
}: {
  attachment: FeedAttachment;
  width: number;
  onOpen: (url: string) => void;
}) {
  if (attachment.type === 'image') {
    return (
      <Image
        source={{ uri: attachment.url }}
        style={[styles.feedImage, { width }]}
        resizeMode="cover"
        accessibilityLabel={attachment.name}
      />
    );
  }
  return (
    <Pressable onPress={() => onOpen(attachment.url)} accessibilityRole="button" accessibilityLabel="Open video">
      <View style={[styles.videoTile, { width }]}>
        <View style={styles.videoPlay}>
          <Ionicons name="play" size={22} color={colors.white} />
        </View>
        <Text style={styles.videoTitle} numberOfLines={1}>{attachment.name}</Text>
        <Text style={styles.videoHint}>Tap to watch video</Text>
      </View>
    </Pressable>
  );
}

export default function PostsFeedScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const { showDialog } = useAppDialog();
  const { width: screenWidth } = useWindowDimensions();
  const mediaWidth = Math.max(220, Math.min(screenWidth - 80, 380));

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [canPost, setCanPost] = useState(true);
  const [nextPostAt, setNextPostAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [posting, setPosting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);

  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [comments, setComments] = useState<FeedComment[]>([]);
  const [commentCursor, setCommentCursor] = useState<string | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [loadingOlderComments, setLoadingOlderComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSending, setCommentSending] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  const loadFeed = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setFeedError(null);
    try {
      const page = await fetchFeedPosts();
      setPosts(page.items);
      setCursor(page.nextCursor);
      setCanPost(page.canPost);
      setNextPostAt(page.nextPostAt);
    } catch (error) {
      setFeedError(error instanceof Error ? error.message : 'Could not load the feed.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadFeed();
    }, [loadFeed]),
  );

  const loadMorePosts = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setFeedError(null);
    try {
      const page = await fetchFeedPosts(cursor);
      setPosts((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
      setCanPost(page.canPost);
      setNextPostAt(page.nextPostAt);
    } catch (error) {
      setFeedError(error instanceof Error ? error.message : 'Could not load more posts.');
    } finally {
      setLoadingMore(false);
    }
  };

  const pickMedia = async () => {
    if (selectedMedia.length >= MAX_ATTACHMENTS) return;
    setComposerError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setComposerError('Allow photo library access to attach media.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - selectedMedia.length,
        quality: 0.8,
      });
      if (result.canceled) return;
      const valid = result.assets.filter((asset) => (asset.fileSize ?? 0) <= MAX_MEDIA_BYTES);
      if (valid.length < result.assets.length) {
        setComposerError('Each photo or video must be 25 MB or smaller.');
      }
      setSelectedMedia((current) => [...current, ...valid].slice(0, MAX_ATTACHMENTS));
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : 'Could not open your media library.');
    }
  };

  const submitPost = async () => {
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    if (!trimmedTitle || !trimmedDescription) {
      setComposerError('Add a title and description before posting.');
      return;
    }
    if (!canPost) {
      setComposerError('You can create another post after your 24-hour limit ends.');
      return;
    }
    setPosting(true);
    setComposerError(null);
    setNotice(null);
    try {
      const attachments: FeedAttachment[] = [];
      for (let index = 0; index < selectedMedia.length; index += 1) {
        const asset = selectedMedia[index]!;
        setUploadStatus(`Uploading ${index + 1} of ${selectedMedia.length}…`);
        attachments.push(await uploadFeedMedia({
          uri: asset.uri,
          name: assetName(asset),
          type: asset.mimeType ?? (mediaType(asset) === 'video' ? 'video/mp4' : 'image/jpeg'),
        }));
      }
      setUploadStatus('Publishing your post…');
      const result = await createFeedPost({
        title: trimmedTitle,
        description: trimmedDescription,
        attachments,
      });
      setPosts((current) => [result.post, ...current.filter((post) => post.id !== result.post.id)]);
      setCanPost(false);
      setNextPostAt(result.nextPostAt);
      setTitle('');
      setDescription('');
      setSelectedMedia([]);
      setComposerOpen(false);
      setNotice('Your post is live in the feed for 24 hours.');
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : 'Could not publish your post.');
      if (error instanceof Error && error.message.toLowerCase().includes('24-hour')) {
        void loadFeed(true);
      }
    } finally {
      setPosting(false);
      setUploadStatus('');
    }
  };

  const onLike = async (post: FeedPost) => {
    if (likeBusyId) return;
    setLikeBusyId(post.id);
    try {
      const result = await toggleFeedPostLike(post.id);
      setPosts((current) => current.map((item) =>
        item.id === post.id ? { ...item, likedByMe: result.liked, likeCount: result.likeCount } : item,
      ));
    } catch (error) {
      showDialog('Could not update like', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setLikeBusyId(null);
    }
  };

  const toggleComments = async (postId: string) => {
    if (openCommentsFor === postId) {
      setOpenCommentsFor(null);
      setComments([]);
      setCommentCursor(null);
      return;
    }
    setOpenCommentsFor(postId);
    setComments([]);
    setCommentCursor(null);
    setCommentError(null);
    setCommentsLoading(true);
    try {
      const page = await fetchFeedComments(postId);
      setComments(page.items);
      setCommentCursor(page.nextCursor);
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
      const page = await fetchFeedComments(openCommentsFor, commentCursor);
      setComments((current) => [...page.items, ...current]);
      setCommentCursor(page.nextCursor);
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
      const comment = await addFeedComment(openCommentsFor, body);
      setComments((current) => [...current, comment]);
      setCommentDraft('');
      setPosts((current) => current.map((post) =>
        post.id === openCommentsFor ? { ...post, commentCount: post.commentCount + 1 } : post,
      ));
    } catch (error) {
      setCommentError(error instanceof Error ? error.message : 'Could not add comment.');
    } finally {
      setCommentSending(false);
    }
  };

  const openProfile = (uid: string) => navigation.navigate('PublicProfile', { uid });

  const messageAuthor = async (post: FeedPost) => {
    setFeedError(null);
    try {
      const conversation = await createPrivateConversation(post.authorId);
      navigation.navigate('Conversation', {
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
    try {
      await Linking.openURL(url);
    } catch (error) {
      showDialog('Could not open video', error instanceof Error ? error.message : 'Try again.');
    }
  };

  const openComposer = () => {
    if (!canPost) {
      const next = nextPostAt ? new Date(nextPostAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'later';
      showDialog('Daily post limit', `You can share another post after ${next}.`);
      return;
    }
    setComposerError(null);
    setComposerOpen((current) => !current);
  };

  const ownName = profile?.realName || profile?.username || 'Your profile';

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader
          title="Posts Feed"
          subtitle="Share with the FFx Axis community"
          leadingIcon="newspaper-outline"
          showSignOut={false}
          brandedHeader
          brandedBackAction={{
            onPress: () => navigation.goBack(),
            accessibilityLabel: 'Go back',
          }}
          brandedAction={{
            icon: !canPost ? 'time-outline' : composerOpen ? 'close-outline' : 'create-outline',
            onPress: openComposer,
            accessibilityLabel: !canPost ? 'Post limit reached' : composerOpen ? 'Close post composer' : 'Create a post',
          }}
        />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadFeed(true)} tintColor={colors.primaryBright} />}
          >
            <View style={styles.feedIntro}>
              <View style={styles.introBadge}>
                <Ionicons name="time-outline" size={16} color={colors.primaryBright} />
                <Text style={styles.introBadgeText}>24-hour posts</Text>
              </View>
              <Text style={styles.introText}>
                Share gaming moments, ideas, tips, or anything with the community.
              </Text>
              <View style={styles.postLimitRow}>
                <Ionicons name={canPost ? 'checkmark-circle-outline' : 'hourglass-outline'} size={15} color={canPost ? colors.success : colors.warning} />
                <Text style={[styles.postLimitText, !canPost && styles.postLimitWaiting]}>
                  {canPost
                    ? 'You can share one post now'
                    : `Next post ${nextPostAt ? `at ${new Date(nextPostAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'available soon'}`}
                </Text>
              </View>
            </View>

            {notice ? (
              <View style={styles.notice}>
                <Ionicons name="checkmark-circle" size={17} color={colors.success} />
                <Text style={styles.noticeText}>{notice}</Text>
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

            {composerOpen ? (
              <View style={styles.composer}>
                <View style={styles.composerHeading}>
                  <ProfileAvatar imageUrl={profile?.profileImageUrl} name={ownName} size={38} />
                  <View style={styles.composerCopy}>
                    <Text style={styles.composerTitle}>Create a post</Text>
                    <Text style={styles.mutedText}>Your post will be visible for 24 hours.</Text>
                  </View>
                </View>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder="Post title"
                  placeholderTextColor={colors.textFaint}
                  style={styles.titleInput}
                  maxLength={120}
                  editable={!posting}
                />
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="What would you like to share?"
                  placeholderTextColor={colors.textFaint}
                  style={styles.descriptionInput}
                  multiline
                  maxLength={3000}
                  textAlignVertical="top"
                  editable={!posting}
                />
                <View style={styles.mediaActionRow}>
                  <Text style={styles.mutedText}>Add up to 4 photos or videos</Text>
                  <Pressable
                    onPress={() => void pickMedia()}
                    disabled={posting || selectedMedia.length >= MAX_ATTACHMENTS}
                    style={styles.attachButton}
                    accessibilityRole="button"
                    accessibilityLabel="Add photos or videos"
                  >
                    <Ionicons name="image-outline" size={17} color={colors.primaryBright} />
                    <Text style={styles.attachText}>Add media</Text>
                  </Pressable>
                </View>
                {selectedMedia.map((asset, index) => (
                  <View key={`${asset.uri}-${index}`} style={styles.selectedMedia}>
                    {mediaType(asset) === 'image' ? (
                      <Image source={{ uri: asset.uri }} style={styles.selectedThumb} />
                    ) : (
                      <View style={[styles.selectedThumb, styles.selectedVideo]}>
                        <Ionicons name="videocam-outline" size={20} color={colors.primaryBright} />
                      </View>
                    )}
                    <View style={styles.selectedCopy}>
                      <Text style={styles.selectedName} numberOfLines={1}>{assetName(asset)}</Text>
                      <Text style={styles.mutedText}>{formatSize(asset.fileSize)}</Text>
                    </View>
                    <Pressable
                      onPress={() => setSelectedMedia((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${assetName(asset)}`}
                    >
                      <Ionicons name="close-circle" size={22} color={colors.danger} />
                    </Pressable>
                  </View>
                ))}
                {composerError ? <Text style={styles.errorText}>{composerError}</Text> : null}
                {uploadStatus ? <Text style={styles.uploadText}>{uploadStatus}</Text> : null}
                <Pressable
                  onPress={() => void submitPost()}
                  disabled={posting}
                  style={({ pressed }) => [styles.publishButton, pressed && !posting && styles.pressed, posting && styles.buttonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Publish post"
                >
                  {posting ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="send-outline" size={17} color={colors.white} />}
                  <Text style={styles.publishText}>{posting ? 'Publishing…' : 'Share post'}</Text>
                </Pressable>
              </View>
            ) : null}

            {loading ? (
              <View style={styles.loadingState}>
                <ActivityIndicator color={colors.primaryBright} />
                <Text style={styles.mutedText}>Loading posts…</Text>
              </View>
            ) : posts.length === 0 && !feedError ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="chatbubbles-outline" size={26} color={colors.primaryBright} />
                </View>
                <Text style={styles.emptyTitle}>Your feed starts here</Text>
                <Text style={styles.mutedText}>Be the first to share something with the community.</Text>
                {canPost ? (
                  <Pressable onPress={openComposer} style={styles.emptyButton}>
                    <Text style={styles.emptyButtonText}>Create a post</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              posts.map((post) => {
                const ownPost = post.authorId === profile?.uid;
                return (
                  <View key={post.id} style={styles.postCard}>
                    <View style={styles.postHeader}>
                      <Pressable
                        onPress={() => openProfile(post.authorId)}
                        style={styles.authorButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${post.authorName}'s profile`}
                      >
                        <ProfileAvatar imageUrl={post.authorAvatarUrl} name={post.authorName} size={42} />
                        <View style={styles.authorCopy}>
                          <Text style={styles.authorName} numberOfLines={1}>{post.authorName}</Text>
                          <Text style={styles.authorMeta} numberOfLines={1}>
                            {post.username ? `@${post.username} · ` : ''}{formatTime(post.createdAt)}
                          </Text>
                        </View>
                      </Pressable>
                      <View style={styles.expiryPill}>
                        <Ionicons name="time-outline" size={12} color={colors.textMuted} />
                        <Text style={styles.expiryText}>{timeRemaining(post.expiresAt)}</Text>
                      </View>
                    </View>

                    <Text style={styles.postTitle}>{post.title}</Text>
                    <Text style={styles.postDescription}>{post.description}</Text>

                    {post.attachments.length > 0 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mediaStrip}>
                        {post.attachments.map((attachment, index) => (
                          <FeedMedia
                            key={`${post.id}-${index}`}
                            attachment={attachment}
                            width={mediaWidth}
                            onOpen={(url) => void openMedia(url)}
                          />
                        ))}
                      </ScrollView>
                    ) : null}

                    <View style={styles.postActions}>
                      <Pressable
                        onPress={() => void onLike(post)}
                        disabled={likeBusyId === post.id}
                        style={styles.actionButton}
                        accessibilityRole="button"
                        accessibilityLabel={post.likedByMe ? 'Unlike post' : 'Like post'}
                      >
                        <Ionicons name={post.likedByMe ? 'heart' : 'heart-outline'} size={19} color={post.likedByMe ? colors.danger : colors.textMuted} />
                        <Text style={[styles.actionText, post.likedByMe && styles.likedText]}>
                          {post.likeCount > 0 ? String(post.likeCount) : 'Like'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void toggleComments(post.id)}
                        style={styles.actionButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Comments, ${post.commentCount}`}
                      >
                        <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.textMuted} />
                        <Text style={styles.actionText}>
                          {post.commentCount > 0 ? String(post.commentCount) : 'Comment'}
                        </Text>
                      </Pressable>
                      {!ownPost ? (
                        <Pressable
                          onPress={() => void messageAuthor(post)}
                          style={[styles.actionButton, styles.messageAction]}
                          accessibilityRole="button"
                          accessibilityLabel={`Message ${post.authorName}`}
                        >
                          <Ionicons name="chatbubble-outline" size={17} color={colors.primaryBright} />
                          <Text style={styles.messageActionText}>Message</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {openCommentsFor === post.id ? (
                      <View style={styles.commentsPanel}>
                        {commentError ? <Text style={styles.errorText}>{commentError}</Text> : null}
                        {commentsLoading ? (
                          <ActivityIndicator color={colors.primaryBright} />
                        ) : (
                          <>
                            {commentCursor ? (
                              <Pressable onPress={() => void loadOlderComments()} disabled={loadingOlderComments} style={styles.loadCommentsButton}>
                                {loadingOlderComments ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
                                <Text style={styles.loadCommentsText}>{loadingOlderComments ? 'Loading…' : 'View older comments'}</Text>
                              </Pressable>
                            ) : null}
                            {comments.map((comment) => (
                              <View key={comment.id} style={styles.commentRow}>
                                <Pressable onPress={() => openProfile(comment.authorId)} accessibilityRole="button" accessibilityLabel={`Open ${comment.authorName}'s profile`}>
                                  <ProfileAvatar imageUrl={comment.authorAvatarUrl} name={comment.authorName} size={30} />
                                </Pressable>
                                <View style={styles.commentBubble}>
                                  <Text style={styles.commentAuthor}>{comment.authorName}</Text>
                                  <Text style={styles.commentBody}>{comment.body}</Text>
                                  <Text style={styles.commentTime}>{formatTime(comment.createdAt)}</Text>
                                </View>
                              </View>
                            ))}
                            {comments.length === 0 ? <Text style={styles.mutedText}>Be the first to comment.</Text> : null}
                          </>
                        )}
                        <View style={styles.commentComposer}>
                          <TextInput
                            value={commentDraft}
                            onChangeText={setCommentDraft}
                            placeholder="Write a comment…"
                            placeholderTextColor={colors.textFaint}
                            style={styles.commentInput}
                            maxLength={1000}
                            editable={!commentSending}
                          />
                          <Pressable
                            onPress={() => void submitComment()}
                            disabled={!commentDraft.trim() || commentSending}
                            style={[styles.commentSend, (!commentDraft.trim() || commentSending) && styles.buttonDisabled]}
                            accessibilityRole="button"
                            accessibilityLabel="Post comment"
                          >
                            {commentSending ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="send" size={16} color={colors.white} />}
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}

            {cursor && !loading ? (
              <Pressable onPress={() => void loadMorePosts()} disabled={loadingMore} style={styles.loadMoreButton}>
                {loadingMore ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
                <Text style={styles.loadMoreText}>{loadingMore ? 'Loading posts…' : 'Load older posts'}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  feedIntro: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
    backgroundColor: 'rgba(10, 20, 34, 0.94)',
  },
  introBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  introBadgeText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  introText: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 19 },
  postLimitRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  postLimitText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  postLimitWaiting: { color: colors.warning },
  composer: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.26)',
    backgroundColor: 'rgba(13, 17, 25, 0.97)',
  },
  composerHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  composerCopy: { flex: 1, gap: 3 },
  composerTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  mutedText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  titleInput: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: typography.small.fontSize,
    fontWeight: '700',
  },
  descriptionInput: {
    minHeight: 105,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: typography.small.fontSize,
  },
  mediaActionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  attachButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  attachText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  selectedMedia: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  selectedThumb: { width: 42, height: 42, borderRadius: radius.sm },
  selectedVideo: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  selectedCopy: { flex: 1, gap: 2 },
  selectedName: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  publishButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  publishText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  buttonDisabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
  uploadText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  errorText: { color: colors.danger, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: 'rgba(47, 224, 140, 0.1)' },
  noticeText: { flex: 1, color: colors.success, fontSize: typography.small.fontSize, fontWeight: '700' },
  errorCard: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255,77,106,0.28)', backgroundColor: 'rgba(255,77,106,0.08)' },
  retryButton: { alignSelf: 'flex-start', paddingVertical: spacing.xs },
  retryText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  loadingState: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
  emptyState: { alignItems: 'center', gap: spacing.sm, padding: spacing.xxl, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: 'rgba(13,17,25,0.92)' },
  emptyIcon: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.primarySoft },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyButton: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary, marginTop: spacing.xs },
  emptyButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  postCard: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    backgroundColor: 'rgba(11, 16, 25, 0.97)',
  },
  postHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  authorButton: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  authorCopy: { flex: 1, minWidth: 0, gap: 2 },
  authorName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  authorMeta: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(56,182,255,0.25)', backgroundColor: colors.surfaceRaised },
  avatarFallback: { backgroundColor: colors.primarySoft },
  avatarInitial: { color: colors.primaryBright, fontSize: 15, fontWeight: '800' },
  expiryPill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.06)' },
  expiryText: { color: colors.textMuted, fontSize: 9, fontWeight: '700' },
  postTitle: { color: colors.text, fontSize: typography.heading.fontSize, lineHeight: 23, fontWeight: '800' },
  postDescription: { color: '#D5DCE8', fontSize: typography.small.fontSize, lineHeight: 20 },
  mediaStrip: { gap: spacing.sm },
  feedImage: { height: 240, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  videoTile: { height: 190, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, backgroundColor: '#0A0D14' },
  videoPlay: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  videoTitle: { maxWidth: '90%', color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  videoHint: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  postActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.surfaceBorder },
  actionButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.xs },
  actionText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  likedText: { color: colors.danger },
  messageAction: { marginLeft: 'auto', paddingHorizontal: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  messageActionText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  commentsPanel: { gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.surfaceBorder },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  commentBubble: { flex: 1, gap: 3, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.05)' },
  commentAuthor: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  commentBody: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 18 },
  commentTime: { color: colors.textFaint, fontSize: 9 },
  loadCommentsButton: { minHeight: 30, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5 },
  loadCommentsText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  commentComposer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  commentInput: { flex: 1, minHeight: 42, maxHeight: 100, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.surfaceBorder, color: colors.text, backgroundColor: colors.surface, fontSize: typography.small.fontSize },
  commentSend: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.primary },
  loadMoreButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: 'rgba(13,17,25,0.92)' },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
});
