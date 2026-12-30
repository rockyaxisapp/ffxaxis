import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { PlayerAvatar } from './TeamCard';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { searchTeamPlayers } from '../../services/esportsService';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { TeamSearchPlayer } from '../../types/esports';

/**
 * Smart FFx Axis username search with debounced suggestions.
 * Each suggestion comes from the backend's verified player index
 * (profile picture, username, Free Fire IGN and UID).
 */
export function TeamUserSearch({
  placeholder = 'Username, Free Fire UID or IGN…',
  excludeUids = [],
  onSelect,
  autoFocus = true,
  selectedLabel,
}: {
  placeholder?: string;
  /** Users that must not appear as suggestions (leader, already selected). */
  excludeUids?: string[];
  onSelect: (player: TeamSearchPlayer) => void;
  autoFocus?: boolean;
  selectedLabel?: string;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TeamSearchPlayer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounced = useDebouncedValue(query.trim(), 350);
  const requestRef = useRef(0);

  useEffect(() => {
    const run = async () => {
      const requestId = ++requestRef.current;
      if (debounced.length < 2) {
        setResults([]);
        setLoading(false);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const players = await searchTeamPlayers(debounced);
        if (requestId !== requestRef.current) return;
        setResults(players);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setResults([]);
        setError(err instanceof Error ? err.message : 'Search failed. Please try again.');
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    };
    void run();
  }, [debounced]);

  const visible = results.filter((p) => !excludeUids.includes(p.uid));
  const tooShort = query.trim().length > 0 && query.trim().length < 2;

  const pick = useCallback(
    (player: TeamSearchPlayer) => {
      setQuery('');
      setResults([]);
      onSelect(player);
    },
    [onSelect],
  );

  return (
    <View style={styles.wrap}>
      {selectedLabel ? (
        <View style={styles.selectedRow}>
          <Ionicons name="checkmark-circle" size={15} color={colors.success} />
          <Text style={styles.selectedText} numberOfLines={1}>
            {selectedLabel}
          </Text>
        </View>
      ) : null}

      <View style={styles.searchBox}>
        <Ionicons name="search" size={17} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={placeholder}
          placeholderTextColor={colors.textFaint}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          maxLength={40}
          accessibilityLabel={placeholder}
        />
        {loading ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
        {query.length > 0 && !loading ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={17} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={styles.messageBox}>
          <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {tooShort ? (
        <Text style={styles.hint}>
          Type an FFx Axis @username (main), a Free Fire UID, or a game name (IGN).
        </Text>
      ) : null}

      {debounced.length >= 2 && !loading && !error && visible.length === 0 ? (
        <View style={styles.messageBox}>
          <Ionicons name="person-outline" size={15} color={colors.textMuted} />
          <Text style={styles.mutedText}>
            No matching FFx Axis players for “{debounced}”. Try a @username, Free Fire UID or IGN.
          </Text>
        </View>
      ) : null}

      {visible.length > 0 ? (
        <View style={styles.list}>
          {visible.map((player) => {
            const handle = `@${player.username || 'player'}`;
            const missingGameInfo = !player.ign || !player.gameUid;
            return (
              <Pressable
                key={player.uid}
                onPress={() => pick(player)}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}
                accessibilityRole="button"
                accessibilityLabel={`Select ${handle}`}
              >
                <PlayerAvatar uri={player.avatar} fallback={handle} size={42} />
                <View style={styles.rowCopy}>
                  <Text style={styles.rowHandle} numberOfLines={1}>
                    {handle}
                  </Text>
                  {missingGameInfo ? (
                    <Text style={styles.rowMissing} numberOfLines={1}>
                      Free Fire IGN / UID missing — profile incomplete
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        Game Name: {player.ign}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        Game UID: {player.gameUid}
                      </Text>
                    </>
                  )}
                </View>
                <Ionicons name="add-circle" size={22} color={missingGameInfo ? colors.textFaint : colors.primaryBright} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  selectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(47, 224, 140, 0.1)',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectedText: { flex: 1, color: colors.success, fontSize: 12, fontWeight: '700' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 48,
  },
  input: { flex: 1, color: colors.text, fontSize: typography.body.fontSize, fontWeight: '500', paddingVertical: 0 },
  messageBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '600' },
  mutedText: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize },
  hint: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '600', paddingHorizontal: spacing.xs },
  list: {
    backgroundColor: 'rgba(13, 17, 25, 0.97)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  rowCopy: { flex: 1, gap: 1 },
  rowHandle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  rowMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  rowMissing: { color: colors.warning, fontSize: 11.5, fontWeight: '600' },
});