import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { Card } from '../../components/ui';
import { TabPage } from '../../components/PlaceholderScreen';
import { useAuth } from '../../hooks/useAuth';
import { colors, radius, spacing, typography } from '../../theme/tokens';
import type { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;
type Shortcut = { icon: keyof typeof Ionicons.glyphMap; label: string; route?: keyof MainStackParamList };
type ShortcutGroup = {
  title: string;
  accent: string;
  iconSurface: string;
  cardSurface: string;
  cardBorder: string;
  items: Shortcut[];
};

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Esports',
    accent: colors.warning,
    iconSurface: 'rgba(255, 182, 72, 0.16)',
    cardSurface: 'rgba(30, 24, 14, 0.94)',
    cardBorder: 'rgba(255, 182, 72, 0.28)',
    items: [
      { icon: 'trophy-outline', label: 'Esports Teams LeaderBoard', route: 'EsportsTeams' },
      { icon: 'calendar-outline', label: 'eSports Matches', route: 'EsportsMatches' },
      { icon: 'ribbon-outline', label: 'Competitive Matches', route: 'CompetitiveMatches' },
      { icon: 'person-circle-outline', label: 'My Matches', route: 'MyMatches' },
    ],
  },
  {
    title: 'Players',
    accent: colors.primaryBright,
    iconSurface: 'rgba(56, 182, 255, 0.14)',
    cardSurface: 'rgba(15, 27, 43, 0.94)',
    cardBorder: 'rgba(56, 182, 255, 0.24)',
    items: [
      { icon: 'search-outline', label: 'Search Players', route: 'SearchPlayers' },
      { icon: 'location-outline', label: 'Nearby Players', route: 'NearbyPlayers' },
      { icon: 'person-outline', label: 'Your Profile', route: 'PublicProfile' },
      { icon: 'people-outline', label: 'Find Teammates', route: 'FindTeammates' },
    ],
  },
  {
    title: 'More',
    accent: colors.authPurple,
    iconSurface: 'rgba(168, 85, 247, 0.15)',
    cardSurface: 'rgba(27, 20, 39, 0.94)',
    cardBorder: 'rgba(168, 85, 247, 0.25)',
    items: [
      { icon: 'color-palette-outline', label: 'Custom HUD', route: 'CustomHud' },
      { icon: 'share-social-outline', label: 'Join Us', route: 'JoinUs' },
      { icon: 'settings-outline', label: 'App Settings', route: 'AppSettings' },
      { icon: 'help-circle-outline', label: 'Help & Support', route: 'Support' },
    ],
  },
];

/** Extra rows shown with a "Coming soon" tag (no route yet). */
const COMING_SOON: { icon: keyof typeof Ionicons.glyphMap; label: string; hint: string }[] = [];

/** Tab 5 — Advanced (profile + module shortcuts). */
export default function AdvancedScreen() {
  const navigation = useNavigation<Nav>();
  const { profile, signOut } = useAuth();
  const isComplete = profile?.profileCompleted === true;

  return (
    <TabPage
      title="Advanced"
      subtitle="Your gaming hub"
      showSignOut={false}
      leadingIcon="settings-outline"
      brandedHeader
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card style={styles.profileCard}>
          <View style={styles.avatar}>
            {profile?.profileImageUrl ? (
              <Image source={{ uri: profile.profileImageUrl }} style={styles.avatarImg} />
            ) : (
              <Text style={styles.avatarText}>
                {(profile?.realName || profile?.username || '?').charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.realName || profile?.username || 'FFx Axis Player'}
            </Text>
            <Text style={styles.handle} numberOfLines={1}>
              @{profile?.username || 'player'}
            </Text>
            <View style={[styles.profileStatus, isComplete ? styles.profileStatusComplete : styles.profileStatusIncomplete]}>
              <View style={[styles.statusDot, isComplete ? styles.statusDotComplete : styles.statusDotIncomplete]} />
              <Text style={[styles.profileStatusText, isComplete ? styles.profileStatusTextComplete : styles.profileStatusTextIncomplete]}>
                {isComplete ? 'Profile complete' : 'Setup needed'}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => navigation.navigate('EditProfile')}
            style={({ pressed }) => [styles.editButton, !isComplete && styles.editButtonSetup, pressed && { opacity: 0.78 }]}
            accessibilityRole="button"
            accessibilityLabel={isComplete ? 'Edit profile' : 'Complete profile setup'}
          >
            <Ionicons name={isComplete ? 'create-outline' : 'person-add-outline'} size={18} color={isComplete ? colors.primaryBright : colors.warning} />
            <Text style={[styles.editButtonText, !isComplete && styles.editButtonTextSetup]}>
              {isComplete ? 'Edit' : 'Setup'}
            </Text>
          </Pressable>
        </Card>

        <View style={styles.toolsIntro}>
          <View>
            <Text style={styles.sectionTitle}>Explore tools</Text>
            <Text style={styles.sectionSubtitle}>Find players, matches and more.</Text>
          </View>
        </View>

        <Pressable
          onPress={() => navigation.navigate('CreatorMatches')}
          style={({ pressed }) => [styles.creatorMatchesCard, pressed && styles.creatorMatchesPressed]}
          accessibilityRole="button"
          accessibilityLabel="Open Creators Matches"
          accessibilityHint="Browse matches hosted by FFx Axis players"
        >
          <LinearGradient
            colors={['#174F83', '#26396F', '#39265E']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.creatorMatchesGradient}
          >
            <View style={styles.creatorMatchesIcon}>
              <Ionicons name="people-circle-outline" size={27} color={colors.white} />
            </View>
            <View style={styles.creatorMatchesCopy}>
              <Text style={styles.creatorMatchesEyebrow}>COMMUNITY TOURNAMENTS</Text>
              <Text style={styles.creatorMatchesTitle}>Creators Matches</Text>
              <Text style={styles.creatorMatchesSubtitle}>Join matches hosted by players</Text>
            </View>
            <View style={styles.creatorMatchesArrow}>
              <Ionicons name="arrow-forward" size={18} color={colors.white} />
            </View>
          </LinearGradient>
        </Pressable>

        {SHORTCUT_GROUPS.map((group) => (
          <View key={group.title} style={styles.group}>
            <Text style={[styles.groupTitle, { color: group.accent }]}>{group.title}</Text>
            <Card style={[styles.toolCard, { backgroundColor: group.cardSurface, borderColor: group.cardBorder }]}>
              {group.items.map((item, index) => {
                const onPress = () => {
                  if (item.route === 'SearchPlayers') navigation.navigate('SearchPlayers');
                  if (item.route === 'NearbyPlayers') navigation.navigate('NearbyPlayers');
                  if (item.route === 'FindTeammates') navigation.navigate('FindTeammates');
                  if (item.route === 'EsportsTeams') navigation.navigate('EsportsTeams');
                  if (item.route === 'EsportsMatches') navigation.navigate('EsportsMatches');
                  if (item.route === 'CompetitiveMatches') navigation.navigate('CompetitiveMatches');
                  if (item.route === 'MyMatches') navigation.navigate('MyMatches');
                  if (item.route === 'CustomHud') navigation.navigate('CustomHud');
                  if (item.route === 'JoinUs') navigation.navigate('JoinUs');
                  if (item.route === 'AppSettings') navigation.navigate('AppSettings');
                  if (item.route === 'Support') navigation.navigate('Support');
                  if (item.route === 'PublicProfile' && profile?.uid) {
                    navigation.navigate('PublicProfile', { uid: profile.uid });
                  }
                };
                return (
                  <Pressable
                    key={item.label}
                    onPress={onPress}
                    style={({ pressed }) => [
                      styles.toolRow,
                      index === group.items.length - 1 && styles.toolRowLast,
                      pressed && { opacity: 0.7 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                  >
                    <View style={[styles.toolIcon, { backgroundColor: group.iconSurface }]}>
                      <Ionicons name={item.icon} size={18} color={group.accent} />
                    </View>
                    <Text style={styles.toolLabel}>{item.label}</Text>
                    {item.route ? (
                      <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
                    ) : (
                      <Text style={styles.soonLabel}>Soon</Text>
                    )}
                  </Pressable>
                );
              })}
            </Card>
          </View>
        ))}

        {COMING_SOON.length > 0 ? (
          <View style={styles.group}>
            <Text style={[styles.groupTitle, { color: colors.success }]}>UPCOMING</Text>
            <Card style={[styles.toolCard, { backgroundColor: 'rgba(12, 24, 20, 0.94)', borderColor: 'rgba(47, 224, 140, 0.24)' }]}>
              {COMING_SOON.map((item, index) => (
                <View
                  key={item.label}
                  style={[styles.toolRow, index === COMING_SOON.length - 1 && styles.toolRowLast]}
                >
                  <View style={[styles.toolIcon, { backgroundColor: 'rgba(47, 224, 140, 0.14)' }]}>
                    <Ionicons name={item.icon} size={18} color={colors.success} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.toolLabel}>{item.label}</Text>
                    <Text style={styles.comingSoonHint}>{item.hint}</Text>
                  </View>
                  <View style={styles.upcomingPill}>
                    <Text style={styles.upcomingPillText}>COMING SOON</Text>
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}

        <View style={styles.accountFooter}>
          <Text style={styles.accountLabel}>ACCOUNT</Text>
          <Pressable
            onPress={() => void signOut()}
            style={({ pressed }) => [styles.signOutButton, pressed && { opacity: 0.78 }]}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <View style={styles.signOutIcon}>
              <Ionicons name="log-out-outline" size={19} color={colors.danger} />
            </View>
            <Text style={styles.signOutText}>Sign out</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>
        </View>
      </ScrollView>
    </TabPage>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderColor: 'rgba(56, 182, 255, 0.25)',
    backgroundColor: 'rgba(13, 19, 31, 0.94)',
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 54, height: 54 },
  avatarText: { color: colors.primaryBright, fontSize: 19, fontWeight: '800' },
  name: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  handle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 1 },
  profileStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  profileStatusComplete: { backgroundColor: 'rgba(47, 224, 140, 0.1)' },
  profileStatusIncomplete: { backgroundColor: 'rgba(255, 182, 72, 0.12)' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusDotComplete: { backgroundColor: colors.success },
  statusDotIncomplete: { backgroundColor: colors.warning },
  profileStatusText: { fontSize: 10, fontWeight: '700' },
  profileStatusTextComplete: { color: colors.success },
  profileStatusTextIncomplete: { color: colors.warning },
  editButton: {
    minWidth: 72,
    height: 40,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
  },
  editButtonSetup: { backgroundColor: 'rgba(255, 182, 72, 0.12)', borderColor: 'rgba(255, 182, 72, 0.28)' },
  editButtonText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  editButtonTextSetup: { color: colors.warning },
  toolsIntro: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.xs },
  sectionTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  sectionSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  creatorMatchesCard: {
    overflow: 'hidden',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(107, 151, 255, 0.42)',
    elevation: 3,
  },
  creatorMatchesPressed: { opacity: 0.84, transform: [{ scale: 0.985 }] },
  creatorMatchesGradient: {
    minHeight: 100,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  creatorMatchesIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.17)',
  },
  creatorMatchesCopy: { flex: 1 },
  creatorMatchesEyebrow: { color: '#A8D9FF', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  creatorMatchesTitle: { color: colors.white, fontSize: 16, fontWeight: '800', marginTop: 3 },
  creatorMatchesSubtitle: { color: 'rgba(255,255,255,0.76)', fontSize: 11, fontWeight: '500', marginTop: 3 },
  creatorMatchesArrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  group: { gap: spacing.sm },
  groupTitle: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '800', paddingLeft: 2 },
  toolCard: {
    padding: spacing.sm,
    borderRadius: radius.lg,
  },
  toolRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  toolRowLast: { borderBottomWidth: 0 },
  toolIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: { flex: 1, color: colors.text, fontSize: typography.small.fontSize, fontWeight: '600' },
  soonLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '700',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  comingSoonHint: { color: colors.textMuted, fontSize: 11, fontWeight: '600', marginTop: 1 },
  upcomingPill: {
    backgroundColor: 'rgba(47, 224, 140, 0.12)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  upcomingPillText: { color: colors.success, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  accountFooter: { gap: spacing.sm, marginTop: spacing.sm },
  accountLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingLeft: 2,
  },
  signOutButton: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.2)',
    backgroundColor: 'rgba(255, 77, 106, 0.06)',
  },
  signOutIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 77, 106, 0.12)',
  },
  signOutText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '700' },
});
