import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { colors, radius, spacing } from '../../theme/tokens';

/**
 * Automatic banner carousel for the Home page.
 * Uses the real banner images shipped in the workspace (banner1..3.jpeg).
 */

const BANNERS = [
  { key: 'banner1', source: require('../../../assets/banners/banner1.jpeg') },
  { key: 'banner2', source: require('../../../assets/banners/banner2.jpeg') },
  { key: 'banner3', source: require('../../../assets/banners/banner3.jpeg') },
];

const AUTO_INTERVAL_MS = 1500;
/** Banners are designed at 1536 × 576 px (8:3 ratio). */
const BANNER_ASPECT = 1536 / 576;

export function BannerCarousel() {
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(280, width - spacing.lg * 2);
  const cardHeight = Math.round(cardWidth / BANNER_ASPECT);
  const listRef = useRef<FlatList<{ key: string; source: number }>>(null);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const indexRef = useRef(0);
  const pausedRef = useRef(false);

  const data = useMemo(() => BANNERS, []);

  // Auto-advance; resets whenever the active index changes (manual swipe included).
  useEffect(() => {
    const timer = setInterval(() => {
      if (pausedRef.current) return;
      const next = (indexRef.current + 1) % data.length;
      listRef.current?.scrollToIndex({ index: next, animated: true });
      indexRef.current = next;
      setIndex(next);
    }, AUTO_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [data.length]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = e.nativeEvent.contentOffset.x;
      const next = Math.round(offset / cardWidth);
      if (next !== indexRef.current && next >= 0 && next < data.length) {
        indexRef.current = next;
        setIndex(next);
      }
    },
    [cardWidth, data.length],
  );

  const onScrollBeginDrag = useCallback(() => {
    pausedRef.current = true;
  }, []);
  const onScrollEndDrag = useCallback(() => {
    pausedRef.current = false;
  }, []);

  return (
    <View style={styles.wrap}>
      <FlatList
        ref={listRef}
        data={data}
        keyExtractor={(item) => item.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        getItemLayout={(_, i) => ({ length: cardWidth, offset: cardWidth * i, index: i })}
        onScrollToIndexFailed={() => undefined}
        renderItem={({ item }) => (
          <View style={{ width: cardWidth, height: cardHeight }}>
            <View style={[styles.card, { width: cardWidth, height: cardHeight }]}>
              {!loaded[item.key] ? (
                <View style={styles.loadingOverlay}>
                  <View style={styles.loadingBar} />
                </View>
              ) : null}
              <Image
                source={item.source}
                style={[styles.image, { width: cardWidth, height: cardHeight }]}
                resizeMode="cover"
                fadeDuration={220}
                onLoad={() => setLoaded((prev) => (prev[item.key] ? prev : { ...prev, [item.key]: true }))}
                accessibilityLabel="FFx Axis banner"
              />
            </View>
          </View>
        )}
      />
      <View style={styles.dotsRow} pointerEvents="box-none">
        {data.map((item, i) => (
          <Pressable
            key={item.key}
            onPress={() => {
              indexRef.current = i;
              setIndex(i);
              listRef.current?.scrollToIndex({ index: i, animated: true });
            }}
            hitSlop={6}
            style={[styles.dot, i === index && styles.dotActive]}
            accessibilityRole="button"
            accessibilityLabel={`Banner ${i + 1} of ${data.length}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  card: {
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
  },
  image: { borderRadius: radius.xl },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  loadingBar: { width: '40%', height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.08)' },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.22)' },
  dotActive: { width: 20, backgroundColor: colors.primaryBright },
});