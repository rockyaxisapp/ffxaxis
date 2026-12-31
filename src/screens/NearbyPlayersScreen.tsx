import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../components/AppDialog';
import { ChatBackground } from '../components/ChatBackground';
import { PlayerSearchResultCard } from '../components/PlayerSearchResultCard';
import {
  findNearbyPlayers,
  getPrivateLocationStatus,
  NEARBY_PLAYER_RADIUS_KM,
  removePrivatePlayerLocation,
  savePrivatePlayerLocation,
  setNearbyDiscoverability,
  type PrivateLocationStatus,
} from '../services/userService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { NearbyPlayerResult } from '../types/user';

type Nav = NativeStackNavigationProp<MainStackParamList, 'NearbyPlayers'>;

const EMPTY_LOCATION_STATUS: PrivateLocationStatus = {
  enabled: false,
  discoverable: false,
  accuracyMeters: null,
  updatedAt: null,
};

export default function NearbyPlayersScreen() {
  const { showDialog } = useAppDialog();
  const navigation = useNavigation<Nav>();
  const [locationStatus, setLocationStatus] = useState(EMPTY_LOCATION_STATUS);
  const [statusLoading, setStatusLoading] = useState(true);
  const [finding, setFinding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<NearbyPlayerResult[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const loadingMoreRequestRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    getPrivateLocationStatus()
      .then((status) => {
        if (active) setLocationStatus(status);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not check location sharing.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const findNearby = useCallback(async () => {
    const requestId = ++requestRef.current;
    loadingMoreRequestRef.current = null;
    setFinding(true);
    setLoadingMore(false);
    setResults([]);
    setNextCursor(null);
    setHasSearched(false);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Allow location access to find nearby Free Fire players.');
      }

      const hasPrecisePermission =
        Platform.OS === 'ios'
          ? permission.ios?.accuracy === 'full'
          : Platform.OS === 'android'
            ? permission.android?.accuracy === 'fine'
            : true;
      if (!hasPrecisePermission) {
        throw new Error('Precise location is off. Enable it in device settings, then try again.');
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        throw new Error('Turn on device location services and try again.');
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
        mayShowUserSettingsDialog: true,
      });
      const accuracyMeters = position.coords.accuracy;
      if (accuracyMeters === null) {
        throw new Error('Your device did not report location accuracy. Try again outdoors or near a window.');
      }

      const status = await savePrivatePlayerLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters,
      });
      if (requestId !== requestRef.current) return;
      setLocationStatus(status);

      const page = await findNearbyPlayers();
      if (requestId !== requestRef.current) return;
      setResults(page.players);
      setNextCursor(page.nextCursor);
      setHasSearched(true);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not find nearby players.');
    } finally {
      if (requestId === requestRef.current) setFinding(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || finding || removing || loadingMoreRequestRef.current !== null) return;
    const requestId = requestRef.current;
    loadingMoreRequestRef.current = requestId;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await findNearbyPlayers(nextCursor);
      if (requestId !== requestRef.current) return;
      setResults((previous) => {
        const existingIds = new Set(previous.map((player) => player.uid));
        const additional: NearbyPlayerResult[] = [];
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
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load more nearby players.');
    } finally {
      if (loadingMoreRequestRef.current === requestId) loadingMoreRequestRef.current = null;
      if (requestId === requestRef.current) setLoadingMore(false);
    }
  }, [finding, nextCursor, removing]);

  const confirmRemoveLocation = () => {
    showDialog(
      'Stop sharing your location?',
      'You will no longer appear in Nearby Players.',
      [
        { text: 'Keep sharing', style: 'cancel' },
        {
          text: 'Stop sharing',
          style: 'destructive',
          onPress: () => {
            requestRef.current += 1;
            loadingMoreRequestRef.current = null;
            setLoadingMore(false);
            setNextCursor(null);
            setResults([]);
            setHasSearched(false);
            setRemoving(true);
            setError(null);
            void removePrivatePlayerLocation()
              .then(() => {
                setLocationStatus(EMPTY_LOCATION_STATUS);
                setResults([]);
                setNextCursor(null);
                setHasSearched(false);
              })
              .catch((err) => setError(err instanceof Error ? err.message : 'Could not remove your saved location.'))
              .finally(() => setRemoving(false));
          },
        },
      ],
    );
  };

  const toggleDiscoverability = useCallback(async (next: boolean) => {
    if (toggleBusy || !locationStatus.enabled) return;
    setToggleBusy(true);
    try {
      const status = await setNearbyDiscoverability(next);
      setLocationStatus(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update discoverability.');
    } finally {
      setToggleBusy(false);
    }
  }, [toggleBusy, locationStatus.enabled]);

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
            <Text style={styles.headerTitle}>Nearby Players</Text>
            <Text style={styles.headerSub}>Players within {NEARBY_PLAYER_RADIUS_KM} km</Text>
          </View>
        </View>

        <View style={styles.locationCard}>
          <View style={[styles.locationIcon, locationStatus.enabled && styles.locationIconEnabled]}>
            <Ionicons
              name={locationStatus.enabled ? 'shield-checkmark-outline' : 'locate-outline'}
              size={20}
              color={locationStatus.enabled ? colors.success : colors.primaryBright}
            />
          </View>
          <View style={styles.locationCopy}>
            <Text style={styles.locationTitle}>
              {statusLoading ? 'Checking location…' : locationStatus.enabled ? 'Location ready' : 'Location not set'}
            </Text>
            <Text style={styles.locationSubtitle}>
              Your exact location stays private.
            </Text>
          </View>
          {statusLoading ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
        </View>

        {locationStatus.enabled ? (
          <View style={styles.discoverRow}>
            <View style={styles.locationCopy}>
              <Text style={styles.locationTitle}>Appear in Nearby Players</Text>
              <Text style={styles.locationSubtitle}>
                Only enabled players can see you, and only as an approximate distance.
              </Text>
            </View>
            <Switch
              value={locationStatus.discoverable}
              onValueChange={(next) => void toggleDiscoverability(next)}
              disabled={toggleBusy}
              accessibilityLabel="Toggle Nearby Players discoverability"
            />
          </View>
        ) : null}

        <Pressable
          onPress={() => void findNearby()}
          disabled={finding || removing}
          style={({ pressed }) => [
            styles.findButton,
            pressed && !finding && { opacity: 0.88 },
            (finding || removing) && { opacity: 0.65 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Find nearby Free Fire players"
        >
          {finding ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Ionicons name="navigate-circle-outline" size={20} color={colors.white} />
          )}
          <Text style={styles.findButtonText}>
            {finding ? 'Finding players…' : 'Find Nearby Players'}
          </Text>
        </Pressable>

        {locationStatus.enabled ? (
          <Pressable
            onPress={confirmRemoveLocation}
            disabled={removing || finding}
            style={styles.removeButton}
            accessibilityRole="button"
            accessibilityLabel="Stop sharing my location"
          >
            {removing ? <ActivityIndicator size="small" color={colors.danger} /> : null}
            <Text style={styles.removeButtonText}>{removing ? 'Removing…' : 'Stop sharing location'}</Text>
          </Pressable>
        ) : null}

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
                <Text style={styles.resultsTitle}>Nearby players</Text>
                <Text style={styles.resultsCount}>{results.length}</Text>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            !finding ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Ionicons name={hasSearched ? 'people-outline' : 'location-outline'} size={34} color={colors.primaryBright} />
                </View>
                <Text style={styles.emptyTitle}>{hasSearched ? 'No players found' : 'Find your next teammate'}</Text>
                <Text style={styles.emptyText}>
                  {hasSearched
                    ? 'Try again later.'
                    : 'Discover players nearby.'}
                </Text>
              </View>
            ) : undefined
          }
          ListFooterComponent={
            nextCursor ? (
              <Pressable
                onPress={() => void loadMore()}
                disabled={finding || removing || loadingMore}
                style={({ pressed }) => [
                  styles.loadMoreButton,
                  pressed && !loadingMore && { opacity: 0.78 },
                  (finding || removing || loadingMore) && { opacity: 0.65 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Load more nearby players"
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
  headerTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: 'rgba(12, 19, 31, 0.95)',
  },
  locationIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  locationIconEnabled: { backgroundColor: 'rgba(47, 224, 140, 0.12)' },
  locationCopy: { flex: 1, gap: 3 },
  locationTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  locationSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  discoverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(56,182,255,0.18)',
  },
  findButton: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderRadius: radius.xl,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
  },
  findButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  removeButton: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  removeButtonText: { color: colors.danger, fontSize: typography.tiny.fontSize, fontWeight: '700' },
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
  list: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.md },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingVertical: spacing.xs,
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
  empty: {
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    gap: spacing.sm,
    marginTop: spacing.sm,
    borderRadius: radius.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(73, 101, 144, 0.2)',
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 20 },
  loadMoreButton: {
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
});
