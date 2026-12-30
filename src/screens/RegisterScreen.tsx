import { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthBackdrop, useDesignScale } from '../components/auth/AuthBackdrop';
import { AuthField, AuthSelectField } from '../components/auth/AuthField';
import { GoogleButton, GradientButton, OrDivider } from '../components/auth/AuthButtons';
import { ErrorText } from '../components/ui';
import { useAuth, type GooglePrefill } from '../hooks/useAuth';
import { useUsernameAvailability } from '../hooks/useUsernameAvailability';
import { validateRegisterForm, validateUsername } from '../utils/validation';
import { GAME_REGIONS } from '../types/user';
import type { GameRegion } from '../types/user';
import type { RegisterInput } from '../types/auth';
import type { RegisterFormErrors } from '../utils/validation';
import { colors, font, radius, spacing } from '../theme/tokens';
import type { AuthStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<AuthStackParamList, 'Register'>;
type Route = RouteProp<AuthStackParamList, 'Register'>;

const GOOGLE_G = require('../../assets/images/google-g.png');

export default function RegisterScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { register, signInWithGoogleForRegister, completeGoogleRegistration } = useAuth();
  const { width, height, artUnitY, box } = useDesignScale();

  // Measured from the register background artwork (738 × 1600 design space):
  //   artwork (crown, FFX AXIS, character):                  rows 0..440
  //   glass panel frame, with the TWO TABS already drawn:     rows 440..497
  //     left  (active, purple)  x 30..369  "Register with Email"
  //     right (dark)            x 369..718 "Continue with Google"
  //   panel interior (dark, free for the form):              rows 500..1455
  //   bottom frame + footer:                                 rows 1456..1600
  // The artwork supplies the tab shapes; native labels and icons sit on top,
  // with the Google tab wired to the existing Google registration flow.
  const panelTop = Math.round(500 * artUnitY);
  const footerTop = Math.round(1456 * artUnitY);
  const footerSpace = Math.max(0, height - footerTop);
  const panelWidth = Math.max(0, Math.min(width - 24, 560));

  // Mode: email registration or a registration started with Google (prefilled form)
  const [googlePrefill, setGooglePrefill] = useState<GooglePrefill | null>(null);

  // When navigated from the Login screen with a new Google account, prefill the
  // form from the route params (email prefilled, no password fields needed).
  useEffect(() => {
    const prefill = route.params?.googlePrefill;
    if (!prefill) return;
    setGooglePrefill(prefill);
    setRealName((current) => current || prefill.displayName || '');
    setEmail((current) => current || prefill.email || '');
    if (prefill.photoUrl) setProfileImageUrl((current) => current || prefill.photoUrl);
    setErrors({ form: 'Google account connected — complete the form to finish.' });
  }, [route.params?.googlePrefill]);

  // Personal information
  const [realName, setRealName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Free Fire details
  const [ign, setIgn] = useState('');
  const [gameUid, setGameUid] = useState('');
  const [gameRegion, setGameRegion] = useState<GameRegion | ''>('');

  // Additional
  const [profileImageUrl, setProfileImageUrl] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [regionOpen, setRegionOpen] = useState(false);
  const [errors, setErrors] = useState<RegisterFormErrors & { form?: string }>({});
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const usernameStatus = useUsernameAvailability(username);
  const usernameTaken = usernameStatus === 'taken';

  const clearError = (field: keyof RegisterFormErrors | 'form') =>
    setErrors((e) => ({ ...e, [field]: undefined }));

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setErrors((e) => ({ ...e, form: 'Photo library permission is required to pick a picture.' }));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setProfileImageUrl(result.assets[0].uri);
    }
  };

  /** Validates the whole form and returns the field errors (no state side effects). */
  const computeErrors = () => {
    const input: RegisterInput = {
      realName,
      username,
      email,
      password,
      confirmPassword: password,
      ign,
      gameUid,
      gameRegion,
      profileImageUrl: profileImageUrl || googlePrefill?.photoUrl || '',
    };
    const nextErrors: RegisterFormErrors & { form?: string } = validateRegisterForm(
      input,
      acceptedTerms,
    );

    if (googlePrefill) {
      delete nextErrors.email;
      delete nextErrors.password;
      delete nextErrors.confirmPassword;
    }

    if (!nextErrors.username && usernameTaken) {
      nextErrors.username = 'That username is already taken. Please choose another.';
    }

    return { input, nextErrors };
  };

  /** Validate the complete profile and create the account. */
  const onSubmit = async () => {
    const { input, nextErrors } = computeErrors();
    setErrors(nextErrors);

    const hasError = Object.values(nextErrors).some(Boolean);
    if (hasError) return;

    setLoading(true);
    try {
      if (googlePrefill) {
        await completeGoogleRegistration({ ...input, password: '', confirmPassword: '' });
      } else {
        await register(input);
      }
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Registration failed. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  /**
   * "Continue with Google": authenticates with Google, prefills the form with
   * the Google name + email, and lets the user finish the remaining fields.
   */
  const onGoogle = async () => {
    clearError('form');
    setGoogleLoading(true);
    try {
      const prefill = await signInWithGoogleForRegister();
      if (!prefill) return;

      setGooglePrefill(prefill);
      setRealName(prefill.displayName || '');
      setEmail(prefill.email || '');
      if (prefill.photoUrl) setProfileImageUrl(prefill.photoUrl);
      setErrors({ form: 'Google account connected — complete the form to finish.' });
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Google sign-up failed.' });
    } finally {
      setGoogleLoading(false);
    }
  };

  const usernameError =
    errors.username ??
    (usernameTaken ? 'That username is already taken. Please choose another.' : undefined);
  const showUsernameHint = username.length > 0 && !validateUsername(username) && !usernameTaken;

  return (
    <AuthBackdrop variant="register" onBack={() => navigation.goBack()}>
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* The background artwork already draws the two tab SHAPES at design
              rows ~440..497 (active purple left, dark right) but with no text.
              We place the labels inside those shapes and make the right one a
              real button. Nothing is drawn below/duplicated. */}
          <View style={[box(30, 440, 335, 56), styles.tabLabelWrap]} pointerEvents="none">
            <Ionicons name="person" size={18} color={colors.white} />
            <Text style={[styles.bakedTabText, styles.bakedTabTextActive]} numberOfLines={1}>
              Register with Email
            </Text>
          </View>

          <Pressable
            onPress={onGoogle}
            disabled={googleLoading}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            hitSlop={6}
            style={[box(365, 440, 352, 56), styles.tabLabelWrap, { zIndex: 20 }]}
          >
            <Image source={GOOGLE_G} style={styles.googleIcon} resizeMode="contain" />
            <Text style={styles.bakedTabText} numberOfLines={1}>
              {googleLoading ? 'Connecting…' : 'Continue with Google'}
            </Text>
          </Pressable>

          <View style={{ height: panelTop }} />
          <View style={[styles.panelViewport, { marginBottom: footerSpace }]}>
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={[styles.panel, { width: panelWidth }]}>
                <View style={styles.panelIntro}>
                  <Text style={styles.panelTitle}>
                    Create <Text style={styles.panelTitleAccent}>Account</Text>
                  </Text>
                </View>

                {googlePrefill ? (
                  <View style={styles.googleNotice}>
                    <Ionicons name="logo-google" size={16} color={colors.authBlue} />
                    <Text style={styles.googleNoticeText}>
                      Signed in with Google as {googlePrefill.email}.
                    </Text>
                  </View>
                ) : null}

                <AuthField
                  compact
                  icon="person-outline"
                  placeholder="Full Name"
                  value={realName}
                  onChangeText={(v) => {
                    setRealName(v);
                    clearError('realName');
                  }}
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  error={errors.realName}
                />
                <AuthField
                  compact
                  icon="at-outline"
                  placeholder="Email Address"
                  value={email}
                  onChangeText={(v) => {
                    setEmail(v);
                    clearError('email');
                  }}
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType="emailAddress"
                  editable={!googlePrefill}
                  error={errors.email}
                />
                {!googlePrefill ? (
                  <AuthField
                    compact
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
                ) : null}
                <AuthField
                  compact
                  icon="person-add-outline"
                  placeholder="Username"
                  value={username}
                  onChangeText={(v) => {
                    setUsername(v.replace(/\s/g, ''));
                    clearError('username');
                  }}
                  autoComplete="username"
                  textContentType="username"
                  maxLength={20}
                  error={usernameError}
                  rightIcon={showUsernameHint ? 'checkmark-circle' : undefined}
                />
                {showUsernameHint ? (
                  <Text style={styles.hint}>
                    {usernameStatus === 'checking'
                      ? 'Checking availability…'
                      : usernameStatus === 'available'
                        ? 'Username is available'
                        : 'Username is unique'}
                  </Text>
                ) : null}

                <LinearGradient
                  colors={['#0B1630', '#141026']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.ffCard}
                >
                  <View style={styles.ffCardHead}>
                    <View style={styles.ffCardIcon}>
                      <Ionicons name="game-controller" size={19} color={colors.authBlue} />
                    </View>
                    <View style={styles.ffCardHeading}>
                      <Text style={styles.ffCardTitle}>Free Fire Details</Text>
                      <Text style={styles.ffCardSubtitle}>Tell us about your Free Fire account</Text>
                    </View>
                  </View>

                  <AuthField
                    compact
                    icon="game-controller-outline"
                    placeholder="In-Game Name (IGN)"
                    value={ign}
                    onChangeText={(v) => {
                      setIgn(v);
                      clearError('ign');
                    }}
                    autoCapitalize="words"
                    maxLength={20}
                    error={errors.ign}
                  />
                  <AuthField
                    compact
                    icon="id-card-outline"
                    placeholder="Free Fire UID"
                    value={gameUid}
                    onChangeText={(v) => {
                      setGameUid(v.replace(/[^0-9]/g, ''));
                      clearError('gameUid');
                    }}
                    keyboardType="number-pad"
                    maxLength={15}
                    error={errors.gameUid}
                  />

                  <AuthSelectField
                    compact
                    icon="globe-outline"
                    placeholder="Select Region"
                    value={gameRegion}
                    onPress={() => setRegionOpen((o) => !o)}
                    trailingIcon={regionOpen ? 'chevron-up' : 'chevron-down'}
                    error={errors.gameRegion}
                  />

                  {regionOpen ? (
                    <View style={styles.regionList}>
                      {GAME_REGIONS.slice(0, 6).map((region) => {
                        const selected = region === gameRegion;
                        return (
                          <Pressable
                            key={region}
                            style={[styles.regionRow, selected && styles.regionRowSelected]}
                            onPress={() => {
                              setGameRegion(region);
                              clearError('gameRegion');
                              setRegionOpen(false);
                            }}
                          >
                            <Text style={[styles.regionText, selected && styles.regionTextSelected]}>
                              {region}
                            </Text>
                            {selected ? (
                              <Ionicons name="checkmark" size={17} color={colors.authBlue} />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </LinearGradient>

                <Pressable
                  onPress={pickImage}
                  style={styles.photoRow}
                  accessibilityRole="button"
                  accessibilityLabel="Choose an optional profile picture"
                >
                  <View style={styles.photoIcon}>
                    <Ionicons
                      name={profileImageUrl ? 'checkmark' : 'camera-outline'}
                      size={18}
                      color={colors.authBlue}
                    />
                  </View>
                  <View style={styles.photoCopy}>
                    <Text style={styles.photoTitle}>Profile Picture (Optional)</Text>
                    <Text style={styles.photoSub}>
                      {profileImageUrl ? 'Picture selected — tap to change' : 'Add a profile picture for your account'}
                    </Text>
                  </View>
                  <Ionicons name="image-outline" size={19} color={colors.authLabel} />
                </Pressable>

                <Pressable
                  onPress={() => {
                    setAcceptedTerms((t) => !t);
                    clearError('terms');
                  }}
                  style={styles.termsRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: acceptedTerms }}
                >
                  <View style={[styles.checkbox, acceptedTerms && styles.checkboxOn]}>
                    {acceptedTerms ? (
                      <Ionicons name="checkmark" size={13} color={colors.white} />
                    ) : null}
                  </View>
                  <Text style={styles.termsText}>
                    I agree to the <Text style={styles.termsLink}>Terms and Conditions</Text> &amp;{' '}
                    <Text style={styles.termsLink}>Privacy Policy</Text>
                  </Text>
                </Pressable>
                {errors.terms ? <Text style={styles.fieldError}>{errors.terms}</Text> : null}

                <ErrorText message={errors.form ?? null} />

                <GradientButton
                  compact
                  label="Create Account"
                  onPress={onSubmit}
                  loading={loading}
                  tone="violet"
                />

                <OrDivider />

                <GoogleButton onPress={onGoogle} loading={googleLoading} />

                <View style={styles.loginRow}>
                  <Text style={styles.loginText}>Already have an account?</Text>
                  <Pressable onPress={() => navigation.navigate('Login')} hitSlop={8}>
                    <Text style={styles.loginLink}>Login</Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>
          </View>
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
    paddingBottom: spacing.xl,
  },
  panelViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  tabLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 6,
  },
  googleIcon: { width: 19, height: 19 },
  bakedTabText: {
    color: 'rgba(255,255,255,0.82)',
    fontFamily: font.semibold,
    fontSize: 12,
    letterSpacing: -0.15,
  },
  bakedTabTextActive: {
    color: colors.white,
    fontFamily: font.bold,
  },
  panel: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    gap: 6,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: 'rgba(5, 8, 20, 0.24)',
  },
  panelIntro: { alignItems: 'center' },
  panelTitle: {
    color: colors.white,
    fontFamily: font.bold,
    fontSize: 24,
    lineHeight: 31,
    textAlign: 'center',
  },
  panelTitleAccent: { color: colors.authPurple },
  googleNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(47, 155, 255, 0.12)',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  googleNoticeText: {
    flex: 1,
    color: colors.authLabel,
    fontFamily: font.medium,
    fontSize: 12,
  },
  hint: {
    color: colors.authBlue,
    fontFamily: font.medium,
    fontSize: 12,
    marginTop: -spacing.xs,
  },
  fieldError: {
    color: colors.danger,
    fontFamily: font.medium,
    fontSize: 12,
  },
  ffCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(110, 90, 255, 0.45)',
    padding: 8,
    gap: 6,
  },
  ffCardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: 2 },
  ffCardHeading: { flex: 1 },
  ffCardIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: 'rgba(47, 155, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ffCardTitle: {
    color: colors.white,
    fontFamily: font.bold,
    fontSize: 13,
    letterSpacing: 0.2,
  },
  ffCardSubtitle: {
    color: 'rgba(220, 222, 255, 0.75)',
    fontFamily: font.medium,
    fontSize: 10,
  },
  regionList: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(10, 14, 24, 0.92)',
    overflow: 'hidden',
  },
  regionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  regionRowSelected: { backgroundColor: 'rgba(47, 155, 255, 0.16)' },
  regionText: { color: colors.white, fontFamily: font.medium, fontSize: 13 },
  regionTextSelected: { color: colors.authBlue, fontFamily: font.semibold },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(130, 105, 255, 0.34)',
    backgroundColor: 'rgba(9, 13, 30, 0.88)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  photoCopy: { flex: 1 },
  photoIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(47, 155, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoTitle: { color: colors.white, fontFamily: font.semibold, fontSize: 13 },
  photoSub: { color: 'rgba(255,255,255,0.55)', fontFamily: font.regular, fontSize: 11 },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.authBlue, borderColor: colors.authBlue },
  termsText: {
    flex: 1,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: font.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  termsLink: { color: colors.authBlue, fontFamily: font.semibold },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.xs,
  },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.18)' },
  orText: { color: colors.authPlaceholder, fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2 },
  loginRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 2,
  },
  loginText: { color: 'rgba(255,255,255,0.7)', fontFamily: font.regular, fontSize: 13 },
  loginLink: { color: colors.authBlue, fontFamily: font.bold, fontSize: 13 },
});
