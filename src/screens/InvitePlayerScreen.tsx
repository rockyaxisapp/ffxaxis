import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { PlayerAvatar } from '../components/esports/TeamCard';
import { TeamUserSearch } from '../components/esports/TeamUserSearch';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import {
  cancelTeamInvitation,
  fetchMyTeam,
  fetchTeamInvitations,
  sendTeamInvitation,
} from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MyTeam, TeamInvitation } from '../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList, 'InvitePlayer'>;
type Route = RouteProp<MainStackParamList, 'InvitePlayer'>;

function timeLeft(value: string | null): string {
  if (!value) return '';
  const ms = Date.parse(value) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const hours = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

function statusColor(status: TeamInvitation['status']): string {
  if (status === 'pending') return colors.primaryBright;
  if (status === 'accepted') return colors.success;
  if (status === 'rejected') return colors.danger;
  return colors.textMuted;
}

/** Invite Player — leader-only invitation flow with username search and sent-invitation tracking. */
export default function InvitePlayerScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();
  const [tab, setTab] = useState<'invite' | 'sent'>(route.params?.tab === 'sent' ? 'sent' : 'invite');
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [myTeam, setMyTeam] = useState<MyTeam | null>(null);

  const loadMyTeam = useCallback(async () => {
    try {
      const result = await fetchMyTeam();
      setMyTeam(result.team);
    } catch {
      // Roster size is also enforced on the backend.
    }
  }, []);

  useEffect(() => {
    void loadMyTeam();
  }, [loadMyTeam]);

  const loadSent = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const list = await fetchTeamInvitations(isRefresh);
      setInvitations(list);
    } catch (err) {
      showDialog('Could not load invitations', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showDialog]);

  useEffect(() => {
    void loadSent();
  }, [loadSent]);

  const send = async (uid: string, username: string) => {
    if (myTeam && myTeam.memberCount >= 4) {
      showDialog(
        'Team is full (4/4)',
        'A team must have exactly four players. Remove a player from My Team before inviting a replacement.',
      );
      return;
    }
    setSendingTo(uid);
    try {
      await sendTeamInvitation(uid);
      showToast(`Invitation sent to @${username || 'player'}`, 'paper-plane');
      setTab('sent');
      await loadSent(true);
    } catch (err) {
      showDialog('Could not send invitation', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSendingTo(null);
    }
  };

  const cancel = (invitation: TeamInvitation) => {
    showDialog('Cancel invitation?', `Cancel the pending invitation to @${invitation.invitedUser?.username || 'this player'}?`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel invite',
        style: 'destructive',
        onPress: async () => {
          setCancellingId(invitation.id);
          try {
            await cancelTeamInvitation(invitation.id);
            showToast('Invitation cancelled');
            await loadSent(true);
          } catch (err) {
            showDialog('Could not cancel invitation', err instanceof Error ? err.message : 'Please try again.');
          } finally {
            setCancellingId(null);
          }
        },
      },
    ]);
  };

  const pendingCount = invitations.filter((i) => i.status === 'pending').length;
  const rosterFull = (myTeam?.memberCount ?? 0) >= 4;

  return (
    <EsportsScaffold title="Invite Player" subtitle="Only team leaders can invite">
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void loadSent(true)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />
        }
      >
        <View style={styles.tabs}>
          <Pressable
            onPress={() => setTab('invite')}
            style={[styles.tab, tab === 'invite' && styles.tabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'invite' }}
          >
            <Ionicons name="person-add-outline" size={16} color={tab === 'invite' ? colors.primaryBright : colors.textMuted} />
            <Text style={[styles.tabText, tab === 'invite' && styles.tabTextActive]}>Invite</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setTab('sent');
              void loadSent();
            }}
            style={[styles.tab, tab === 'sent' && styles.tabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === 'sent' }}
          >
            <Ionicons name="mail-unread-outline" size={16} color={tab === 'sent' ? colors.primaryBright : colors.textMuted} />
            <Text style={[styles.tabText, tab === 'sent' && styles.tabTextActive]}>
              Pending Invitations{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </Text>
          </Pressable>
        </View>

        {tab === 'invite' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Find a player to invite</Text>
            <Text style={styles.cardSub}>
              Search by FFx Axis @username (main), Free Fire UID or game name (IGN). Invited players receive an
              in-app notification and can accept or reject. A team must always have exactly four active players.
            </Text>
            {rosterFull ? (
              <View style={styles.fullBox}>
                <View style={styles.fullIcon}>
                  <Ionicons name="lock-closed" size={18} color={colors.warning} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fullTitle}>Team is full · 4/4 players</Text>
                  <Text style={styles.fullText}>
                    A team cannot exceed four players. Remove one player from My Team first, then invite a
                    replacement.
                  </Text>
                  <Pressable
                    onPress={() => navigation.navigate('MyTeam')}
                    style={({ pressed }) => [styles.fullBtn, pressed && { opacity: 0.8 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Go to My Team to remove a player"
                  >
                    <Ionicons name="people-outline" size={15} color={colors.white} />
                    <Text style={styles.fullBtnText}>Manage roster in My Team</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {sendingTo ? (
              <View style={styles.sendingRow}>
                <ActivityIndicator size="small" color={colors.primaryBright} />
                <Text style={styles.sendingText}>Sending invitation…</Text>
              </View>
            ) : null}
            {!rosterFull ? (
              <TeamUserSearch
                placeholder="Username, Free Fire UID or IGN…"
                autoFocus={false}
                onSelect={(player) => {
                  if (sendingTo) return;
                  if (!player.ign || !player.gameUid) {
                    showDialog(
                      'Profile incomplete',
                      `@${player.username || 'This player'} must complete their Free Fire game name (IGN) and UID in their FFx Axis profile before joining a team.`,
                    );
                    return;
                  }
                  void send(player.uid, player.username);
                }}
              />
            ) : null}
          </View>
        ) : (
          <>
            {loading ? (
              <View style={styles.center}>
                <ActivityIndicator color={colors.primaryBright} />
              </View>
            ) : invitations.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="mail-open-outline" size={28} color={colors.primaryBright} />
                <Text style={styles.emptyTitle}>No invitations sent yet</Text>
                <Text style={styles.emptyText}>Invite players from the Invite tab. Invitations expire automatically after 72 hours.</Text>
              </View>
            ) : (
              <View style={styles.list}>
                {invitations.map((invitation) => {
                  const user = invitation.invitedUser;
                  const handle = `@${user?.username || 'player'}`;
                  const pending = invitation.status === 'pending';
                  return (
                    <View key={invitation.id} style={styles.inviteCard}>
                      <PlayerAvatar uri={user?.avatar} fallback={handle} size={42} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={styles.inviteHead}>
                          <Text style={styles.inviteHandle} numberOfLines={1}>
                            {handle}
                          </Text>
                          <View style={[styles.statusPill, { borderColor: `${statusColor(invitation.status)}55` }]}>
                            <Text style={[styles.statusText, { color: statusColor(invitation.status) }]}>
                              {invitation.status.toUpperCase()}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.inviteMeta} numberOfLines={1}>
                          {user?.ign ? `${user.ign} · UID ${user.gameUid}` : 'Profile info unavailable'}
                        </Text>
                        {pending ? (
                          <Text style={styles.inviteExpiry}>{timeLeft(invitation.expiresAt)}</Text>
                        ) : null}
                      </View>
                      {pending ? (
                        <Pressable
                          onPress={() => cancel(invitation)}
                          disabled={cancellingId === invitation.id}
                          style={({ pressed }) => [styles.cancelBtn, pressed && { opacity: 0.75 }]}
                          accessibilityRole="button"
                          accessibilityLabel={`Cancel invitation for ${handle}`}
                        >
                          {cancellingId === invitation.id ? (
                            <ActivityIndicator size="small" color={colors.danger} />
                          ) : (
                            <Ionicons name="close-circle-outline" size={16} color={colors.danger} />
                          )}
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  tabs: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: 'rgba(13, 17, 25, 0.9)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.xs,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: radius.md,
  },
  tabActive: { backgroundColor: colors.primarySoft },
  tabText: { color: colors.textMuted, fontSize: 12.5, fontWeight: '700' },
  tabTextActive: { color: colors.primaryBright },
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  cardSub: { color: colors.textMuted, fontSize: 12.5, fontWeight: '600', lineHeight: 18, marginBottom: spacing.xs },
  sendingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  sendingText: { color: colors.primaryBright, fontSize: 12.5, fontWeight: '700' },
  fullBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: 'rgba(255, 182, 72, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.3)',
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  fullIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 182, 72, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullTitle: { color: colors.warning, fontSize: 13.5, fontWeight: '800' },
  fullText: { color: colors.textMuted, fontSize: 12, fontWeight: '600', lineHeight: 17, marginTop: 3 },
  fullBtn: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  fullBtnText: { color: colors.white, fontSize: 12.5, fontWeight: '800' },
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
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  list: { gap: spacing.sm },
  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
  },
  inviteHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inviteHandle: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  statusPill: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  statusText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  inviteMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  inviteExpiry: { color: colors.warning, fontSize: 10.5, fontWeight: '700' },
  cancelBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});