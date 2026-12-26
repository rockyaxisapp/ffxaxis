import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import { fetchProduct, loadCachedCatalog } from '../services/sensiService';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { StoreProduct } from '../types/sensi';

type Nav = NativeStackNavigationProp<MainStackParamList, 'ProductDetail'>;
type Route = RouteProp<MainStackParamList, 'ProductDetail'>;

function formatPrice(product: StoreProduct): string {
  if (product.tier === 'free' || product.price <= 0) return 'Free';
  return `${product.currency === 'INR' ? '₹' : `${product.currency} `}${product.price}`;
}

export default function ProductDetailScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { productId } = route.params;

  const [product, setProduct] = useState<StoreProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activePreview, setActivePreview] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        // Seed from the cached catalog so the screen opens instantly.
        const cached = await loadCachedCatalog();
        const fallback = cached?.catalog.products.find((p) => p.id === productId) ?? null;
        if (fallback && !cancelled) setProduct(fallback);
        const fresh = await fetchProduct(productId, fallback);
        if (!cancelled) setProduct(fresh);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load this product.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const openLink = useCallback(async (url: string, label: string) => {
    if (!url) return;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) await Linking.openURL(url);
      else setError(`${label} link is not valid.`);
    } catch {
      setError(`Could not open the ${label.toLowerCase()} link.`);
    }
  }, []);

  const copyInstructions = useCallback(async () => {
    if (!product) return;
    await Clipboard.setStringAsync(product.instructions || product.description);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [product]);

  if (loading && !product) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Product" subtitle="Sensi & Regedit Store" />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </SafeAreaView>
    );
  }

  if (!product) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Product" subtitle="Sensi & Regedit Store" />
        <View style={styles.center}>
          <Ionicons name="cube-outline" size={40} color={colors.textFaint} />
          <Text style={styles.errorTitle}>Product unavailable</Text>
          <Text style={styles.errorText}>{error ?? 'This product could not be found.'}</Text>
          <Pressable
            onPress={() => navigation.goBack()}
            style={styles.secondaryBtn}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryBtnText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const previews = [
    ...(product.coverImageUrl ? [product.coverImageUrl] : []),
    ...product.previewImageUrls,
  ];
  const activeImage = previews[activePreview] ?? previews[0] ?? null;
  const isPremium = product.tier === 'premium';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title={product.title} subtitle={product.category} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Preview gallery */}
        <View style={styles.gallery}>
          {activeImage ? (
            <Image source={{ uri: activeImage }} style={styles.hero} resizeMode="cover" />
          ) : (
            <View style={[styles.hero, styles.heroFallback]}>
              <Ionicons
                name={isPremium ? 'diamond-outline' : 'game-controller-outline'}
                size={40}
                color={isPremium ? colors.accent : colors.primaryBright}
              />
            </View>
          )}
          {previews.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.previewRow}
            >
              {previews.map((uri, index) => (
                <Pressable
                  key={`${uri}-${index}`}
                  onPress={() => setActivePreview(index)}
                  style={[styles.previewThumbWrap, index === activePreview && styles.previewThumbActive]}
                >
                  <Image source={{ uri }} style={styles.previewThumb} />
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </View>

        {/* Title + price */}
        <View style={styles.titleRow}>
          <Text style={styles.title}>{product.title}</Text>
          <View style={[styles.pricePill, isPremium ? styles.pricePremium : styles.priceFree]}>
            <Text style={[styles.priceText, isPremium ? styles.priceTextPremium : styles.priceTextFree]}>
              {formatPrice(product)}
            </Text>
          </View>
        </View>

        <Text style={styles.description}>{product.description}</Text>

        {/* Info grid */}
        <View style={styles.infoGrid}>
          <InfoTile icon="layers-outline" label="Compatibility" value={product.compatibility || 'Unavailable'} />
          <InfoTile icon="pricetag-outline" label="Version" value={product.version || 'Unavailable'} />
          <InfoTile icon="person-outline" label="Creator" value={product.creator || 'Unavailable'} />
          <InfoTile icon="grid-outline" label="Category" value={product.category} />
        </View>

        {product.tags.length > 0 ? (
          <View style={styles.tagRow}>
            {product.tags.map((tag) => (
              <View key={tag} style={styles.tag}>
                <Text style={styles.tagText}>#{tag}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Instructions */}
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Instructions</Text>
            {product.instructions ? (
              <Pressable
                onPress={() => void copyInstructions()}
                style={styles.inlineCopy}
                accessibilityRole="button"
              >
                <Ionicons
                  name={copied ? 'checkmark' : 'copy-outline'}
                  size={14}
                  color={colors.primaryBright}
                />
                <Text style={styles.inlineCopyText}>{copied ? 'Copied' : 'Copy'}</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.instructions}>
            {product.instructions || 'No instructions provided for this product.'}
          </Text>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorBoxText}>{error}</Text>
          </View>
        ) : null}

        {/* Actions */}
        <View style={styles.actions}>
          {isPremium ? (
            <Pressable
              onPress={() => void openLink(product.purchaseUrl, 'Purchase')}
              disabled={!product.purchaseUrl}
              style={({ pressed }) => [
                styles.primaryBtn,
                !product.purchaseUrl && styles.btnDisabled,
                pressed && { opacity: 0.85 },
              ]}
              accessibilityRole="button"
            >
              <Ionicons name="cart-outline" size={18} color={colors.white} />
              <Text style={styles.primaryBtnText}>Buy for {formatPrice(product)}</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => void openLink(product.downloadUrl, 'Download')}
            disabled={!product.downloadUrl}
            style={({ pressed }) => [
              styles.secondaryBtn,
              !product.downloadUrl && styles.btnDisabled,
              pressed && { opacity: 0.85 },
            ]}
            accessibilityRole="button"
          >
            <Ionicons name="download-outline" size={18} color={colors.primaryBright} />
            <Text style={styles.secondaryBtnText}>
              {isPremium ? 'Download after purchase' : 'Download Free'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoTile({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoTile}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={16} color={colors.primaryBright} />
      </View>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.lg },
  gallery: { gap: spacing.sm },
  hero: { width: '100%', height: 190, borderRadius: radius.lg, backgroundColor: colors.surface },
  heroFallback: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.surfaceBorder },
  previewRow: { gap: spacing.sm },
  previewThumbWrap: {
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  previewThumbActive: { borderColor: colors.primaryBright },
  previewThumb: { width: 64, height: 52, borderRadius: radius.md, backgroundColor: colors.surface },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { flex: 1, color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800' },
  pricePill: { borderRadius: radius.pill, paddingHorizontal: spacing.lg, paddingVertical: 5 },
  pricePremium: { backgroundColor: colors.accentSoft },
  priceFree: { backgroundColor: 'rgba(47, 224, 140, 0.14)' },
  priceText: { fontSize: typography.body.fontSize, fontWeight: '800' },
  priceTextPremium: { color: colors.accent },
  priceTextFree: { color: colors.success },
  description: { color: colors.textMuted, fontSize: typography.body.fontSize, lineHeight: 22 },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  infoTile: {
    width: '47%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: 4,
  },
  infoIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  infoLabel: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  infoValue: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '600' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tag: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  tagText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '600' },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  inlineCopy: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inlineCopyText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  instructions: { color: colors.textMuted, fontSize: typography.small.fontSize, lineHeight: 20 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorBoxText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  actions: { gap: spacing.md },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
  },
  primaryBtnText: { color: colors.white, fontSize: typography.body.fontSize, fontWeight: '800' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 52,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  secondaryBtnText: { color: colors.primaryBright, fontSize: typography.body.fontSize, fontWeight: '700' },
  btnDisabled: { opacity: 0.45 },
  errorTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  errorText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
});
