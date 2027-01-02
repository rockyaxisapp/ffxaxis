import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { colors, radius, shadow, spacing, typography } from '../../theme/tokens';
import type { MatchSummary } from '../../types/matches';

const MODE_LABELS: Record<string, string> = {
  battle_royale: 'Battle Royale',
  clash_squad: 'Clash Squad',
  lone_wolf: 'Lone Wolf',
  craftland: 'Craftland',
  custom: 'Custom Mode',
};
const MAP_LABELS: Record<string, string> = {
  bermuda: 'Bermuda',
  nexterra: 'Nexterra',
  purgatory: 'Purgatory',
  kalahari: 'Kalahari',
  solara: 'Solara',
  custom: 'Custom Map',
};
const TEAM_LABELS: Record<string, string> = { solo: 'Solo', duo: 'Duo', squad: 'Squad', custom: 'Custom' };

export function matchStatusLabel(status: MatchSummary['status']): string {
  switch (status) {
    case 'active':
      return 'UPCOMING';
    case 'playing':
      return 'ONGOING';
    case 'expired':
      return 'EXPIRED';
    case 'success':
      return 'SUCCESSFUL';
    case 'cancelled':
      return 'CANCELLED';
    default:
      return status.toUpperCase();
  }
}

export function matchStatusColor(status: MatchSummary['status']): string {
  switch (status) {
    case 'active':
      return colors.success;
    case 'playing':
      return colors.danger;
    case 'expired':
      return colors.textMuted;
    case 'success':
      return colors.warning;
    default:
      return colors.textMuted;
  }
}

export function formatMatchDate(match: MatchSummary): string {
  const { matchDate, startTime, endTime } = match.schedule;
  const timeRange = startTime ? `${startTime}${endTime ? `–${endTime}` : ''}` : endTime ? `Ends ${endTime}` : '';
  if (!matchDate) return timeRange ? `Starts ${timeRange}` : '';
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})/.exec(matchDate);
  const date = dateParts
    ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))
    : new Date(matchDate);
  if (Number.isNaN(date.getTime())) return timeRange;
  const dateText = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const timeZoneLabel = match.schedule.timezone === 'Asia/Kathmandu'
    ? ' NPT'
    : match.schedule.timezone
      ? ` ${match.schedule.timezone}`
      : '';
  return timeRange ? `${dateText} · ${timeRange}${timeZoneLabel}` : dateText;
}

export function matchModeLabel(match: MatchSummary): string {
  const mode = match.config?.gameMode;
  if (!mode) return '';
  if (typeof mode === 'string') {
    if (mode === 'custom' && match.config.customGameMode) return match.config.customGameMode;
    return match.creatorFormSnapshot?.gameModes?.find((option) => option.id === mode)?.label ?? MODE_LABELS[mode] ?? mode;
  }
  if (mode.value === 'custom' && mode.custom) return mode.custom;
  if (mode.value === 'custom' && match.config.customGameMode) return match.config.customGameMode;
  return MODE_LABELS[mode.value] ?? mode.value;
}

export function matchGameTypeLabel(match: MatchSummary): string {
  const type = match.config?.matchType;
  if (!type) return '';
  const mode = match.config?.gameMode;
  const modeValue = typeof mode === 'string' ? mode : mode?.value;
  const aliases: Record<string, string> = { br: 'battle_royale', cs: 'clash_squad' };
  const typeLabel = match.creatorFormSnapshot?.matchTypes?.find((option) => option.id === type)?.label ?? MODE_LABELS[type] ?? type;
  if (
    type === modeValue ||
    aliases[type] === modeValue ||
    (modeValue === 'custom' && (type === 'custom' || (typeof mode === 'object' && mode.custom === typeLabel)))
  ) return '';
  return typeLabel;
}

export function matchMapLabel(match: MatchSummary): string {
  const maps = match.config?.maps ?? [];
  if (maps.length > 0) {
    return maps.map((m) =>
      m.value === 'custom' && m.custom
        ? m.custom
        : match.creatorFormSnapshot?.maps?.find((option) => option.id === m.value)?.label ?? MAP_LABELS[m.value] ?? m.value,
    ).join(', ');
  }
  if (match.config?.map) {
    return match.creatorFormSnapshot?.maps?.find((option) => option.id === match.config.map)?.label ??
      MAP_LABELS[match.config.map] ??
      match.config.map;
  }
  return '';
}

export function matchTeamModeLabel(match: MatchSummary): string {
  const team = match.config?.team;
  const mode = match.config?.teamMode ?? team?.mode;
  if (!mode) return '';
  const label = match.creatorFormSnapshot?.teamModes?.find((option) => option.id === mode)?.label ??
    (mode === 'custom' && team?.customMode ? team.customMode : TEAM_LABELS[mode] ?? mode);
  const size = team?.players ? ` · ${team.players} players` : '';
  return `${label}${size}`;
}

/**
 * eSports match card — gaming-style card used in the matches list.
 * Shows the essential match info, live counters, and the verified winner
 * announcement area once a result is published (never before).
 */
export function MatchCard({
  match,
  onPress,
  onJoin,
  onWatchLive,
  joining,
  joined,
}: {
  match: MatchSummary;
  onPress: () => void;
  onJoin?: () => void;
  onWatchLive?: () => void;
  joining?: boolean;
  /** The user has already joined this match → show "Joined" (disabled). */
  joined?: boolean;
}) {
  const statusColor = matchStatusColor(match.status);
  const winner = match.status === 'success' ? match.winner : null;
  const dateText = formatMatchDate(match);
  const mode = matchModeLabel(match);
  const gameType = matchGameTypeLabel(match);
  const map = matchMapLabel(match);
  const teamMode = matchTeamModeLabel(match);
  const organizerName = match.organizer?.kind === 'custom' ? match.organizer.name : 'FFx Axis';
  const organizerImage = match.organizer?.kind === 'custom' ? match.organizer.profileImageUrl : '';
  const watchLink = [...match.socialLinks, ...match.buttons].find((l) => l.visible !== false && /watch|live|stream/i.test(`${l.title} ${l.platform}`) && /^https?:\/\//i.test(l.url));
  const capacityText =
    match.roomCapacity !== null
      ? `${match.registeredTeams}/${match.roomCapacity} slots`
      : null;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.92 }]}
      accessibilityRole="button"
      accessibilityLabel={`Open match ${match.title}`}
    >
      {/* Cover */}
      <View style={styles.cover}>
        {(() => {
          const cfg = match.config as unknown as { bannerMediaType?: string } | undefined;
          const isVideoBanner = cfg?.bannerMediaType === 'video' && Boolean(match.videoUrl);
          if (isVideoBanner) {
            return (
              <View style={[styles.coverImg, { backgroundColor: 'rgba(13,19,31,0.95)', alignItems: 'center', justifyContent: 'center' }]}>
                <Ionicons name="play-circle" size={44} color={colors.white} />
                <Text style={{ color: colors.white, fontSize: 10, marginTop: 4, fontWeight: '700' }}>VIDEO BANNER</Text>
              </View>
            );
          }
          return match.coverImageUrl ? (
            <Image source={{ uri: match.coverImageUrl }} style={styles.coverImg} />
          ) : (
            <LinearGradient colors={['rgba(56, 182, 255, 0.35)', 'rgba(13, 19, 31, 0.95)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.coverImg} />
          );
        })()}
        <LinearGradient colors={['rgba(5,7,13,0.05)', 'rgba(5,7,13,0.9)']} style={styles.coverScrim} />
        <View style={styles.coverTop}>
          <View style={[styles.statusPill, { borderColor: `${statusColor}88`, backgroundColor: `${statusColor}22` }]}>
            {match.status === 'playing' ? <View style={[styles.liveDot, { backgroundColor: statusColor }]} /> : null}
            <Text style={[styles.statusText, { color: statusColor }]}>{matchStatusLabel(match.status)}</Text>
          </View>
          {match.categoryName ? (
            <View style={styles.categoryPill}>
              <Text style={styles.categoryText} numberOfLines={1}>
                {match.categoryName}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.coverBottom}>
          <Text style={styles.title} numberOfLines={2}>
            {match.title}
          </Text>
        </View>
      </View>

      {/* Essential chips */}
      <View style={styles.chips}>
        {dateText ? <Chip icon="calendar-outline" text={dateText} /> : null}
        {gameType ? <Chip icon="flame-outline" text={gameType} /> : null}
        {mode ? <Chip icon="game-controller-outline" text={mode} /> : null}
        {teamMode ? <Chip icon="people-outline" text={teamMode} /> : null}
        {map ? <Chip icon="map-outline" text={map} /> : null}
      </View>

      {/* Organizer + counters */}
      <View style={styles.metaRow}>
        <View style={styles.organizer}>
          {organizerImage ? (
            <Image source={{ uri: organizerImage }} style={styles.organizerAvatar} />
          ) : (
            <View style={[styles.organizerAvatar, styles.organizerFallback]}>
              <Ionicons name="shield-checkmark" size={14} color={colors.primaryBright} />
            </View>
          )}
          <Text style={styles.organizerName} numberOfLines={1}>
            {organizerName}
          </Text>
        </View>
        <View style={styles.counters}>
          <View style={styles.counter}>
            <Ionicons name="people" size={12} color={colors.primaryBright} />
            <Text style={styles.counterText}>{match.registeredTeams} teams</Text>
          </View>
          <View style={styles.counter}>
            <Ionicons name="person" size={12} color={colors.success} />
            <Text style={styles.counterText}>{match.registeredPlayers} players</Text>
          </View>
        </View>
      </View>
      {capacityText ? (
        <Text style={styles.capacityText}>
          {capacityText}
          {match.waitlistedTeams > 0 ? ` · ${match.waitlistedTeams} waitlisted` : ''}
        </Text>
      ) : null}

      {/* Winner announcement area — only after published result */}
      {winner ? <WinnerStrip winner={winner} onPress={() => onPress()} /> : null}

      {/* Actions */}
      <View style={styles.actions}>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            onPress();
          }}
          style={({ pressed }) => [styles.detailBtn, pressed && { opacity: 0.75 }]}
          accessibilityRole="button"
          accessibilityLabel="View match details"
        >
          <Ionicons name="information-circle-outline" size={15} color={colors.primaryBright} />
          <Text style={styles.detailBtnText}>Details</Text>
        </Pressable>
        {watchLink && onWatchLive ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              onWatchLive();
            }}
            style={({ pressed }) => [styles.watchBtn, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
            accessibilityLabel="Watch live"
          >
            <Ionicons name="radio-outline" size={15} color={colors.white} />
            <Text style={styles.watchBtnText}>Watch Live</Text>
          </Pressable>
        ) : null}
        {match.status === 'active' && onJoin ? (
          <Pressable
            onPress={(e) => {
              e.stopPropagation?.();
              if (joined) return;
              onJoin();
            }}
            disabled={joining || joined}
            style={({ pressed }) => [styles.joinBtn, joined && styles.joinBtnJoined, !match.registrationOpen && !joined && styles.joinBtnClosed, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={joined ? 'Joined' : 'Join match'}
            accessibilityState={{ disabled: Boolean(joined) }}
          >
            <Ionicons name={joined ? 'checkmark-circle' : 'add-circle-outline'} size={15} color={colors.white} />
            <Text style={styles.joinBtnText}>{joined ? 'Joined' : joining ? 'Joining…' : match.registrationOpen ? 'Join Match' : 'Closed'}</Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

function Chip({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.chip}>
      <Ionicons name={icon} size={11} color={colors.textMuted} />
      <Text style={styles.chipText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** Championship-style winner strip shown inside the original match card. */
export function WinnerStrip({
  winner,
  onPress,
  onViewResult,
  compact,
}: {
  winner: NonNullable<MatchSummary['winner']>;
  onPress?: () => void;
  onViewResult?: () => void;
  compact?: boolean;
}) {
  return (
    <LinearGradient
      colors={['rgba(255, 182, 72, 0.28)', 'rgba(120, 74, 10, 0.35)']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.winner, compact && styles.winnerCompact]}
    >
      <View style={styles.winnerHead}>
        <Ionicons name="trophy" size={14} color={colors.warning} />
        <Text style={styles.winnerLabel}>{winner.title || 'Champion'}</Text>
        <View style={styles.verifiedPill}>
          <Ionicons name="checkmark-circle" size={11} color={colors.success} />
          <Text style={styles.verifiedText}>VERIFIED RESULT</Text>
        </View>
      </View>
      <View style={styles.winnerBody}>
        <View style={styles.winnerAvatar}>
          {winner.teamImage ? (
            <Image source={{ uri: winner.teamImage }} style={styles.winnerAvatarImg} />
          ) : (
            <Text style={styles.winnerAvatarText}>{(winner.teamName || '?').charAt(0).toUpperCase()}</Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.winnerTeam} numberOfLines={1}>
            {winner.teamName}
          </Text>
          <Text style={styles.winnerMeta} numberOfLines={1}>
            {winner.leaderName ? `Leader @${winner.leaderName}` : ''}
            {winner.teamIdCode ? ` · ${winner.teamIdCode}` : ''}
          </Text>
        </View>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            (onViewResult ?? onPress)?.();
          }}
          style={({ pressed }) => [styles.resultBtn, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel="View result"
        >
          <Text style={styles.resultBtnText}>View Result</Text>
          <Ionicons name="chevron-forward" size={13} color={colors.white} />
        </Pressable>
      </View>
      {winner.description && !compact ? (
        <Text style={styles.winnerDesc} numberOfLines={2}>
          {winner.description}
        </Text>
      ) : null}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.96)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    overflow: 'hidden',
    ...shadow.card,
  },
  cover: { height: 148, backgroundColor: 'rgba(8, 11, 18, 0.9)', justifyContent: 'space-between' },
  coverImg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: undefined, height: undefined },
  coverScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  coverTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  categoryPill: {
    backgroundColor: 'rgba(5, 7, 13, 0.72)',
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    maxWidth: '48%',
  },
  categoryText: { color: colors.text, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  coverBottom: { padding: spacing.md, paddingTop: 0 },
  title: { color: colors.white, fontSize: 19, fontWeight: '800', letterSpacing: 0.2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  chipText: { color: colors.textMuted, fontSize: 10.5, fontWeight: '700' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  organizer: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  organizerAvatar: { width: 24, height: 24, borderRadius: 12 },
  organizerFallback: { backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  organizerName: { color: colors.text, fontSize: 12, fontWeight: '700' },
  counters: { flexDirection: 'row', gap: 6 },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(8, 11, 18, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  counterText: { color: colors.text, fontSize: 10.5, fontWeight: '800' },
  capacityText: { color: colors.textFaint, fontSize: 10.5, fontWeight: '700', paddingHorizontal: spacing.md, marginTop: 6 },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  detailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  detailBtnText: { color: colors.primaryBright, fontSize: 12.5, fontWeight: '800' },
  watchBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
  },
  watchBtnText: { color: colors.white, fontSize: 12.5, fontWeight: '800' },
  joinBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  joinBtnClosed: { opacity: 0.45 },
  joinBtnJoined: { backgroundColor: '#1E8E5A' },
  joinBtnText: { color: colors.white, fontSize: 12.5, fontWeight: '800' },
  winner: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.45)',
    padding: spacing.md,
    gap: spacing.sm,
  },
  winnerCompact: { marginHorizontal: 0, marginTop: 0 },
  winnerHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  winnerLabel: { color: colors.warning, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', flex: 1 },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(47, 224, 140, 0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  verifiedText: { color: colors.success, fontSize: 8.5, fontWeight: '800', letterSpacing: 0.4 },
  winnerBody: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  winnerAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 182, 72, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 182, 72, 0.6)',
  },
  winnerAvatarImg: { width: 42, height: 42 },
  winnerAvatarText: { color: colors.warning, fontSize: 18, fontWeight: '800' },
  winnerTeam: { color: colors.white, fontSize: 15, fontWeight: '800' },
  winnerMeta: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '600', marginTop: 1 },
  resultBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(255, 182, 72, 0.24)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.5)',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  resultBtnText: { color: colors.white, fontSize: 11.5, fontWeight: '800' },
  winnerDesc: { color: 'rgba(255,255,255,0.78)', fontSize: 12, fontWeight: '600', lineHeight: 17 },
});