import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '../components/ScreenHeader';
import { fetchCreator } from '../services/communityService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { Announcement, CreatorProfile } from '../types/community';

type Route = RouteProp<MainStackParamList, 'CreatorProfile'>;

const SOCIAL_META: { key: keyof CreatorProfile['socials']; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'tiktok', label: 'TikTok', icon: 'logo-tiktok' },
  { key: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
  { key: 'instagram', label: 'Instagram', icon: 'logo-instagram' },
  { key: 'other', label: 'Website', icon: 'globe-outline' },
];

export default function CreatorProfileScreen() {
  const route = useRoute<Route>();
  const { creatorId } = route.params;

  const [creator, setCreator] = useState<CreatorProfile | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchCreator(creatorId);
      setCreator(data.creator);
      setAnnouncements(data.announcements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load creator profile.');
    } finally {
      setLoading(false);
    }
  }, [creatorId]);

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

  const open = useCallback(async (url: string) => {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      // Ignore invalid links.
    }
  }, []);

  if (loading && !creator) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Creator" subtitle="Loading…" />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </SafeAreaView>
    );
  }

  if (!creator) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Creator" subtitle="Unavailable" />
        <View style={styles.center}>
          <Text style={styles.errorText}>{error ?? 'Creator not found.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const media = [...creator.media];

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title="Creator Profile" subtitle={creator.username} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerCard}>
          <View style={styles.avatar}>
            {creator.avatarUrl ? (
              <Image source={{ uri: creator.avatarUrl }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>{creator.displayName.charAt(0).toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{creator.displayName}</Text>
            {creator.isVerified ? (
              <Ionicons name="checkmark-circle" size={18} color={colors.primaryBright} />
            ) : null}
          </View>
          <Text style={styles.username}>@{creator.username}</Text>
          {creator.bio ? <Text style={styles.bio}>{creator.bio}</Text> : null}
        </View>

        <Text style={styles.sectionTitle}>Social links</Text>
        <View style={styles.socialRow}>
          {SOCIAL_META.map(({ key, label, icon }) => (
            <Pressable
              key={key}
              onPress={() => void open(creator.socials[key])}
              disabled={!creator.socials[key]}
              style={[styles.socialPill, !creator.socials[key] && styles.socialPillDisabled]}
            >
              <Ionicons name={icon} size={17} color={creator.socials[key] ? colors.primaryBright : colors.textFaint} />
              <Text style={[styles.socialText, !creator.socials[key] && { color: colors.textFaint }]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>

        {media.length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>Media</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mediaRow}>
              {media.map((item, index) => (
                <Pressable key={`${item.url}-${index}`} onPress={() => void open(item.url)} style={styles.mediaCard}>
                  {item.type === 'image' ? (
                    <Image source={{ uri: item.url }} style={styles.mediaImage} />
                  ) : (
                    <View style={styles.mediaVideo}>
                      <Ionicons name="play-circle" size={30} color={colors.white} />
                    </View>
                  )}
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}

        {creator.actionButtons.length > 0 ? (
          <View style={styles.buttons}>
            {creator.actionButtons.map((button, index) => (
              <Pressable
                key={`${button.label}-${index}`}
                onPress={() => void open(button.url)}
                style={[styles.actionButton, button.style === 'primary' && styles.actionButtonPrimary]}
              >
                <Ionicons
                  name="open-outline"
                  size={16}
                  color={button.style === 'primary' ? colors.white : colors.primaryBright}
                />
                <Text style={[styles.actionButtonText, button.style === 'primary' && { color: colors.white }]}>
                  {button.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Announcements ({announcements.length})</Text>
        {announcements.length === 0 ? (
          <Text style={styles.emptyText}>No announcements published yet.</Text>
        ) : (
          announcements.map((item) => (
            <View key={item.id} style={styles.announcementCard}>
              <Text style={styles.announcementTitle}>{item.title}</Text>
              <Text style={styles.announcementBody} numberOfLines={3}>
                {item.description}
              </Text>
              <Text style={styles.announcementMeta}>
                {item.categoryName} · {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : 'Draft'}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  errorText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  headerCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 84, height: 84, borderRadius: 42 },
  avatarText: { color: colors.white, fontSize: 32, fontWeight: '800' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800' },
  username: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  bio: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', marginTop: spacing.sm },
  socialRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  socialPill: {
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
  socialPillDisabled: { opacity: 0.5 },
  socialText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  mediaRow: { gap: spacing.sm },
  mediaCard: { width: 150, height: 110, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface },
  mediaImage: { width: '100%', height: '100%' },
  mediaVideo: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  buttons: { gap: spacing.sm },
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
  emptyText: { color: colors.textFaint, fontSize: typography.small.fontSize },
  announcementCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    gap: 4,
  },
  announcementTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  announcementBody: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  announcementMeta: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
});
