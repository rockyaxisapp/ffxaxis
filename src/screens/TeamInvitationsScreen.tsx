import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { PlayerAvatar } from '../components/esports/TeamCard';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { acceptTeamInvitation, fetchMyInvitations, rejectTeamInvitation } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { TeamInvitation } from '../types/esports';

function timeLeft(value: string | null): string {
  if (!value) return '';
  const ms = Date.parse(value) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const hours = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

/** Team Invitations — incoming invitations for the signed-in player (accept / reject). */
export default function TeamInvitationsScreen() {
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setInvitations(await fetchMyInvitations(isRefresh));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load invitations.');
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

  const accept = async (invitation: TeamInvitation) => {
    setBusyId(invitation.id);
    try {
      await acceptTeamInvitation(invitation.id);
      showToast(`Joined ${invitation.teamName}!`, 'shield-checkmark');
      await load(true);
    } catch (err) {
      showDialog('Could not join team', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const reject = (invitation: TeamInvitation) => {
    showDialog('Reject invitation?', `Reject the invitation to join ${invitation.teamName}?`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: async () => {
          setBusyId(invitation.id);
          try {
            await rejectTeamInvitation(invitation.id);
            showToast('Invitation rejected');
            await load(true);
          } catch (err) {
            showDialog('Could not reject invitation', err instanceof Error ? err.message : 'Please try again.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const pending = invitations.filter((i) => i.status === 'pending');
  const resolved = invitations.filter((i) => i.status !== 'pending');

  return (
    <EsportsScaffold title="Team Invitations" subtitle="Invitations from team leaders">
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
            <Ionicons name="alert-circle-outline" size={28} color={colors.danger} />
            <Text style={styles.emptyTitle}>Could not load invitations</Text>
            <Text style={styles.emptyText}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.retryBtn} accessibilityRole="button" accessibilityLabel="Retry">
              <Ionicons name="refresh-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : invitations.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="mail-open-outline" size={30} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>No team invitations</Text>
            <Text style={styles.emptyText}>
              Only team leaders can invite players. When a leader invites you, it will appear here.
            </Text>
          </View>
        ) : (
          <>
            {pending.length > 0 ? (
              <>
                <Text style={styles.groupLabel}>PENDING · {pending.length}</Text>
                {pending.map((invitation) => {
                  const inviter = invitation.invitedBy;
                  return (
                    <View key={invitation.id} style={[styles.card, styles.cardPending]}>
                      <View style={styles.cardTop}>
                        <PlayerAvatar uri={inviter?.avatar} fallback={inviter?.username ?? invitation.teamName} size={44} ring />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.teamName} numberOfLines={1}>
                            {invitation.teamName}
                          </Text>
                          <Text style={styles.invitedBy} numberOfLines={1}>
                            Invited by @{inviter?.username || 'leader'} · {invitation.team?.categoryName ?? 'Normal'}
                          </Text>
                          <Text style={styles.expiry}>{timeLeft(invitation.expiresAt)}</Text>
                        </View>
                      </View>
                      <View style={styles.actions}>
                        <Pressable
                          onPress={() => reject(invitation)}
                          disabled={busyId === invitation.id}
                          style={({ pressed }) => [styles.rejectBtn, pressed && { opacity: 0.75 }]}
                          accessibilityRole="button"
                          accessibilityLabel="Reject invitation"
                        >
                          <Ionicons name="close" size={17} color={colors.danger} />
                          <Text style={styles.rejectText}>Reject</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void accept(invitation)}
                          disabled={busyId === invitation.id}
                          style={({ pressed }) => [styles.acceptBtn, pressed && { opacity: 0.85 }]}
                          accessibilityRole="button"
                          accessibilityLabel="Accept invitation"
                        >
                          {busyId === invitation.id ? (
                            <ActivityIndicator size="small" color={colors.white} />
                          ) : (
                            <Ionicons name="checkmark" size={18} color={colors.white} />
                          )}
                          <Text style={styles.acceptText}>Accept & Join</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </>
            ) : null}

            {resolved.length > 0 ? (
              <>
                <Text style={styles.groupLabel}>HISTORY</Text>
                {resolved.map((invitation) => (
                  <View key={invitation.id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.teamName} numberOfLines={1}>
                          {invitation.teamName}
                        </Text>
                        <Text style={styles.invitedBy} numberOfLines={1}>
                          @{invitation.invitedBy?.username || 'leader'} · {invitation.team?.categoryName ?? ''}
                        </Text>
                      </View>
                      <View style={styles.resolvedPill}>
                        <Text style={styles.resolvedText}>{invitation.status.toUpperCase()}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </>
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
    gap: spacing.sm,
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
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.lg,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  retryText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
  groupLabel: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1, paddingLeft: 2 },
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardPending: { borderColor: 'rgba(56, 182, 255, 0.35)' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  teamName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  invitedBy: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  expiry: { color: colors.warning, fontSize: 11, fontWeight: '700', marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  rejectBtn: {
    flex: 1,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.35)',
    backgroundColor: 'rgba(255, 77, 106, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  rejectText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
  acceptBtn: {
    flex: 1.6,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  acceptText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  resolvedPill: {
    backgroundColor: 'rgba(138, 151, 173, 0.12)',
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  resolvedText: { color: colors.textMuted, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.5 },
});