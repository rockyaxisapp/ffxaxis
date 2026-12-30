import { useCallback, useEffect, useRef, useState } from 'react';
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
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChatBackground } from '../components/ChatBackground';
import { useAuth } from '../providers/auth-context';
import { createPrivateConversation } from '../services/chatService';
import { getPublicProfileBundle } from '../services/userService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { PublicPlayerProfile, PublicTeamSummary } from '../types/user';

type Nav = NativeStackNavigationProp<MainStackParamList, 'PublicProfile'>;
type Route = RouteProp<MainStackParamList, 'PublicProfile'>;

const SOCIAL_META: {
  key: string;
  handleKey?: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}[] = [
  { key: 'youtube', handleKey: 'youtubeHandle', label: 'YouTube', icon: 'logo-youtube', color: '#FF3D3D' },
  { key: 'tiktok', handleKey: 'tiktokHandle', label: 'TikTok', icon: 'logo-tiktok', color: '#25F4EE' },
  { key: 'facebook', handleKey: 'facebookHandle', label: 'Facebook', icon: 'logo-facebook', color: '#3B82F6' },
  { key: 'instagram', handleKey: 'instagramHandle', label: 'Instagram', icon: 'logo-instagram', color: '#E1306C' },
  { key: 'twitter', label: 'Twitter', icon: 'logo-twitter', color: '#1DA1F2' },
  { key: 'discord', label: 'Discord', icon: 'logo-discord', color: '#7289DA' },
];

function DetailRow({
  icon,
  label,
  value,
  last,
  onCopy,
  copied,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  last?: boolean;
  onCopy?: () => void;
  copied?: boolean;
}) {
  if (!value) return null;
  return (
    <View style={[styles.detailRow, !last && styles.detailRowBorder]}>
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={16} color={colors.primaryBright} />
      </View>
      <View style={styles.detailCopy}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue} numberOfLines={2}>{value}</Text>
      </View>
      {onCopy ? (
        <Pressable
          onPress={onCopy}
          hitSlop={8}
          style={({ pressed }) => [styles.copyBtn, pressed && { opacity: 0.72 }]}
          accessibilityRole="button"
          accessibilityLabel={copied ? `${label} copied` : `Copy ${label}`}
        >
          <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={copied ? colors.success : colors.primaryBright} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function PublicProfileScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { profile: myProfile } = useAuth();
  const { uid } = route.params;

  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [team, setTeam] = useState<PublicTeamSummary | null>(null);
  const [matchesPlayed, setMatchesPlayed] = useState(0);
  const [matchesCompleted, setMatchesCompleted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingChat, setOpeningChat] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const bundle = await getPublicProfileBundle(uid);
      setProfile(bundle.player);
      setTeam(bundle.team);
      setMatchesPlayed(bundle.matchesPlayed ?? 0);
      setMatchesCompleted(bundle.matchesCompleted ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this player.');
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const open = async (url: string, label: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    setError(null);
    try {
      if (!(await Linking.canOpenURL(url))) {
        setError(`Could not open the ${label} link.`);
        return;
      }
      await Linking.openURL(url);
    } catch (err) {
      setError(err instanceof Error ? `Could not open the ${label} link: ${err.message}` : `Could not open the ${label} link.`);
    }
  };

  const copyValue = async (label: string, value: string) => {
    setError(null);
    try {
      await Clipboard.setStringAsync(value);
      setCopiedField(label);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedField(null), 1500);
    } catch (err) {
      setError(err instanceof Error ? `Could not copy ${label.toLowerCase()}: ${err.message}` : `Could not copy ${label.toLowerCase()}.`);
    }
  };

  if (loading) {
    return (
      <ChatBackground>
        <SafeAreaView style={styles.root} edges={['top']}>
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        </SafeAreaView>
      </ChatBackground>
    );
  }

  if (!profile) {
    return (
      <ChatBackground>
        <SafeAreaView style={styles.root} edges={['top']}>
          <View style={styles.topBar}>
            <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </Pressable>
          </View>
          <View style={styles.center}>
            <Ionicons name="person-outline" size={44} color={colors.textFaint} />
            <Text style={styles.errorText}>{error ?? 'Player not found.'}</Text>
          </View>
        </SafeAreaView>
      </ChatBackground>
    );
  }

  const socials = SOCIAL_META.filter((meta) => (
    Boolean(profile.socials[meta.key]?.trim() || (meta.handleKey && profile.socials[meta.handleKey]?.trim()))
  ));
  const isOwnProfile = myProfile?.uid === profile.uid;
  const profileName = profile.realName || 'Player';

  const messagePlayer = async () => {
    setOpeningChat(true);
    setError(null);
    try {
      const conversation = await createPrivateConversation(profile.uid);
      navigation.navigate('Conversation', {
        conversationId: conversation.conversationId,
        title: profileName,
        otherUserId: profile.uid,
        otherUserAvatar: profile.avatar,
        isGroup: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start this chat.');
    } finally {
      setOpeningChat(false);
    }
  };

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            <Pressable
              onPress={() => navigation.goBack()}
              hitSlop={8}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </Pressable>
            <View style={styles.topTitleWrap}>
              <Text style={styles.topEyebrow}>{isOwnProfile ? 'YOUR PROFILE' : 'PLAYER DIRECTORY'}</Text>
              <Text style={styles.topTitle}>{isOwnProfile ? 'Your profile' : 'Player profile'}</Text>
            </View>
            <View style={styles.publicBadge}>
              <Ionicons name="earth-outline" size={15} color={colors.primaryBright} />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.profileHero}>
            <LinearGradient
              colors={['rgba(24, 75, 135, 0.75)', 'rgba(11, 18, 33, 0.98)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.cover}
            >
              <Ionicons name="game-controller-outline" size={22} color="rgba(221, 241, 255, 0.75)" />
              <Text style={styles.coverLabel}>FFX AXIS PLAYER</Text>
            </LinearGradient>
            <View style={styles.avatarBig}>
              {profile.avatar ? (
                <Image source={{ uri: profile.avatar }} style={styles.avatarBigImg} />
              ) : (
                <Text style={styles.avatarBigLetter}>{(profile.realName || profile.username || '?').charAt(0).toUpperCase()}</Text>
              )}
            </View>
            <View style={styles.identity}>
              <View style={styles.nameRow}>
                <Text style={styles.name}>{profileName}</Text>
                {profile.isVerified ? <Ionicons name="checkmark-circle" size={18} color={colors.primaryBright} /> : null}
              </View>
              <Text style={styles.handle}>@{profile.username}</Text>
              {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
            </View>
          </View>

          {isOwnProfile ? (
            <Pressable
              onPress={() => navigation.navigate('EditProfile')}
              style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.88 }]}
              accessibilityRole="button"
              accessibilityLabel="Edit your profile"
            >
              <Ionicons name="create-outline" size={18} color={colors.white} />
              <Text style={styles.primaryBtnText}>Edit Profile</Text>
            </Pressable>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Free Fire</Text>
            <DetailRow
              icon="game-controller-outline"
              label="In-Game Name"
              value={profile.ign}
              last={!profile.gameUid && !profile.gameLevel && !profile.gameRegion}
              onCopy={profile.ign ? () => void copyValue('In-Game Name', profile.ign) : undefined}
              copied={copiedField === 'In-Game Name'}
            />
            <DetailRow
              icon="id-card-outline"
              label="Game UID"
              value={profile.gameUid}
              last={!profile.gameLevel && !profile.gameRegion}
              onCopy={profile.gameUid ? () => void copyValue('Game UID', profile.gameUid) : undefined}
              copied={copiedField === 'Game UID'}
            />
            <DetailRow
              icon="trending-up-outline"
              label="Game Level"
              value={profile.gameLevel}
              last={!profile.gameRegion}
            />
            <DetailRow icon="globe-outline" label="Game Region" value={profile.gameRegion} last={!profile.customHud} />
            {profile.customHud ? <DetailRow icon="color-palette-outline" label="Custom HUD" value={profile.customHud} last onCopy={() => void copyValue('Custom HUD', profile.customHud ?? '')} copied={copiedField === 'Custom HUD'} /> : null}
          </View>

          {/* Matches played */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Match Participation</Text>
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Ionicons name="calendar-outline" size={18} color={colors.primaryBright} />
                <Text style={styles.statNum}>{matchesPlayed}</Text>
                <Text style={styles.statLabel}>Matches joined</Text>
              </View>
              <View style={styles.statBox}>
                <Ionicons name="trophy-outline" size={18} color={colors.warning} />
                <Text style={styles.statNum}>{matchesCompleted}</Text>
                <Text style={styles.statLabel}>Completed</Text>
              </View>
            </View>
          </View>

          {/* Team */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Team</Text>
            {team ? (
              <>
                <Pressable
                  onPress={() => navigation.navigate('EsportsTeams')}
                  style={({ pressed }) => [styles.teamCard, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Open team ${team.teamName}`}
                >
                  <View style={styles.teamIcon}>
                    <Ionicons name="shield-checkmark" size={20} color={colors.primaryBright} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.teamName} numberOfLines={1}>{team.teamName}</Text>
                    <Text style={styles.teamMeta} numberOfLines={1}>
                      {team.categoryName}{team.ranking !== null ? ` · Rank #${team.ranking}` : ''} · {team.memberCount}/4 players
                    </Text>
                    <Text style={styles.teamMeta} numberOfLines={1}>
                      {team.role === 'leader' ? 'Team leader' : 'Team member'} · {team.teamIdCode}
                    </Text>
                  </View>
                </Pressable>
                <View style={styles.memberRow}>
                  {team.members.map((m) => (
                    <View key={m.uid} style={styles.memberChip}>
                      {m.avatar ? <Image source={{ uri: m.avatar }} style={styles.memberAvatarImg} /> : null}
                      <Text style={styles.memberChipText} numberOfLines={1}>@{m.username || m.ign || 'player'}{m.role === 'leader' ? ' · L' : ''}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <Text style={styles.teamEmpty}>Not in a team yet.</Text>
            )}
          </View>

          {(profile.country || profile.language || profile.username) ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>About</Text>
              <DetailRow icon="flag-outline" label="Country" value={profile.country} />
              <DetailRow icon="language-outline" label="Language" value={profile.language} />
              {profile.gender !== 'Prefer not to say'
                ? <DetailRow icon="person-outline" label="Gender" value={profile.gender} />
                : null}
              <DetailRow
                icon="calendar-outline"
                label="Joined FFx Axis"
                value={profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : ''}
                last
              />
            </View>
          ) : null}

          {socials.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Socials</Text>
              <View style={styles.socialRow}>
                {socials.map((meta) => {
                  const handle = meta.handleKey ? profile.socials[meta.handleKey]?.trim() ?? '' : '';
                  const url = profile.socials[meta.key]?.trim() ?? '';
                  const value = handle || url;
                  const canOpen = /^https?:\/\//i.test(url);
                  return (
                    <Pressable
                      key={meta.key}
                      onPress={() => void open(url, meta.label)}
                      disabled={!canOpen}
                      accessibilityRole={canOpen ? 'button' : undefined}
                      accessibilityLabel={canOpen ? `Open ${meta.label} profile` : `${meta.label}: ${value}`}
                      style={({ pressed }) => [styles.socialCard, pressed && canOpen && { opacity: 0.76 }]}
                    >
                      <Ionicons name={meta.icon} size={22} color={meta.color} />
                      <View style={styles.socialCopy}>
                        <Text style={styles.socialLabel}>{meta.label}</Text>
                        <Text style={styles.socialHandle} numberOfLines={1}>{value}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {!isOwnProfile ? (
            <Pressable
              onPress={() => void messagePlayer()}
              disabled={openingChat}
              style={({ pressed }) => [styles.primaryBtn, pressed && !openingChat && { opacity: 0.88 }, openingChat && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={`Message to ${profileName}`}
            >
              {openingChat ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.white} />
              )}
              <Text style={styles.primaryBtnText} numberOfLines={1}>Message to {profileName}</Text>
            </Pressable>
          ) : null}
          <View style={{ height: spacing.xxl }} />
        </ScrollView>
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorBannerText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  topTitleWrap: { flex: 1, gap: 2 },
  topEyebrow: { color: colors.primaryBright, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  topTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  publicBadge: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.2)',
  },
  content: { paddingBottom: spacing.xxl, gap: spacing.md },
  profileHero: {
    position: 'relative',
    overflow: 'hidden',
    marginHorizontal: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.26)',
    backgroundColor: 'rgba(11, 18, 30, 0.97)',
  },
  cover: {
    height: 104,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  coverLabel: { color: 'rgba(221, 241, 255, 0.82)', fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  avatarBig: {
    position: 'absolute',
    top: 56,
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.surface,
    borderWidth: 4,
    borderColor: '#0B1020',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarBigImg: { width: 80, height: 80, borderRadius: 40 },
  avatarBigLetter: { color: colors.primaryBright, fontSize: 34, fontWeight: '800' },
  identity: { alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: 49, paddingBottom: spacing.lg, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800', textAlign: 'center' },
  handle: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700', textAlign: 'center' },
  bio: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
  section: {
    marginHorizontal: spacing.lg,
    backgroundColor: 'rgba(12, 19, 31, 0.95)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.18)',
    padding: spacing.lg,
  },
  sectionTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800', marginBottom: spacing.sm },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  detailRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.surfaceBorder },
  detailCopy: { flex: 1, minWidth: 0 },
  detailIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  detailValue: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700', marginTop: 1 },
  copyBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  socialRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  socialCard: {
    width: '47%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(20, 30, 46, 0.92)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.18)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  socialCopy: { flex: 1, minWidth: 0 },
  socialLabel: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  socialHandle: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 52,
    borderRadius: radius.xl,
    backgroundColor: colors.primary,
    marginHorizontal: spacing.lg,
  },
  primaryBtnText: { color: colors.white, fontSize: typography.body.fontSize, fontWeight: '800', flexShrink: 1 },
  statsRow: { flexDirection: 'row', gap: spacing.sm },
  statBox: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: 'rgba(20, 30, 46, 0.92)', borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.18)' },
  statNum: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  teamCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: 'rgba(20, 30, 46, 0.92)', borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.22)' },
  teamIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  teamName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  teamMeta: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  memberRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  memberChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 4 },
  memberAvatarImg: { width: 18, height: 18, borderRadius: 9 },
  memberChipText: { color: colors.textMuted, fontSize: 11, fontWeight: '700', maxWidth: 120 },
  teamEmpty: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '600' },
});
