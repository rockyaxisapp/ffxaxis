import { useCallback, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { ChatBackground } from '../components/ChatBackground';
import { ScreenHeader } from '../components/ScreenHeader';
import { useAppDialog } from '../components/AppDialog';
import { useAuth } from '../hooks/useAuth';
import type { MainStackParamList } from '../navigation/types';
import { colors, radius, spacing, typography } from '../theme/tokens';

type Nav = NativeStackNavigationProp<MainStackParamList, 'AppSettings'>;
type PermissionState = 'checking' | 'enabled' | 'disabled' | 'unavailable';

function SettingsRow({
  icon,
  title,
  subtitle,
  status,
  disabled = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  status?: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={disabled ? { disabled: true } : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={19} color={disabled ? colors.textFaint : colors.primaryBright} />
      </View>
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, disabled && styles.disabledText]}>{title}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      {status ? <Text style={[styles.status, disabled && styles.disabledText]}>{status}</Text> : null}
      {onPress && !disabled ? <Ionicons name="chevron-forward" size={18} color={colors.textFaint} /> : null}
    </Pressable>
  );
}

export default function AppSettingsScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const { showDialog } = useAppDialog();
  const [notificationPermission, setNotificationPermission] = useState<PermissionState>('checking');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Notifications.getPermissionsAsync()
        .then(({ status }) => {
          if (active) setNotificationPermission(status === 'granted' ? 'enabled' : 'disabled');
        })
        .catch(() => {
          if (active) setNotificationPermission('unavailable');
        });

      return () => {
        active = false;
      };
    }, []),
  );

  const openDeviceSettings = async () => {
    try {
      await Linking.openSettings();
    } catch (error) {
      showDialog(
        'Could not open settings',
        error instanceof Error ? error.message : 'Open your device settings to manage notifications.',
      );
    }
  };

  const notificationStatus = {
    checking: 'Checking…',
    enabled: 'Allowed',
    disabled: 'Manage',
    unavailable: 'Unavailable',
  }[notificationPermission];

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader
          title="App Settings"
          subtitle="Personalize your FFx Axis experience"
          leadingIcon="options-outline"
          showSignOut={false}
          brandedHeader
          brandedBackAction={{
            onPress: () => navigation.goBack(),
            accessibilityLabel: 'Go back',
          }}
        />
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Account & privacy</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="shield-checkmark-outline"
                title="Privacy & safety"
                subtitle="Control your visibility, messages, and calls"
                onPress={() => {
                  if (profile?.uid) navigation.navigate('UserProfile', { userId: profile.uid });
                }}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Preferences</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="notifications-outline"
                title="Notifications"
                subtitle="Manage FFx Axis alerts in device settings"
                status={notificationStatus}
                onPress={() => void openDeviceSettings()}
              />
              <SettingsRow
                icon="color-palette-outline"
                title="Theme & appearance"
                subtitle="Choose dark, light, or system appearance"
                status="Coming soon"
                disabled
              />
              <SettingsRow
                icon="language-outline"
                title="Language"
                subtitle="Choose your preferred app language"
                status="Coming soon"
                disabled
              />
              <SettingsRow
                icon="volume-medium-outline"
                title="Sound & vibration"
                subtitle="Control in-app sounds and haptic feedback"
                status="Coming soon"
                disabled
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>More</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="help-circle-outline"
                title="Help & Support"
                subtitle="View your requests and contact our team"
                onPress={() => navigation.navigate('Support')}
              />
              <View style={styles.versionRow}>
                <View style={styles.rowIcon}>
                  <Ionicons name="information-circle-outline" size={19} color={colors.primaryBright} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>App version</Text>
                  <Text style={styles.rowSubtitle}>FFx Axis</Text>
                </View>
                <Text style={styles.status}>{Constants.expoConfig?.version ?? 'Unavailable'}</Text>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
    gap: spacing.xl,
  },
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
  row: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  versionRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  rowCopy: { flex: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  rowSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  status: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  disabled: { opacity: 0.62 },
  disabledText: { color: colors.textFaint },
  pressed: { opacity: 0.76 },
});
