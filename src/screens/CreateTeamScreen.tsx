import { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { PlayerAvatar } from '../components/esports/TeamCard';
import { TeamUserSearch } from '../components/esports/TeamUserSearch';
import { useAppDialog } from '../components/AppDialog';
import { useAuth } from '../hooks/useAuth';
import { ErrorText } from '../components/ui';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { TeamSearchPlayer } from '../types/esports';

type Nav = NativeStackNavigationProp<MainStackParamList, 'CreateTeam'>;

const SLOT_COUNT = 3;
const BIO_MAX = 160;
const NAME_MAX = 30;

/** Screen context for the preview screen. */
export interface CreateTeamDraft {
  name: string;
  bio: string;
  players: (TeamSearchPlayer | null)[];
  leaderUid: string;
  leader: {
    uid: string;
    username: string;
    ign: string;
    gameUid: string;
    avatar: string;
  };
  /** Whether the leader is the current user (create mode). */
  canSubmit: boolean;
}

/**
 * Create Team (Normal only) — the creator is automatically the leader and must
 * pick three additional eligible FFx Axis players via verified username search.
 */
export default function CreateTeamScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const { showDialog } = useAppDialog();

  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [players, setPlayers] = useState<(TeamSearchPlayer | null)[]>([null, null, null]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const leader = useMemo(
    () => ({
      uid: profile?.uid ?? '',
      username: profile?.username ?? '',
      ign: profile?.ign ?? '',
      gameUid: profile?.gameUid ?? '',
      avatar: profile?.profileImageUrl ?? '',
    }),
    [profile],
  );

  const selectedUids = useMemo(
    () => players.filter((p): p is TeamSearchPlayer => p !== null).map((p) => p.uid),
    [players],
  );

  const excludeUids = useMemo(
    () => [leader.uid, ...selectedUids].filter(Boolean),
    [leader.uid, selectedUids],
  );

  const leaderMissingInfo = !leader.username || !leader.ign || !leader.gameUid;
  const filledCount = players.filter(Boolean).length;

  const selectPlayer = useCallback(
    (player: TeamSearchPlayer) => {
      if (player.uid === leader.uid) {
        setError('The team leader cannot be selected again.');
        return;
      }
      if (selectedUids.includes(player.uid)) {
        setError('That player is already selected in another slot.');
        return;
      }
      if (!player.ign || !player.gameUid) {
        setError(
          `@${player.username || 'This player'} must complete their Free Fire game name (IGN) and UID in their FFx Axis profile before joining a team.`,
        );
        return;
      }
      setError(null);
      setPlayers((current) => {
        const next = [...current];
        next[activeSlot] = player;
        return next;
      });
      const nextEmpty = players.findIndex((p, i) => p === null && i !== activeSlot);
      if (nextEmpty >= 0) setActiveSlot(nextEmpty);
    },
    [activeSlot, leader.uid, players, selectedUids],
  );

  const removePlayer = (slot: number) => {
    setPlayers((current) => {
      const next = [...current];
      next[slot] = null;
      return next;
    });
    setActiveSlot(slot);
    setError(null);
  };

  const goToPreview = () => {
    const trimmedName = name.trim();
    const trimmedBio = bio.trim();
    if (trimmedName.length < 3) {
      setError('Team name must be at least 3 characters.');
      return;
    }
    if (!/^[\p{L}\p{N} _.\-'!]+$/u.test(trimmedName)) {
      setError('Team name contains unsupported characters.');
      return;
    }
    if (trimmedBio.length > BIO_MAX) {
      setError(`Team bio must be at most ${BIO_MAX} characters.`);
      return;
    }
    if (leaderMissingInfo) {
      setError('Complete your FFx Axis gaming profile (username, Free Fire IGN and UID) before creating a team.');
      return;
    }
    const missing = players.some((p) => p === null);
    if (missing) {
      setError('A team needs exactly four players. Select all three additional players.');
      return;
    }
    const draft: CreateTeamDraft = {
      name: trimmedName,
      bio: trimmedBio,
      players,
      leaderUid: leader.uid,
      leader,
      canSubmit: true,
    };
    navigation.navigate('TeamPreview', { draft });
  };

  const confirmExit = () => {
    if (!name.trim() && !bio.trim() && filledCount === 0) {
      navigation.goBack();
      return;
    }
    showDialog('Discard team setup?', 'Your team details and selected players will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.goBack() },
    ]);
  };

  return (
    <EsportsScaffold title="Create Team" subtitle="Normal section · 4-player squad" onBack={confirmExit}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {leaderMissingInfo ? (
            <View style={styles.warningBox}>
              <Ionicons name="warning-outline" size={17} color={colors.warning} />
              <Text style={styles.warningText}>
                Your profile is missing a username, Free Fire IGN or UID. Complete your gaming profile before creating a team.
              </Text>
            </View>
          ) : null}

          {/* TEAM INFORMATION */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>TEAM INFORMATION</Text>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Team Name</Text>
              <TextInput
                value={name}
                onChangeText={(v) => {
                  setName(v);
                  setError(null);
                }}
                placeholder="e.g. Phantom Squad"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
                maxLength={NAME_MAX}
                autoCorrect={false}
                accessibilityLabel="Team name"
              />
              <Text style={styles.counter}>
                {name.trim().length}/{NAME_MAX}
              </Text>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Short Team Bio</Text>
              <TextInput
                value={bio}
                onChangeText={(v) => {
                  setBio(v);
                  setError(null);
                }}
                placeholder="A short line about your squad…"
                placeholderTextColor={colors.textFaint}
                style={[styles.input, styles.bioInput]}
                multiline
                maxLength={BIO_MAX}
                accessibilityLabel="Team bio"
              />
              <Text style={styles.counter}>
                {bio.trim().length}/{BIO_MAX}
              </Text>
            </View>
          </View>

          {/* TEAM LEADER */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeadRow}>
              <Text style={styles.sectionLabel}>TEAM LEADER</Text>
              <View style={styles.leaderPill}>
                <Ionicons name="shield-checkmark" size={11} color={colors.primaryBright} />
                <Text style={styles.leaderPillText}>YOU · AUTO</Text>
              </View>
            </View>
            <View style={styles.leaderRow}>
              <PlayerAvatar uri={leader.avatar} fallback={leader.username} size={46} ring />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.playerHandle} numberOfLines={1}>
                  @{leader.username || 'player'}
                </Text>
                <Text style={styles.playerMeta} numberOfLines={1}>
                  Game Name: {leader.ign || '—'}
                </Text>
                <Text style={styles.playerMeta} numberOfLines={1}>
                  Game UID: {leader.gameUid || '—'}
                </Text>
              </View>
            </View>
          </View>

          {/* ADDITIONAL PLAYERS */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeadRow}>
              <Text style={styles.sectionLabel}>ADDITIONAL PLAYERS</Text>
              <Text style={styles.slotCounter}>{filledCount}/3 selected</Text>
            </View>

            {[0, 1, 2].map((slot) => {
              const chosen = players[slot];
              const isActive = activeSlot === slot;
              return (
                <View key={slot} style={styles.slotBlock}>
                  <View style={styles.slotHead}>
                    <View style={styles.slotNumber}>
                      <Text style={styles.slotNumberText}>{slot + 2}</Text>
                    </View>
                    <Text style={styles.slotTitle}>Player slot {slot + 1}</Text>
                    {chosen ? (
                      <Text style={styles.slotDone}>SELECTED</Text>
                    ) : isActive ? (
                      <Text style={styles.slotActive}>SEARCHING</Text>
                    ) : (
                      <Pressable onPress={() => setActiveSlot(slot)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Select player slot ${slot + 1}`}>
                        <Text style={styles.slotPick}>Pick</Text>
                      </Pressable>
                    )}
                  </View>

                  {chosen ? (
                    <View style={styles.chosenRow}>
                      <PlayerAvatar uri={chosen.avatar} fallback={chosen.username} size={42} ring />
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={styles.playerHandle} numberOfLines={1}>
                          @{chosen.username}
                        </Text>
                        <Text style={styles.playerMeta} numberOfLines={1}>
                          Game Name: {chosen.ign}
                        </Text>
                        <Text style={styles.playerMeta} numberOfLines={1}>
                          Game UID: {chosen.gameUid}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => removePlayer(slot)}
                        hitSlop={8}
                        style={styles.removeBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove player from slot ${slot + 1}`}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.danger} />
                      </Pressable>
                    </View>
                  ) : isActive ? (
                    <TeamUserSearch
                      excludeUids={excludeUids}
                      onSelect={selectPlayer}
                      autoFocus={slot === 0}
                      placeholder="Type an FFx Axis username…"
                    />
                  ) : (
                    <Pressable
                      onPress={() => setActiveSlot(slot)}
                      style={({ pressed }) => [styles.emptySlot, pressed && { opacity: 0.75 }]}
                      accessibilityRole="button"
                      accessibilityLabel={`Search a player for slot ${slot + 1}`}
                    >
                      <Ionicons name="person-add-outline" size={17} color={colors.primaryBright} />
                      <Text style={styles.emptySlotText}>Tap to search an FFx Axis username</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>

          {error ? <ErrorText message={error} /> : null}

          <Pressable
            onPress={goToPreview}
            disabled={filledCount < SLOT_COUNT || leaderMissingInfo}
            style={({ pressed }) => [
              styles.primaryBtn,
              (filledCount < SLOT_COUNT || leaderMissingInfo) && styles.primaryBtnDisabled,
              pressed && { opacity: 0.85 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Preview team"
          >
            <Ionicons name="eye-outline" size={19} color={colors.white} />
            <Text style={styles.primaryBtnText}>Preview Team</Text>
          </Pressable>
          <Text style={styles.footHint}>
            All four players are validated by the FFx Axis backend before the team is created.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(255, 182, 72, 0.12)',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  warningText: { flex: 1, color: colors.warning, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  sectionCard: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionLabel: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2 },
  sectionHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  field: { gap: 6 },
  fieldLabel: { color: colors.text, fontSize: 13, fontWeight: '700' },
  input: {
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '500',
  },
  bioInput: { minHeight: 74, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', color: colors.textFaint, fontSize: 10.5, fontWeight: '700' },
  leaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  leaderPillText: { color: colors.primaryBright, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(8, 11, 18, 0.75)',
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.18)',
  },
  playerHandle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  playerMeta: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  slotCounter: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  slotBlock: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(8, 11, 18, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  slotHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  slotNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotNumberText: { color: colors.primaryBright, fontSize: 11, fontWeight: '800' },
  slotTitle: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  slotDone: { color: colors.success, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },
  slotActive: { color: colors.primaryBright, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },
  slotPick: { color: colors.primaryBright, fontSize: 11.5, fontWeight: '800' },
  chosenRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  removeBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySlot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.surfaceBorder,
  },
  emptySlotText: { color: colors.textMuted, fontSize: 12.5, fontWeight: '600' },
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
  primaryBtnDisabled: { opacity: 0.45 },
  primaryBtnText: { color: colors.white, fontSize: typography.heading.fontSize, fontWeight: '800' },
  footHint: { color: colors.textFaint, fontSize: 11.5, fontWeight: '600', textAlign: 'center' },
});