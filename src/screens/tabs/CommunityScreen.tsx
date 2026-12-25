import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '../../components/ui';
import { PlaceholderBadge, TabPage } from '../../components/PlaceholderScreen';
import { colors, radius, spacing, typography } from '../../theme/tokens';

/** Tab 3 — Community (official announcements; read-only for normal users). */
export default function CommunityScreen() {
  return (
    <TabPage title="Community" subtitle="Official announcements & updates">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.banner}>
          <Ionicons name="megaphone-outline" size={18} color={colors.primaryBright} />
          <Text style={styles.bannerText}>
            Official channel — only admins and authorized creators can publish.
          </Text>
        </View>

        {[1, 2].map((n) => (
          <Card key={n} style={styles.post}>
            <View style={styles.postHead}>
              <View style={styles.avatar}>
                <Ionicons name="flash" size={16} color={colors.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.author}>FFx Axis Team</Text>
                <Text style={styles.time}>Announcement · just now</Text>
              </View>
              <PlaceholderBadge label="Official" />
            </View>

            <Text style={styles.postTitle}>Announcement placeholder #{n}</Text>
            <Text style={styles.postBody}>
              Official updates, announcements and creator posts will appear here with images,
              videos, links and reactions.
            </Text>

            <View style={styles.mediaPlaceholder}>
              <Ionicons name="image-outline" size={26} color={colors.textFaint} />
              <Text style={styles.mediaText}>Media placeholder</Text>
            </View>

            <View style={styles.reactions}>
              <View style={styles.reactionPill}>
                <Ionicons name="heart-outline" size={15} color={colors.textMuted} />
                <Text style={styles.reactionText}>0</Text>
              </View>
              <View style={styles.reactionPill}>
                <Ionicons name="thumbs-up-outline" size={15} color={colors.textMuted} />
                <Text style={styles.reactionText}>0</Text>
              </View>
              <View style={styles.reactionPill}>
                <Ionicons name="chatbubble-outline" size={14} color={colors.textMuted} />
                <Text style={styles.reactionText}>0</Text>
              </View>
            </View>
          </Card>
        ))}

        <Card style={styles.note}>
          <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} />
          <Text style={styles.noteText}>
            Publishing and reactions arrive in Phase 3. Normal users cannot post here.
          </Text>
        </Card>
      </ScrollView>
    </TabPage>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  bannerText: { flex: 1, color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '600' },
  post: { gap: spacing.sm, padding: spacing.lg },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  author: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  time: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  postTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  postBody: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
  },
  mediaPlaceholder: {
    height: 130,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  mediaText: { color: colors.textFaint, fontSize: typography.small.fontSize },
  reactions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  reactionText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  noteText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
  },
});
