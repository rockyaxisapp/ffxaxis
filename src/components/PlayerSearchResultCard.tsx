import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, typography } from '../theme/tokens';
import type { PlayerSearchResult } from '../types/user';

export interface PlayerSearchItem extends PlayerSearchResult {
  distanceKm?: number;
}

export function PlayerSearchResultCard({
  player,
  onView,
}: {
  player: PlayerSearchItem;
  onView: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.avatarWrap}>
        {player.avatar ? (
          <Image source={{ uri: player.avatar }} style={styles.avatarImg} />
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarLetter}>{(player.realName || player.username || '?').charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.levelBadge}>
          <Text style={styles.levelBadgeText}>{player.gameLevel ? `Lv ${player.gameLevel}` : '—'}</Text>
        </View>
      </View>

      <View style={styles.playerCopy}>
        <Text style={styles.name} numberOfLines={1}>{player.realName || 'Player'}</Text>
        <Text style={styles.handle} numberOfLines={1}>@{player.username || 'player'}</Text>
        <View style={styles.metaRow}>
          <View style={styles.metaPill}>
            <Ionicons name="game-controller-outline" size={11} color={colors.primaryBright} />
            <Text style={styles.metaText} numberOfLines={1}>IGN {player.ign || '—'}</Text>
          </View>
          <View style={styles.metaPill}>
            <Ionicons name="id-card-outline" size={11} color={colors.textMuted} />
            <Text style={styles.metaText} numberOfLines={1}>UID {player.gameUid || '—'}</Text>
          </View>
          {player.gender && player.gender !== 'Prefer not to say' ? (
            <View style={styles.metaPill}>
              <Ionicons name="person-outline" size={11} color={colors.primaryBright} />
              <Text style={styles.metaText} numberOfLines={1}>{player.gender}</Text>
            </View>
          ) : null}
          {player.distanceKm !== undefined ? (
            <View style={styles.metaPill}>
              <Ionicons name="location-outline" size={11} color={colors.success} />
              <Text style={styles.distanceText}>{player.distanceKm.toFixed(1)} km away</Text>
            </View>
          ) : null}
        </View>
      </View>

      <Pressable
        onPress={onView}
        style={({ pressed }) => [styles.viewBtn, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
        accessibilityLabel={`View ${player.realName || player.username || 'player'}'s profile`}
      >
        <Ionicons name="person-outline" size={15} color={colors.white} />
        <Text style={styles.viewBtnText}>View</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: 'rgba(13, 19, 31, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    padding: spacing.md,
  },
  avatarWrap: { position: 'relative' },
  avatarImg: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surfaceRaised },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: colors.primaryBright, fontSize: 22, fontWeight: '800' },
  levelBadge: {
    position: 'absolute',
    bottom: -4,
    alignSelf: 'center',
    left: -2,
    right: -2,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingVertical: 1,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#0B1020',
  },
  levelBadgeText: { color: colors.white, fontSize: 9, fontWeight: '800' },
  playerCopy: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  handle: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700', marginTop: 1 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  metaText: { color: colors.text, fontSize: 10, fontWeight: '700', maxWidth: 110 },
  distanceText: { color: colors.success, fontSize: 10, fontWeight: '700' },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  viewBtnText: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '800' },
});
