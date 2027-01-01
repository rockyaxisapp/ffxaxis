import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { PlayerAvatar, TeamCard } from '../components/esports/TeamCard';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { deleteMyTeam, fetchMyTeam, leaveMyTeam, removeTeamMember } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MyTeam } from '../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList, 'MyTeam'>;

function ActionTile({
  icon,
  label,
  hint,
  onPress,
  danger,
  badge,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  onPress: () => void;
  danger?: boolean;
  badge?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.actionTile, danger && styles.actionTileDanger, pressed && { opacity: 0.75 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.actionIcon, danger && { backgroundColor: colors.dangerSoft }]}>
        <Ionicons name={icon} size={19} color={danger ? colors.danger : colors.primaryBright} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.actionLabel, danger && { color: colors.danger }]} numberOfLines={1}>
          {label}
        </Text>
        {hint ? (
          <Text style={styles.actionHint} numberOfLines={1}>
            {hint}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View style={styles.actionBadge}>
          <Text style={styles.actionBadgeText}>{badge}</Text>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={17} color={colors.textFaint} />
      )}
    </Pressable>
  );
}

/** My Team — the signed-in player's team management hub. */
export default function MyTeamScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();
  const [team, setTeam] = useState<MyTeam | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await fetchMyTeam(isRefresh);
      setTeam(result.team);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your team.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return undefined;
    }, [load]),
  );

  const isLeader = team?.myRole === 'leader';

  const confirmRemove = (member: { uid: string; username: string }) => {
    showDialog(
      'Remove player?',
      `Remove @${member.username || 'this player'} from your team? They will be free to join another team.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusyUid(member.uid);
            try {
              await removeTeamMember(member.uid, 'Removed by team leader');
              showToast('Player removed', 'person-remove');
              await load(true);
            } catch (err) {
              showDialog('Could not remove player', err instanceof Error ? err.message : 'Please try again.');
            } finally {
              setBusyUid(null);
            }
          },
        },
      ],
    );
  };

  const confirmDelete = () => {
    showDialog(
      'Delete team?',
      'Your team will be archived and removed from public listings. This cannot be undone.',
      [
        { text: 'Keep team', style: 'cancel' },
        {
          text: 'Delete team',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteMyTeam('Deleted by team leader');
              showToast('Team deleted', 'trash');
              navigation.goBack();
            } catch (err) {
              showDialog('Could not delete team', err instanceof Error ? err.message : 'Please try again.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  const confirmLeave = () => {
    if (!team) return;
    const isLeader = team.myRole === 'leader';
    const others = team.members.filter((m) => m.uid !== team.members.find((x) => x.role === 'leader')?.uid);
    if (isLeader && others.length > 0) {
      const next = others[0]!;
      showDialog(
        'Leave team & transfer leadership?',
        `You are the team leader. Leadership will be transferred to @${next.username || 'the next member'} and you will leave. You can then create or join another team.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Transfer & leave',
            style: 'destructive',
            onPress: async () => {
              setLeaving(true);
              try {
                const res = await leaveMyTeam({ transferToUid: next.uid, reason: 'Leader left team' });
                showToast(res.transferredTo ? 'Leadership transferred · you left the team' : 'You left the team', 'people-outline');
                await load(true);
              } catch (err) {
                showDialog('Could not leave team', err instanceof Error ? err.message : 'Please try again.');
              } finally {
                setLeaving(false);
              }
            },
          },
        ],
      );
      return;
    }
    showDialog(
      isLeader ? 'Leave and close your team?' : 'Leave team?',
      isLeader
        ? 'You are the only member. Leaving will close (delete) the team so you can create or join another one later.'
        : 'You will leave this team and can then create or join another team (one team per player).',
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: isLeader ? 'Close team & leave' : 'Leave team',
          style: 'destructive',
          onPress: async () => {
            setLeaving(true);
            try {
              const res = await leaveMyTeam({ reason: isLeader ? 'Leader left and closed the team' : 'Left team' });
              showToast(res.deletedTeam ? 'Team closed · you left' : 'You left the team', 'exit-outline');
              await load(true);
            } catch (err) {
              showDialog('Could not leave team', err instanceof Error ? err.message : 'Please try again.');
            } finally {
              setLeaving(false);
            }
          },
        },
      ],
    );
  };

  return (
    <EsportsScaffold title="My Team" subtitle={team ? `${team.categoryName}${team.ranking ? ` · Rank #${team.ranking}` : ''}` : 'Your squad hub'}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />
        }
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : error ? (
          <View style={styles.emptyBox}>
            <Ionicons name="alert-circle-outline" size={30} color={colors.danger} />
            <Text style={styles.emptyTitle}>Could not load your team</Text>
            <Text style={styles.emptyText}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.emptyBtn} accessibilityRole="button" accessibilityLabel="Retry">
              <Ionicons name="refresh-outline" size={16} color={colors.white} />
              <Text style={styles.emptyBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : !team ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="shield-outline" size={30} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>No team joined yet</Text>
            <Text style={styles.emptyText}>
              Start a four-player squad in the Normal section or accept an invitation from a team leader.
            </Text>
            <Pressable
              onPress={() => navigation.navigate('CreateTeam')}
              style={({ pressed }) => [styles.emptyBtn, styles.emptyBtnPrimary, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel="Create a team in Normal"
            >
              <Ionicons name="add-circle-outline" size={18} color={colors.white} />
              <Text style={styles.emptyBtnText}>Create a Team in Normal</Text>
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('TeamInvitations')}
              style={({ pressed }) => [styles.secondaryLink, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
              accessibilityLabel="View team invitations"
            >
              <Ionicons name="mail-unread-outline" size={15} color={colors.primaryBright} />
              <Text style={styles.secondaryLinkText}>View team invitations</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* Team summary chips */}
            <View style={styles.summaryRow}>
              <View style={styles.summaryChip}>
                <Text style={styles.summaryLabel}>SECTION</Text>
                <Text style={styles.summaryValue}>{team.categoryName}</Text>
              </View>
              <View style={styles.summaryChip}>
                <Text style={styles.summaryLabel}>RANKING</Text>
                <Text style={styles.summaryValue}>{team.ranking !== null ? `#${team.ranking}` : 'Unranked'}</Text>
              </View>
              <View style={styles.summaryChip}>
                <Text style={styles.summaryLabel}>MY ROLE</Text>
                <Text style={[styles.summaryValue, { color: isLeader ? colors.primaryBright : colors.text }]}>
                  {isLeader ? 'Leader' : 'Member'}
                </Text>
              </View>
            </View>

            <TeamCard team={team} highlight />

            {team.status !== 'active' ? (
              <View style={styles.warningBox}>
                <Ionicons name="warning-outline" size={16} color={colors.warning} />
                <Text style={styles.warningText}>
                  {team.status === 'suspended'
                    ? 'This team is temporarily suspended by an administrator.'
                    : 'This team has been banned by an administrator.'}
                </Text>
              </View>
            ) : null}

            {/* Leader-only management */}
            {isLeader ? (
              <>
                <Text style={styles.groupLabel}>LEADER TOOLS</Text>
                <View style={styles.actionCard}>
                  <ActionTile
                    icon="create-outline"
                    label="Edit Team"
                    hint="Name and short bio"
                    onPress={() => navigation.navigate('EditTeam', { name: team.name, bio: team.bio })}
                  />
                  <ActionTile
                    icon="person-add-outline"
                    label="Invite Player"
                    hint={team.memberCount >= 4 ? 'Roster is full — remove a player first' : 'Invite-only membership'}
                    onPress={() => navigation.navigate('InvitePlayer')}
                  />
                  <ActionTile
                    icon="mail-unread-outline"
                    label="Pending Invitations"
                    hint="Sent invitations and their status"
                    onPress={() => navigation.navigate('InvitePlayer', { tab: 'sent' })}
                  />
                  <ActionTile
                    icon="key-outline"
                    label="Private Team ID"
                    hint="View and copy your permanent ID"
                    onPress={() => navigation.navigate('TeamIdDisplay')}
                  />
                  <ActionTile
                    icon="trending-up-outline"
                    label="Qualification History"
                    hint="Promotions and ranking changes"
                    onPress={() => navigation.navigate('TeamHistory')}
                  />
                </View>

                <Text style={styles.groupLabel}>ROSTER MANAGEMENT</Text>
                <View style={styles.rosterList}>
                  {team.members.map((member) => (
                    <View key={member.uid} style={styles.rosterRow}>
                      <PlayerAvatar uri={member.avatar} fallback={member.username} size={40} ring={member.role === 'leader'} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.playerHandle} numberOfLines={1}>
                          @{member.username || 'player'}
                        </Text>
                        <Text style={styles.playerMeta} numberOfLines={1}>
                          {member.ign || '—'} · UID {member.gameUid || '—'}
                        </Text>
                      </View>
                      {member.role === 'leader' ? (
                        <View style={styles.leaderTag}>
                          <Text style={styles.leaderTagText}>LEADER</Text>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => confirmRemove(member)}
                          disabled={busyUid === member.uid}
                          style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.75 }]}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${member.username || 'player'}`}
                        >
                          {busyUid === member.uid ? (
                            <ActivityIndicator size="small" color={colors.danger} />
                          ) : (
                            <Ionicons name="person-remove-outline" size={15} color={colors.danger} />
                          )}
                          <Text style={styles.removeBtnText}>Remove</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>

                <Pressable
                  onPress={confirmDelete}
                  disabled={deleting}
                  style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.8 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Delete team"
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={colors.danger} />
                  ) : (
                    <Ionicons name="trash-outline" size={17} color={colors.danger} />
                  )}
                  <Text style={styles.deleteBtnText}>Delete Team</Text>
                </Pressable>
              </>
            ) : (
              <View style={styles.memberNote}>
                <Ionicons name="information-circle-outline" size={16} color={colors.primaryBright} />
                <Text style={styles.memberNoteText}>
                  Team management is handled by the team leader. You can leave the team to create or join another one (one team per player).
                </Text>
              </View>
            )}
            {team ? (
              <Pressable
                onPress={confirmLeave}
                disabled={leaving || deleting}
                style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.8 }, { borderColor: 'rgba(255,182,72,0.4)', backgroundColor: 'rgba(255,182,72,0.06)' }]}
                accessibilityRole="button"
                accessibilityLabel="Leave team"
              >
                {leaving ? (
                  <ActivityIndicator size="small" color={colors.warning} />
                ) : (
                  <Ionicons name="exit-outline" size={17} color={colors.warning} />
                )}
                <Text style={[styles.deleteBtnText, { color: colors.warning }]}>Leave Team</Text>
              </Pressable>
            ) : null}
          </>
        )}
        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.8)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 46,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  emptyBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primaryBright },
  emptyBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  secondaryLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs },
  secondaryLinkText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
  summaryRow: { flexDirection: 'row', gap: spacing.sm },
  summaryChip: {
    flex: 1,
    backgroundColor: 'rgba(13, 17, 25, 0.9)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: 2,
  },
  summaryLabel: { color: colors.textFaint, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  summaryValue: { color: colors.text, fontSize: 14, fontWeight: '800' },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(255, 182, 72, 0.12)',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  warningText: { flex: 1, color: colors.warning, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  groupLabel: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1, marginTop: spacing.xs, paddingLeft: 2 },
  actionCard: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.xs,
    gap: 2,
  },
  actionTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  actionTileDanger: {},
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  actionHint: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  actionBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  actionBadgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  rosterList: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  rosterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  playerHandle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  playerMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  leaderTag: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  leaderTagText: { color: colors.primaryBright, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  removeBtnText: { color: colors.danger, fontSize: 11, fontWeight: '800' },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.35)',
    backgroundColor: 'rgba(255, 77, 106, 0.08)',
    marginTop: spacing.xs,
  },
  deleteBtnText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
  memberNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(30, 144, 255, 0.08)',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  memberNoteText: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600', lineHeight: 17 },
});