import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { fetchMatchDetail, fetchMatchResult } from '../services/matchesService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MatchResultView, MatchSummary } from '../types/matches';

type Nav = NativeStackNavigationProp<MainStackParamList, 'MatchResult'>;
type Route = RouteProp<MainStackParamList, 'MatchResult'>;

/** Full published result page: winner, runner-up, third place, notes, media. */
export default function MatchResultScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { matchId } = route.params;
  const [result, setResult] = useState<MatchResultView | null>(null);
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [r, d] = await Promise.all([
          fetchMatchResult(matchId, isRefresh),
          fetchMatchDetail(matchId, isRefresh).catch(() => null),
        ]);
        setResult(r);
        setMatch(d?.match ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the result.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [matchId],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
      return undefined;
    }, [load]),
  );

  const openMedia = async (url: string) => {
    if (/^https?:\/\//i.test(url)) await Linking.openURL(url).catch(() => undefined);
  };

  if (loading) {
    return (
      <EsportsScaffold title="Match Result" leadingIcon="trophy-outline">
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </EsportsScaffold>
    );
  }

  if (error || !result) {
    return (
      <EsportsScaffold title="Match Result" leadingIcon="trophy-outline">
        <View style={styles.emptyBox}>
          <Ionicons name="alert-circle-outline" size={30} color={colors.danger} />
          <Text style={styles.emptyTitle}>Could not load the result</Text>
          <Text style={styles.emptyText}>{error ?? 'Result unavailable'}</Text>
        </View>
      </EsportsScaffold>
    );
  }

  if (!result.published || !result.winner) {
    return (
      <EsportsScaffold title="Match Result" leadingIcon="trophy-outline">
        <View style={styles.emptyBox}>
          <Ionicons name="hourglass-outline" size={30} color={colors.warning} />
          <Text style={styles.emptyTitle}>Result not published yet</Text>
          <Text style={styles.emptyText}>
            The organizer has not published an official verified result for this match yet. Unverified results are never shown
            as official winners.
          </Text>
          <Pressable onPress={() => navigation.goBack()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={16} color={colors.primaryBright} />
            <Text style={styles.backBtnText}>Back to match</Text>
          </Pressable>
        </View>
      </EsportsScaffold>
    );
  }

  const winner = result.winner;

  return (
    <EsportsScaffold title="Match Result" subtitle={match?.title ?? ''} leadingIcon="trophy-outline">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />}
      >
        {/* Champion hero */}
        <LinearGradient colors={['rgba(255, 182, 72, 0.35)', 'rgba(40, 26, 8, 0.95)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.verifiedPill}>
            <Ionicons name="checkmark-circle" size={12} color={colors.success} />
            <Text style={styles.verifiedText}>VERIFIED OFFICIAL RESULT</Text>
          </View>
          <View style={styles.winnerAvatar}>
            {winner.teamImage ? <Image source={{ uri: winner.teamImage }} style={styles.winnerAvatarImg} /> : <Text style={styles.winnerAvatarText}>{(winner.teamName || '?').charAt(0).toUpperCase()}</Text>}
          </View>
          <Text style={styles.winnerTitle}>{winner.title || 'Champion'}</Text>
          <Text style={styles.winnerTeam}>{winner.teamName}</Text>
          <View style={styles.winnerMetaRow}>
            {winner.teamIdCode ? (
              <View style={styles.metaPill}>
                <Ionicons name="barcode-outline" size={12} color={colors.warning} />
                <Text style={styles.metaPillText}>{winner.teamIdCode}</Text>
              </View>
            ) : null}
            {winner.leaderName ? (
              <View style={styles.metaPill}>
                <Ionicons name="person-outline" size={12} color={colors.warning} />
                <Text style={styles.metaPillText}>@{winner.leaderName}</Text>
              </View>
            ) : null}
          </View>
          {winner.description ? <Text style={styles.winnerDesc}>{winner.description}</Text> : null}
        </LinearGradient>

        {/* Podium */}
        {result.runnerUp || result.thirdPlace ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Podium</Text>
            {result.runnerUp ? (
              <View style={styles.podiumRow}>
                <View style={[styles.medal, { backgroundColor: 'rgba(192, 197, 206, 0.2)' }]}>
                  <Text style={styles.medalText}>2</Text>
                </View>
                <Text style={styles.podiumName}>{result.runnerUp.teamName}</Text>
                <Text style={styles.podiumCode}>{result.runnerUp.teamIdCode}</Text>
              </View>
            ) : null}
            {result.thirdPlace ? (
              <View style={styles.podiumRow}>
                <View style={[styles.medal, { backgroundColor: 'rgba(205, 127, 50, 0.24)' }]}>
                  <Text style={styles.medalText}>3</Text>
                </View>
                <Text style={styles.podiumName}>{result.thirdPlace.teamName}</Text>
                <Text style={styles.podiumCode}>{result.thirdPlace.teamIdCode}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Notes */}
        {result.notes ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Result Notes</Text>
            <Text style={styles.bodyText}>{result.notes}</Text>
          </View>
        ) : null}

        {/* Media */}
        {result.media.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Result Media</Text>
            <View style={styles.mediaGrid}>
              {result.media.map((m, i) => (
                <Pressable key={`${m.url}-${i}`} onPress={() => void openMedia(m.url)} style={styles.mediaItem} accessibilityRole="button" accessibilityLabel={m.caption || 'Open media'}>
                  {m.kind === 'image' ? (
                    <Image source={{ uri: m.url }} style={styles.mediaImg} />
                  ) : (
                    <View style={styles.mediaVideo}>
                      <Ionicons name="play-circle" size={34} color={colors.white} />
                    </View>
                  )}
                  {m.caption ? (
                    <Text style={styles.mediaCaption} numberOfLines={1}>
                      {m.caption}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {result.publishedAt ? (
          <Text style={styles.publishedAt}>Published {new Date(result.publishedAt).toLocaleString()}</Text>
        ) : null}

        <Pressable onPress={() => navigation.navigate('MatchDetail', { matchId })} style={styles.matchLink} accessibilityRole="button" accessibilityLabel="Back to match details">
          <Ionicons name="calendar-outline" size={15} color={colors.primaryBright} />
          <Text style={styles.matchLinkText}>Back to match details</Text>
        </Pressable>

        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: { alignItems: 'center', gap: spacing.sm, padding: spacing.xxl, margin: spacing.lg, backgroundColor: 'rgba(13, 17, 25, 0.8)', borderRadius: radius.xl, borderWidth: 1, borderColor: colors.surfaceBorder },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm, paddingHorizontal: spacing.lg, height: 42, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
  backBtnText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.5)',
    padding: spacing.xl,
  },
  verifiedPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(47, 224, 140, 0.16)', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  verifiedText: { color: colors.success, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5 },
  winnerAvatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(255, 182, 72, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255, 182, 72, 0.7)',
    marginTop: spacing.xs,
  },
  winnerAvatarImg: { width: 84, height: 84 },
  winnerAvatarText: { color: colors.warning, fontSize: 34, fontWeight: '800' },
  winnerTitle: { color: colors.warning, fontSize: 13, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
  winnerTeam: { color: colors.white, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  winnerMetaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  metaPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(5, 7, 13, 0.5)', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  metaPillText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  winnerDesc: { color: 'rgba(255,255,255,0.82)', fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 19 },
  section: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  bodyText: { color: colors.textMuted, fontSize: 13, fontWeight: '500', lineHeight: 20 },
  podiumRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 6 },
  medal: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  medalText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  podiumName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  podiumCode: { color: colors.textFaint, fontSize: 11, fontWeight: '700' },
  mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  mediaItem: { width: '48%', borderRadius: radius.md, overflow: 'hidden', backgroundColor: 'rgba(8, 11, 18, 0.8)', borderWidth: 1, borderColor: colors.surfaceBorder },
  mediaImg: { width: '100%', height: 110 },
  mediaVideo: { width: '100%', height: 110, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8, 11, 18, 0.9)' },
  mediaCaption: { color: colors.textMuted, fontSize: 11, fontWeight: '600', padding: 6 },
  publishedAt: { color: colors.textFaint, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  matchLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
  matchLinkText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
});