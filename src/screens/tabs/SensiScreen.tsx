import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { Card } from '../../components/ui';
import { TabPage } from '../../components/PlaceholderScreen';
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
      <Ionicons name={icon} size={16} color={colors.textFaint} style={styles.specIcon} />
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
      style={({ pressed }) => [styles.productCard, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
    >
      {product.coverImageUrl ? (
        <Image source={{ uri: product.coverImageUrl }} style={styles.productThumb} />
      ) : (
        <View style={[styles.productThumb, styles.productThumbFallback]}>
          <Ionicons
            name={product.tier === 'premium' ? 'diamond-outline' : 'game-controller-outline'}
            size={24}
            color={product.tier === 'premium' ? colors.accent : colors.primaryBright}
          />
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.productTitle} numberOfLines={1}>
          {product.title}
        </Text>
        <Text style={styles.productSub} numberOfLines={1}>
          {product.category} · v{product.version}
        </Text>
        <View style={styles.productMeta}>
          {product.tier === 'premium' ? (
            <View style={styles.premiumPill}>
              <Text style={styles.premiumPillText}>
                {product.price > 0 ? `${product.currency === 'INR' ? '₹' : ''}${product.price}` : 'Premium'}
              </Text>
            </View>
          ) : (
            <View style={styles.freePill}>
              <Text style={styles.freePillText}>FREE</Text>
            </View>
          )}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
    </Pressable>
  );

  return (
    <TabPage title="FFx Sensi" subtitle="Device-tuned sensitivity, DPI & store">
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryBright} />
        }
      >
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
              <Text style={styles.dpiValue}>{dpi}</Text>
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
        <View>
          <Text style={styles.sectionTitle}>Preset Selector</Text>
          <Text style={styles.sectionSub}>
            Preview a category preset. Admin-published presets update without an app release.
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetRow}
          >
            <PresetChip
              label="Recommended"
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

        {/* ---------------- E. Sensi & Regedit Store ---------------- */}
        <View>
          <View style={styles.storeHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Sensi &amp; Regedit Store</Text>
              <Text style={styles.sectionSub}>
                {settings?.storeEnabled === false
                  ? 'The store is currently unavailable.'
                  : 'Free and premium configs, regedits and tools.'}
              </Text>
            </View>
          </View>

          {settings?.announcement ? (
            <View style={styles.announcement}>
              <Ionicons name="megaphone-outline" size={15} color={colors.accent} />
              <Text style={styles.announcementText}>{settings.announcement}</Text>
            </View>
          ) : null}

          {settings?.storeEnabled !== false ? (
            <>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={18} color={colors.textMuted} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search sensi configs, regedits, HUDs…"
                  placeholderTextColor={colors.textFaint}
                  style={styles.searchInput}
                  returnKeyType="search"
                />
                {query.length > 0 ? (
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={colors.textMuted}
                    onPress={() => setQuery('')}
                  />
                ) : null}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {STORE_CATEGORIES.map((item) => {
                  const active = storeCategory === item;
                  return (
                    <Text
                      key={item}
                      onPress={() => setStoreCategory(item)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      {item}
                    </Text>
                  );
                })}
              </ScrollView>

              <Text style={styles.storeGroupTitle}>Free</Text>
              {freeProducts.length > 0 ? (
                freeProducts.map(renderProduct)
              ) : (
                <Text style={styles.mutedText}>No free products match your filter.</Text>
              )}

              <Text style={styles.storeGroupTitle}>Premium</Text>
              {premiumProducts.length > 0 ? (
                premiumProducts.map(renderProduct)
              ) : (
                <Text style={styles.mutedText}>No premium products match your filter.</Text>
              )}
            </>
          ) : null}
        </View>

        <Text style={styles.footnote}>
          Recommendations are community presets, not mandatory settings. FFx Axis does not modify your
          device.
        </Text>
      </ScrollView>
    </TabPage>
  );
}

function PresetChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.presetChip, active && styles.presetChipActive, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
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
  deviceCard: { gap: spacing.md, padding: spacing.lg },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardHeadIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  cardSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 1 },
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
    borderBottomColor: colors.surfaceBorder,
  },
  specIcon: { marginRight: spacing.sm },
  specLabel: { color: colors.textMuted, fontSize: typography.small.fontSize, width: 112 },
  specValue: {
    flex: 1,
    color: colors.text,
    fontSize: typography.small.fontSize,
    fontWeight: '600',
    textAlign: 'right',
  },
  specValueMissing: { color: colors.textFaint, fontWeight: '500' },
  loadingBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  loadingText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  dpiCard: { gap: spacing.md, padding: spacing.lg },
  dpiValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dpiValue: { color: colors.text, fontSize: 44, fontWeight: '800', letterSpacing: 0.5 },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  copyChipText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  explanation: { color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 19 },
  sensCard: { gap: spacing.md, padding: spacing.lg },
  copyAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  copyAllText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  sensList: { gap: 1 },
  sensRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  sensIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  sensLabel: { flex: 1, color: colors.text, fontSize: typography.small.fontSize, fontWeight: '600' },
  sensValue: { color: colors.primaryBright, fontSize: typography.heading.fontSize, fontWeight: '800' },
  copyBtn: { marginLeft: spacing.md, padding: 2 },
  mutedText: { color: colors.textFaint, fontSize: typography.small.fontSize },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  sectionSub: { color: colors.textMuted, fontSize: typography.small.fontSize, marginTop: 2, marginBottom: spacing.sm },
  presetRow: { gap: spacing.sm, paddingBottom: spacing.xs },
  presetChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  presetChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  presetChipText: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '700' },
  presetChipTextActive: { color: colors.white },
  previewCard: { padding: spacing.lg, gap: spacing.sm, marginTop: spacing.sm },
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
  storeHead: { flexDirection: 'row', alignItems: 'center' },
  announcement: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
  },
  announcementText: { flex: 1, color: colors.text, fontSize: typography.small.fontSize },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body.fontSize },
  chips: { gap: spacing.sm, paddingVertical: spacing.md },
  chip: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    fontWeight: '600',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  chipActive: { color: colors.white, backgroundColor: colors.primary, borderColor: colors.primary },
  storeGroupTitle: {
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  productThumb: { width: 60, height: 60, borderRadius: radius.md },
  productThumbFallback: {
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '700' },
  productSub: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  productMeta: { flexDirection: 'row', marginTop: 2 },
  premiumPill: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  premiumPillText: { color: colors.accent, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  freePill: {
    backgroundColor: 'rgba(47, 224, 140, 0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  freePillText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  footnote: {
    color: colors.textFaint,
    fontSize: typography.tiny.fontSize,
    textAlign: 'center',
    lineHeight: 16,
  },
});
