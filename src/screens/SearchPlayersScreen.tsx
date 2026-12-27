import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChatBackground } from '../components/ChatBackground';
import { PlayerSearchResultCard } from '../components/PlayerSearchResultCard';
import { searchPlayers } from '../services/userService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { PlayerSearchResult } from '../types/user';

type Nav = NativeStackNavigationProp<MainStackParamList, 'SearchPlayers'>;

const DEBOUNCE_MS = 450;

export default function SearchPlayersScreen() {
  const navigation = useNavigation<Nav>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlayerSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestRef = useRef(0);
  const loadingMoreRequestRef = useRef<number | null>(null);

  const runSearch = useCallback(async (value: string) => {
    const requestId = ++searchRequestRef.current;
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasSearched(false);
      setNextCursor(null);
      setLoadingMore(false);
      loadingMoreRequestRef.current = null;
      setSearching(false);
      setError(null);
      return;
    }
    setResults([]);
    setHasSearched(false);
    setNextCursor(null);
    setLoadingMore(false);
    loadingMoreRequestRef.current = null;
    setSearching(true);
    setError(null);
    try {
      const page = await searchPlayers(trimmed);
      if (requestId !== searchRequestRef.current) return;
      setResults(page.players);
      setNextCursor(page.nextCursor);
      setHasSearched(true);
    } catch (err) {
      if (requestId !== searchRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Search failed.');
      setResults([]);
      setHasSearched(true);
    } finally {
      if (requestId === searchRequestRef.current) setSearching(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMoreRequestRef.current !== null || searching) return;
    const requestId = searchRequestRef.current;
    loadingMoreRequestRef.current = requestId;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await searchPlayers(query.trim(), nextCursor);
      if (requestId !== searchRequestRef.current) return;
      setResults((previous) => {
        const existingIds = new Set(previous.map((player) => player.uid));
        const additional: PlayerSearchResult[] = [];
        for (const player of page.players) {
          if (!existingIds.has(player.uid)) {
            existingIds.add(player.uid);
            additional.push(player);
          }
        }
        return [...previous, ...additional];
      });
      setNextCursor(page.nextCursor);
    } catch (err) {
      if (requestId !== searchRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load more players.');
    } finally {
      if (loadingMoreRequestRef.current === requestId) loadingMoreRequestRef.current = null;
      if (requestId === searchRequestRef.current) setLoadingMore(false);
    }
  }, [nextCursor, query, searching]);

  // Debounced search — one request after the user pauses typing (low reads).
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (query.trim().length < 2) {
      return undefined;
    }
    debounceRef.current = setTimeout(() => void runSearch(query), DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, runSearch]);

  const onChangeQuery = (value: string) => {
    searchRequestRef.current += 1;
    setQuery(value);
    if (value.trim().length < 2) {
      setResults([]);
      setHasSearched(false);
      setNextCursor(null);
      setLoadingMore(false);
      loadingMoreRequestRef.current = null;
      setSearching(false);
      setError(null);
    } else {
      setResults([]);
      setHasSearched(false);
      setNextCursor(null);
      setLoadingMore(false);
      loadingMoreRequestRef.current = null;
      setError(null);
      setSearching(true);
    }
  };

  const onSubmit = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    void runSearch(query);
  };

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={8}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.headerEyebrow}>PLAYER DIRECTORY</Text>
            <Text style={styles.headerTitle}>Search Players</Text>
            <Text style={styles.headerSub}>Find by username, real name, IGN or game UID</Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <View style={styles.searchIcon}>
            <Ionicons name="search-outline" size={17} color={colors.primaryBright} />
          </View>
          <TextInput
            value={query}
            onChangeText={onChangeQuery}
            placeholder="Username, real name, IGN or game UID"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={onSubmit}
            autoFocus
          />
          {searching ? (
            <ActivityIndicator size="small" color={colors.primaryBright} />
          ) : query.length > 0 ? (
            <Pressable
              onPress={() => onChangeQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={19} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <FlatList
          data={results}
          keyExtractor={(item) => item.uid}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <PlayerSearchResultCard
              player={item}
              onView={() => navigation.navigate('PublicProfile', { uid: item.uid })}
            />
          )}
          ListHeaderComponent={
            hasSearched && results.length > 0 ? (
              <View style={styles.resultsHeader}>
                <Text style={styles.resultsTitle}>Players</Text>
                <Text style={styles.resultsCount}>{results.length}</Text>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            !searching ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Ionicons name={hasSearched ? 'people-outline' : 'search-outline'} size={34} color={colors.primaryBright} />
                </View>
                <Text style={styles.emptyTitle}>{hasSearched ? 'No players found' : 'Find a player'}</Text>
                <Text style={styles.emptyText}>
                  {hasSearched
                    ? 'Try another real name, username, IGN or game UID.'
                    : 'Explore player profiles and find your next teammate.'}
                </Text>
              </View>
            ) : undefined
          }
          ListFooterComponent={
            nextCursor ? (
              <Pressable
                onPress={() => void loadMore()}
                disabled={loadingMore || searching}
                style={({ pressed }) => [
                  styles.loadMoreBtn,
                  pressed && !loadingMore && { opacity: 0.78 },
                  (loadingMore || searching) && { opacity: 0.65 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Load more players"
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={colors.primaryBright} />
                ) : (
                  <Ionicons name="chevron-down" size={17} color={colors.primaryBright} />
                )}
                <Text style={styles.loadMoreText}>{loadingMore ? 'Loading players…' : 'Load more players'}</Text>
              </Pressable>
            ) : undefined
          }
        />
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
  },
  headerBtn: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  headerCopy: { flex: 1, gap: 2 },
  headerEyebrow: { color: colors.primaryBright, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  headerTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 54,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.32)',
    backgroundColor: 'rgba(10, 17, 29, 0.96)',
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  searchIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  searchInput: { flex: 1, color: colors.white, fontSize: typography.small.fontSize, paddingVertical: 0 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  resultsTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  resultsCount: {
    color: colors.primaryBright,
    fontSize: typography.tiny.fontSize,
    fontWeight: '800',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  loadMoreBtn: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    backgroundColor: 'rgba(15, 25, 40, 0.92)',
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  empty: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxxl,
    gap: spacing.sm,
    marginTop: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(73, 101, 144, 0.2)',
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 20 },
});
