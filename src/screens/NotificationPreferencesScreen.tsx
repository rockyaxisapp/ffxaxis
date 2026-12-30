import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { ChatBackground } from '../components/ChatBackground';
import { ScreenHeader } from '../components/ScreenHeader';
import {
  DEFAULT_NOTIFICATION_PREFS,
  fetchNotificationPrefs,
  updateNotificationPrefs,
  type NotificationPrefKey,
  type NotificationPrefs,
} from '../services/notificationPrefsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList, 'NotificationPreferences'>;

interface PrefItem {
  key: NotificationPrefKey;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}

interface PrefGroup {
  title: string;
  items: PrefItem[];
}

const GROUPS: PrefGroup[] = [
  {
    title: 'Matches',
    items: [
      { key: 'esportsMatches', title: 'New eSports matches', subtitle: 'When a new eSports match opens for registration', icon: 'calendar-outline' },
      { key: 'competitiveMatches', title: 'New competitive matches', subtitle: 'Fun matches, tournaments, giveaways and private matches', icon: 'ribbon-outline' },
      { key: 'registrationConfirmations', title: 'Registration confirmations', subtitle: 'When your team is confirmed or waitlisted for a match', icon: 'checkmark-circle-outline' },
      { key: 'matchScheduleChanges', title: 'Match schedule changes', subtitle: 'Time, date or general updates to matches you joined', icon: 'time-outline' },
      { key: 'roomCredentials', title: 'Room ID & password releases', subtitle: 'When room credentials are released for your match', icon: 'key-outline' },
      { key: 'upcomingReminders', title: 'Upcoming match reminders', subtitle: 'A reminder before your match starts', icon: 'alarm-outline' },
      { key: 'matchCancellations', title: 'Match cancellations', subtitle: 'When a match you joined is cancelled', icon: 'close-circle-outline' },
      { key: 'matchResults', title: 'Results & winner announcements', subtitle: 'When results and winners are published', icon: 'trophy-outline' },
      { key: 'matchInvites', title: 'Match invitations', subtitle: 'Invitations to private or invite-only matches', icon: 'mail-outline' },
    ],
  },
  {
    title: 'Team',
    items: [
      { key: 'teamInvitations', title: 'Team invitations', subtitle: 'When a team invites you to join', icon: 'people-outline' },
      { key: 'teamUpdates', title: 'Team updates', subtitle: 'Members joining or leaving, rank changes, leadership changes', icon: 'shield-checkmark-outline' },
    ],
  },
  {
    title: 'Community',
    items: [
      { key: 'communityAnnouncements', title: 'Community announcements', subtitle: 'News, notices and community updates', icon: 'megaphone-outline' },
      { key: 'adminAnnouncements', title: 'Admin announcements', subtitle: 'Important messages from the FFx Axis team', icon: 'notifications-outline' },
    ],
  },
  {
    title: 'Chat & calls',
    items: [
      { key: 'chatMessages', title: 'Chat messages', subtitle: 'Private and group chat messages', icon: 'chatbubbles-outline' },
      { key: 'calls', title: 'Calls', subtitle: 'Incoming voice and video calls', icon: 'call-outline' },
      { key: 'missedCalls', title: 'Missed calls', subtitle: 'When you miss a call', icon: 'phone-portrait-outline' },
    ],
  },
];

/** Icons + display for future/custom notification types saved under `custom`. */
const CUSTOM_META: Record<string, { title: string; subtitle: string }> = {
  futureType: { title: 'Custom notification type', subtitle: 'Additional notifications added by the FFx Axis team' },
};

function prettyCustomTitle(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/^\s+/, '')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function NotificationPreferencesScreen() {
  const navigation = useNavigation<Nav>();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setPrefs(await fetchNotificationPrefs());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load notification preferences.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const save = useCallback(async (patch: Partial<NotificationPrefs>, keyLabel: string) => {
    setSavingKey(keyLabel);
    setSavedAt(null);
    try {
      const next = await updateNotificationPrefs(patch);
      setPrefs(next);
      setSavedAt(Date.now());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your preference. Please try again.');
      // Re-sync from server so the toggle reflects the true saved state.
      void load();
    } finally {
      setSavingKey(null);
    }
  }, [load]);

  const toggle = (key: NotificationPrefKey, value: boolean) => {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: value });
    void save({ [key]: value }, key);
  };

  const toggleCustom = (customKey: string, value: boolean) => {
    if (!prefs) return;
    const nextCustom = { ...prefs.custom, [customKey]: value };
    setPrefs({ ...prefs, custom: nextCustom });
    void save({ custom: nextCustom }, `custom:${customKey}`);
  };

  const customKeys = Object.keys(prefs?.custom ?? {});
  const effectivePrefs = prefs ?? DEFAULT_NOTIFICATION_PREFS;
  const masterOn = effectivePrefs.master;

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader
          title="Notifications"
          subtitle="Choose what FFx Axis notifies you about"
          leadingIcon="notifications-outline"
          showSignOut={false}
          brandedHeader
          brandedBackAction={{ onPress: () => navigation.goBack(), accessibilityLabel: 'Go back' }}
        />
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primaryBright} />
          }
        >
          {loading && !prefs ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.primaryBright} />
              <Text style={styles.mutedText}>Loading preferences…</Text>
            </View>
          ) : null}

          {error && !prefs ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable onPress={() => void load()} hitSlop={8}>
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          {prefs ? (
            <>
              {/* Master toggle */}
              <View style={[styles.masterCard, !masterOn && styles.masterCardOff]}>
                <View style={styles.masterIcon}>
                  <Ionicons
                    name={masterOn ? 'notifications' : 'notifications-off'}
                    size={22}
                    color={masterOn ? colors.primaryBright : colors.textFaint}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.masterTitle}>All notifications</Text>
                  <Text style={styles.masterSub}>
                    {masterOn
                      ? 'Turn off to pause all non-critical alerts. Security and account notices are always sent.'
                      : 'Paused. Turn back on to receive alerts based on your choices below.'}
                  </Text>
                </View>
                <Switch
                  value={masterOn}
                  onValueChange={(v) => toggle('master', v)}
                  trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
                  thumbColor={colors.white}
                  disabled={savingKey === 'master'}
                  accessibilityLabel="Master notification toggle"
                />
              </View>

              {error ? (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {GROUPS.map((group) => (
                <View key={group.title} style={styles.section}>
                  <Text style={styles.sectionTitle}>{group.title}</Text>
                  <View style={[styles.card, !masterOn && styles.cardDisabled]}>
                    {group.items.map((item, index) => (
                      <PrefRow
                        key={item.key}
                        icon={item.icon}
                        title={item.title}
                        subtitle={item.subtitle}
                        value={effectivePrefs[item.key]}
                        disabled={!masterOn || savingKey === item.key}
                        onChange={(v) => toggle(item.key, v)}
                        last={index === group.items.length - 1}
                      />
                    ))}
                  </View>
                </View>
              ))}

              {customKeys.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>More notifications</Text>
                  <View style={[styles.card, !masterOn && styles.cardDisabled]}>
                    {customKeys.map((key, index) => {
                      const meta = CUSTOM_META[key];
                      return (
                        <PrefRow
                          key={key}
                          icon="sparkles-outline"
                          title={meta?.title ?? prettyCustomTitle(key)}
                          subtitle={meta?.subtitle ?? 'Extra notifications from FFx Axis'}
                          value={prefs.custom[key] !== false}
                          disabled={!masterOn}
                          onChange={(v) => toggleCustom(key, v)}
                          last={index === customKeys.length - 1}
                        />
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={styles.footNote}>
                <Ionicons name="shield-checkmark-outline" size={14} color={colors.textFaint} />
                <Text style={styles.footNoteText}>
                  Preferences are saved to your account and apply on every device. Critical account and security
                  alerts (like password resets and account deletion) are always delivered.
                </Text>
              </View>

              {savedAt ? (
                <View style={styles.savedBanner}>
                  <Ionicons name="checkmark-circle" size={15} color={colors.success} />
                  <Text style={styles.savedText}>Preferences saved</Text>
                </View>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ChatBackground>
  );
}

function PrefRow({
  icon,
  title,
  subtitle,
  value,
  disabled,
  onChange,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
  last: boolean;
}) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <View style={[styles.rowIcon, disabled && { opacity: 0.5 }]}>
        <Ionicons name={icon} size={18} color={colors.primaryBright} />
      </View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      <Switch
        value={value && !disabled}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.surfaceRaised, true: colors.primary }}
        thumbColor={colors.white}
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xxxl },
  mutedText: { color: colors.textMuted, fontSize: typography.small.fontSize },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  retryText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
  masterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.32)',
    backgroundColor: 'rgba(13, 19, 31, 0.95)',
  },
  masterCardOff: { borderColor: colors.surfaceBorder, backgroundColor: 'rgba(13, 17, 25, 0.92)' },
  masterIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  masterTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  masterSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16, marginTop: 2 },
  section: { gap: spacing.sm },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.small.fontSize,
    fontWeight: '800',
    paddingLeft: 2,
  },
  card: {
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
  },
  cardDisabled: { opacity: 0.55 },
  row: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  rowLast: { borderBottomWidth: 0 },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  rowSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 15 },
  footNote: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: 2 },
  footNoteText: { flex: 1, color: colors.textFaint, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  savedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
  },
  savedText: { color: colors.success, fontSize: typography.tiny.fontSize, fontWeight: '700' },
});