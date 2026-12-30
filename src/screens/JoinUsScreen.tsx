import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { ChatBackground } from '../components/ChatBackground';
import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { colors, radius, shadow, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import { fetchJoinUsLinks } from '../services/communityService';
import type { JoinUsSocialLink } from '../types/community';

type Nav = NativeStackNavigationProp<MainStackParamList, 'JoinUs'>;

const SOCIAL_PRESENTATION: { match: string; icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
  { match: 'instagram', icon: 'logo-instagram', color: '#E1306C' },
  { match: 'telegram', icon: 'paper-plane', color: '#35A8E0' },
  { match: 'tiktok', icon: 'logo-tiktok', color: '#25F4EE' },
  { match: 'whatsapp', icon: 'logo-whatsapp', color: '#25D366' },
  { match: 'facebook', icon: 'logo-facebook', color: '#4387F5' },
  { match: 'youtube', icon: 'logo-youtube', color: '#FF4545' },
  { match: 'discord', icon: 'logo-discord', color: '#7289DA' },
];

function getSocialPresentation(label: string) {
  const platform = SOCIAL_PRESENTATION.find(({ match }) => label.toLowerCase().includes(match));
  return platform ?? { icon: 'link-outline' as const, color: colors.primaryBright };
}

const HIGHLIGHTS: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; color: string }[] = [
  { icon: 'trophy-outline', title: 'Player growth', text: 'Skilled players get noticed.', color: colors.warning },
  { icon: 'people-outline', title: 'Every play style', text: 'Casual and competitive alike.', color: colors.primaryBright },
  { icon: 'megaphone-outline', title: 'Esports visibility', text: 'Raise Nepal’s gaming voice.', color: colors.success },
  { icon: 'game-controller-outline', title: 'Community matches', text: 'Tournaments & fun events.', color: colors.authPurple },
];

const ROADMAP: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string }[] = [
  { icon: 'mail-outline', title: 'Follow the channels', text: 'Join our social pages below for daily updates.' },
  { icon: 'people-circle-outline', title: 'Create your squad', text: 'Build a 4-player team in the Normal section.' },
  { icon: 'trophy-outline', title: 'Compete & climb', text: 'Play matches and grow to Nepal Best.' },
];

export default function JoinUsScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const [entrance] = useState(() => new Animated.Value(0));
  const [socialLinks, setSocialLinks] = useState<JoinUsSocialLink[]>([]);
  const [linksLoading, setLinksLoading] = useState(true);
  const [linksError, setLinksError] = useState<string | null>(null);

  const loadSocialLinks = useCallback(async () => {
    setLinksLoading(true);
    setLinksError(null);
    try {
      setSocialLinks(await fetchJoinUsLinks());
    } catch (err) {
      setLinksError(err instanceof Error ? err.message : 'Could not load social links.');
    } finally {
      setLinksLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSocialLinks();
  }, [loadSocialLinks]);

  useEffect(() => {
    const animation = Animated.timing(entrance, { toValue: 1, duration: 360, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [entrance]);

  const openSocial = async (url: string, label: string) => {
    try {
      if (!/^https?:\/\//i.test(url)) {
        showDialog('Invalid link', `${label} link is not configured correctly.`);
        return;
      }
      await Linking.openURL(url);
    } catch (err) {
      showDialog(`Could not open ${label}`, err instanceof Error ? err.message : 'Please try again later.');
    }
  };

  return (
    <EsportsScaffold title="Join Us" subtitle="Let’s build Nepal’s gaming community" leadingIcon="people-outline">
      <Animated.ScrollView
        style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero */}
        <View style={styles.hero}>
          <LinearGradient colors={['#1B5FA8', '#102544', '#3B2466']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroGradient}>
            <View style={styles.eyebrow}>
              <Ionicons name="globe-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.eyebrowText}>NEPAL · FREE FIRE COMMUNITY</Text>
            </View>
            <Text style={styles.heroTitle}>Play. Grow. Compete.</Text>
            <Text style={styles.heroSub}>
              FFx Axis is building a welcoming Free Fire community across Nepal — supporting players and growing local esports together.
            </Text>
            <View style={styles.heroStatRow}>
              <View style={styles.heroStat}>
                <Ionicons name="people" size={16} color={colors.white} />
                <Text style={styles.heroStatText}>Squads of 4</Text>
              </View>
              <View style={styles.heroStat}>
                <Ionicons name="trophy" size={16} color={colors.warning} />
                <Text style={styles.heroStatText}>5 tiers</Text>
              </View>
              <View style={styles.heroStat}>
                <Ionicons name="flash" size={16} color={colors.accent} />
                <Text style={styles.heroStatText}>Free forever</Text>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* Highlights grid */}
        <Text style={styles.sectionLabel}>WHAT WE OFFER</Text>
        <View style={styles.grid}>
          {HIGHLIGHTS.map((h) => (
            <View key={h.title} style={styles.highlight}>
              <View style={[styles.highlightIcon, { backgroundColor: `${h.color}1F` }]}>
                <Ionicons name={h.icon} size={20} color={h.color} />
              </View>
              <Text style={styles.highlightTitle}>{h.title}</Text>
              <Text style={styles.highlightText}>{h.text}</Text>
            </View>
          ))}
        </View>

        {/* Social channels */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionLabel}>STAY CONNECTED</Text>
          <Text style={styles.sectionCount}>{linksLoading ? '' : `${socialLinks.length} channels`}</Text>
        </View>
        {linksLoading ? (
          <View style={styles.messageBox}>
            <ActivityIndicator size="small" color={colors.primaryBright} />
            <Text style={styles.messageText}>Loading social links…</Text>
          </View>
        ) : linksError ? (
          <View style={styles.messageBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{linksError}</Text>
            <Pressable onPress={() => void loadSocialLinks()} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : socialLinks.length === 0 ? (
          <View style={styles.messageBox}>
            <Ionicons name="link-outline" size={16} color={colors.textMuted} />
            <Text style={styles.messageText}>Social links are not configured yet.</Text>
          </View>
        ) : (
          <View style={styles.socialGrid}>
            {socialLinks.map((social) => {
              const p = getSocialPresentation(social.label);
              return (
                <Pressable
                  key={social.id}
                  onPress={() => void openSocial(social.url, social.label)}
                  style={({ pressed }) => [styles.socialCard, pressed && { opacity: 0.82 }]}
                  accessibilityRole="link"
                  accessibilityLabel={`Open FFx Axis on ${social.label}`}
                >
                  <LinearGradient colors={[`${p.color}33`, 'rgba(13,17,25,0.96)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.socialCardInner}>
                    <View style={[styles.socialIcon, { backgroundColor: `${p.color}26`, borderColor: `${p.color}55` }]}>
                      <Ionicons name={p.icon} size={24} color={p.color} />
                    </View>
                    <Text style={styles.socialLabel} numberOfLines={1}>{social.label}</Text>
                    <Text style={styles.socialHandle} numberOfLines={1}>{social.handle || 'Visit our page'}</Text>
                    <View style={styles.socialCta}>
                      <Text style={[styles.socialCtaText, { color: p.color }]}>Open</Text>
                      <Ionicons name="arrow-forward" size={12} color={p.color} />
                    </View>
                  </LinearGradient>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* How to join */}
        <Text style={styles.sectionLabel}>HOW TO JOIN</Text>
        <View style={styles.roadmap}>
          {ROADMAP.map((r, i) => (
            <View key={r.title} style={styles.roadRow}>
              <View style={styles.roadRail}>
                <View style={styles.roadDot}>
                  <Text style={styles.roadDotText}>{i + 1}</Text>
                </View>
                {i < ROADMAP.length - 1 ? <View style={styles.roadLine} /> : null}
              </View>
              <View style={styles.roadCard}>
                <Ionicons name={r.icon} size={18} color={colors.primaryBright} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.roadTitle}>{r.title}</Text>
                  <Text style={styles.roadText}>{r.text}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>

        {/* CTA */}
        <Pressable onPress={() => navigation.navigate('EsportsTeams')} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.88 }]} accessibilityRole="button" accessibilityLabel="Open Esports Teams LeaderBoard">
          <LinearGradient colors={['#38B6FF', '#1E67D7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ctaInner}>
            <Ionicons name="trophy" size={20} color={colors.white} />
            <View style={{ flex: 1 }}>
              <Text style={styles.ctaTitle}>Ready to compete?</Text>
              <Text style={styles.ctaSub}>Create your 4-player squad in the LeaderBoard</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.white} />
          </LinearGradient>
        </Pressable>

        <View style={styles.credit}>
          <Ionicons name="flash" size={15} color={colors.accent} />
          <Text style={styles.creditText}>FFx Axis · Developed by Rocky Axis</Text>
        </View>
      </Animated.ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  hero: { borderRadius: radius.xl, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(93, 177, 255, 0.35)', ...shadow.card },
  heroGradient: { padding: spacing.lg, gap: spacing.sm },
  eyebrow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.3)', backgroundColor: 'rgba(5, 10, 20, 0.35)' },
  eyebrowText: { color: '#B9DFFF', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  heroTitle: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', letterSpacing: 0.2 },
  heroSub: { color: 'rgba(226,238,255,0.92)', fontSize: typography.small.fontSize, lineHeight: 20 },
  heroStatRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  heroStat: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: 'rgba(5, 10, 20, 0.35)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  heroStatText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  sectionLabel: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1, paddingLeft: 2 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionCount: { color: colors.textFaint, fontSize: 11, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  highlight: { width: '48%', flexGrow: 1, backgroundColor: 'rgba(13, 17, 25, 0.94)', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, padding: spacing.md, gap: 5, ...shadow.card },
  highlightIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  highlightTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  highlightText: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', lineHeight: 16 },
  messageBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: 'rgba(13, 17, 25, 0.9)', borderWidth: 1, borderColor: colors.surfaceBorder },
  messageText: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '600' },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '600' },
  retryText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  socialGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  socialCard: { width: '48%', flexGrow: 1, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.surfaceBorder },
  socialCardInner: { padding: spacing.md, gap: 4 },
  socialIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, marginBottom: spacing.xs },
  socialLabel: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  socialHandle: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  socialCta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.xs },
  socialCtaText: { fontSize: 11.5, fontWeight: '800' },
  roadmap: { gap: 0 },
  roadRow: { flexDirection: 'row', gap: spacing.md },
  roadRail: { width: 26, alignItems: 'center' },
  roadDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  roadDotText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  roadLine: { flex: 1, width: 2, backgroundColor: colors.surfaceBorder, marginVertical: 3 },
  roadCard: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: 'rgba(13, 17, 25, 0.94)', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, padding: spacing.md, marginBottom: spacing.sm },
  roadTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  roadText: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', lineHeight: 16, marginTop: 1 },
  cta: { borderRadius: radius.xl, overflow: 'hidden', marginTop: spacing.xs, ...shadow.glow },
  ctaInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  ctaTitle: { color: colors.white, fontSize: 15.5, fontWeight: '800' },
  ctaSub: { color: 'rgba(255,255,255,0.82)', fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  credit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  creditText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
});