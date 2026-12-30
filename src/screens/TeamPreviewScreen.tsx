import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { PlayerAvatar } from '../components/esports/TeamCard';
import { useToast } from '../components/esports/Toast';
import { ApiClientError } from '../services/apiClient';
import { createTeam } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { TeamSearchPlayer } from '../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList, 'TeamPreview'>;
type Route = RouteProp<MainStackParamList, 'TeamPreview'>;

interface PlayerRow {
  uid: string;
  username: string;
  ign: string;
  gameUid: string;
  avatar: string;
  role: 'leader' | 'member';
}

function PlayerPreviewCard({ player }: { player: PlayerRow }) {
  return (
    <View style={styles.playerCard}>
      <PlayerAvatar uri={player.avatar} fallback={player.username} size={48} ring={player.role === 'leader'} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.playerHead}>
          <Text style={styles.playerHandle} numberOfLines={1}>
            @{player.username || 'player'}
          </Text>
          {player.role === 'leader' ? (
            <View style={styles.leaderTag}>
              <Ionicons name="shield-checkmark" size={10} color={colors.primaryBright} />
              <Text style={styles.leaderTagText}>LEADER</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.playerMeta} numberOfLines={1}>
          Game Name: {player.ign || '—'}
        </Text>
        <Text style={styles.playerMeta} numberOfLines={1}>
          Game UID: {player.gameUid || '—'}
        </Text>
      </View>
    </View>
  );
}

/** Final confirmation screen before the backend creates the team. */
export default function TeamPreviewScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { showToast } = useToast();
  const { draft } = route.params;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problemUid, setProblemUid] = useState<string | null>(null);

  const players = draft.players.filter((p): p is TeamSearchPlayer => p !== null);
  const roster: PlayerRow[] = [
    { ...draft.leader, role: 'leader' },
    ...players.map((p) => ({
      uid: p.uid,
      username: p.username,
      ign: p.ign,
      gameUid: p.gameUid,
      avatar: p.avatar,
      role: 'member' as const,
    })),
  ];

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setProblemUid(null);
    try {
      await createTeam({
        name: draft.name,
        bio: draft.bio,
        playerUids: players.map((p) => p.uid),
      });
      showToast('Team created!', 'trophy');
      navigation.reset({
        index: 1,
        routes: [{ name: 'EsportsTeams' }, { name: 'MyTeam' }],
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (err.code === 'player_ineligible' || err.code === 'player_already_in_team') {
          // Surface which player needs attention from the message / details.
          const offending = players.find((p) =>
            p.username && err.message.toLowerCase().includes(`@${p.username.toLowerCase()}`),
          );
          if (offending) setProblemUid(offending.uid);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Could not create the team. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EsportsScaffold title="Team Preview" subtitle="Confirm before creating" onBack={() => navigation.goBack()}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="trophy" size={26} color={colors.primaryBright} />
          </View>
          <Text style={styles.teamName}>{draft.name}</Text>
          {draft.bio ? <Text style={styles.teamBio}>{draft.bio}</Text> : null}
          <View style={styles.sectionPill}>
            <Ionicons name="flag-outline" size={11} color={colors.primaryBright} />
            <Text style={styles.sectionPillText}>NORMAL SECTION</Text>
          </View>
        </View>

        <View style={styles.listHead}>
          <Ionicons name="people-outline" size={14} color={colors.primaryBright} />
          <Text style={styles.listHeadText}>FULL ROSTER · 4 PLAYERS</Text>
        </View>

        <View style={styles.playerList}>
          {roster.map((player) => (
            <View key={player.uid} style={problemUid === player.uid && styles.problemHighlight}>
              <PlayerPreviewCard player={player} />
            </View>
          ))}
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={17} color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>Team was not created</Text>
              <Text style={styles.errorText}>{error}</Text>
              {problemUid ? (
                <Text style={styles.errorHint}>Highlighted player needs attention — go back and replace them.</Text>
              ) : (
                <Text style={styles.errorHint}>Go back to edit the team or selected players.</Text>
              )}
            </View>
          </View>
        ) : null}

        <Pressable
          onPress={() => void submit()}
          disabled={submitting}
          style={({ pressed }) => [styles.primaryBtn, submitting && { opacity: 0.6 }, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel="Confirm and create team"
        >
          {submitting ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={20} color={colors.white} />
              <Text style={styles.primaryBtnText}>Confirm & Create Team</Text>
            </>
          )}
        </Pressable>

        <Pressable
          onPress={() => navigation.goBack()}
          disabled={submitting}
          style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.75 }]}
          accessibilityRole="button"
          accessibilityLabel="Go back and edit"
        >
          <Ionicons name="arrow-back-outline" size={17} color={colors.primaryBright} />
          <Text style={styles.ghostBtnText}>Go back & edit</Text>
        </Pressable>

        <Text style={styles.footHint}>
          Creating a team registers all four players in Normal. Your permanent Team ID is generated by the backend and
          stays private to you as the team leader.
        </Text>
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  hero: {
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.3)',
    padding: spacing.xl,
  },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  teamName: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  teamBio: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  sectionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: spacing.xs,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  sectionPillText: { color: colors.primaryBright, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xs },
  listHeadText: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1 },
  playerList: { gap: spacing.sm },
  problemHighlight: { borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.danger },
  playerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
  },
  playerHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  playerHandle: { flexShrink: 1, color: colors.text, fontSize: 14.5, fontWeight: '800' },
  leaderTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  leaderTagText: { color: colors.primaryBright, fontSize: 8.5, fontWeight: '800', letterSpacing: 0.5 },
  playerMeta: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: 'rgba(255, 77, 106, 0.1)',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorTitle: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  errorText: { color: colors.danger, fontSize: 12, fontWeight: '600', lineHeight: 17, marginTop: 2 },
  errorHint: { color: colors.warning, fontSize: 11.5, fontWeight: '600', marginTop: 4 },
  primaryBtn: {
    height: 54,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    shadowColor: colors.primary,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  primaryBtnText: { color: colors.white, fontSize: typography.heading.fontSize, fontWeight: '800' },
  ghostBtn: {
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  ghostBtnText: { color: colors.primaryBright, fontSize: 14, fontWeight: '700' },
  footHint: { color: colors.textFaint, fontSize: 11.5, fontWeight: '600', textAlign: 'center', lineHeight: 16 },
});