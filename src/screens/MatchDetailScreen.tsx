import { useCallback, useEffect, useMemo, useState } from 'react';
import { PlayerSelectionModal, type SelectablePlayer } from '../components/matches/PlayerSelectionModal';
import { fetchMyTeam } from '../services/esportsService';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useToast } from '../components/esports/Toast';
import { useAppDialog } from '../components/AppDialog';
import {
  WinnerStrip,
  formatMatchDate,
  matchGameTypeLabel,
  matchMapLabel,
  matchModeLabel,
  matchStatusColor,
  matchStatusLabel,
  matchTeamModeLabel,
} from '../components/matches/MatchCard';
import { ApiClientError } from '../services/apiClient';
import {
  cancelMatchRegistration,
  fetchMatchDetail,
  fetchMatchMetaDefinitions,
  fetchMyMatchCredentials,
  fetchSavedMatchIds,
  registerTeamForMatch,
  submitMatchDispute,
  toggleSavedMatch,
} from '../services/matchesService';
import { chatRealtime } from '../services/chatRealtime';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { MatchDetailPayload, MatchMetaDefinitions } from '../types/matches';

type Nav = NativeStackNavigationProp<MainStackParamList, 'MatchDetail'>;
type Route = RouteProp<MainStackParamList, 'MatchDetail'>;

const CONFIG_ROWS: { section: string; keys: [string, string][] }[] = [
  {
    section: 'Gameplay Attributes',
    keys: [
      ['movementSpeed', 'Movement Speed'],
      ['hp', 'HP'],
      ['jumpHeight', 'Jump Height'],
      ['ep', 'EP'],
      ['revival', 'Revival'],
      ['supplyGadget', 'Supply Gadget'],
      ['ammoLimit', 'Ammo Limit'],
    ],
  },
  {
    section: 'Gameplay Rules',
    keys: [
      ['warChest', 'War Chest'],
      ['loadout', 'Loadout'],
      ['friendlyFire', 'Friendly Fire'],
      ['headshot', 'Headshot'],
      ['gunAttributes', 'Gun Attributes'],
      ['genericEnemyOutfit', 'Generic Enemy Outfit'],
      ['inGameMission', 'In-game Mission'],
      ['preciseAim', 'Precise Aim'],
      ['inMatchQuests', 'In-match Quests'],
    ],
  },
  {
    section: 'Event Gameplay Settings',
    keys: [
      ['eventGameplay', 'Event Gameplay'],
      ['airdrop', 'Airdrop'],
      ['quitOutPenalty', 'Quit-out Penalty'],
      ['zoneShrinkSpeed', 'Zone Shrink Speed'],
      ['vehicles', 'Vehicles'],
      ['outOfZoneDamage', 'Out-of-zone Damage'],
      ['highTierLootZone', 'High-tier Loot Zone'],
      ['movingSafeZone', 'Moving Safe Zone'],
      ['deathSpectate', 'Death Spectate'],
      ['switchPositions', 'Switch Positions'],
      ['blockEmulators', 'Block Emulators'],
    ],
  },
];

function prettyValue(choice: { kind: string; value: string } | null | undefined): string | null {
  if (!choice) return null;
  if (choice.kind === 'custom') return choice.value || 'Custom';
  return choice.value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={3}>
        {value}
      </Text>
    </View>
  );
}

function Section({
  title,
  icon,
  children,
  accent = colors.primaryBright,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
  accent?: string;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionIcon}>
          <Ionicons name={icon} size={16} color={accent} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

/** Match Detail — full match page with registration, credentials, result, dispute and reporting. */
export default function MatchDetailScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { matchId } = route.params;
  const { showToast } = useToast();
  const { showDialog } = useAppDialog();

  const [detail, setDetail] = useState<MatchDetailPayload | null>(null);
  const [defs, setDefs] = useState<MatchMetaDefinitions | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [credentials, setCredentials] = useState<{ roomId?: string; roomPassword?: string; released?: boolean } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [data, definitions] = await Promise.all([
          fetchMatchDetail(matchId, isRefresh),
          fetchMatchMetaDefinitions().catch(() => null),
        ]);
        setDetail(data);
        setDefs(definitions);
        // Saved/bookmark state.
        try {
          const ids = await fetchSavedMatchIds(isRefresh);
          setSaved(ids.includes(matchId));
        } catch {
          setSaved(false);
        }
        // Try to load credentials (backend returns plaintext only when released + eligible).
        try {
          const creds = await fetchMyMatchCredentials(matchId);
          setCredentials(creds.roomId || creds.roomPassword ? { roomId: creds.roomId, roomPassword: creds.roomPassword, released: creds.released } : null);
        } catch {
          setCredentials(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load this match.');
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

  useEffect(() => {
    const unsubscribe = chatRealtime.addListener((event: unknown) => {
      const e = event as { type?: string; matchId?: string };
      if ((e?.type === 'match' || e?.type === 'match:counters') && (!e.matchId || e.matchId === matchId)) {
        void load(true);
      }
    });
    return unsubscribe;
  }, [load, matchId]);

  const match = detail?.match ?? null;
  const eligibility = detail?.eligibility ?? null;
  const registration = detail?.registration ?? null;
  const result = detail?.result ?? null;
  const [playerPicker, setPlayerPicker] = useState<{ required: number } | null>(null);
  const [teamPlayers, setTeamPlayers] = useState<SelectablePlayer[]>([]);
  const [teamLoaded, setTeamLoaded] = useState(false);

  const join = async () => {
    if (!match) return;
    if (eligibility && !eligibility.eligible) {
      showDialog('Cannot join', eligibility.reason ?? 'Your team is not eligible for this match.');
      return;
    }
    const teamSize = Number((match as unknown as { config?: { team?: { players?: number } } }).config?.team?.players ?? 4);
    // Team matches: the leader selects exactly `teamSize` players (Duo=2, Squad=4)
    // from their team via the shared player-selection modal.
    if (match.registrationType !== 'individual') {
      try {
        const res = await fetchMyTeam();
        const roster = (res.team?.members ?? []).map((m) => ({
          uid: m.uid,
          username: m.username,
          realName: m.realName,
          ign: m.ign,
          gameUid: m.gameUid,
          avatar: m.avatar,
          role: m.role,
        }));
        setTeamPlayers(roster);
        setTeamLoaded(true);
        if (roster.length < teamSize) {
          showDialog('Team too small', `You need at least ${teamSize} team members to register for this match.`);
          return;
        }
        setPlayerPicker({ required: teamSize });
      } catch (err) {
        showDialog('Could not load your team', err instanceof Error ? err.message : 'Try again.');
      }
      return;
    }
    await doRegister();
  };

  const doRegister = async (playerUids?: string[]) => {
    if (!match) return;
    setJoining(true);
    try {
      await registerTeamForMatch(match.id, playerUids ? { playerUids } : undefined);
      showToast('Registration confirmed!', 'checkmark-circle');
      await load(true);
    } catch (err) {
      showDialog('Could not join match', err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setJoining(false);
    }
  };

  const cancelRegistration = () => {
    if (!match) return;
    showDialog('Leave match?', 'You will be removed from this match. You can re-join while registration is open. You can leave only before 60 minutes of the match start time.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave match', style: 'destructive', onPress: () => void doCancel() },
    ]);
  };

  const doCancel = async () => {
    if (!match) return;
    setCancelling(true);
    try {
      await cancelMatchRegistration(match.id);
      // Leaving a match must remove it from My Matches immediately (clear cached pages).
      const { invalidateCachePrefix } = await import('../services/dataCache');
      await invalidateCachePrefix('mymatches:');
      showToast('You left the match');
      await load(true);
      // Navigate to MyMatches to refresh the my-matches list and remove the cancelled match
      navigation.navigate('MyMatches');
    } catch (err) {
      showDialog('Could not leave match', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setCancelling(false);
    }
  };

  const copy = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    showToast(`${label} copied!`);
  };

  const openLink = async (url: string) => {
    if (!/^https?:\/\//i.test(url)) {
      showToast('Invalid link', 'alert-circle');
      return;
    }
    const ok = await Linking.canOpenURL(url).catch(() => false);
    if (!ok) {
      showToast('Could not open link', 'alert-circle');
      return;
    }
    void Linking.openURL(url);
  };

  const customFields = useMemo(() => {
    if (!match) return [];
    if (match.classification === 'creator' && match.creatorFormSnapshot?.fields) {
      return match.creatorFormSnapshot.fields
        .filter((field) => field.enabled !== false && match.customValues[field.key] !== undefined && match.customValues[field.key] !== '' && match.customValues[field.key] !== null)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((field) => ({
          label: field.label,
          value: Array.isArray(match.customValues[field.key]) ? (match.customValues[field.key] as unknown[]).join(', ') : String(match.customValues[field.key]),
        }));
    }
    if (!defs) return [];
    return defs.fields
      .filter((f) => f.visible && match.customValues[f.id] !== undefined && match.customValues[f.id] !== '' && match.customValues[f.id] !== null)
      .map((f) => ({ label: f.label, value: Array.isArray(match.customValues[f.id]) ? (match.customValues[f.id] as unknown[]).join(', ') : String(match.customValues[f.id]) }));
  }, [defs, match]);

  if (loading) {
    return (
      <EsportsScaffold title="Match Details" leadingIcon="calendar-outline">
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </EsportsScaffold>
    );
  }

  if (error || !match) {
    return (
      <EsportsScaffold title="Match Details" leadingIcon="calendar-outline">
        <View style={styles.emptyBox}>
          <Ionicons name="alert-circle-outline" size={30} color={colors.danger} />
          <Text style={styles.emptyTitle}>Could not load this match</Text>
          <Text style={styles.emptyText}>{error ?? 'Match not found'}</Text>
          <Pressable onPress={() => void load()} style={styles.retryBtn} accessibilityRole="button" accessibilityLabel="Retry">
            <Ionicons name="refresh-outline" size={16} color={colors.primaryBright} />
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </EsportsScaffold>
    );
  }

  const statusColor = matchStatusColor(match.status);
  const dateText = formatMatchDate(match);
  const mode = matchModeLabel(match);
  const gameType = matchGameTypeLabel(match);
  const map = matchMapLabel(match);
  const teamMode = matchTeamModeLabel(match);
  const isVideoBanner = match.config?.bannerMediaType === 'video' && /^https?:\/\//i.test(match.videoUrl);
  const organizer = match.organizer;
  const organizerName = organizer?.kind === 'custom' && organizer.name ? organizer.name : 'FFx Axis';
  const organizerImage = organizer?.kind === 'custom' ? organizer.profileImageUrl : '';
  const links = [...(match.socialLinks ?? []), ...(match.buttons ?? []), ...(organizer?.socialLinks ?? []), ...(organizer?.buttons ?? [])].filter((l) => l.visible !== false && l.url);
  const isRegistered = registration?.status === 'confirmed' || registration?.status === 'waitlisted' || registration?.status === 'pending';
  const canCancel = isRegistered && (match.capacity?.allowCancel !== false);
  const canLeave = detail?.canLeave !== false;
  const isIndividual = (match.registrationType ?? 'team') === 'individual';
  const credentialsReleased = credentials?.released === true && (credentials.roomId || credentials.roomPassword);

  return (
    <EsportsScaffold title="Match Details" leadingIcon="calendar-outline">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} colors={[colors.primaryBright]} />}
      >
        {/* Hero cover */}
        <View style={styles.hero}>
          {isVideoBanner ? (
            <Pressable
              style={[styles.heroImg, styles.videoBanner]}
              onPress={() => void Linking.openURL(match.videoUrl).catch(() => showToast('Could not open this video', 'alert-circle'))}
              accessibilityRole="button"
              accessibilityLabel="Open match video banner"
            >
              <Ionicons name="play-circle" size={48} color={colors.white} />
              <Text style={styles.videoBannerText}>Tap to play video banner</Text>
            </Pressable>
          ) : match.coverImageUrl ? (
            <Image source={{ uri: match.coverImageUrl }} style={styles.heroImg} />
          ) : (
            <View style={[styles.heroImg, { backgroundColor: 'rgba(56, 182, 255, 0.18)' }]} />
          )}
          <View style={styles.heroScrim} />
          <View style={styles.heroTop}>
            <View style={[styles.statusPill, { borderColor: `${statusColor}88`, backgroundColor: `${statusColor}22` }]}>
              <Text style={[styles.statusText, { color: statusColor }]}>{matchStatusLabel(match.status)}</Text>
            </View>
            {match.categoryName ? (
              <View style={styles.categoryPill}>
                <Text style={styles.categoryText}>{match.categoryName}</Text>
              </View>
            ) : null}
            <Pressable
              onPress={async () => {
                if (savingToggle) return;
                setSavingToggle(true);
                try {
                  const next = await toggleSavedMatch(match.id);
                  setSaved(next);
                  showToast(next ? 'Match saved' : 'Removed from saved', next ? 'bookmark' : 'bookmark-outline');
                } catch {
                  showToast('Could not update saved match', 'alert-circle');
                } finally {
                  setSavingToggle(false);
                }
              }}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel={saved ? 'Remove from saved matches' : 'Save match'}
            >
              <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={17} color={saved ? colors.warning : colors.white} />
            </Pressable>
            <Pressable
              onPress={() => navigation.navigate('ShareMatch', { matchId: match.id, title: match.title })}
              style={styles.saveBtn}
              accessibilityRole="button"
              accessibilityLabel="Share match to a group"
            >
              <Ionicons name="share-social-outline" size={17} color={colors.white} />
            </Pressable>
          </View>
          <View style={styles.heroBottom}>
            <Text style={styles.heroTitle}>{match.title}</Text>
            {dateText ? (
              <View style={styles.heroDateRow}>
                <Ionicons name="calendar-outline" size={13} color="#B9D9F3" />
                <Text style={styles.heroDate}>{dateText}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Winner announcement (published only) */}
        {match.status === 'success' && match.winner ? (
          <WinnerStrip winner={match.winner} onViewResult={() => navigation.navigate('MatchResult', { matchId: match.id })} compact />
        ) : null}

        {/* Live counters */}
        <View style={styles.counterRow}>
          <View style={styles.counterCard}>
            <Ionicons name="people" size={18} color={colors.primaryBright} />
            <Text style={styles.counterNum}>{match.registeredTeams}</Text>
            <Text style={styles.counterLabel}>Teams joined</Text>
          </View>
          <View style={styles.counterCard}>
            <Ionicons name="person" size={18} color={colors.success} />
            <Text style={styles.counterNum}>{match.registeredPlayers}</Text>
            <Text style={styles.counterLabel}>Players</Text>
          </View>
          {match.roomCapacity !== null ? (
            <View style={styles.counterCard}>
              <Ionicons name="albums" size={18} color={colors.warning} />
              <Text style={styles.counterNum}>{Math.max(0, match.roomCapacity - match.registeredTeams)}</Text>
              <Text style={styles.counterLabel}>Slots left</Text>
            </View>
          ) : null}
          {match.waitlistedTeams > 0 ? (
            <View style={styles.counterCard}>
              <Ionicons name="hourglass" size={18} color={colors.textMuted} />
              <Text style={styles.counterNum}>{match.waitlistedTeams}</Text>
              <Text style={styles.counterLabel}>Waitlist</Text>
            </View>
          ) : null}
        </View>

        {/* Registration / eligibility */}
        {match.status === 'active' ? (
          <View style={styles.registerCard}>
            {isRegistered ? (
              <>
                <View style={styles.registeredRow}>
                  <Ionicons
                    name={registration?.status === 'pending' ? 'hourglass-outline' : 'checkmark-circle'}
                    size={18}
                    color={registration?.status === 'pending' ? colors.warning : colors.success}
                  />
                  <Text style={[styles.registeredText, registration?.status === 'pending' && { color: colors.warning }]}>
                    {registration?.status === 'pending'
                      ? 'Registration pending admin approval'
                      : registration?.status === 'waitlisted'
                        ? 'You are on the waitlist'
                        : isIndividual
                          ? 'You are registered for this match'
                          : `Registered as ${registration?.teamName ?? 'your team'}`}
                  </Text>
                </View>
                {isRegistered && canLeave ? (
                  <Pressable onPress={cancelRegistration} disabled={cancelling} style={({ pressed }) => [styles.cancelBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Leave match">
                    {cancelling ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="exit-outline" size={16} color={colors.danger} />}
                    <Text style={styles.cancelBtnText}>Leave Match</Text>
                  </Pressable>
                ) : isRegistered && !canLeave ? (
                  <View style={styles.ineligibleRow}>
                    <Ionicons name="lock-closed-outline" size={15} color={colors.warning} />
                    <Text style={styles.ineligibleText}>{detail?.leaveReason ?? 'You can only leave before 60 minutes of the match start time.'}</Text>
                  </View>
                ) : null}
              </>
            ) : eligibility?.eligible ? (
              <>
                <Text style={styles.eligibleText}>
                  {isIndividual
                    ? 'You are eligible to register for this match.'
                    : `Your team ${eligibility.team?.teamName ? `(${eligibility.team.teamName})` : ''} is eligible to join.`}
                </Text>
                <Pressable onPress={() => void join()} disabled={joining} style={({ pressed }) => [styles.joinBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Join match">
                  {joining ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="add-circle-outline" size={18} color={colors.white} />}
                  <Text style={styles.joinBtnText}>
                    {match.registrationOpen ? (match.approvalMode === 'manual' ? 'Request to Join' : 'Join Match') : 'Registration Closed'}
                  </Text>
                </Pressable>
              </>
            ) : (
              <View style={styles.ineligibleRow}>
                <Ionicons name="lock-closed-outline" size={16} color={colors.warning} />
                <Text style={styles.ineligibleText}>
                  {eligibility?.reason ?? (match.registrationOpen ? 'Your team is not eligible for this match.' : 'Registration is not open right now.')}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {/* Room credentials */}
        {match.status !== 'draft' ? (
          <Section title="Room Credentials" icon="key-outline" accent={credentialsReleased ? colors.success : colors.textMuted}>
            {credentialsReleased ? (
              <View style={styles.credentialsBox}>
                <View style={styles.credRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.credLabel}>ROOM ID</Text>
                    <Text style={styles.credValue} selectable>
                      {credentials?.roomId || '—'}
                    </Text>
                  </View>
                  {credentials?.roomId ? (
                    <Pressable onPress={() => void copy(credentials.roomId ?? '', 'Room ID')} style={styles.copyBtn} accessibilityRole="button" accessibilityLabel="Copy room ID">
                      <Ionicons name="copy-outline" size={15} color={colors.primaryBright} />
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.credRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.credLabel}>ROOM PASSWORD</Text>
                    <Text style={styles.credValue} selectable>
                      {credentials?.roomPassword || '—'}
                    </Text>
                  </View>
                  {credentials?.roomPassword ? (
                    <Pressable onPress={() => void copy(credentials.roomPassword ?? '', 'Password')} style={styles.copyBtn} accessibilityRole="button" accessibilityLabel="Copy room password">
                      <Ionicons name="copy-outline" size={15} color={colors.primaryBright} />
                    </Pressable>
                  ) : null}
                </View>
                {detail?.credentials?.note ? <Text style={styles.credNote}>{detail.credentials.note}</Text> : null}
              </View>
            ) : detail?.credentials?.hasCredentials ? (
              <View style={styles.lockedCred}>
                <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                <Text style={styles.lockedCredText}>
                  {detail.credentials.releaseMode === 'scheduled' && detail.credentials.releaseAt
                    ? `Credentials will be released on ${new Date(detail.credentials.releaseAt).toLocaleString()} for registered teams.`
                    : 'Credentials are not released yet. Only registered teams will see the Room ID and password once released.'}
                </Text>
              </View>
            ) : (
              <Text style={styles.noCred}>Room credentials have not been announced yet. The organizer will release them before the match starts.</Text>
            )}
          </Section>
        ) : null}

        {/* Announcements from the organizer */}
        {(match.announcements ?? []).length > 0 ? (
          <Section title="Match Announcements" icon="megaphone-outline" accent={colors.warning}>
            {(match.announcements ?? [])
              .slice()
              .sort((a, b) => Number(b.pinned) - Number(a.pinned))
              .map((a) => (
                <View key={a.id} style={styles.announcementBox}>
                  <View style={styles.announcementHead}>
                    {a.pinned ? <Ionicons name="pin" size={12} color={colors.warning} /> : null}
                    <Text style={styles.announcementTitle}>{a.title}</Text>
                  </View>
                  <Text style={styles.announcementBody}>{a.body}</Text>
                </View>
              ))}
          </Section>
        ) : null}

        {/* About */}
        {match.description ? (
          <Section title="About this match" icon="information-circle-outline">
            <Text style={styles.bodyText}>{match.description}</Text>
          </Section>
        ) : null}

        {/* Eligibility requirements */}
        {eligibility ? (
          <Section title="Eligibility Requirements" icon="shield-checkmark-outline">
            <View style={styles.requirementPill}>
              <Ionicons
                name={eligibility.eligible ? 'checkmark-circle' : 'close-circle-outline'}
                size={15}
                color={eligibility.eligible ? colors.success : colors.warning}
              />
              <Text style={[styles.requirementPillText, { color: eligibility.eligible ? colors.success : colors.warning }]}>
                {eligibility.registered
                  ? 'Your team is registered for this match'
                  : eligibility.eligible
                    ? 'Your team is eligible to join'
                    : eligibility.reason ?? 'Your team is not eligible'}
              </Text>
            </View>
            {(eligibility.requirements ?? []).length > 0 ? (
              <View style={styles.requirementList}>
                {(eligibility.requirements ?? []).map((req, i) => (
                  <View key={`${req}-${i}`} style={styles.requirementRow}>
                    <Ionicons name="ellipse" size={5} color={colors.primaryBright} />
                    <Text style={styles.requirementText}>{req}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {eligibility.team ? (
              <Text style={styles.requirementTeam}>
                Your team: {eligibility.team.teamName}
                {eligibility.team.categoryName ? ` · ${eligibility.team.categoryName}` : ''}
                {typeof eligibility.team.ranking === 'number' ? ` · Rank #${eligibility.team.ranking}` : ''}
              </Text>
            ) : null}
          </Section>
        ) : null}

        {/* Configuration */}
        <Section title="Match Configuration" icon="options-outline">
          <View style={styles.infoTable}>
            {mode ? <InfoRow label="Game Mode" value={mode} /> : null}
            {gameType ? <InfoRow label="Match Type" value={gameType} /> : null}
            {map ? <InfoRow label="Map" value={map} /> : null}
            {teamMode ? <InfoRow label="Team Mode" value={teamMode} /> : null}
            {match.config?.team?.minLevel !== null && match.config?.team?.minLevel !== undefined ? (
              <InfoRow label="Minimum Level" value={String(match.config.team.minLevel)} />
            ) : null}
            {match.config?.team?.spectators ? <InfoRow label="Spectators" value={String(match.config.team.spectators)} /> : null}
            {match.config?.team?.presetMode ? <InfoRow label="Preset Mode" value={match.config.team.presetMode === 'classic' ? 'Classic' : 'Custom'} /> : null}
            {match.config?.characterSkills ? <InfoRow label="Character Skills" value={prettyValue(match.config.characterSkills) ?? ''} /> : null}
            {match.config?.voice ? <InfoRow label="Voice Communication" value={prettyValue(match.config.voice) ?? ''} /> : null}
            {match.config?.environment ? <InfoRow label="Environment" value={prettyValue(match.config.environment) ?? ''} /> : null}
            {customFields.map((f) => (
              <InfoRow key={f.label} label={f.label} value={f.value} />
            ))}
          </View>
          {CONFIG_ROWS.map((group) => {
            const source = group.section === 'Event Gameplay Settings' ? match.config?.event : group.section === 'Gameplay Rules' ? match.config?.rules : match.config?.gameplay;
            const rows = group.keys
              .map(([key, label]) => ({ label, value: prettyValue((source as Record<string, { kind: string; value: string } | null> | undefined)?.[key]) }))
              .filter((r): r is { label: string; value: string } => Boolean(r.value));
            if (rows.length === 0) return null;
            return (
              <View key={group.section} style={styles.configGroup}>
                <Text style={styles.configGroupTitle}>{group.section}</Text>
                <View style={styles.infoTable}>
                  {rows.map((r) => (
                    <InfoRow key={r.label} label={r.label} value={r.value} />
                  ))}
                </View>
              </View>
            );
          })}
          <Text style={styles.configNote}>
            Configuration is provided by the organizer. FFx Axis does not enforce these settings inside Free Fire — the organizer
            applies them in the in-game room.
          </Text>
        </Section>

        {/* Organizer */}
        <Section title="Organizer" icon="shield-checkmark-outline">
          <View style={styles.organizerRow}>
            {organizerImage ? (
              <Image source={{ uri: organizerImage }} style={styles.organizerAvatar} />
            ) : (
              <View style={[styles.organizerAvatar, styles.organizerFallback]}>
                <Ionicons name="shield-checkmark" size={20} color={colors.primaryBright} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.organizerName}>{organizerName}</Text>
              {organizer?.kind === 'custom' && organizer.description ? <Text style={styles.organizerDesc}>{organizer.description}</Text> : null}
            </View>
          </View>
          {organizer?.kind === 'custom' && organizer.website ? (
            <Pressable onPress={() => void openLink(organizer.website)} style={styles.linkPill} accessibilityRole="link" accessibilityLabel="Organizer website">
              <Ionicons name="globe-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.linkPillText} numberOfLines={1}>{organizer.website}</Text>
            </Pressable>
          ) : null}
        </Section>

        {/* Social links & buttons */}
        {links.length > 0 ? (
          <Section title="Links & Streaming" icon="link-outline">
            <View style={styles.linksWrap}>
              {links.map((l, i) => (
                <Pressable
                  key={`${l.url}-${i}`}
                  onPress={() => void openLink(l.url)}
                  style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.8 }]}
                  accessibilityRole="link"
                  accessibilityLabel={l.title || l.platform}
                >
                  <Ionicons
                    name={
                      l.platform === 'youtube' ? 'logo-youtube'
                        : l.platform === 'facebook' ? 'logo-facebook'
                          : l.platform === 'instagram' ? 'logo-instagram'
                            : l.platform === 'tiktok' ? 'logo-tiktok'
                              : l.platform === 'discord' ? 'logo-discord'
                                : l.platform === 'whatsapp' ? 'logo-whatsapp'
                                  : 'link-outline'
                    }
                    size={15}
                    color={colors.primaryBright}
                  />
                  <Text style={styles.linkBtnText} numberOfLines={1}>
                    {l.title || l.platform}
                  </Text>
                  <Ionicons name="open-outline" size={12} color={colors.textFaint} />
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}

        {/* Rules */}
        {match.rulesText ? (
          <Section title="Match Rules" icon="document-text-outline">
            <Text style={styles.bodyText}>{match.rulesText}</Text>
          </Section>
        ) : null}

        {/* Result & dispute */}
        {result?.published ? (
          <Section title="Official Result" icon="trophy-outline" accent={colors.warning}>
            <Pressable onPress={() => navigation.navigate('MatchResult', { matchId: match.id })} style={styles.resultLink} accessibilityRole="button" accessibilityLabel="Open full result">
              <Ionicons name="trophy" size={16} color={colors.warning} />
              <Text style={styles.resultLinkText}>View full result & media</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </Pressable>
            {result.disputesOpen ? (
              <Pressable onPress={() => setDisputeOpen(true)} style={styles.disputeBtn} accessibilityRole="button" accessibilityLabel="Submit dispute">
                <Ionicons name="flag-outline" size={15} color={colors.danger} />
                <Text style={styles.disputeBtnText}>Submit a dispute</Text>
              </Pressable>
            ) : result.disputeDeadline ? (
              <Text style={styles.disputeClosed}>Dispute window closed on {new Date(result.disputeDeadline).toLocaleString()}.</Text>
            ) : null}
          </Section>
        ) : null}

        {/* Report */}
        <Pressable onPress={() => setReportOpen(true)} style={({ pressed }) => [styles.reportBtn, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Report this match">
          <Ionicons name="flag-outline" size={16} color={colors.danger} />
          <Text style={styles.reportBtnText}>{detail?.reported ? 'You reported this match · Report again' : 'Report a player, team or this match'}</Text>
        </Pressable>

        <View style={{ height: spacing.xl }} />
      </ScrollView>

      {reportOpen ? <ReportModal matchId={match.id} onClose={() => setReportOpen(false)} onSubmitted={() => { setReportOpen(false); void load(true); }} /> : null}
      {disputeOpen ? <DisputeModal matchId={match.id} onClose={() => setDisputeOpen(false)} onSubmitted={() => { setDisputeOpen(false); void load(true); }} /> : null}
      {playerPicker && teamLoaded ? (
        <PlayerSelectionModal
          visible={true}
          players={teamPlayers}
          required={playerPicker.required}
          title={playerPicker.required === 2 ? 'Select 2 players (Duo)' : `Select ${playerPicker.required} players (Squad)`}
          onCancel={() => setPlayerPicker(null)}
          onConfirm={(uids) => { setPlayerPicker(null); void doRegister(uids); }}
        />
      ) : null}
    </EsportsScaffold>
  );
}

/* ------------------------------------------------------------------ */
/* Report modal                                                        */
/* ------------------------------------------------------------------ */

function ReportModal({ matchId, onClose, onSubmitted }: { matchId: string; onClose: () => void; onSubmitted: () => void }) {
  const { showToast } = useToast();
  const [type, setType] = useState<'match' | 'team' | 'player' | 'other'>('match');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetTeamId, setTargetTeamId] = useState('');
  const [targetPlayerUid, setTargetPlayerUid] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (title.trim().length < 3 || description.trim().length < 3) {
      setError('Enter a title and description (at least 3 characters).');
      return;
    }
    if (type === 'team' && !targetTeamId.trim()) {
      setError('Enter the team ID you are reporting.');
      return;
    }
    if (type === 'player' && !targetPlayerUid.trim()) {
      setError('Enter the player UID/username you are reporting.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { submitMatchReport } = await import('../services/matchesService');
      await submitMatchReport({
        type,
        matchId,
        targetTeamId: targetTeamId.trim(),
        targetPlayerUid: targetPlayerUid.trim(),
        title: title.trim(),
        description: description.trim(),
        evidence: [],
      });
      showToast('Report submitted', 'flag');
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit the report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHead}>
            <Text style={styles.modalTitle}>Report</Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>What are you reporting?</Text>
            <View style={styles.choiceRow}>
              {(['match', 'team', 'player', 'other'] as const).map((t) => (
                <Pressable key={t} onPress={() => setType(t)} style={[styles.choice, type === t && styles.choiceActive]} accessibilityRole="radio" accessibilityState={{ selected: type === t }}>
                  <Text style={[styles.choiceText, type === t && styles.choiceTextActive]}>{t.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
            {type === 'team' ? (
              <>
                <Text style={styles.fieldLabel}>Reported team ID (internal team id)</Text>
                <TextInput value={targetTeamId} onChangeText={setTargetTeamId} style={styles.input} placeholder="Team id" placeholderTextColor={colors.textFaint} autoCapitalize="none" />
              </>
            ) : null}
            {type === 'player' ? (
              <>
                <Text style={styles.fieldLabel}>Reported player (uid or @username)</Text>
                <TextInput value={targetPlayerUid} onChangeText={setTargetPlayerUid} style={styles.input} placeholder="@username or uid" placeholderTextColor={colors.textFaint} autoCapitalize="none" />
              </>
            ) : null}
            <Text style={styles.fieldLabel}>Title</Text>
            <TextInput value={title} onChangeText={setTitle} style={styles.input} placeholder="What happened?" placeholderTextColor={colors.textFaint} maxLength={120} />
            <Text style={styles.fieldLabel}>Description</Text>
            <TextInput value={description} onChangeText={setDescription} style={[styles.input, styles.textArea]} multiline placeholder="Describe the issue in detail…" placeholderTextColor={colors.textFaint} maxLength={3000} />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <Pressable onPress={() => void submit()} disabled={submitting} style={({ pressed }) => [styles.modalPrimary, submitting && { opacity: 0.6 }, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Submit report">
              {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.modalPrimaryText}>Submit Report</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Dispute modal                                                       */
/* ------------------------------------------------------------------ */

function DisputeModal({ matchId, onClose, onSubmitted }: { matchId: string; onClose: () => void; onSubmitted: () => void }) {
  const { showToast } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (title.trim().length < 3 || description.trim().length < 3) {
      setError('Enter a title and description (at least 3 characters).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitMatchDispute(matchId, { title: title.trim(), description: description.trim(), evidence: [] });
      showToast('Dispute submitted', 'flag');
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit the dispute.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHead}>
            <Text style={styles.modalTitle}>Submit a dispute</Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Title</Text>
            <TextInput value={title} onChangeText={setTitle} style={styles.input} placeholder="e.g. Score recorded incorrectly" placeholderTextColor={colors.textFaint} maxLength={120} />
            <Text style={styles.fieldLabel}>Description</Text>
            <TextInput value={description} onChangeText={setDescription} style={[styles.input, styles.textArea]} multiline placeholder="Explain your dispute with as much detail as possible…" placeholderTextColor={colors.textFaint} maxLength={3000} />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <Pressable onPress={() => void submit()} disabled={submitting} style={({ pressed }) => [styles.modalPrimary, submitting && { opacity: 0.6 }, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Submit dispute">
              {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.modalPrimaryText}>Submit Dispute</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: { alignItems: 'center', gap: spacing.sm, padding: spacing.xxl, margin: spacing.lg, backgroundColor: 'rgba(13, 17, 25, 0.8)', borderRadius: radius.xl, borderWidth: 1, borderColor: colors.surfaceBorder },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, height: 42, borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
  retryText: { color: colors.primaryBright, fontSize: 13, fontWeight: '700' },
  hero: { height: 190, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: 'rgba(8, 11, 18, 0.9)', justifyContent: 'space-between' },
  heroImg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: undefined, height: undefined },
  videoBanner: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(13, 19, 31, 0.95)' },
  videoBannerText: { color: colors.white, fontSize: 12, fontWeight: '700', marginTop: 6 },
  heroScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5, 7, 13, 0.45)' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md },
  saveBtn: {
    marginLeft: 'auto',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(5, 7, 13, 0.6)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  categoryPill: { backgroundColor: 'rgba(5, 7, 13, 0.72)', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  categoryText: { color: colors.text, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  heroBottom: { padding: spacing.lg },
  heroTitle: { color: colors.white, fontSize: 24, fontWeight: '800', letterSpacing: 0.2 },
  heroDateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  heroDate: { color: '#B9D9F3', fontSize: 12.5, fontWeight: '700' },
  counterRow: { flexDirection: 'row', gap: spacing.sm },
  counterCard: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingVertical: spacing.md,
  },
  counterNum: { color: colors.text, fontSize: 20, fontWeight: '800' },
  counterLabel: { color: colors.textFaint, fontSize: 10, fontWeight: '700' },
  registerCard: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    padding: spacing.lg,
    gap: spacing.md,
  },
  eligibleText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  joinBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 50, borderRadius: radius.lg, backgroundColor: colors.primary },
  joinBtnText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  registeredRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  registeredText: { flex: 1, color: colors.success, fontSize: 13.5, fontWeight: '800' },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255, 77, 106, 0.35)', backgroundColor: 'rgba(255, 77, 106, 0.08)' },
  cancelBtnText: { color: colors.danger, fontSize: 13.5, fontWeight: '800' },
  ineligibleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: 'rgba(255, 182, 72, 0.1)', borderRadius: radius.md, padding: spacing.md },
  ineligibleText: { flex: 1, color: colors.warning, fontSize: 12.5, fontWeight: '700', lineHeight: 18 },
  section: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 2 },
  sectionIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  bodyText: { color: colors.textMuted, fontSize: 13, fontWeight: '500', lineHeight: 20 },
  requirementPill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  requirementPillText: { flex: 1, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  requirementList: { gap: 5 },
  requirementRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  requirementText: { flex: 1, color: colors.textMuted, fontSize: 12.5, fontWeight: '600' },
  requirementTeam: { color: colors.textFaint, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  announcementBox: { backgroundColor: 'rgba(255, 182, 72, 0.08)', borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255, 182, 72, 0.25)', padding: spacing.md, gap: 3 },
  announcementHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  announcementTitle: { flex: 1, color: colors.warning, fontSize: 13, fontWeight: '800' },
  announcementBody: { color: colors.text, fontSize: 12.5, fontWeight: '500', lineHeight: 18 },
  infoTable: { gap: 0 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.surfaceBorder },
  infoLabel: { color: colors.textMuted, fontSize: 12.5, fontWeight: '600' },
  infoValue: { color: colors.text, fontSize: 12.5, fontWeight: '800', textAlign: 'right', flexShrink: 1 },
  configGroup: { marginTop: spacing.sm, gap: 6 },
  configGroupTitle: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  configNote: { color: colors.textFaint, fontSize: 11, fontWeight: '600', lineHeight: 16, marginTop: spacing.sm },
  credentialsBox: { gap: spacing.sm },
  credRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(8, 11, 18, 0.8)', borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(47, 224, 140, 0.25)', padding: spacing.md },
  credLabel: { color: colors.textFaint, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  credValue: { color: colors.white, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  copyBtn: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  credNote: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  lockedCred: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: 'rgba(138, 151, 173, 0.1)', borderRadius: radius.md, padding: spacing.md },
  lockedCredText: { flex: 1, color: colors.textMuted, fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  noCred: { color: colors.textMuted, fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  organizerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  organizerAvatar: { width: 46, height: 46, borderRadius: 23 },
  organizerFallback: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  organizerName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  organizerDesc: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 2, lineHeight: 17 },
  linkPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(8, 11, 18, 0.8)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, paddingHorizontal: spacing.md, paddingVertical: 9 },
  linkPillText: { flex: 1, color: colors.primaryBright, fontSize: 12, fontWeight: '700' },
  linksWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(8, 11, 18, 0.8)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.surfaceBorder, paddingHorizontal: spacing.md, paddingVertical: 9 },
  linkBtnText: { color: colors.text, fontSize: 12.5, fontWeight: '700', maxWidth: 160 },
  resultLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(255, 182, 72, 0.1)', borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255, 182, 72, 0.3)', paddingHorizontal: spacing.md, paddingVertical: 11 },
  resultLinkText: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800' },
  disputeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.sm, height: 42, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255, 77, 106, 0.3)', backgroundColor: 'rgba(255, 77, 106, 0.06)' },
  disputeBtnText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  disputeClosed: { color: colors.textFaint, fontSize: 11.5, fontWeight: '600', marginTop: spacing.sm },
  reportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: radius.md, borderWidth: 1, borderColor: 'rgba(255, 77, 106, 0.25)', backgroundColor: 'rgba(255, 77, 106, 0.05)' },
  reportBtnText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '86%', borderWidth: 1, borderColor: colors.surfaceBorder },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.surfaceBorder },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  modalBody: { padding: spacing.lg, gap: spacing.sm },
  fieldLabel: { color: colors.textMuted, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.5, marginTop: spacing.sm },
  input: { backgroundColor: 'rgba(18, 23, 38, 0.92)', borderWidth: 1, borderColor: colors.surfaceBorder, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 11, color: colors.text, fontSize: 14, fontWeight: '500' },
  textArea: { minHeight: 90, textAlignVertical: 'top' },
  choiceRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  choice: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surfaceRaised },
  choiceActive: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBright },
  choiceText: { color: colors.textMuted, fontSize: 11, fontWeight: '800' },
  choiceTextActive: { color: colors.primaryBright },
  errorText: { color: colors.danger, fontSize: 12.5, fontWeight: '700' },
  modalPrimary: { height: 50, borderRadius: radius.lg, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: spacing.md },
  modalPrimaryText: { color: colors.white, fontSize: 15, fontWeight: '800' },
});