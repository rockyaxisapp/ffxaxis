import { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { useToast } from './Toast';
import { colors, radius, shadow, spacing, typography } from '../../theme/tokens';
import type { TeamCard as TeamCardModel } from '../../types/esports';

function initials(value: string): string {
  const clean = value.trim();
  if (!clean) return '?';
  return clean.replace(/^@/, '').charAt(0).toUpperCase();
}

export function PlayerAvatar({
  uri,
  fallback,
  size = 40,
  ring,
}: {
  uri?: string;
  fallback: string;
  size?: number;
  ring?: boolean;
}) {
  const dimension = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.avatar, dimension, ring && styles.avatarRing]}>
      {uri ? (
        <Image source={{ uri }} style={[styles.avatarImg, dimension]} />
      ) : (
        <Text style={[styles.avatarLetter, { fontSize: Math.round(size * 0.4) }]}>
          {initials(fallback)}
        </Text>
      )}
    </View>
  );
}

/**
 * Public esports team card — a social-post style card that carries the team
 * header, bio and the full four-player roster with UID copy buttons.
 * Never shows the private Team ID or administrative data.
 */
export function TeamCard({
  team,
  position,
  highlight = false,
}: {
  team: TeamCardModel;
  /** Position in the current category (1 = top). Hidden in unranked sections. */
  position?: number | null;
  highlight?: boolean;
}) {
  const { showToast } = useToast();
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  const copyUid = useCallback(
    async (uid: string) => {
      if (!uid) return;
      try {
        await Clipboard.setStringAsync(uid);
        setCopiedUid(uid);
        showToast('UID copied!');
        setTimeout(() => setCopiedUid((current) => (current === uid ? null : current)), 1600);
      } catch {
        showToast('Could not copy UID', 'alert-circle');
      }
    },
    [showToast],
  );

  const leader = team.leader;
  const leaderName = leader?.username ? `@${leader.username}` : 'Team leader';
  const showRanking = team.ranking !== null && team.ranking !== undefined;

  return (
    <View style={[styles.card, highlight && styles.cardHighlight]}>
      <View style={styles.header}>
        <View style={styles.leaderAvatarWrap}>
          <PlayerAvatar uri={leader?.avatar} fallback={leaderName} size={46} ring />
        </View>
        <View style={styles.headerCopy}>
          <View style={styles.nameRow}>
            <Text style={styles.teamName} numberOfLines={1}>
              {team.name}
            </Text>
            {showRanking ? (
              <View style={styles.rankBadge}>
                <Ionicons name="trophy" size={11} color={colors.warning} />
                <Text style={styles.rankText}>#{team.ranking}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.leaderHandle} numberOfLines={1}>
            {leaderName}
            {position ? `  ·  Rank #${position}` : ''}
          </Text>
        </View>
      </View>

      {team.bio ? (
        <Text style={styles.bio} numberOfLines={3}>
          {team.bio}
        </Text>
      ) : null}

      <View style={styles.rosterHead}>
        <Ionicons name="people-outline" size={13} color={colors.primaryBright} />
        <Text style={styles.rosterTitle}>ROSTER</Text>
        <Text style={styles.rosterCount}>{team.memberCount}/4</Text>
      </View>

      {team.members.length === 0 ? (
        <Text style={styles.emptyRoster}>Roster unavailable right now.</Text>
      ) : (
        <View style={styles.rosterGrid}>
          {team.members.map((member) => {
            const isLeader = member.role === 'leader';
            const handle = member.username ? `@${member.username}` : 'Player';
            const copied = copiedUid === member.gameUid && Boolean(member.gameUid);
            return (
              <View key={member.uid} style={styles.playerTile}>
                <View style={styles.playerTop}>
                  <PlayerAvatar uri={member.avatar} fallback={handle} size={34} ring={isLeader} />
                  <View style={styles.playerCopy}>
                    <View style={styles.playerNameRow}>
                      <Text style={styles.playerHandle} numberOfLines={1}>
                        {handle}
                      </Text>
                      {isLeader ? (
                        <View style={styles.leaderTag}>
                          <Text style={styles.leaderTagText}>LEADER</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.playerIgn} numberOfLines={1}>
                      {member.ign || '—'}
                    </Text>
                  </View>
                </View>
                <View style={styles.uidRow}>
                  <Ionicons name="id-card-outline" size={11} color={colors.textMuted} />
                  <Text style={styles.playerUid} numberOfLines={1} selectable>
                    {member.gameUid || '—'}
                  </Text>
                  <Pressable
                    onPress={() => void copyUid(member.gameUid)}
                    hitSlop={6}
                    disabled={!member.gameUid}
                    style={({ pressed }) => [
                      styles.copyBtn,
                      copied && styles.copyBtnDone,
                      pressed && { opacity: 0.7 },
                      !member.gameUid && { opacity: 0.35 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Copy Free Fire UID for ${handle}`}
                  >
                    <Ionicons
                      name={copied ? 'checkmark' : 'copy-outline'}
                      size={11}
                      color={copied ? colors.success : colors.primaryBright}
                    />
                    <Text style={[styles.copyBtnText, copied && { color: colors.success }]}>
                      {copied ? 'Copied' : 'Copy'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadow.card,
  },
  cardHighlight: {
    borderColor: 'rgba(56, 182, 255, 0.4)',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  leaderAvatarWrap: {
    padding: 2,
    borderRadius: 28,
    backgroundColor: 'rgba(56, 182, 255, 0.14)',
  },
  headerCopy: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  teamName: { flexShrink: 1, color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', letterSpacing: 0.2 },
  rankBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(255, 182, 72, 0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  rankText: { color: colors.warning, fontSize: 11, fontWeight: '800' },
  leaderHandle: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '600' },
  bio: { color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 19 },
  rosterHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  rosterTitle: { color: colors.textFaint, fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  rosterCount: { marginLeft: 'auto', color: colors.textFaint, fontSize: 10, fontWeight: '800' },
  emptyRoster: { color: colors.textFaint, fontSize: typography.small.fontSize },
  rosterGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.xs, rowGap: spacing.sm },
  playerTile: {
    width: '50%',
    paddingHorizontal: spacing.xs,
  },
  playerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingRight: spacing.xs },
  playerCopy: { flex: 1, gap: 1 },
  playerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  playerHandle: { flexShrink: 1, color: colors.text, fontSize: 12.5, fontWeight: '700' },
  leaderTag: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  leaderTagText: { color: colors.primaryBright, fontSize: 8, fontWeight: '800', letterSpacing: 0.4 },
  playerIgn: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  uidRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(8, 11, 18, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    borderRadius: radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  playerUid: { flex: 1, color: colors.text, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  copyBtnDone: { backgroundColor: 'rgba(47, 224, 140, 0.14)' },
  copyBtnText: { color: colors.primaryBright, fontSize: 9, fontWeight: '800' },
  avatar: {
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarRing: { borderWidth: 1.5, borderColor: 'rgba(56, 182, 255, 0.45)' },
  avatarImg: { resizeMode: 'cover' },
  avatarLetter: { color: colors.primaryBright, fontWeight: '800' },
});