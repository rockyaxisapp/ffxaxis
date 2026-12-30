import { useCallback, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  danger = false,
  disabled = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  status?: string;
  danger?: boolean;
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
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <Ionicons
          name={icon}
          size={19}
          color={danger ? colors.danger : disabled ? colors.textFaint : colors.primaryBright}
        />
      </View>
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, danger && { color: colors.danger }, disabled && styles.disabledText]}>
          {title}
        </Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      {status ? <Text style={[styles.status, disabled && styles.disabledText]}>{status}</Text> : null}
      {onPress && !disabled ? (
        <Ionicons name="chevron-forward" size={18} color={danger ? colors.danger : colors.textFaint} />
      ) : null}
    </Pressable>
  );
}

export default function AppSettingsScreen() {
  const navigation = useNavigation<Nav>();
  const { profile, signOut } = useAuth();
  const { showDialog } = useAppDialog();
  const [notificationPermission, setNotificationPermission] = useState<PermissionState>('checking');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  const usesPassword =
    (profile as unknown as { provider?: string } | null)?.provider !== 'google' && Boolean(profile?.email);

  const openDeleteFlow = () => {
    setDeletePassword('');
    setDeleteAcknowledged(false);
    setDeleteError(null);
    setDeleteModalOpen(true);
  };

  const closeDeleteFlow = () => {
    if (deleting) return;
    setDeleteModalOpen(false);
  };

  const confirmDeleteAccount = async () => {
    if (deleting) return;
    if (!deleteAcknowledged) {
      setDeleteError('Tick the confirmation box to continue.');
      return;
    }
    if (usesPassword && deletePassword.trim().length < 6) {
      setDeleteError('Enter your current password to confirm it is really you.');
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const { deleteAccountWithReauth } = await import('../services/account_service');
      await deleteAccountWithReauth({
        email: profile?.email,
        provider: (profile as unknown as { provider?: string } | null)?.provider,
        password: deletePassword,
      });
      setDeleteModalOpen(false);
      // The account (and its session) is gone — reset auth state so the app
      // returns to the Login screen cleanly.
      await signOut().catch(() => undefined);
      showDialog(
        'Account deleted',
        'Your FFx Axis account and personal data have been permanently deleted.\n\nYou can create a new account at any time.',
        [{ text: 'OK' }],
      );
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Could not delete your account. Please try again.',
      );
    } finally {
      setDeleting(false);
    }
  };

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
            <Text style={styles.sectionTitle}>Preferences</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="notifications-outline"
                title="Notifications"
                subtitle="Choose which eSports, match, team and chat alerts you receive"
                onPress={() => navigation.navigate('NotificationPreferences')}
              />
              <SettingsRow
                icon="phone-portrait-outline"
                title="Device notification permission"
                subtitle="Allow FFx Axis to show notifications on this device"
                status={
                  notificationPermission === 'checking'
                    ? 'Checking…'
                    : notificationPermission === 'enabled'
                      ? 'enabled'
                      : notificationPermission === 'disabled'
                        ? 'disabled'
                        : 'unavailable'
                }
                onPress={() => void openDeviceSettings()}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Edit your profile</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="person-outline"
                title="Profile information"
                subtitle="Update your name, game name, UID and avatar"
                onPress={() => navigation.navigate('EditProfile')}
              />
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
            <Text style={styles.sectionTitle}>Legal & support</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="document-text-outline"
                title="Privacy Policy"
                subtitle="What FFx Axis collects and how it is used"
                onPress={() => navigation.navigate('Legal', { variant: 'privacy' })}
              />
              <SettingsRow
                icon="reader-outline"
                title="Terms & Conditions"
                subtitle="Rules for using FFx Axis"
                onPress={() => navigation.navigate('Legal', { variant: 'terms' })}
              />
              <SettingsRow
                icon="help-circle-outline"
                title="Help & Support"
                subtitle="View your requests and contact our team"
                onPress={() => navigation.navigate('Support')}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Account settings</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="log-out-outline"
                title="Sign out"
                subtitle="Sign out on this device"
                danger
                onPress={() => {
                  showDialog('Sign out?', 'You will need to sign in again to access your account.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
                  ]);
                }}
              />
              <SettingsRow
                icon="trash-outline"
                title="Delete account"
                subtitle="Permanently delete your account and all related data"
                danger
                onPress={openDeleteFlow}
              />
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>About</Text>
            <View style={styles.card}>
              <SettingsRow
                icon="color-palette-outline"
                title="Theme & appearance"
                subtitle="Dark appearance is used across FFx Axis"
                status="Dark"
                disabled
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

        {/* Delete account confirmation sheet */}
        <Modal
          visible={deleteModalOpen}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={closeDeleteFlow}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard} accessibilityViewIsModal>
              <View style={styles.modalIcon}>
                <Ionicons name="warning-outline" size={28} color={colors.danger} />
              </View>
              <Text style={styles.modalTitle}>Delete your FFx Axis account?</Text>

              <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                <Text style={styles.modalText}>
                  This permanently deletes your account and cannot be undone. The following will be removed:
                </Text>
                <Text style={styles.bullet}>• Your login, profile, game name (IGN), game UID and avatar</Text>
                <Text style={styles.bullet}>• Your team membership — team leadership is handed to another member if you are the leader</Text>
                <Text style={styles.bullet}>• Your match registrations, saved matches and match invitations</Text>
                <Text style={styles.bullet}>• Your chats, private messages, call history and notification settings</Text>
                <Text style={styles.bullet}>• Your posts, comments, reports, support tickets and nearby-player location</Text>
                <Text style={styles.bullet}>• Your device push tokens and notification preferences</Text>
                <Text style={[styles.modalText, { marginTop: spacing.sm }]}>
                  Shared records (like match results) stay, but your personal details are removed or anonymised.
                </Text>

                {usesPassword ? (
                  <View style={{ marginTop: spacing.md }}>
                    <Text style={styles.inputLabel}>Confirm your password</Text>
                    <TextInput
                      value={deletePassword}
                      onChangeText={(v) => {
                        setDeletePassword(v);
                        if (deleteError) setDeleteError(null);
                      }}
                      placeholder="Current password"
                      placeholderTextColor={colors.textFaint}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={styles.input}
                      editable={!deleting}
                    />
                  </View>
                ) : (
                  <Text style={[styles.modalText, { marginTop: spacing.md }]}>
                    You will be asked to confirm your Google account.
                  </Text>
                )}

                <Pressable
                  onPress={() => {
                    setDeleteAcknowledged((v) => !v);
                    setDeleteError(null);
                  }}
                  style={styles.checkRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: deleteAcknowledged }}
                  accessibilityLabel="I understand this action is permanent"
                >
                  <View style={[styles.checkbox, deleteAcknowledged && styles.checkboxChecked]}>
                    {deleteAcknowledged ? <Ionicons name="checkmark" size={15} color={colors.white} /> : null}
                  </View>
                  <Text style={styles.checkLabel}>
                    I understand this action is permanent and cannot be undone.
                  </Text>
                </Pressable>

                {deleteError ? (
                  <View style={styles.modalError}>
                    <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                    <Text style={styles.modalErrorText}>{deleteError}</Text>
                  </View>
                ) : null}
              </ScrollView>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closeDeleteFlow}
                  disabled={deleting}
                  style={({ pressed }) => [styles.modalBtn, styles.modalCancel, pressed && { opacity: 0.75 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void confirmDeleteAccount()}
                  disabled={deleting}
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.modalDelete,
                    (pressed || deleting) && { opacity: 0.75 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Delete my account permanently"
                >
                  <Text style={styles.modalDeleteText}>
                    {deleting ? 'Deleting…' : 'Delete forever'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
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
  rowIconDanger: { backgroundColor: colors.dangerSoft },
  rowCopy: { flex: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  rowSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 16 },
  status: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  disabled: { opacity: 0.62 },
  disabledText: { color: colors.textFaint },
  pressed: { opacity: 0.76 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(0, 0, 0, 0.74)',
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    alignItems: 'center',
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.3)',
    backgroundColor: colors.surfaceRaised,
  },
  modalIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
    marginBottom: spacing.md,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalBody: { width: '100%', flexGrow: 0, marginTop: spacing.sm },
  modalText: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: 19,
    textAlign: 'left',
  },
  bullet: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: 20,
    marginTop: 4,
  },
  inputLabel: {
    color: colors.authLabel,
    fontSize: typography.tiny.fontSize,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    color: colors.text,
    fontSize: typography.small.fontSize,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(13, 17, 25, 0.7)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkLabel: { flex: 1, color: colors.text, fontSize: typography.tiny.fontSize, lineHeight: 16, fontWeight: '600' },
  modalError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  modalErrorText: { flex: 1, color: colors.danger, fontSize: typography.tiny.fontSize, fontWeight: '600' },
  modalActions: {
    width: '100%',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  modalBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  modalCancel: { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
  modalCancelText: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  modalDelete: { backgroundColor: colors.dangerSoft, borderColor: 'rgba(255, 77, 106, 0.4)' },
  modalDeleteText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
});