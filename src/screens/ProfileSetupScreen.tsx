import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ErrorText, PrimaryButton } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { colors, spacing, typography } from '../theme/tokens';

/**
 * Shown when a signed-in Firebase account has no completed profile (e.g. the
 * registration was interrupted). It creates a safe incomplete profile record
 * so the account is not orphaned; full profile completion is Phase 2.
 */
export default function ProfileSetupScreen() {
  const { continueIncompleteRegistration, signOut } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onContinue = async () => {
    setLoading(true);
    setError(null);
    try {
      await continueIncompleteRegistration();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare your profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.iconCircle}>
            <Ionicons name="person-add-outline" size={32} color={colors.primaryBright} />
          </View>
          <Text style={styles.title}>Finish setting up your profile</Text>
          <Text style={styles.body}>
            Your account was created, but your player profile is not complete yet. Continue to
            prepare your profile and complete it from the app.
          </Text>

          <ErrorText message={error} />

          <PrimaryButton
            label="Continue setup"
            onPress={onContinue}
            loading={loading}
            icon="arrow-forward-outline"
            style={styles.button}
          />
          <Pressable onPress={signOut} accessibilityRole="button" style={styles.signOutLink}>
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  title: {
    color: colors.text,
    fontSize: typography.title.fontSize,
    fontWeight: '800',
    textAlign: 'center',
  },
  body: {
    color: colors.textMuted,
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
    textAlign: 'center',
  },
  button: { marginTop: spacing.sm },
  signOutLink: { alignSelf: 'center', padding: spacing.sm },
  link: { color: colors.textMuted, fontSize: typography.small.fontSize, fontWeight: '600' },
});
