import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, typography } from '../../theme/tokens';
import { FEED_CATEGORY_LABELS, type FeedAttachment, type FeedComment, type FeedPost } from '../../types/feed';
import { CATEGORY_META, formatDateTime, formatTime } from './feedUi';

export function ProfileAvatar({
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
        <Text style={[styles.avatarInitial, { fontSize: Math.max(11, size * 0.36) }]}>
          {(name || 'P').charAt(0).toUpperCase()}
        </Text>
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
      <Pressable
        onPress={() => onOpen(attachment.url)}
        accessibilityRole="imagebutton"
        accessibilityLabel={`Open ${attachment.name}`}
      >
        <Image
          source={{ uri: attachment.url }}
          style={[styles.feedImage, { width }]}
          resizeMode="cover"
          accessibilityLabel={attachment.name}
        />
      </Pressable>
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

/** One top-level comment, with its replies thread underneath. */
function CommentThread({
  comment,
  replies,
  repliesOpen,
  repliesLoading,
  repliesError,
  replyCount,
  replyingTo,
  replyDraft,
  replyError,
  replySending,
  currentUid,
  onToggleReplies,
  onStartReply,
  onCancelReply,
  onReplyDraftChange,
  onSubmitReply,
  onOpenProfile,
}: {
  comment: FeedComment;
  replies: FeedComment[] | undefined;
  repliesOpen: boolean;
  repliesLoading: boolean;
  repliesError: string | null;
  replyCount: number;
  replyingTo: boolean;
  replyDraft: string;
  replyError: string | null;
  replySending: boolean;
  currentUid?: string;
  onToggleReplies: () => void;
  onStartReply: () => void;
  onCancelReply: () => void;
  onReplyDraftChange: (value: string) => void;
  onSubmitReply: () => void;
  onOpenProfile: (uid: string) => void;
}) {
  const isPostAuthor = comment.authorId === currentUid;
  return (
    <View style={styles.thread}>
      <View style={styles.commentRow}>
        <Pressable onPress={() => onOpenProfile(comment.authorId)} accessibilityRole="button" accessibilityLabel={`Open ${comment.authorName}'s profile`}>
          <ProfileAvatar imageUrl={comment.authorAvatarUrl} name={comment.authorName} size={32} />
        </Pressable>
        <View style={styles.commentMain}>
          <View style={styles.commentBubble}>
            <View style={styles.commentHead}>
              <Text style={styles.commentAuthor} numberOfLines={1}>{comment.authorName}</Text>
              {isPostAuthor ? <Text style={styles.authorTag}>Author</Text> : null}
            </View>
            <Text style={styles.commentBody}>{comment.body}</Text>
          </View>
          <View style={styles.commentMetaRow}>
            <Text style={styles.commentTime}>{formatTime(comment.createdAt)}</Text>
            <Pressable onPress={onStartReply} style={styles.replyButton} accessibilityRole="button" accessibilityLabel="Reply to comment">
              <Ionicons name="arrow-undo-outline" size={13} color={colors.textMuted} />
              <Text style={styles.replyButtonText}>Reply</Text>
            </Pressable>
            {replyCount > 0 ? (
              <Pressable onPress={onToggleReplies} style={styles.replyButton} accessibilityRole="button" accessibilityLabel={repliesOpen ? 'Hide replies' : 'View replies'}>
                <Ionicons name={repliesOpen ? 'chevron-up' : 'chevron-down'} size={13} color={colors.primaryBright} />
                <Text style={[styles.replyButtonText, { color: colors.primaryBright }]}>
                  {repliesOpen ? 'Hide replies' : `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {repliesOpen ? (
        <View style={styles.repliesWrap}>
          {repliesLoading && !replies ? (
            <View style={styles.repliesState}>
              <ActivityIndicator size="small" color={colors.primaryBright} />
              <Text style={styles.mutedText}>Loading replies…</Text>
            </View>
          ) : repliesError ? (
            <View style={styles.repliesState}>
              <Text style={styles.errorText}>{repliesError}</Text>
              <Pressable onPress={onToggleReplies} style={styles.replyButton} accessibilityRole="button" accessibilityLabel="Retry loading replies">
                <Text style={[styles.replyButtonText, { color: colors.primaryBright }]}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            (replies ?? []).map((reply) => (
              <View key={reply.id} style={styles.replyRow}>
                <Pressable onPress={() => onOpenProfile(reply.authorId)} accessibilityRole="button" accessibilityLabel={`Open ${reply.authorName}'s profile`}>
                  <ProfileAvatar imageUrl={reply.authorAvatarUrl} name={reply.authorName} size={26} />
                </Pressable>
                <View style={styles.replyBubble}>
                  <View style={styles.commentHead}>
                    <Text style={styles.commentAuthor} numberOfLines={1}>{reply.authorName}</Text>
                    {reply.authorId === currentUid ? <Text style={styles.authorTag}>You</Text> : null}
                    <Text style={styles.commentTime}>{formatTime(reply.createdAt)}</Text>
                  </View>
                  <Text style={styles.commentBody}>{reply.body}</Text>
                </View>
              </View>
            ))
          )}
        </View>
      ) : null}

      {replyingTo ? (
        <View style={styles.replyComposerWrap}>
          {replyError ? <Text style={styles.errorText}>{replyError}</Text> : null}
          <View style={styles.replyComposer}>
            <TextInput
              value={replyDraft}
              onChangeText={onReplyDraftChange}
              placeholder={`Reply to ${comment.authorName}…`}
              placeholderTextColor={colors.textFaint}
              style={styles.replyInput}
              maxLength={1000}
              editable={!replySending}
              autoFocus
              accessibilityLabel={`Reply to ${comment.authorName}`}
            />
            <Pressable onPress={onCancelReply} disabled={replySending} style={styles.replyCancel} accessibilityRole="button" accessibilityLabel="Cancel reply">
              <Text style={styles.replyCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onSubmitReply}
              disabled={!replyDraft.trim() || replySending}
              style={[styles.commentSend, (!replyDraft.trim() || replySending) && styles.buttonDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Post reply"
            >
              {replySending ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="send" size={15} color={colors.white} />}
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export interface CommentThreadState {
  /** Replies loaded per top-level comment id. */
  replies: Record<string, FeedComment[]>;
  /** Threads the user expanded. */
  open: Record<string, boolean>;
  loading: Record<string, boolean>;
  error: Record<string, string | null>;
  replyingTo: string | null;
  replyDraft: string;
  replyError: string | null;
  replySending: boolean;
}

export function FeedPostCard({
  post,
  currentUid,
  currentUserName,
  currentUserAvatarUrl,
  mediaWidth,
  commentsOpen,
  comments,
  commentsTotal,
  commentCursor,
  commentsLoading,
  loadingOlderComments,
  commentDraft,
  commentSending,
  commentError,
  thread,
  likeBusy,
  mutating,
  onLike,
  onToggleComments,
  onLoadOlderComments,
  onCommentDraftChange,
  onSubmitComment,
  onToggleReplies,
  onStartReply,
  onCancelReply,
  onReplyDraftChange,
  onSubmitReply,
  onMessageAuthor,
  onOpenProfile,
  onOpenMedia,
  onEdit,
  onDelete,
  onTogglePrivate,
}: {
  post: FeedPost;
  currentUid?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  mediaWidth: number;
  commentsOpen: boolean;
  comments: FeedComment[];
  commentsTotal: number;
  commentCursor: string | null;
  commentsLoading: boolean;
  loadingOlderComments: boolean;
  commentDraft: string;
  commentSending: boolean;
  commentError: string | null;
  thread: CommentThreadState;
  likeBusy: boolean;
  mutating: boolean;
  onLike: () => void;
  onToggleComments: () => void;
  onLoadOlderComments: () => void;
  onCommentDraftChange: (value: string) => void;
  onSubmitComment: () => void;
  onToggleReplies: (commentId: string) => void;
  onStartReply: (commentId: string) => void;
  onCancelReply: () => void;
  onReplyDraftChange: (value: string) => void;
  onSubmitReply: (commentId: string) => void;
  onMessageAuthor: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenMedia: (url: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePrivate: () => void;
}) {
  const ownPost = post.isOwner;
  const category = CATEGORY_META[post.category] ?? CATEGORY_META.general;
  const accent = ownPost && post.isPrivate ? '#A855F7' : category.color;
  const edited = post.updatedAt && post.createdAt && post.updatedAt !== post.createdAt;
  const totalComments = Math.max(post.commentCount, commentsTotal);

  return (
    <View style={[styles.postCard, { borderColor: ownPost ? 'rgba(56, 182, 255, 0.26)' : 'rgba(255,255,255,0.09)' }]}>
      <View style={[styles.postAccent, { backgroundColor: accent }]} pointerEvents="none" />

      <View style={styles.postHeader}>
        <Pressable
          onPress={() => onOpenProfile(post.authorId)}
          style={styles.authorButton}
          accessibilityRole="button"
          accessibilityLabel={`Open ${post.authorName}'s profile`}
        >
          <View style={[styles.avatarRing, { borderColor: `${accent}66` }]}>
            <ProfileAvatar imageUrl={post.authorAvatarUrl} name={post.authorName} size={40} />
          </View>
          <View style={styles.authorCopy}>
            <Text style={styles.authorName} numberOfLines={1}>{post.authorName}</Text>
            <Text style={styles.authorMeta} numberOfLines={1}>
              {post.username ? `@${post.username} · ` : ''}{formatTime(post.createdAt)}
              {edited ? ' · edited' : ''}
            </Text>
          </View>
        </Pressable>

        {ownPost ? (
          <View style={styles.ownerActions}>
            <Pressable
              onPress={onTogglePrivate}
              disabled={mutating}
              style={({ pressed }) => [styles.ownerIconButton, post.isPrivate && styles.ownerIconButtonPrivate, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={post.isPrivate ? 'Make post public' : 'Make post private'}
            >
              <Ionicons name={post.isPrivate ? 'lock-closed' : 'lock-open-outline'} size={15} color={post.isPrivate ? '#C084FC' : colors.textMuted} />
            </Pressable>
            <Pressable
              onPress={onEdit}
              disabled={mutating}
              style={({ pressed }) => [styles.ownerIconButton, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Edit post"
            >
              <Ionicons name="create-outline" size={15} color={colors.primaryBright} />
            </Pressable>
            <Pressable
              onPress={onDelete}
              disabled={mutating}
              style={({ pressed }) => [styles.ownerIconButton, styles.ownerIconButtonDanger, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Delete post"
            >
              {mutating ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="trash-outline" size={15} color={colors.danger} />}
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.badgeRow}>
        <View style={[styles.badge, { backgroundColor: category.tint, borderColor: `${category.color}33` }]}>
          <Ionicons name={category.icon} size={11} color={category.color} />
          <Text style={[styles.badgeText, { color: category.color }]}>{FEED_CATEGORY_LABELS[post.category] ?? 'General'}</Text>
        </View>
        {post.isPrivate ? (
          <View style={[styles.badge, styles.privateBadge]}>
            <Ionicons name="lock-closed" size={10} color="#C084FC" />
            <Text style={[styles.badgeText, { color: '#C084FC' }]}>Private</Text>
          </View>
        ) : null}
        {ownPost ? (
          <View style={[styles.badge, styles.ownBadge]}>
            <Text style={styles.ownBadgeText}>Your post</Text>
          </View>
        ) : null}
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
              onOpen={onOpenMedia}
            />
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.postActions}>
        <Pressable
          onPress={onLike}
          disabled={likeBusy || post.isPrivate}
          style={[styles.actionButton, post.isPrivate && styles.actionDisabled]}
          accessibilityRole="button"
          accessibilityLabel={post.likedByMe ? 'Unlike post' : 'Like post'}
        >
          <Ionicons name={post.likedByMe ? 'heart' : 'heart-outline'} size={19} color={post.likedByMe ? colors.danger : colors.textMuted} />
          <Text style={[styles.actionText, post.likedByMe && styles.likedText]}>
            {post.likeCount > 0 ? String(post.likeCount) : 'Like'}
          </Text>
        </Pressable>
        <Pressable
          onPress={onToggleComments}
          style={styles.actionButton}
          accessibilityRole="button"
          accessibilityLabel={`Comments, ${totalComments}`}
        >
          <Ionicons name={commentsOpen ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'} size={18} color={commentsOpen ? colors.primaryBright : colors.textMuted} />
          <Text style={[styles.actionText, commentsOpen && { color: colors.primaryBright }]}>
            {totalComments > 0 ? String(totalComments) : 'Comment'}
          </Text>
        </Pressable>
        {!ownPost ? (
          <Pressable
            onPress={onMessageAuthor}
            style={[styles.actionButton, styles.messageAction]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${post.authorName}`}
          >
            <Ionicons name="chatbubble-outline" size={17} color={colors.primaryBright} />
            <Text style={styles.messageActionText}>Message</Text>
          </Pressable>
        ) : (
          <Text style={styles.ownHint} numberOfLines={1}>
            {post.isPrivate ? 'Only visible to you' : 'Visible to everyone'}
          </Text>
        )}
      </View>

      {commentsOpen ? (
        <View style={styles.commentsPanel}>
          <Text style={styles.commentsTitle}>
            {totalComments > 0 ? `${totalComments} ${totalComments === 1 ? 'comment' : 'comments'}` : 'Comments'}
          </Text>
          {commentError ? <Text style={styles.errorText}>{commentError}</Text> : null}
          {commentsLoading ? (
            <View style={styles.repliesState}>
              <ActivityIndicator color={colors.primaryBright} />
              <Text style={styles.mutedText}>Loading comments…</Text>
            </View>
          ) : (
            <>
              {comments.map((comment) => (
                <CommentThread
                  key={comment.id}
                  comment={comment}
                  replies={thread.replies[comment.id]}
                  repliesOpen={thread.open[comment.id] === true}
                  repliesLoading={thread.loading[comment.id] === true}
                  repliesError={thread.error[comment.id] ?? null}
                  replyCount={comment.replyCount}
                  replyingTo={thread.replyingTo === comment.id}
                  replyDraft={thread.replyDraft}
                  replyError={thread.replyingTo === comment.id ? thread.replyError : null}
                  replySending={thread.replySending}
                  currentUid={currentUid}
                  onToggleReplies={() => onToggleReplies(comment.id)}
                  onStartReply={() => onStartReply(comment.id)}
                  onCancelReply={onCancelReply}
                  onReplyDraftChange={onReplyDraftChange}
                  onSubmitReply={() => onSubmitReply(comment.id)}
                  onOpenProfile={onOpenProfile}
                />
              ))}
              {comments.length === 0 ? (
                <Text style={styles.mutedText}>
                  {post.isPrivate ? 'Private posts are just for you.' : 'No comments yet — be the first to say something.'}
                </Text>
              ) : null}
              {commentCursor ? (
                <Pressable onPress={onLoadOlderComments} disabled={loadingOlderComments} style={styles.loadCommentsButton}>
                  {loadingOlderComments ? <ActivityIndicator size="small" color={colors.primaryBright} /> : <Ionicons name="chevron-down" size={14} color={colors.primaryBright} />}
                  <Text style={styles.loadCommentsText}>{loadingOlderComments ? 'Loading…' : 'View more comments'}</Text>
                </Pressable>
              ) : null}
            </>
          )}
          {!post.isPrivate ? (
            <View style={styles.commentComposer}>
              <ProfileAvatar imageUrl={currentUserAvatarUrl} name={currentUserName || 'You'} size={30} />
              <TextInput
                value={commentDraft}
                onChangeText={onCommentDraftChange}
                placeholder="Write a comment…"
                placeholderTextColor={colors.textFaint}
                style={styles.commentInput}
                maxLength={1000}
                editable={!commentSending}
                accessibilityLabel="Write a comment"
              />
              <Pressable
                onPress={onSubmitComment}
                disabled={!commentDraft.trim() || commentSending}
                style={[styles.commentSend, (!commentDraft.trim() || commentSending) && styles.buttonDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Post comment"
              >
                {commentSending ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="send" size={16} color={colors.white} />}
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  postCard: {
    gap: spacing.md,
    padding: spacing.md,
    paddingTop: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    backgroundColor: 'rgba(11, 16, 25, 0.97)',
    overflow: 'hidden',
  },
  postAccent: { position: 'absolute', top: 0, left: 0, right: 0, height: 3, opacity: 0.85 },
  postHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatarRing: { padding: 2, borderRadius: 24, borderWidth: 1.5 },
  authorButton: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  authorCopy: { flex: 1, minWidth: 0, gap: 2 },
  authorName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  authorMeta: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  avatarFallback: { backgroundColor: colors.primarySoft },
  avatarInitial: { color: colors.primaryBright, fontWeight: '800' },
  ownerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ownerIconButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
  },
  ownerIconButtonPrivate: { backgroundColor: 'rgba(168, 85, 247, 0.14)', borderColor: 'rgba(168, 85, 247, 0.3)' },
  ownerIconButtonDanger: { backgroundColor: colors.dangerSoft, borderColor: 'rgba(255, 77, 106, 0.28)' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  badgeText: { fontSize: 10, fontWeight: '800' },
  privateBadge: { backgroundColor: 'rgba(168, 85, 247, 0.14)', borderColor: 'rgba(168, 85, 247, 0.3)' },
  ownBadge: { backgroundColor: 'rgba(47, 224, 140, 0.1)', borderColor: 'rgba(47, 224, 140, 0.25)' },
  ownBadgeText: { fontSize: 10, fontWeight: '800', color: colors.success },
  postTitle: { color: colors.text, fontSize: typography.heading.fontSize, lineHeight: 23, fontWeight: '800' },
  postDescription: { color: '#D5DCE8', fontSize: typography.small.fontSize, lineHeight: 20 },
  mediaStrip: { gap: spacing.sm },
  feedImage: { height: 240, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  videoTile: {
    height: 190,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: '#0A0D14',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  videoPlay: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  videoTitle: { maxWidth: '90%', color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  videoHint: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  postActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.surfaceBorder,
  },
  actionButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.xs },
  actionDisabled: { opacity: 0.4 },
  actionText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  likedText: { color: colors.danger },
  messageAction: { marginLeft: 'auto', paddingHorizontal: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  messageActionText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  ownHint: { marginLeft: 'auto', flexShrink: 1, color: colors.textFaint, fontSize: 10, fontWeight: '700' },

  commentsPanel: { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.surfaceBorder },
  commentsTitle: { color: colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  thread: { gap: spacing.xs },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  commentMain: { flex: 1, gap: 4 },
  commentBubble: { gap: 3, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.05)' },
  commentHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  commentAuthor: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800', flexShrink: 1 },
  authorTag: { color: colors.primaryBright, fontSize: 8, fontWeight: '800', backgroundColor: colors.primarySoft, paddingHorizontal: 5, paddingVertical: 1, borderRadius: radius.pill, overflow: 'hidden' },
  commentBody: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 18 },
  commentMetaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: 4 },
  commentTime: { color: colors.textFaint, fontSize: 9, fontWeight: '600' },
  replyButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  replyButtonText: { color: colors.textMuted, fontSize: 10, fontWeight: '800' },

  repliesWrap: { marginLeft: 24, paddingLeft: spacing.sm, borderLeftWidth: 2, borderLeftColor: 'rgba(56, 182, 255, 0.22)', gap: spacing.sm, paddingTop: 2 },
  repliesState: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 },
  replyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  replyBubble: { flex: 1, gap: 2, paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radius.md, backgroundColor: 'rgba(56, 182, 255, 0.07)' },

  replyComposerWrap: { marginLeft: 24, paddingTop: 2, gap: 4 },
  replyComposer: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  replyInput: { flex: 1, minHeight: 38, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.3)', color: colors.text, backgroundColor: colors.surface, fontSize: typography.tiny.fontSize },
  replyCancel: { paddingHorizontal: 6, paddingVertical: 6 },
  replyCancelText: { color: colors.textMuted, fontSize: 10, fontWeight: '800' },

  loadCommentsButton: { minHeight: 32, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5 },
  loadCommentsText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  commentComposer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  commentInput: { flex: 1, minHeight: 42, maxHeight: 100, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.surfaceBorder, color: colors.text, backgroundColor: colors.surface, fontSize: typography.small.fontSize },
  commentSend: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.primary },
  buttonDisabled: { opacity: 0.5 },
  mutedText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  errorText: { color: colors.danger, fontSize: typography.tiny.fontSize, lineHeight: 17 },
});

export { formatDateTime };
