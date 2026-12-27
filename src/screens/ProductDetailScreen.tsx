import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';

import { fetchProduct, loadCachedCatalog } from '../services/sensiService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { StoreProduct } from '../types/sensi';

type Nav = NativeStackNavigationProp<MainStackParamList, 'ProductDetail'>;
type Route = RouteProp<MainStackParamList, 'ProductDetail'>;
const APP_BACKGROUND = require('../../assets/images/app-background.jpeg');

function formatPrice(product: StoreProduct): string {
  if (product.tier === 'free' || product.price <= 0) return 'Free';
  return `Rs. ${product.price}`;
}

function ProductHeader({
  title,
  subtitle,
  onBack,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
}) {
  return (
    <LinearGradient
      colors={['rgba(24, 75, 135, 0.62)', 'rgba(11, 18, 33, 0.96)']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.header}
    >
      <Pressable
        onPress={onBack}
        style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Ionicons name="arrow-back" size={21} color={colors.text} />
      </Pressable>
      <View style={styles.headerCopy}>
        <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
        <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      <LinearGradient
        colors={['#38B6FF', '#1E67D7']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.headerMark}
      >
        <Ionicons name="game-controller" size={20} color={colors.white} />
      </LinearGradient>
    </LinearGradient>
  );
}

export default function ProductDetailScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { productId } = route.params;
  const { width } = useWindowDimensions();
  const isCompact = width < 380;

  const [product, setProduct] = useState<StoreProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
        <ImageBackground source={APP_BACKGROUND} resizeMode="cover" style={styles.fillBackground} />
        <View style={styles.backgroundScrim} pointerEvents="none" />
        <ProductHeader title="Tool Details" subtitle="Loading product" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </SafeAreaView>
    );
  }

  if (!product) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ImageBackground source={APP_BACKGROUND} resizeMode="cover" style={styles.fillBackground} />
        <View style={styles.backgroundScrim} pointerEvents="none" />
        <ProductHeader title="Tool Details" subtitle="Gameplay Boost Tools" onBack={() => navigation.goBack()} />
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

  const isPremium = product.tier === 'premium';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ImageBackground source={APP_BACKGROUND} resizeMode="cover" style={styles.fillBackground} />
      <View style={styles.backgroundScrim} pointerEvents="none" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ProductHeader title="Tool Details" subtitle="Gameplay Boost Tools" onBack={() => navigation.goBack()} />
        {/* Preview gallery */}
        <View style={styles.gallery}>
          <View style={styles.heroFrame}>
            {product.coverImageUrl ? (
              <Image source={{ uri: product.coverImageUrl }} style={styles.hero} resizeMode="cover" />
            ) : (
              <View style={[styles.hero, styles.heroFallback]}>
                <Ionicons
                  name={isPremium ? 'diamond-outline' : 'game-controller-outline'}
                  size={44}
                  color={isPremium ? colors.accent : colors.primaryBright}
                />
              </View>
            )}
          </View>
          {product.previewVideoUrl ? (
            <Pressable
              onPress={() => void openLink(product.previewVideoUrl, 'Preview video')}
              style={({ pressed }) => [styles.videoPreviewButton, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
            >
              <Ionicons name="play-circle-outline" size={19} color={colors.primaryBright} />
              <Text style={styles.videoPreviewText}>Watch preview video</Text>
              <Ionicons name="open-outline" size={15} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Title + price */}
        <View style={styles.overviewCard}>
          <View style={[styles.titleRow, isCompact && styles.titleRowCompact]}>
            <View style={[styles.titleCopy, isCompact && styles.titleCopyCompact]}>
              <Text style={styles.eyebrow}>PRODUCT DETAILS</Text>
              <Text style={styles.title}>{product.title}</Text>
              <Text style={styles.categoryText}>{product.category} · v{product.version}</Text>
            </View>
            <View
              style={[
                styles.pricePill,
                isCompact && styles.pricePillCompact,
                isPremium ? styles.pricePremium : styles.priceFree,
              ]}
            >
              <Ionicons
                name={isPremium ? 'diamond-outline' : 'gift-outline'}
                size={15}
                color={isPremium ? colors.accent : colors.success}
              />
              <Text style={[styles.priceText, isPremium ? styles.priceTextPremium : styles.priceTextFree]}>
                {formatPrice(product)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.descriptionCard}>
          <View style={styles.descriptionHead}>
            <View style={styles.descriptionIcon}>
              <Ionicons name="information-circle-outline" size={18} color={colors.primaryBright} />
            </View>
            <Text style={styles.descriptionTitle}>About this tool</Text>
          </View>
          <Text style={styles.description}>{product.description}</Text>
        </View>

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
                <Text style={styles.tagText}>{tag.replace(/#/g, '')}</Text>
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
  fillBackground: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  backgroundScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(5, 7, 13, 0.72)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.3)',
    overflow: 'hidden',
  },
  backButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(8,18,34,0.4)',
  },
  headerCopy: { flex: 1, gap: 3 },
  headerTitle: { color: '#F6FAFF', fontSize: typography.body.fontSize, fontWeight: '800' },
  headerSubtitle: { color: '#B9D9F3', fontSize: typography.tiny.fontSize },
  headerMark: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl, gap: spacing.lg },
  gallery: { width: '100%', gap: spacing.md },
  heroFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.54)',
    backgroundColor: colors.surfaceRaised,
  },
  hero: { width: '100%', height: '100%', backgroundColor: colors.surface },
  heroFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#101D30' },
  videoPreviewButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.28)',
    backgroundColor: '#0E1726',
  },
  videoPreviewText: { flex: 1, color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  overviewCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.38)',
    backgroundColor: '#0E1726',
    padding: spacing.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  titleRowCompact: { flexDirection: 'column', alignItems: 'stretch' },
  titleCopy: { flex: 1, gap: spacing.xs },
  titleCopyCompact: { width: '100%' },
  eyebrow: { color: '#86CEFF', fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: '#F6FAFF', fontSize: typography.heading.fontSize, lineHeight: 24, fontWeight: '800' },
  categoryText: { color: '#AFC2D9', fontSize: typography.tiny.fontSize, fontWeight: '600' },
  pricePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pricePillCompact: { alignSelf: 'flex-start' },
  pricePremium: { backgroundColor: 'rgba(0, 209, 255, 0.12)', borderColor: 'rgba(0, 209, 255, 0.3)' },
  priceFree: { backgroundColor: 'rgba(47, 224, 140, 0.12)', borderColor: 'rgba(47, 224, 140, 0.28)' },
  priceText: { fontSize: typography.small.fontSize, fontWeight: '800' },
  priceTextPremium: { color: colors.accent },
  priceTextFree: { color: colors.success },
  descriptionCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.28)',
    backgroundColor: colors.surface,
  },
  descriptionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  descriptionIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
  },
  descriptionTitle: { color: '#E8F4FF', fontSize: typography.small.fontSize, fontWeight: '800' },
  description: { color: '#C1CEDF', fontSize: typography.small.fontSize, lineHeight: 21 },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  infoTile: {
    width: '48%',
    backgroundColor: '#0E1726',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.22)',
    padding: spacing.md,
    gap: spacing.xs,
  },
  infoIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(56, 182, 255, 0.11)',
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  infoLabel: { color: '#AFC1D6', fontSize: typography.tiny.fontSize, fontWeight: '700' },
  infoValue: { color: '#F0F6FF', fontSize: typography.small.fontSize, fontWeight: '700' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tag: {
    backgroundColor: '#101B2B',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.24)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  tagText: { color: '#C0D2E8', fontSize: typography.tiny.fontSize, fontWeight: '700' },
  section: {
    backgroundColor: '#0E1726',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.28)',
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: '#F2F7FF', fontSize: typography.heading.fontSize, fontWeight: '800' },
  inlineCopy: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inlineCopyText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  instructions: { color: '#C1CEDF', fontSize: typography.small.fontSize, lineHeight: 21 },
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
    height: 56,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 226, 172, 0.55)',
    backgroundColor: '#1678E8',
    shadowColor: colors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  primaryBtnText: { color: colors.white, fontSize: typography.body.fontSize, fontWeight: '800' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 54,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.3)',
    backgroundColor: '#0E1726',
  },
  secondaryBtnText: { color: '#7ACBFF', fontSize: typography.body.fontSize, fontWeight: '800' },
  btnDisabled: { opacity: 0.45 },
  errorTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  errorText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
});
