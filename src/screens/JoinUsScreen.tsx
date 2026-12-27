import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  ImageBackground,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useAppDialog } from '../components/AppDialog';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import { fetchJoinUsLinks } from '../services/communityService';
import type { JoinUsSocialLink } from '../types/community';

type Nav = NativeStackNavigationProp<MainStackParamList, 'JoinUs'>;

const COMMUNITY_BACKGROUND = require('../../assets/images/app-background.jpeg');

const SOCIAL_PRESENTATION: {
  match: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}[] = [
  { match: 'instagram', icon: 'logo-instagram', color: '#E1306C' },
  { match: 'telegram', icon: 'paper-plane-outline', color: '#35A8E0' },
  { match: 'tiktok', icon: 'logo-tiktok', color: '#25F4EE' },
  { match: 'whatsapp', icon: 'logo-whatsapp', color: '#25D366' },
  { match: 'facebook', icon: 'logo-facebook', color: '#4387F5' },
  { match: 'youtube', icon: 'logo-youtube', color: '#FF4545' },
];

function getSocialPresentation(label: string) {
  const platform = SOCIAL_PRESENTATION.find(({ match }) => label.toLowerCase().includes(match));
  return platform ?? { icon: 'link-outline' as const, color: colors.primaryBright };
}

const COMMUNITY_GOALS: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}[] = [
  {
    icon: 'trophy-outline',
    title: 'Player growth',
    description: 'Support skilled players and help them get noticed.',
  },
  {
    icon: 'people-outline',
    title: 'Every play style',
    description: 'Celebrate custom-room and full-map players.',
  },
  {
    icon: 'megaphone-outline',
    title: 'Esports visibility',
    description: 'Raise the voice of Nepal’s players.',
  },
  {
    icon: 'game-controller-outline',
    title: 'Community matches',
    description: 'Bring matches and tournaments into FFx Axis.',
  },
];

export default function JoinUsScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const [entrance] = useState(() => new Animated.Value(0));
  const [socialLinks, setSocialLinks] = useState<JoinUsSocialLink[] | null>(null);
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
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: 360,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [entrance]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const links = await fetchJoinUsLinks();
        if (active) setSocialLinks(links);
      } catch (err) {
        if (active) setLinksError(err instanceof Error ? err.message : 'Could not load social links.');
      } finally {
        if (active) setLinksLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const openSocial = async (url: string, label: string) => {
    try {
      await Linking.openURL(url);
    } catch (err) {
      showDialog(
        `Could not open ${label}`,
        err instanceof Error ? err.message : 'Please try again later.',
      );
    }
  };

  const availableChannels = socialLinks ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ImageBackground
        source={COMMUNITY_BACKGROUND}
        resizeMode="cover"
        style={styles.backgroundImage}
      />
      <View pointerEvents="none" style={styles.backgroundScrim} />
      <Animated.ScrollView
        style={{
          opacity: entrance,
          transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="Join Us"
          subtitle="Let’s build Nepal’s gaming community"
          showSignOut={false}
          leadingIcon="people-outline"
          brandedHeader
          insideScrollView
          brandedBackAction={{
            onPress: () => navigation.goBack(),
            accessibilityLabel: 'Go back',
          }}
        />

        <View style={styles.heroCard}>
          <LinearGradient
            colors={['rgba(24, 93, 159, 0.94)', 'rgba(14, 24, 44, 0.96)', 'rgba(80, 42, 122, 0.9)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroGradient}
          >
            <View style={styles.eyebrow}>
              <Ionicons name="globe-outline" size={14} color={colors.primaryBright} />
              <Text style={styles.eyebrowText}>NEPAL · FREE FIRE</Text>
            </View>
            <Text style={styles.heroTitle}>Play. Grow. Compete.</Text>
            <Text style={styles.heroDescription}>
              We’re building a welcoming Free Fire community across Nepal—supporting players and
              growing local esports together.
            </Text>
          </LinearGradient>
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.sectionTitle}>Our focus</Text>
            <Text style={styles.sectionSubtitle}>A community that moves players forward.</Text>
          </View>
          <Ionicons name="rocket-outline" size={19} color={colors.primaryBright} />
        </View>

        <View style={styles.goalList}>
          {COMMUNITY_GOALS.map((goal) => (
            <View key={goal.title} style={styles.goalRow}>
              <View style={styles.goalIcon}>
                <Ionicons name={goal.icon} size={18} color={colors.primaryBright} />
              </View>
              <Text style={styles.goalTitle}>{goal.title}</Text>
              <Text style={styles.goalDescription}>{goal.description}</Text>
              <Ionicons name="checkmark-circle" size={17} color={colors.success} />
            </View>
          ))}
        </View>

        <View style={styles.socialHeading}>
          <View>
            <Text style={styles.sectionTitle}>Stay connected</Text>
            <Text style={styles.sectionSubtitle}>Find the community on your favorite channels.</Text>
          </View>
          <Ionicons name="share-social-outline" size={19} color={colors.primaryBright} />
        </View>

        <View style={styles.socialPanel}>
          {linksLoading ? (
            <View style={styles.linksMessage}>
              <ActivityIndicator size="small" color={colors.primaryBright} />
              <Text style={styles.linksMessageText}>Loading social links…</Text>
            </View>
          ) : linksError ? (
            <View style={styles.linksMessage}>
              <Text style={styles.linksErrorText}>{linksError}</Text>
              <Pressable onPress={() => void loadSocialLinks()} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            availableChannels.map((social, index, list) => {
              const presentation = getSocialPresentation(social.label);
              return (
                <Pressable
                  key={social.id}
                  onPress={() => void openSocial(social.url, social.label)}
                  style={({ pressed }) => [styles.socialRow, pressed && styles.socialRowPressed]}
                  accessibilityRole="link"
                  accessibilityLabel={`Open FFx Axis on ${social.label}`}
                >
                  <View style={[styles.socialIcon, { backgroundColor: `${presentation.color}20` }]}>
                    <Ionicons name={presentation.icon} size={19} color={presentation.color} />
                  </View>
                  <View style={styles.socialCopy}>
                    <Text style={styles.socialLabel} numberOfLines={1}>{social.label}</Text>
                    <Text style={styles.socialHandle} numberOfLines={1}>
                      {social.handle || 'Visit our page'}
                    </Text>
                  </View>
                  <Ionicons name="open-outline" size={15} color={colors.textFaint} />
                  {index < list.length - 1 ? <View style={styles.socialSeparator} /> : null}
                </Pressable>
              );
            })
          )}
          {!linksLoading && !linksError && availableChannels.length === 0 ? (
            <View style={styles.linksMessage}>
              <Text style={styles.linksMessageText}>Social links are not configured yet.</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.credit}>
          <Ionicons name="flash" size={15} color={colors.accent} />
          <Text style={styles.creditText}>FFx Axis · Developed by Rocky Axis</Text>
        </View>
      </Animated.ScrollView>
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
    backgroundColor: 'rgba(3, 6, 14, 0.68)',
  },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.md },
  heroCard: {
    overflow: 'hidden',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(93, 177, 255, 0.3)',
    backgroundColor: 'rgba(11, 18, 33, 0.94)',
  },
  heroGradient: { padding: spacing.md, gap: spacing.sm },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    backgroundColor: 'rgba(56, 182, 255, 0.1)',
  },
  eyebrowText: { color: '#B9DFFF', fontSize: 9, fontWeight: '800', letterSpacing: 0.75 },
  heroTitle: { color: '#F6FAFF', fontSize: 25, lineHeight: 30, fontWeight: '900' },
  heroDescription: { color: '#D1DFF0', fontSize: typography.small.fontSize, lineHeight: 20 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  sectionSubtitle: { color: colors.textFaint, fontSize: typography.tiny.fontSize, marginTop: 3 },
  goalList: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.92)',
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  goalIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 182, 255, 0.1)',
  },
  goalTitle: { flex: 1, color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  goalDescription: { flex: 1, color: colors.textMuted, fontSize: 10, lineHeight: 14, textAlign: 'right' },
  socialHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  socialPanel: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.92)',
  },
  socialRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    position: 'relative',
  },
  socialRowPressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
  linksMessage: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  linksMessageText: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  linksErrorText: { color: colors.danger, fontSize: typography.tiny.fontSize, textAlign: 'center' },
  retryText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  socialIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialCopy: { flex: 1 },
  socialLabel: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  socialHandle: { color: colors.textFaint, fontSize: 10, marginTop: 2 },
  socialSeparator: {
    position: 'absolute',
    left: 58,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  credit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  creditText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
});
