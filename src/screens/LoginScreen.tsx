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
import {
  GoogleButton,
  GradientButton,
  OrDivider,
  OutlineButton,
} from '../components/auth/AuthButtons';
import { ErrorText } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { validateEmail } from '../utils/validation';
import { colors, font, spacing } from '../theme/tokens';
import type { AuthStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<AuthStackParamList, 'Login'>;

export default function LoginScreen() {
  const navigation = useNavigation<Nav>();
  const { signIn, signInWithGoogle } = useAuth();
  const { width, artUnitY } = useDesignScale();

  // Center the form in the clear artwork band between the slogan and footer.
  const formTop = Math.round(780 * artUnitY);
  const formStageHeight = Math.round((1480 - 780) * artUnitY);
  const formWidth = Math.max(0, Math.min(width - 44, 480));
  const surfaceWidth = Math.max(0, Math.min(width - 24, formWidth + 24));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const clearError = (field: 'email' | 'password' | 'form') =>
    setErrors((e) => ({ ...e, [field]: undefined }));

  const onSubmit = async () => {
    const nextErrors: typeof errors = {};
    const emailError = validateEmail(email);
    if (!email.trim()) nextErrors.email = 'Email address is required';
    else if (emailError) nextErrors.email = emailError;
    if (!password) nextErrors.password = 'Password is required';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      await signIn({ email, password });
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Login failed. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const onGoogle = async () => {
    clearError('form');
    setGoogleLoading(true);
    try {
      const prefill = await signInWithGoogle();
      if (prefill) {
        // New Google account: finish the profile on the Register page (same page,
        // email prefilled, password fields not needed).
        navigation.navigate('Register', { googlePrefill: prefill });
      }
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Google sign-in failed.' });
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthBackdrop variant="login">
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ height: formTop }} />

            <View
              style={[
                styles.formStage,
                { height: formStageHeight, transform: [{ translateY: 5 }] },
              ]}
            >
              <View style={[styles.formSurface, { width: surfaceWidth }]}>
                <View style={[styles.form, { width: formWidth }]}>
                  <View style={styles.intro}>
                    <Text style={styles.title}>Welcome Back 👋</Text>
                    <Text style={styles.subtitle}>Login to continue with FFx Axis</Text>
                  </View>

                  <AuthField
                    icon="mail-outline"
                    placeholder="Email Address"
                    value={email}
                    onChangeText={(v) => {
                      setEmail(v);
                      clearError('email');
                    }}
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    error={errors.email}
                  />
                  <AuthField
                    icon="lock-closed-outline"
                    placeholder="Password"
                    value={password}
                    onChangeText={(v) => {
                      setPassword(v);
                      clearError('password');
                    }}
                    toggleSecure
                    autoComplete="password"
                    textContentType="password"
                    error={errors.password}
                  />

                  <View style={styles.rowBetween}>
                    <Pressable
                      onPress={() => setRemember((r) => !r)}
                      style={styles.rememberRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: remember }}
                    >
                      <View style={[styles.checkbox, remember && styles.checkboxOn]}>
                        {remember ? (
                          <Ionicons name="checkmark" size={13} color={colors.white} />
                        ) : null}
                      </View>
                      <Text style={styles.rememberText}>Remember Me</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => navigation.navigate('ForgotPassword')}
                      hitSlop={8}
                      accessibilityRole="button"
                    >
                      <Text style={styles.forgot}>Forgot Password?</Text>
                    </Pressable>
                  </View>

                  <ErrorText message={errors.form ?? null} />

                  <GradientButton
                    large
                    label="Login"
                    onPress={onSubmit}
                    loading={loading}
                    tone="blue"
                  />

                  <OrDivider />

                  <GoogleButton onPress={onGoogle} loading={googleLoading} />

                  <OutlineButton
                    label="Create New Account"
                    icon="person-add-outline"
                    onPress={() => navigation.navigate('Register')}
                  />
                </View>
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
  content: {
    flexGrow: 1,
    paddingBottom: spacing.sm,
  },
  formStage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  formSurface: {
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(115, 151, 255, 0.16)',
    backgroundColor: 'rgba(4, 7, 18, 0.3)',
  },
  form: {
    gap: 7,
  },
  intro: {
    alignItems: 'flex-start',
    marginBottom: 1,
  },
  title: {
    color: colors.white,
    fontFamily: font.bold,
    fontSize: 25,
    lineHeight: 32,
  },
  subtitle: {
    color: 'rgba(223, 226, 255, 0.9)',
    fontFamily: font.medium,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 2,
  },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkbox: {
    width: 19,
    height: 19,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.authBlue, borderColor: colors.authBlue },
  rememberText: {
    color: 'rgba(255,255,255,0.82)',
    fontFamily: font.medium,
    fontSize: 12,
  },
  forgot: {
    color: colors.authBlue,
    fontFamily: font.semibold,
    fontSize: 12,
  },
});
