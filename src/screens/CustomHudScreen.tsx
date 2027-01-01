import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { ScreenHeader } from '../components/ScreenHeader';
import { fetchCustomHuds } from '../services/customHudService';
import type { MainStackParamList } from '../navigation/types';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { CustomHud } from '../types/customHud';

type Nav = NativeStackNavigationProp<MainStackParamList, 'CustomHud'>;
const HUD_BACKGROUND = require('../../assets/images/app-background.jpeg');

export default function CustomHudScreen() {
  const navigation = useNavigation<Nav>();
  const [entries, setEntries] = useState<CustomHud[]>([]);
  const [search, setSearch] = useState('');
  const [serverFilter, setServerFilter] = useState('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setEntries(await fetchCustomHuds(refresh));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load custom HUD codes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const fetchInitialEntries = async () => {
      try {
        const data = await fetchCustomHuds();
        if (active) setEntries(data);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load custom HUD codes.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchInitialEntries();
    return () => {
      active = false;
    };
  }, []);

  const servers = useMemo(
    () => [
      'All',
      ...Array.from(
        new Map(entries.map((entry) => [entry.server.trim().toLowerCase(), entry.server.trim()])).values(),
      ).filter(Boolean).sort((a, b) => a.localeCompare(b)),
    ],
    [entries],
  );

  const filteredEntries = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (serverFilter !== 'All' && entry.server.trim().toLowerCase() !== serverFilter.toLowerCase()) return false;
      if (!needle) return true;
      return [entry.youtuberName, entry.server, entry.hudCode, entry.description]
        .concat(entry.note)
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [entries, search, serverFilter]);

  const copyCode = async (entry: CustomHud) => {
    try {
      await Clipboard.setStringAsync(entry.hudCode);
      setCopiedId(entry.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy the HUD code.');
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ImageBackground
        source={HUD_BACKGROUND}
        resizeMode="cover"
        style={styles.backgroundImage}
      />
      <View pointerEvents="none" style={styles.backgroundScrim} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.primaryBright}
          />
        }
      >
        <ScreenHeader
          title="Creator HUDs"
          subtitle="HUD codes shared by your favorite creators"
          showSignOut={false}
          brandedHeader
          insideScrollView
          brandedTrailingIcon="color-palette-outline"
          brandedBackAction={{
            onPress: () => navigation.goBack(),
            accessibilityLabel: 'Go back',
          }}
        />

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search creator, server or HUD code"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            returnKeyType="search"
            autoCapitalize="none"
          />
          {search.length > 0 ? (
            <Pressable onPress={() => setSearch('')} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterHeading}>
          <Text style={styles.sectionTitle}>Filter by server</Text>
          <Text style={styles.resultCount}>{filteredEntries.length} HUD{filteredEntries.length === 1 ? '' : 's'}</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.serverFilters}
        >
          {servers.map((server) => {
            const selected = serverFilter === server;
            return (
              <Pressable
                key={server}
                onPress={() => setServerFilter(server)}
                style={[styles.serverChip, selected && styles.serverChipSelected]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.serverChipText, selected && styles.serverChipTextSelected]}>
                  {server}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={19} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.retryButton}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {loading && entries.length === 0 ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={colors.primaryBright} />
            <Text style={styles.stateText}>Loading creator HUDs…</Text>
          </View>
        ) : null}

        {!loading && !error && filteredEntries.length === 0 ? (
          <View style={styles.stateBox}>
            <View style={styles.emptyIcon}>
              <Ionicons name="color-palette-outline" size={25} color={colors.primaryBright} />
            </View>
            <Text style={styles.emptyTitle}>{entries.length ? 'No matching HUDs' : 'No HUD codes yet'}</Text>
            <Text style={styles.stateText}>
              {entries.length
                ? 'Try another search or server filter.'
                : 'Creator HUD codes will appear here when the team publishes them.'}
            </Text>
          </View>
        ) : null}

        <View style={styles.list}>
          {filteredEntries.map((entry) => (
            <View key={entry.id} style={styles.hudCard}>
              <View style={styles.creatorRow}>
                <View style={styles.creatorAvatar}>
                  {entry.profileImageUrl ? (
                    <Image source={{ uri: entry.profileImageUrl }} style={styles.creatorImage} />
                  ) : (
                    <Ionicons name="person" size={21} color={colors.primaryBright} />
                  )}
                </View>
                <View style={styles.creatorDetails}>
                  <Text style={styles.creatorName} numberOfLines={1}>{entry.youtuberName}</Text>
                  <View style={styles.serverTag}>
                    <Ionicons name="globe-outline" size={12} color={colors.primaryBright} />
                    <Text style={styles.serverText}>{entry.server} Server</Text>
                  </View>
                </View>
                <Ionicons name="checkmark-circle" size={19} color={colors.success} />
              </View>

              {entry.description ? (
                <Text style={styles.description}>{entry.description}</Text>
              ) : null}
              {entry.note ? (
                <View style={styles.notePanel}>
                  <Ionicons name="information-circle-outline" size={17} color={colors.warning} />
                  <Text style={styles.noteText}>{entry.note}</Text>
                </View>
              ) : null}

              <View style={styles.codePanel}>
                <View style={styles.codeHeader}>
                  <Text style={styles.codeLabel}>FREE FIRE HUD CODE</Text>
                  <Ionicons name="game-controller-outline" size={15} color={colors.textFaint} />
                </View>
                <Text selectable style={styles.codeText}>{entry.hudCode}</Text>
              </View>

              <Pressable
                onPress={() => void copyCode(entry)}
                style={({ pressed }) => [styles.copyButton, pressed && { opacity: 0.75 }]}
                accessibilityRole="button"
                accessibilityLabel={`Copy HUD code from ${entry.youtuberName}`}
              >
                <Ionicons
                  name={copiedId === entry.id ? 'checkmark' : 'copy-outline'}
                  size={17}
                  color={colors.white}
                />
                <Text style={styles.copyButtonText}>
                  {copiedId === entry.id ? 'Copied' : 'Copy HUD Code'}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  backgroundImage: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  backgroundScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(3, 6, 14, 0.66)',
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  searchBox: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.92)',
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.small.fontSize, paddingVertical: 10 },
  filterHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  resultCount: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  serverFilters: { gap: spacing.sm, paddingRight: spacing.xl },
  serverChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.86)',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  serverChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  serverChipText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  serverChipTextSelected: { color: colors.white },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 91, 110, 0.25)',
    backgroundColor: 'rgba(255, 91, 110, 0.08)',
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.textMuted, fontSize: typography.tiny.fontSize },
  retryButton: { paddingHorizontal: spacing.sm, paddingVertical: 5 },
  retryText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.78)',
  },
  stateText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  list: { gap: spacing.md },
  hudCard: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  creatorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  creatorAvatar: {
    width: 54,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    backgroundColor: colors.primarySoft,
  },
  creatorImage: { width: '100%', height: '100%' },
  creatorDetails: { flex: 1, gap: 5 },
  creatorName: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  serverTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: colors.primarySoft,
  },
  serverText: { color: colors.primaryBright, fontSize: 10, fontWeight: '800' },
  description: { color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 20 },
  notePanel: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.18)',
    backgroundColor: 'rgba(255, 182, 72, 0.07)',
  },
  noteText: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 19 },
  codePanel: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: 'rgba(5, 9, 17, 0.78)',
  },
  codeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  codeLabel: { color: colors.textFaint, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  codeText: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700', lineHeight: 21 },
  copyButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  copyButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
});
