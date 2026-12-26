import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '../components/ScreenHeader';
import {
  blockChatUser,
  fetchBlockedUsers,
  fetchChatUser,
  fetchPrivacy,
  reportChatTarget,
  unblockChatUser,
  updatePrivacy,
} from '../services/chatService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { ChatUser, PrivacySettings } from '../types/chat';

type Route = RouteProp<MainStackParamList, 'UserProfile'>;

function Segmented({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function UserProfileScreen() {
  const route = useRoute<Route>();
  const { userId } = route.params;
  const [user, setUser] = useState<ChatUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [privacy, setPrivacy] = useState<PrivacySettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (userId) {
        const data = await fetchChatUser(userId);
        setUser(data.user);
        const list = await fetchBlockedUsers();
        setBlocked(list.some((u) => u.uid === userId));
      }
      setPrivacy(await fetchPrivacy());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load profile.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const toggleBlock = async () => {
    if (!user) return;
    try {
      if (blocked) await unblockChatUser(user.uid);
      else await blockChatUser(user.uid);
      setBlocked(!blocked);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update block.');
    }
  };

  const reportUser = (reason: string) => {
    if (!user) return;
    Alert.alert('Report user', `Report @${user.username} as ${reason}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: async () => {
          try {
            await reportChatTarget({ targetType: 'user', targetId: user.uid, reason });
            Alert.alert('Reported', 'Thanks — the FFx Axis moderators will review this account.');
          } catch (err) {
            Alert.alert('Report failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
    ]);
  };

  const updatePrivacySetting = async (patch: Partial<PrivacySettings>) => {
    try {
      setPrivacy(await updatePrivacy(patch));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update privacy.');
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="Privacy & Safety" subtitle="Loading…" />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title={user ? user.realName : 'Privacy & Safety'} subtitle={user ? `@${user.username}` : 'Controls'} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {user ? (
          <>
            <View style={styles.card}>
              <View style={styles.avatar}>
                {user.avatar ? (
                  <Image source={{ uri: user.avatar }} style={styles.avatarImage} />
                ) : (
                  <Text style={styles.avatarLetter}>{user.realName.charAt(0).toUpperCase()}</Text>
                )}
              </View>
              <Text style={styles.name}>{user.realName}</Text>
              <Text style={styles.handle}>@{user.username}</Text>
            </View>

            <Pressable onPress={() => void toggleBlock()} style={styles.dangerBtn}>
              <Ionicons name={blocked ? 'lock-open-outline' : 'ban-outline'} size={18} color={colors.danger} />
              <Text style={styles.dangerText}>{blocked ? 'Unblock user' : 'Block user'}</Text>
            </Pressable>
            <Pressable onPress={() => reportUser('abuse')} style={styles.secondaryBtn}>
              <Ionicons name="flag-outline" size={18} color={colors.warning} />
              <Text style={styles.secondaryText}>Report user</Text>
            </Pressable>
          </>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Privacy</Text>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Show online status</Text>
            <Switch
              value={privacy?.showOnlineStatus ?? true}
              onValueChange={(v) => void updatePrivacySetting({ showOnlineStatus: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceBorder }}
            />
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Show last seen</Text>
            <Switch
              value={privacy?.showLastSeen ?? true}
              onValueChange={(v) => void updatePrivacySetting({ showLastSeen: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceBorder }}
            />
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Read receipts</Text>
            <Switch
              value={privacy?.showReadReceipts ?? true}
              onValueChange={(v) => void updatePrivacySetting({ showReadReceipts: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceBorder }}
            />
          </View>

          <Text style={styles.subLabel}>Who can message you</Text>
          <Segmented
            options={[
              { value: 'everyone', label: 'Everyone' },
              { value: 'contacts', label: 'Contacts' },
              { value: 'none', label: 'No one' },
            ]}
            value={privacy?.allowMessagesFrom ?? 'everyone'}
            onChange={(value) =>
              void updatePrivacySetting({ allowMessagesFrom: value as PrivacySettings['allowMessagesFrom'] })
            }
          />

          <Text style={styles.subLabel}>Who can call you</Text>
          <Segmented
            options={[
              { value: 'everyone', label: 'Everyone' },
              { value: 'contacts', label: 'Contacts' },
              { value: 'none', label: 'No one' },
            ]}
            value={privacy?.allowCallsFrom ?? 'everyone'}
            onChange={(value) =>
              void updatePrivacySetting({ allowCallsFrom: value as PrivacySettings['allowCallsFrom'] })
            }
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  error: { color: colors.danger, fontSize: typography.small.fontSize },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 80, height: 80, borderRadius: 40 },
  avatarLetter: { color: colors.primaryBright, fontSize: 30, fontWeight: '800' },
  name: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  handle: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  sectionTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  rowLabel: { color: colors.text, fontSize: typography.small.fontSize },
  subLabel: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700', marginTop: spacing.sm },
  segmented: { flexDirection: 'row', gap: spacing.xs },
  segment: {
    flex: 1,
    height: 36,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmentText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  segmentTextActive: { color: colors.white },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.4)',
    backgroundColor: colors.dangerSoft,
  },
  dangerText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 72, 0.4)',
    backgroundColor: colors.surface,
  },
  secondaryText: { color: colors.warning, fontSize: typography.small.fontSize, fontWeight: '800' },
});
