import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthBackdrop, useDesignScale } from '../components/auth/AuthBackdrop';
import { AuthField } from '../components/auth/AuthField';
import { GradientButton } from '../components/auth/AuthButtons';
import { SuccessText } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { validateEmail } from '../utils/validation';
import { colors, font, spacing } from '../theme/tokens';
import type { AuthStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<AuthStackParamList, 'ForgotPassword'>;

export default function ForgotPasswordScreen() {
  const navigation = useNavigation<Nav>();
  const { requestPasswordReset } = useAuth();
  const { width, artUnitY } = useDesignScale();

  const formTop = Math.round(780 * artUnitY);
  const formStageHeight = Math.round(700 * artUnitY);
  const cardWidth = Math.max(0, Math.min(width - 32, 460));

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    const emailError = validateEmail(email);
    if (emailError) {
      setError(emailError);
      setSuccess(null);
      return;
    }

    const address = email.trim().toLowerCase();

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await requestPasswordReset(address);
      setSuccess('A password reset link has been sent. Check your inbox (and spam folder).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the reset email.');
    } finally {
      setLoading(false);
    }
  };

  const onSendAgain = () => {
    setSuccess(null);
    setError(null);
    onSubmit();
  };

  return (
    <AuthBackdrop variant="login" onBack={() => navigation.goBack()}>
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ height: formTop }} />
            <View style={[styles.formStage, { height: formStageHeight }]}>
              <View style={[styles.card, { width: cardWidth }]}>
                <View style={styles.iconCircle}>
                  <Ionicons name="key-outline" size={25} color={colors.authBlue} />
                </View>
                <Text style={styles.eyebrow}>ACCOUNT RECOVERY</Text>
                <Text style={styles.title}>Forgot password?</Text>
                <Text style={styles.subtitle}>
                  Enter the email linked to your FFx Axis account and we&apos;ll send you a link to
                  reset your password.
                </Text>

                <AuthField
                  icon="mail-outline"
                  placeholder="Email Address"
                  value={email}
                  onChangeText={(v) => {
                    setEmail(v);
                    if (error) setError(null);
                    if (success) setSuccess(null);
                  }}
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType="emailAddress"
                  error={error ?? undefined}
                />

                <SuccessText message={success} />

                {success ? (
                  <GradientButton label="Send Again" onPress={onSendAgain} loading={loading} tone="blue" />
                ) : (
                  <GradientButton label="Send Reset Link" onPress={onSubmit} loading={loading} tone="blue" />
                )}

                <Pressable
                  onPress={() => navigation.navigate('Login')}
                  style={styles.backLink}
                  hitSlop={6}
                  accessibilityRole="button"
                >
                  <Ionicons name="arrow-back" size={16} color={colors.authBlue} />
                  <Text style={styles.link}>Back to Login</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </AuthBackdrop>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: spacing.sm,
  },
  formStage: {
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateY: 5 }],
  },
  card: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    borderRadius: 26,
    backgroundColor: 'rgba(4, 7, 18, 0.88)',
    borderWidth: 1.25,
    borderColor: 'rgba(75, 156, 255, 0.36)',
    shadowColor: colors.authBlue,
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
    alignItems: 'stretch',
    gap: 8,
  },
  iconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(47, 155, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(80, 170, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  eyebrow: {
    color: colors.authBlue,
    fontFamily: font.bold,
    fontSize: 10,
    letterSpacing: 1.5,
    textAlign: 'center',
  },
  title: {
    color: colors.white,
    fontFamily: font.bold,
    fontSize: 23,
    lineHeight: 30,
    textAlign: 'center',
  },
  subtitle: {
    color: colors.authMuted,
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: -2,
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  link: { color: colors.authBlue, fontFamily: font.semibold, fontSize: 13.5 },
});
