import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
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
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';

import { Card } from '../../components/ui';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useSensi } from '../../hooks/useSensi';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { MainStackParamList } from '../../navigation/types';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { Sensitivity, StoreProduct } from '../../types/sensi';
import { PRESET_CATEGORIES } from '../../types/sensi';

type Nav = NativeStackNavigationProp<MainStackParamList>;

const SENSITIVITY_ROWS: { key: keyof Sensitivity; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'general', label: 'General', icon: 'speedometer-outline' },
  { key: 'redDot', label: 'Red Dot', icon: 'radio-button-on-outline' },
  { key: 'scope2x', label: '2x Scope', icon: 'scan-outline' },
  { key: 'scope4x', label: '4x Scope', icon: 'square-outline' },
  { key: 'sniper', label: 'Sniper Scope', icon: 'locate-outline' },
  { key: 'freeLook', label: 'Free Look', icon: 'eye-outline' },
];

const STORE_CATEGORIES = [
  'All',
  'Free sensitivity',
  'Premium sensitivity',
  'Regedit files',
  'Free Fire tools',
  'Custom HUD',
  'Guides',
] as const;

function display(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Unavailable';
  return String(value);
}

/** A single sensitivity value row with a copy button. */
function SensitivityRow({
  label,
  icon,
  value,
  onCopy,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  onCopy: () => void;
}) {
  return (
    <View style={styles.sensRow}>
      <View style={styles.sensIcon}>
        <Ionicons name={icon} size={17} color={colors.primaryBright} />
      </View>
      <Text style={styles.sensLabel}>{label}</Text>
      <Text style={styles.sensValue}>{value}</Text>
      <Pressable
        onPress={onCopy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Copy ${label}`}
        style={({ pressed }) => [styles.copyBtn, pressed && { opacity: 0.6 }]}
      >
        <Ionicons name="copy-outline" size={16} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

/** Device specification row. */
function SpecRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  const missing = value === 'Unavailable';
  return (
    <View style={styles.specRow}>
      <Ionicons name={icon} size={16} color={colors.primaryBright} style={styles.specIcon} />
      <Text style={styles.specLabel}>{label}</Text>
      <Text style={[styles.specValue, missing && styles.specValueMissing]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

export default function SensiScreen() {
  const navigation = useNavigation<Nav>();
  const {
    device,
    catalog,
    recommendation,
    settings,
    activePreset,
    selectedPresetId,
    selectPreset,
    loading,
    refreshing,
    error,
    offline,
    refresh,
  } = useSensi();

  const [query, setQuery] = useState('');
  const [storeCategory, setStoreCategory] = useState<(typeof STORE_CATEGORIES)[number]>('All');
  const [copied, setCopied] = useState<string | null>(null);
  const [entrance] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(entrance, {
      toValue: 1,
      duration: 420,
      useNativeDriver: true,
    }).start();
  }, [entrance]);

  const sensitivity: Sensitivity | null = useMemo(() => {
    if (activePreset) return activePreset.sensitivity;
    return recommendation?.sensitivity ?? null;
  }, [activePreset, recommendation]);

  // DPI comes from the admin-managed RAM category recommendation; when the
  // user previews a different preset, show that preset's DPI instead.
  const dpi = selectedPresetId
    ? (activePreset?.dpi ?? recommendation?.dpi ?? null)
    : (recommendation?.dpi ?? activePreset?.dpi ?? null);
  const ramCategory = activePreset?.ramCategory ?? recommendation?.ramCategory ?? null;
  const estimated = !selectedPresetId && Boolean(recommendation?.estimated);

  const flashCopied = useCallback((label: string) => {
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  }, []);

  const copy = useCallback(
    async (label: string, text: string) => {
      await Clipboard.setStringAsync(text);
      flashCopied(label);
    },
    [flashCopied],
  );

  const copyAll = useCallback(() => {
    if (!sensitivity || dpi === null) return;
    const lines = [
      `FFx Axis recommendation${ramCategory ? ` · ${ramCategory}` : ''}`,
      `DPI: ${dpi}`,
      ...SENSITIVITY_ROWS.map((row) => `${row.label}: ${sensitivity[row.key]}`),
    ];
    void copy('all', lines.join('\n'));
  }, [sensitivity, dpi, ramCategory, copy]);

  const filteredProducts = useMemo(() => {
    const products = catalog?.products ?? [];
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      if (storeCategory !== 'All' && product.category !== storeCategory) return false;
      if (!needle) return true;
      return (
        product.title.toLowerCase().includes(needle) ||
        product.description.toLowerCase().includes(needle) ||
        product.tags.some((tag) => tag.toLowerCase().includes(needle))
      );
    });
  }, [catalog, query, storeCategory]);

  const freeProducts = filteredProducts.filter((p) => p.tier === 'free');
  const premiumProducts = filteredProducts.filter((p) => p.tier === 'premium');

  const presets = catalog?.presets ?? [];
  const availableCategories = PRESET_CATEGORIES.filter((category) =>
    presets.some((p) => p.category === category),
  );

  const renderProduct = (product: StoreProduct) => (
    <Pressable
      key={product.id}
      onPress={() => navigation.navigate('ProductDetail', { productId: product.id })}
      style={({ pressed }) => [styles.productCard, pressed && styles.productCardPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Get ${product.title} now, version ${product.version}, ${product.tier === 'premium' ? `Rs. ${product.price}` : 'free'}`}
    >
      <View style={styles.productMedia}>
        {product.coverImageUrl ? (
          <Image source={{ uri: product.coverImageUrl }} style={styles.productThumb} resizeMode="cover" />
        ) : (
          <View style={[styles.productThumb, styles.productThumbFallback]}>
            <Ionicons
              name={product.tier === 'premium' ? 'diamond-outline' : 'game-controller-outline'}
              size={42}
              color={product.tier === 'premium' ? colors.accent : colors.primaryBright}
            />
          </View>
        )}
        {product.previewVideoUrl ? (
          <View style={styles.videoIndicator}>
            <Ionicons name="play" size={17} color={colors.white} />
          </View>
        ) : null}
      </View>
      <View style={styles.productInfo}>
        <View style={styles.productInfoTop}>
          <View style={styles.productCopy}>
            <Text style={styles.productTitle} numberOfLines={2}>{product.title}</Text>
            <Text style={styles.productVersion} numberOfLines={1}>
              Version {product.version} · {product.category.replace(/#/g, '')}
            </Text>
          </View>
          <View style={[styles.productPrice, product.tier === 'premium' ? styles.premiumPill : styles.freePill]}>
            {product.tier === 'premium' ? (
              <>
                <Ionicons name="diamond-outline" size={14} color={colors.accent} />
                <Text style={styles.premiumPillText}>{product.price > 0 ? `Rs. ${product.price}` : 'Premium'}</Text>
              </>
            ) : (
              <>
                <Ionicons name="gift-outline" size={14} color={colors.success} />
                <Text style={styles.freePillText}>FREE</Text>
              </>
            )}
          </View>
        </View>
        <Text style={styles.productDescription} numberOfLines={2} ellipsizeMode="tail">
          {product.description}
        </Text>
        <View style={styles.detailsPill}>
          <Text style={styles.detailsPillText}>Get Now</Text>
          <Ionicons name="arrow-forward" size={15} color={colors.primaryBright} />
        </View>
      </View>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Animated.ScrollView
        style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryBright} />
        }
      >
        <ScreenHeader
          title="FFx Sensi"
          subtitle="Gameplay Boost Tools"
          showSignOut={false}
          brandedHeader
          insideScrollView
        />
        {/* Status banners */}
        {offline ? (
          <View style={styles.banner}>
            <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
            <Text style={styles.bannerText}>Offline — showing saved recommendations.</Text>
          </View>
        ) : null}
        {error && !offline ? (
          <View style={[styles.banner, { borderColor: colors.danger }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.bannerText}>{error}</Text>
          </View>
        ) : null}

        {/* ---------------- A. Your Device ---------------- */}
        <Card style={styles.deviceCard}>
          <View style={styles.cardHead}>
            <View style={styles.cardHeadIcon}>
              <Ionicons name="phone-portrait-outline" size={18} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Your Device</Text>
              <Text style={styles.cardSub} numberOfLines={1}>
                {display(device.deviceName)}
                {device.isEmulator ? ' · Emulator' : ''}
              </Text>
            </View>
            <View style={styles.statusPill}>
              <View style={styles.statusDot} />
              <Text style={styles.statusText}>Detected</Text>
            </View>
          </View>

          <View style={styles.specList}>
            <SpecRow icon="business-outline" label="Manufacturer" value={display(device.manufacturer)} />
            <SpecRow icon="cube-outline" label="Model" value={display(device.model)} />
            <SpecRow
              icon="layers-outline"
              label="RAM"
              value={device.ramGb ? `${device.ramGb} GB` : 'Unavailable'}
            />
            <SpecRow icon="hardware-chip-outline" label="Processor" value={display(device.processor)} />
            <SpecRow icon="color-wand-outline" label="GPU" value={display(device.gpu)} />
            <SpecRow icon="scan-outline" label="Resolution" value={display(device.resolution)} />
            <SpecRow
              icon="speedometer-outline"
              label="Refresh rate"
              value={device.refreshRateHz ? `${device.refreshRateHz} Hz` : 'Unavailable'}
            />
            <SpecRow icon="logo-android" label="Android" value={display(device.androidVersion)} />
            <SpecRow
              icon="apps-outline"
              label="Screen density"
              value={device.screenDensityDpi ? `${device.screenDensityDpi} dpi` : 'Unavailable'}
            />
          </View>
        </Card>

        {loading && !catalog ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={colors.primaryBright} />
            <Text style={styles.loadingText}>Loading recommendations…</Text>
          </View>
        ) : null}

        {/* ---------------- B. DPI Recommendation ---------------- */}
        {dpi !== null ? (
          <Card style={styles.dpiCard}>
            <View style={styles.cardHead}>
              <View style={[styles.cardHeadIcon, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="resize-outline" size={18} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>DPI Recommendation</Text>
                <Text style={styles.cardSub}>
                  {ramCategory ? `${ramCategory} · ` : ''}
                  {estimated ? 'Estimated match' : 'Matched to your RAM'}
                </Text>
              </View>
            </View>

            <View style={styles.dpiValueRow}>
              <View style={styles.dpiValueBadge}>
                <Text style={styles.dpiValue}>{dpi}</Text>
                <Text style={styles.dpiUnit}>DPI</Text>
              </View>
              <Pressable
                onPress={() => void copy('dpi', String(dpi))}
                style={({ pressed }) => [styles.copyChip, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel="Copy DPI"
              >
                <Ionicons
                  name={copied === 'dpi' ? 'checkmark' : 'copy-outline'}
                  size={15}
                  color={colors.primaryBright}
                />
                <Text style={styles.copyChipText}>{copied === 'dpi' ? 'Copied' : 'Copy'}</Text>
              </Pressable>
            </View>

            <Text style={styles.explanation}>
              {recommendation?.explanation ??
                'Suggested community preset based on your device RAM. This is a recommendation only — FFx Axis never changes your device DPI automatically.'}
            </Text>
          </Card>
        ) : null}

        {/* ---------------- C. In-Game Sensitivity ---------------- */}
        <Card style={styles.sensCard}>
          <View style={styles.cardHead}>
            <View style={styles.cardHeadIcon}>
              <Ionicons name="options-outline" size={18} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>In-Game Sensitivity</Text>
              <Text style={styles.cardSub}>
                {activePreset ? activePreset.name : 'Recommended values'}
                {estimated ? ' · estimated' : ''}
              </Text>
            </View>
            <Pressable
              onPress={copyAll}
              style={({ pressed }) => [styles.copyAllBtn, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Copy all settings"
            >
              <Ionicons
                name={copied === 'all' ? 'checkmark' : 'copy-outline'}
                size={15}
                color={colors.primaryBright}
              />
              <Text style={styles.copyAllText}>{copied === 'all' ? 'Copied' : 'Copy all'}</Text>
            </Pressable>
          </View>

          {sensitivity ? (
            <View style={styles.sensList}>
              {SENSITIVITY_ROWS.map((row) => (
                <SensitivityRow
                  key={row.key}
                  label={row.label}
                  icon={row.icon}
                  value={sensitivity[row.key]}
                  onCopy={() => void copy(row.key, String(sensitivity[row.key]))}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.mutedText}>No sensitivity values published yet.</Text>
          )}
        </Card>

        {/* ---------------- D. Preset Selector ---------------- */}
        <View style={styles.presetSection}>
          <View style={styles.presetHeading}>
            <View style={styles.presetHeadingIcon}>
              <Ionicons name="options-outline" size={19} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Preset Selector</Text>
              <Text style={styles.presetIntro}>Choose a profile to preview its sensitivity and DPI.</Text>
            </View>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetRow}
          >
            <PresetChip
              label="Recommended"
              icon="sparkles-outline"
              active={!selectedPresetId}
              onPress={() => selectPreset(null)}
            />
            {availableCategories.map((category) => {
              const preset = presets.find(
                (p) => p.category === category && (selectedPresetId === p.id || p.ramCategory === ramCategory),
              ) ?? presets.find((p) => p.id === selectedPresetId && p.category === category) ?? presets.find((p) => p.category === category);
              if (!preset) return null;
              return (
                <PresetChip
                  key={category}
                  label={category}
                  icon={presetCategoryIcon(category)}
                  active={selectedPresetId === preset.id}
                  onPress={() => selectPreset(preset.id)}
                />
              );
            })}
          </ScrollView>

          {selectedPresetId && activePreset ? (
            <Card style={styles.previewCard}>
              <View style={styles.previewHead}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.previewTitle}>{activePreset.name}</Text>
                  <Text style={styles.previewSub}>
                    {activePreset.category} · {activePreset.ramCategory} · DPI {activePreset.dpi} · v
                    {activePreset.version}
                  </Text>
                </View>
                <Pressable
                  onPress={() => selectPreset(null)}
                  hitSlop={8}
                  style={styles.previewClose}
                  accessibilityRole="button"
                  accessibilityLabel="Back to recommended"
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
              <Text style={styles.previewHint}>
                Preview only — tap Copy on any value to apply it in Free Fire.
              </Text>
            </Card>
          ) : null}
        </View>

        {/* ---------------- E. Gameplay Boost Tools ---------------- */}
        <View style={styles.storeSection}>
          <View style={styles.storeHead}>
            <View style={styles.storeSectionIcon}>
              <Ionicons name="game-controller-outline" size={21} color={colors.primaryBright} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.sectionTitle}>Gameplay Boost Tools</Text>
              <Text style={styles.storeSectionSubtitle}>
                {settings?.storeEnabled === false
                  ? 'The store is currently unavailable.'
                  : 'Find a setup that fits your play style.'}
              </Text>
            </View>
            <Ionicons name="sparkles-outline" size={20} color={colors.accent} />
          </View>

          {settings?.announcement ? (
            <View style={styles.announcement}>
              <Ionicons name="megaphone-outline" size={15} color={colors.accent} />
              <Text style={styles.announcementText}>{settings.announcement}</Text>
            </View>
          ) : null}

          {settings?.storeEnabled !== false ? (
            <View style={styles.storeControls}>
              <View style={styles.searchBox}>
                <View style={styles.searchIcon}>
                  <Ionicons name="search-outline" size={17} color={colors.primaryBright} />
                </View>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search Sensi"
                  placeholderTextColor={colors.textFaint}
                  style={styles.searchInput}
                  returnKeyType="search"
                />
                {query.length > 0 ? (
                  <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                    <Ionicons name="close-circle" size={19} color={colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.filterLabel}>
                <Ionicons name="options-outline" size={15} color={colors.textMuted} />
                <Text style={styles.filterLabelText}>Browse categories</Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {STORE_CATEGORIES.map((item) => {
                  const active = storeCategory === item;
                  return (
                    <Pressable
                      key={item}
                      onPress={() => setStoreCategory(item)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={({ pressed }) => [
                        styles.chip,
                        active && styles.chipActive,
                        pressed && styles.chipPressed,
                      ]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{item}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={[styles.storeToolsGroup, styles.storeToolsGroupFree]}>
                <View style={styles.storeGroupHeader}>
                  <View style={styles.storeGroupIcon}>
                    <Ionicons name="gift-outline" size={16} color={colors.primaryBright} />
                  </View>
                  <Text style={styles.storeGroupTitle}>Free Tools</Text>
                </View>
                {freeProducts.length > 0 ? (
                  freeProducts.map(renderProduct)
                ) : (
                  <Text style={styles.mutedText}>No free products match your filter.</Text>
                )}
              </View>

              <View style={[styles.storeToolsGroup, styles.storeToolsGroupPremium]}>
                <View style={[styles.storeGroupHeader, styles.storeGroupHeaderPremium]}>
                  <View style={[styles.storeGroupIcon, styles.storeGroupIconPremium]}>
                    <Ionicons name="diamond-outline" size={16} color={colors.accent} />
                  </View>
                  <Text style={[styles.storeGroupTitle, styles.storeGroupTitlePremium]}>Premium Tools</Text>
                </View>
                {premiumProducts.length > 0 ? (
                  premiumProducts.map(renderProduct)
                ) : (
                  <Text style={styles.mutedText}>No premium products match your filter.</Text>
                )}
              </View>
            </View>
          ) : null}
        </View>

      </Animated.ScrollView>
    </SafeAreaView>
  );
}

function presetCategoryIcon(category: string): keyof typeof Ionicons.glyphMap {
  switch (category) {
    case 'Default':
      return 'settings-outline';
    case 'Low-End':
      return 'battery-half-outline';
    case 'Mid-Range':
      return 'speedometer-outline';
    case 'High-End':
      return 'flash-outline';
    case 'Pro':
      return 'star-outline';
    default:
      return 'options-outline';
  }
}

function PresetChip({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.presetChip,
        active && styles.presetChipSelected,
        pressed && styles.presetChipPressed,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      {active ? (
        <LinearGradient
          colors={['#2F9BFF', '#1C5FC9']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.presetChipActiveFill}
        >
          <Ionicons name={icon} size={16} color={colors.white} />
          <Text style={[styles.presetChipText, styles.presetChipTextActive]}>{label}</Text>
          <Ionicons name="checkmark-circle" size={16} color={colors.white} />
        </LinearGradient>
      ) : (
        <View style={styles.presetChipIdle}>
          <Ionicons name={icon} size={16} color={colors.textMuted} />
          <Text style={styles.presetChipText}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  bannerText: { flex: 1, color: colors.textMuted, fontSize: typography.small.fontSize },
  deviceCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    backgroundColor: '#0E1726',
    borderColor: 'rgba(255, 182, 72, 0.28)',
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardHeadIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: '#F6F9FF', fontSize: typography.body.fontSize, fontWeight: '800', letterSpacing: 0.15 },
  cardSub: { color: '#B6C5DC', fontSize: typography.small.fontSize, marginTop: 3 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(47, 224, 140, 0.12)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  statusText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  specList: { gap: 1 },
  specRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(151, 174, 207, 0.13)',
  },
  specIcon: { marginRight: spacing.sm },
  specLabel: { color: '#B7C5D9', fontSize: typography.small.fontSize, width: 112 },
  specValue: {
    flex: 1,
    color: '#F3F7FF',
    fontSize: typography.small.fontSize,
    fontWeight: '600',
    textAlign: 'right',
  },
  specValueMissing: { color: '#91A1B8', fontWeight: '500' },
  loadingBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  loadingText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  dpiCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    backgroundColor: '#111727',
    borderColor: 'rgba(255, 182, 72, 0.3)',
  },
  dpiValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  dpiValueBadge: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    backgroundColor: 'rgba(56, 182, 255, 0.08)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  dpiValue: { color: colors.primaryBright, fontSize: 44, fontWeight: '800', letterSpacing: 0.5 },
  dpiUnit: { color: '#B7C5D9', fontSize: typography.tiny.fontSize, fontWeight: '800', letterSpacing: 1 },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: 'rgba(56, 182, 255, 0.08)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  copyChipText: { color: '#79CCFF', fontSize: typography.small.fontSize, fontWeight: '700' },
  explanation: { color: '#BDCADB', fontSize: typography.small.fontSize, lineHeight: 21 },
  sensCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    backgroundColor: '#0E1726',
    borderColor: 'rgba(255, 182, 72, 0.28)',
  },
  copyAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: 'rgba(56, 182, 255, 0.08)',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  copyAllText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  sensList: { gap: 3 },
  sensRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(151, 174, 207, 0.13)',
  },
  sensIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(56, 182, 255, 0.13)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  sensLabel: { flex: 1, color: '#DCE6F5', fontSize: typography.small.fontSize, fontWeight: '600' },
  sensValue: { color: '#65C5FF', fontSize: typography.heading.fontSize, fontWeight: '800' },
  copyBtn: { marginLeft: spacing.md, padding: 2 },
  mutedText: { color: colors.textFaint, fontSize: typography.small.fontSize },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  sectionSub: { color: colors.textMuted, fontSize: typography.small.fontSize, marginTop: 2, marginBottom: spacing.sm },
  presetSection: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  presetHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  presetHeadingIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  presetIntro: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 3 },
  presetRow: { gap: spacing.md, paddingVertical: spacing.xs, paddingRight: spacing.sm },
  presetChip: {
    minHeight: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  presetChipSelected: { borderColor: 'rgba(112, 193, 255, 0.75)' },
  presetChipActiveFill: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  presetChipIdle: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  presetChipPressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  presetChipText: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '700' },
  presetChipTextActive: { color: colors.primaryBright },
  previewCard: {
    padding: spacing.lg,
    gap: spacing.md,
    marginTop: spacing.xs,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  previewHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  previewTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  previewSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  previewClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewHint: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  storeSection: { gap: spacing.md },
  storeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: '#0E1726',
  },
  storeSectionIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
  },
  storeSectionSubtitle: { color: '#B6C5DC', fontSize: typography.tiny.fontSize },
  announcement: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: 0,
  },
  announcementText: { flex: 1, color: colors.text, fontSize: typography.small.fontSize },
  storeControls: { gap: spacing.md },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    height: 56,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(77, 151, 221, 0.3)',
    backgroundColor: '#0A111E',
    paddingHorizontal: spacing.md,
  },
  searchIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 182, 255, 0.12)',
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body.fontSize, paddingVertical: 0 },
  filterLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  filterLabelText: { color: '#B9C6D9', fontSize: typography.tiny.fontSize, fontWeight: '700' },
  chips: { gap: spacing.sm, paddingVertical: spacing.xs },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipPressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  chipText: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '600' },
  chipTextActive: { color: colors.white, fontWeight: '700' },
  storeGroupTitle: {
    color: '#A8DFFF',
    fontSize: typography.body.fontSize,
    fontWeight: '800',
    letterSpacing: 0.35,
  },
  storeGroupTitlePremium: { color: '#BFEAFF' },
  storeToolsGroup: {
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  storeToolsGroupFree: {
    borderColor: 'rgba(35, 122, 194, 0.46)',
    backgroundColor: 'rgba(12, 49, 78, 0.28)',
  },
  storeToolsGroupPremium: {
    borderColor: 'rgba(0, 209, 255, 0.32)',
    backgroundColor: 'rgba(7, 48, 62, 0.3)',
  },
  storeGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: 0,
    marginBottom: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1.25,
    borderColor: 'rgba(56, 182, 255, 0.34)',
    backgroundColor: 'rgba(18, 83, 133, 0.2)',
  },
  storeGroupHeaderPremium: {
    borderColor: 'rgba(0, 209, 255, 0.34)',
    backgroundColor: 'rgba(0, 115, 150, 0.16)',
  },
  storeGroupIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    backgroundColor: 'rgba(56, 182, 255, 0.14)',
  },
  storeGroupIconPremium: {
    backgroundColor: 'rgba(0, 209, 255, 0.12)',
    borderColor: 'rgba(0, 209, 255, 0.28)',
  },
  productCard: {
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.54)',
    marginBottom: spacing.lg,
    shadowColor: colors.black,
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 7 },
    elevation: 4,
  },
  productMedia: { position: 'relative', width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.surfaceRaised },
  productThumb: { width: '100%', height: '100%', backgroundColor: colors.surfaceRaised },
  productThumbFallback: {
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoIndicator: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5, 7, 13, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  productCardPressed: { opacity: 0.84, transform: [{ scale: 0.99 }] },
  productInfo: { gap: spacing.sm, padding: spacing.lg },
  productInfoTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  productCopy: { flex: 1, gap: spacing.xs },
  productTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800', lineHeight: 22 },
  productVersion: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  productDescription: {
    color: '#B9C6D9',
    fontSize: typography.small.fontSize,
    lineHeight: 19,
    marginTop: -spacing.xs,
  },
  productPrice: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.pill },
  detailsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    minHeight: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.md,
  },
  detailsPillText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  premiumPill: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  premiumPillText: { color: colors.accent, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  freePill: {
    backgroundColor: 'rgba(47, 224, 140, 0.14)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  freePillText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '800' },
});
