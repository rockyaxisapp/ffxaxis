import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { colors, radius, spacing, typography } from '../../theme/tokens';
import {
  FEED_CATEGORY_IDS,
  FEED_CATEGORY_LABELS,
  type FeedAttachment,
  type FeedCategoryId,
  type FeedPost,
} from '../../types/feed';
import { CATEGORY_META, assetKind, assetName, formatSize } from './feedUi';
import { ProfileAvatar } from './FeedPostCard';

const MAX_ATTACHMENTS = 4;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/** Media attached to the composer  -  either a freshly picked local asset or an already-uploaded attachment. */
export interface MediaDraft {
  key: string;
  kind: 'image' | 'video';
  uri: string;
  name: string;
  size: number;
  mimeType: string;
  attachment?: FeedAttachment;
}

function draftFromAttachment(attachment: FeedAttachment, index: number): MediaDraft {
  return {
    key: `existing-${index}-${attachment.url}`,
    kind: attachment.type,
    uri: attachment.url,
    name: attachment.name,
    size: attachment.size,
    mimeType: attachment.type === 'video' ? 'video/mp4' : 'image/jpeg',
    attachment,
  };
}

function draftFromAsset(asset: ImagePicker.ImagePickerAsset, index: number): MediaDraft {
  const kind = assetKind(asset);
  return {
    key: `local-${Date.now()}-${index}-${asset.uri}`,
    kind,
    uri: asset.uri,
    name: assetName(asset),
    size: asset.fileSize ?? 0,
    mimeType: asset.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
  };
}

export function PostComposerSheet({
  visible,
  mode,
  post,
  authorName,
  authorAvatarUrl,
  busy,
  statusText,
  error,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  mode: 'create' | 'edit';
  /** The post being edited (edit mode only). */
  post?: FeedPost | null;
  authorName: string;
  authorAvatarUrl?: string | null;
  busy: boolean;
  statusText: string;
  error: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    title: string;
    description: string;
    category: FeedCategoryId;
    isPrivate: boolean;
    media: MediaDraft[];
  }) => void;
}) {
  const [title, setTitle] = useState(mode === 'edit' && post ? post.title : '');
  const [description, setDescription] = useState(mode === 'edit' && post ? post.description : '');
  const [category, setCategory] = useState<FeedCategoryId>(mode === 'edit' && post ? post.category : 'general');
  const [isPrivate, setIsPrivate] = useState(mode === 'edit' && post ? post.isPrivate : false);
  const [media, setMedia] = useState<MediaDraft[]>(() =>
    mode === 'edit' && post ? post.attachments.map(draftFromAttachment) : [],
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const pickMedia = async () => {
    if (media.length >= MAX_ATTACHMENTS || busy) return;
    setLocalError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setLocalError('Allow photo library access to add photos or videos.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - media.length,
        quality: 0.8,
      });
      if (result.canceled) return;
      const tooBig = result.assets.some((asset) => (asset.fileSize ?? 0) > MAX_MEDIA_BYTES);
      if (tooBig) setLocalError('Each photo or video must be 25 MB or smaller.');
      const valid = result.assets
        .filter((asset) => (asset.fileSize ?? 0) <= MAX_MEDIA_BYTES)
        .map(draftFromAsset);
      setMedia((prev) => [...prev, ...valid].slice(0, MAX_ATTACHMENTS));
    } catch (pickError) {
      setLocalError(pickError instanceof Error ? pickError.message : 'Could not open your media library.');
    }
  };

  const handleSubmit = () => {
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    if (!trimmedTitle) {
      setLocalError('Add a title to your post.');
      return;
    }
    if (!trimmedDescription) {
      setLocalError('Add some text to your post.');
      return;
    }
    setLocalError(null);
    onSubmit({ title: trimmedTitle, description: trimmedDescription, category, isPrivate, media });
  };

  const shownError = localError ?? error;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { if (!busy) onClose(); }} statusBarTranslucent>
      <View style={styles.backdrop}>
        <KeyboardAvoidingView
          style={styles.sheetWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <SafeAreaView edges={['bottom']} style={styles.sheet}>
            {/* Sheet header */}
            <View style={styles.header}>
              <Pressable
                onPress={() => { if (!busy) onClose(); }}
                style={({ pressed }) => [styles.headerSide, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Close"
                disabled={busy}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Text style={styles.headerTitle}>{mode === 'edit' ? 'Edit post' : 'New post'}</Text>
              <Pressable
                onPress={handleSubmit}
                disabled={busy}
                style={({ pressed }) => [
                  styles.postButton,
                  (busy || !title.trim() || !description.trim()) && styles.postButtonDisabled,
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={mode === 'edit' ? 'Save changes' : 'Publish post'}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Text style={styles.postButtonText}>{mode === 'edit' ? 'Save' : 'Post'}</Text>
                )}
              </Pressable>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Author row */}
              <View style={styles.authorRow}>
                <ProfileAvatar imageUrl={authorAvatarUrl} name={authorName} size={38} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.authorName} numberOfLines={1}>{authorName}</Text>
                  <View style={styles.audienceRow}>
                    <Ionicons name={isPrivate ? 'lock-closed' : 'globe-outline'} size={11} color={isPrivate ? '#C084FC' : colors.textMuted} />
                    <Text style={[styles.audienceText, isPrivate && { color: '#C084FC' }]}>
                      {isPrivate ? 'Only you can see this' : 'Anyone in the community can see this'}
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setIsPrivate((v) => !v)}
                  style={[styles.audienceToggle, isPrivate && styles.audienceToggleOn]}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: isPrivate }}
                  accessibilityLabel="Private post"
                  disabled={busy}
                >
                  <Ionicons name={isPrivate ? 'lock-closed' : 'globe-outline'} size={14} color={isPrivate ? '#C084FC' : colors.text} />
                  <Text style={[styles.audienceToggleText, isPrivate && { color: '#C084FC' }]}>
                    {isPrivate ? 'Private' : 'Public'}
                  </Text>
                </Pressable>
              </View>

              {/* Title */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>TITLE</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder="Give your post a short title"
                  placeholderTextColor={colors.textFaint}
                  style={styles.titleInput}
                  maxLength={120}
                  editable={!busy}
                  accessibilityLabel="Post title"
                />
              </View>

              {/* Body */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>POST</Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Share what's on your mind..."
                  placeholderTextColor={colors.textFaint}
                  style={styles.descriptionInput}
                  multiline
                  maxLength={3000}
                  textAlignVertical="top"
                  editable={!busy}
                  accessibilityLabel="Post text"
                />
                <Text style={styles.charCount}>{description.length}/3000</Text>
              </View>

              {/* Media */}
              <View style={styles.fieldGroup}>
                <View style={styles.mediaHeader}>
                  <Text style={styles.fieldLabel}>PHOTOS & VIDEOS (OPTIONAL)</Text>
                  <Pressable
                    onPress={() => void pickMedia()}
                    disabled={busy || media.length >= MAX_ATTACHMENTS}
                    style={({ pressed }) => [
                      styles.addMediaButton,
                      (busy || media.length >= MAX_ATTACHMENTS) && { opacity: 0.45 },
                      pressed && { opacity: 0.75 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Add photos or videos"
                  >
                    <Ionicons name="add-circle-outline" size={17} color={colors.primaryBright} />
                    <Text style={styles.addMediaText}>Add ({media.length}/{MAX_ATTACHMENTS})</Text>
                  </Pressable>
                </View>
                {media.length === 0 ? (
                  <Pressable
                    onPress={() => void pickMedia()}
                    disabled={busy}
                    style={({ pressed }) => [styles.emptyMedia, pressed && { opacity: 0.8 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Add photos or videos"
                  >
                    <Ionicons name="images-outline" size={22} color={colors.primaryBright} />
                    <Text style={styles.emptyMediaText}>Tap to add photos or videos</Text>
                  </Pressable>
                ) : (
                  <View style={styles.mediaGrid}>
                    {media.map((item, index) => (
                      <View key={item.key} style={styles.mediaTile}>
                        {item.kind === 'image' ? (
                          <Image source={{ uri: item.uri }} style={styles.mediaImage} resizeMode="cover" />
                        ) : (
                          <View style={styles.mediaVideo}>
                            <Ionicons name="play-circle" size={26} color={colors.primaryBright} />
                          </View>
                        )}
                        <Pressable
                          onPress={() => setMedia((cur) => cur.filter((m) => m.key !== item.key))}
                          disabled={busy}
                          style={styles.mediaRemove}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${item.name}`}
                        >
                          <Ionicons name="close" size={13} color={colors.white} />
                        </Pressable>
                        {index === 0 && media.length > 1 ? (
                          <View style={styles.mediaFirst}>
                            <Text style={styles.mediaFirstText}>Cover</Text>
                          </View>
                        ) : null}
                        <View style={styles.mediaFooter}>
                          <Text style={styles.mediaFooterText} numberOfLines={1}>
                            {formatSize(item.size) || (item.attachment ? 'Uploaded' : item.kind)}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {/* Category  -  required, pretty chips */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>CATEGORY</Text>
                <View style={styles.categoryGrid}>
                  {FEED_CATEGORY_IDS.map((id) => {
                    const meta = CATEGORY_META[id];
                    const active = category === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setCategory(id)}
                        disabled={busy}
                        style={[
                          styles.categoryCard,
                          active && { backgroundColor: meta.tint, borderColor: meta.color },
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={FEED_CATEGORY_LABELS[id]}
                      >
                        <View style={[styles.categoryIcon, { backgroundColor: active ? `${meta.color}26` : 'rgba(255,255,255,0.05)' }]}>
                          <Ionicons name={meta.icon} size={17} color={active ? meta.color : colors.textMuted} />
                        </View>
                        <Text style={[styles.categoryText, active && { color: meta.color }]} numberOfLines={1}>
                          {FEED_CATEGORY_LABELS[id]}
                        </Text>
                        {active ? <Ionicons name="checkmark-circle" size={15} color={meta.color} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {shownError ? (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={15} color={colors.danger} />
                  <Text style={styles.errorText}>{shownError}</Text>
                </View>
              ) : null}
              {statusText ? (
                <View style={styles.statusRow}>
                  <ActivityIndicator size="small" color={colors.primaryBright} />
                  <Text style={styles.statusText}>{statusText}</Text>
                </View>
              ) : null}
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2, 4, 9, 0.78)' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '93%',
    backgroundColor: '#0B111C',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  headerSide: { minWidth: 64, paddingVertical: 6 },
  cancelText: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '700' },
  headerTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  postButton: {
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  postButtonDisabled: { opacity: 0.45 },
  postButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },

  scroll: { flexGrow: 0 },
  scrollContent: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },

  authorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  authorName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  audienceRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  audienceText: { color: colors.textMuted, fontSize: 10, fontWeight: '600' },
  audienceToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  audienceToggleOn: { borderColor: 'rgba(168, 85, 247, 0.5)', backgroundColor: 'rgba(168, 85, 247, 0.14)' },
  audienceToggleText: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },

  fieldGroup: { gap: spacing.sm },
  fieldLabel: { color: colors.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  titleInput: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.small.fontSize,
    fontWeight: '700',
  },
  descriptionInput: {
    minHeight: 120,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.small.fontSize,
    lineHeight: 20,
  },
  charCount: { alignSelf: 'flex-end', color: colors.textFaint, fontSize: 10, fontWeight: '600' },

  mediaHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addMediaButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  addMediaText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  emptyMedia: {
    minHeight: 84,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(56, 182, 255, 0.35)',
    backgroundColor: 'rgba(56, 182, 255, 0.05)',
  },
  emptyMediaText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  mediaTile: { width: 92, height: 92, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  mediaImage: { width: '100%', height: '100%' },
  mediaVideo: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#070C14' },
  mediaRemove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5, 7, 13, 0.85)' },
  mediaFirst: { position: 'absolute', top: 4, left: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: 'rgba(5, 7, 13, 0.8)' },
  mediaFirstText: { color: colors.primaryBright, fontSize: 8, fontWeight: '800' },
  mediaFooter: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 5, paddingVertical: 3, backgroundColor: 'rgba(5, 7, 13, 0.65)' },
  mediaFooterText: { color: colors.text, fontSize: 8, fontWeight: '700' },

  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  categoryCard: {
    width: '48.5%',
    flexGrow: 1,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  categoryIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  categoryText: { flex: 1, color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },

  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.tiny.fontSize, fontWeight: '700', lineHeight: 16 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
});
