import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../components/AppDialog';
import { ChatBackground } from '../components/ChatBackground';
import { useAuth } from '../hooks/useAuth';
import { detectDevice } from '../services/deviceInfo';
import {
  getPrivateLocationStatus,
  removePrivatePlayerLocation,
  savePrivatePlayerLocation,
  updateEditableProfile,
  uploadProfileAvatar,
  UsernameTakenError,
  type PrivateLocationStatus,
} from '../services/userService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  COUNTRIES,
  EMPTY_SOCIALS,
  LANGUAGES,
  PROFILE_GENDERS,
  type EditableProfileFields,
  type ProfileGender,
  type SocialLinks,
} from '../types/user';

type Nav = NativeStackNavigationProp<MainStackParamList, 'EditProfile'>;

type FieldKey =
  | 'realName'
  | 'username'
  | 'ign'
  | 'gameUid'
  | 'gameLevel'
  | 'description'
  | 'bio'
  | 'contactPhone'
  | 'contactEmail';

const SOCIAL_META: {
  key: 'youtube' | 'tiktok' | 'facebook' | 'instagram';
  handleKey: 'youtubeHandle' | 'tiktokHandle' | 'facebookHandle' | 'instagramHandle';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  handlePlaceholder: string;
  urlPlaceholder: string;
}[] = [
    {
      key: 'youtube',
      handleKey: 'youtubeHandle',
      label: 'YouTube',
      icon: 'logo-youtube',
      color: '#FF3D3D',
      handlePlaceholder: '@yourchannel',
      urlPlaceholder: 'https://youtube.com/@yourchannel',
    },
    {
      key: 'tiktok',
      handleKey: 'tiktokHandle',
      label: 'TikTok',
      icon: 'logo-tiktok',
      color: '#25F4EE',
      handlePlaceholder: '@yourhandle',
      urlPlaceholder: 'https://tiktok.com/@yourhandle',
    },
    {
      key: 'facebook',
      handleKey: 'facebookHandle',
      label: 'Facebook',
      icon: 'logo-facebook',
      color: '#3B82F6',
      handlePlaceholder: 'your.profile',
      urlPlaceholder: 'https://facebook.com/your.profile',
    },
    {
      key: 'instagram',
      handleKey: 'instagramHandle',
      label: 'Instagram',
      icon: 'logo-instagram',
      color: '#E1306C',
      handlePlaceholder: '@yourhandle',
      urlPlaceholder: 'https://instagram.com/@yourhandle',
    },
  ];

/** Derive a clean handle from a pasted profile URL (fallback when handle empty). */
function handleFromUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  const match = cleaned.match(/@([A-Za-z0-9_.]+)$/) ?? cleaned.match(/\/([A-Za-z0-9_.]+)$/);
  return match ? `@${match[1]!.replace(/^@/, '')}` : '';
}

function toProfileGender(value: string): ProfileGender {
  return PROFILE_GENDERS.find((option) => option === value) ?? 'Prefer not to say';
}

export default function EditProfileScreen() {
  const { showDialog } = useAppDialog();
  const navigation = useNavigation<Nav>();
  const { profile, refreshProfile } = useAuth();
  const isSetup = !profile?.profileCompleted;

  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showSaveSuccess, setShowSaveSuccess] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<FieldKey | 'form', string>>>({});

  // Form state
  const [avatar, setAvatar] = useState(profile?.profileImageUrl ?? '');
  const [realName, setRealName] = useState(profile?.realName ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  const [ign, setIgn] = useState(profile?.ign ?? '');
  const [gameUid, setGameUid] = useState(profile?.gameUid ?? '');
  const [gameLevel, setGameLevel] = useState(profile?.gameLevel ?? '');
  const [gameRegion, setGameRegion] = useState(profile?.gameRegion || 'India');
  const [country, setCountry] = useState(profile?.country || 'India');
  const [language, setLanguage] = useState(profile?.language || 'English');
  const [gender, setGender] = useState<ProfileGender>(
    toProfileGender(profile?.gender ?? 'Prefer not to say'),
  );
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [customHud, setCustomHud] = useState(profile?.customHud ?? '');
  const [contactPhone, setContactPhone] = useState(profile?.contactPhone ?? '');
  const [contactEmail, setContactEmail] = useState(profile?.contactEmail ?? '');
  const [socials, setSocials] = useState<SocialLinks>({ ...EMPTY_SOCIALS, ...(profile?.socials ?? {}) });
  const [locationStatus, setLocationStatus] = useState<PrivateLocationStatus>({
    enabled: false,
    discoverable: false,
    accuracyMeters: null,
    updatedAt: null,
  });
  const [locationLoading, setLocationLoading] = useState(true);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');

  useEffect(() => {
    let active = true;
    getPrivateLocationStatus()
      .then((status) => {
        if (active) setLocationStatus(status);
      })
      .catch((err) => {
        if (active) setLocationError(err instanceof Error ? err.message : 'Could not load location status.');
      })
      .finally(() => {
        if (active) setLocationLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Read-only device name, auto-filled from detection.
  const device = useMemo(() => detectDevice(), []);
  const deviceName = device.deviceName ?? device.model ?? '';

  const [openPicker, setOpenPicker] = useState<'region' | 'country' | 'language' | 'gender' | null>(null);

  const clearError = (field: FieldKey | 'form') => setErrors((e) => ({ ...e, [field]: undefined }));

  const saveCurrentLocation = async () => {
    setLocationBusy(true);
    setLocationError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Location permission was not granted. Allow location access to use Nearby Players.');
      }

      const hasPrecisePermission =
        Platform.OS === 'ios'
          ? permission.ios?.accuracy === 'full'
          : Platform.OS === 'android'
            ? permission.android?.accuracy === 'fine'
            : true;
      if (!hasPrecisePermission) {
        throw new Error('Precise location is off. Enable precise location in your device settings, then try again.');
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        throw new Error('Turn on your device location services and try again.');
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
        mayShowUserSettingsDialog: true,
      });
      const accuracyMeters = position.coords.accuracy;
      if (accuracyMeters === null) {
        throw new Error('Your device did not report location accuracy. Please try again outdoors or near a window.');
      }

      setLocationStatus(await savePrivatePlayerLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters,
      }));
    } catch (err) {
      setLocationError(err instanceof Error ? err.message : 'Could not save your location. Please try again.');
    } finally {
      setLocationBusy(false);
    }
  };

  const confirmRemoveLocation = () => {
    showDialog(
      'Remove saved location?',
      'Nearby Players will no longer be able to use your location.',
      [
        { text: 'Keep location', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            setLocationBusy(true);
            setLocationError('');
            void removePrivatePlayerLocation()
              .then(() => setLocationStatus({ enabled: false, discoverable: false, accuracyMeters: null, updatedAt: null }))
              .catch((err) => setLocationError(err instanceof Error ? err.message : 'Could not remove your location.'))
              .finally(() => setLocationBusy(false));
          },
        },
      ],
    );
  };

  const pickAvatar = async () => {
    setUploading(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showDialog('Permission required', 'Photo library permission is needed to change your profile picture.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      const mimeType = asset.mimeType ?? 'image/jpeg';
      const extension = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'jpg';
      const name = asset.fileName?.trim() || `avatar_${Date.now()}.${extension}`;
      const url = await uploadProfileAvatar({
        uri: asset.uri,
        name,
        type: mimeType,
      });

      setAvatar(url);
      await updateEditableProfile({ profileImageUrl: url });
      await refreshProfile();
    } catch (err) {
      showDialog('Profile picture update failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setUploading(false);
    }
  };

  const validate = useCallback((): boolean => {
    const next: Partial<Record<FieldKey | 'form', string>> = {};
    if (!realName.trim()) next.realName = 'Enter your real name';
    else if (realName.trim().length < 2) next.realName = 'Name must be at least 2 characters';

    if (!/^[A-Za-z][A-Za-z0-9_]{3,19}$/.test(username.trim())) {
      next.username = '4–20 characters, start with a letter (letters, numbers, _ only)';
    }
    if (!ign.trim()) next.ign = 'Enter your in-game name';
    else if (ign.trim().length < 2) next.ign = 'In-game name is too short';
    if (!/^\d{6,15}$/.test(gameUid.trim())) next.gameUid = 'UID must be numeric (6–15 digits)';
    if (gameLevel.trim() && (!/^\d{1,3}$/.test(gameLevel.trim()) || Number(gameLevel) < 1 || Number(gameLevel) > 100)) {
      next.gameLevel = 'Level must be a number between 1 and 100';
    }
    if (contactPhone.trim() && !/^[0-9+()\- ]{6,20}$/.test(contactPhone.trim())) {
      next.contactPhone = 'Enter a valid phone number';
    }
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail.trim())) {
      next.contactEmail = 'Enter a valid email';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }, [realName, username, ign, gameUid, gameLevel, contactPhone, contactEmail]);

  const onSave = useCallback(async () => {
    if (!validate()) return;
    setLoading(true);
    setErrors({});
    try {
      // Auto-fill handles from URLs when the user pasted a URL but no handle.
      const socialsOut: Partial<SocialLinks> = {};
      for (const meta of SOCIAL_META) {
        const url = socials[meta.key].trim();
        const handle = socials[meta.handleKey].trim() || handleFromUrl(url);
        socialsOut[meta.key] = url;
        socialsOut[meta.handleKey] = handle;
      }
      socialsOut.twitter = socials.twitter.trim();
      socialsOut.discord = socials.discord.trim();

      const fields: EditableProfileFields = {
        realName: realName.trim(),
        username: username.trim(),
        ign: ign.trim(),
        gameUid: gameUid.trim(),
        gameLevel: gameLevel.trim(),
        gameRegion,
        gender,
        country,
        language,
        bio: bio.trim(),
        customHud: customHud.trim(),
        contactPhone: contactPhone.trim(),
        contactEmail: contactEmail.trim(),
        profileImageUrl: avatar,
        deviceName: deviceName || undefined,
        socials: socialsOut,
      };

      await updateEditableProfile(fields);
      await refreshProfile();
      setShowSaveSuccess(true);
    } catch (err) {
      if (err instanceof UsernameTakenError) {
        setErrors({ username: 'That username is already taken. Please choose another.' });
      } else {
        setErrors({ form: err instanceof Error ? err.message : 'Could not save profile.' });
      }
    } finally {
      setLoading(false);
    }
  }, [
    realName,
    username,
    ign,
    gameUid,
    gameLevel,
    gameRegion,
    gender,
    country,
    language,
    bio,
    customHud,
    contactPhone,
    contactEmail,
    avatar,
    deviceName,
    socials,
    refreshProfile,
    validate,
  ]);

  const selectOptions = (options: readonly string[], onSelect: (value: string) => void, current: string) => (
    <View style={styles.optionList}>
      {options.map((option) => {
        const active = option === current;
        return (
          <Pressable
            key={option}
            onPress={() => {
              onSelect(option);
              setOpenPicker(null);
            }}
            style={[styles.optionRow, active && styles.optionRowActive]}
          >
            <Text style={[styles.optionText, active && styles.optionTextActive]}>{option}</Text>
            {active ? <Ionicons name="checkmark" size={17} color={colors.primaryBright} /> : null}
          </Pressable>
        );
      })}
    </View>
  );

  const setSocial = (key: keyof SocialLinks, value: string) => {
    setSocials((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={8}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.headerTitle}>{isSetup ? 'Complete profile' : 'Edit profile'}</Text>
            <Text style={styles.headerSub}>{isSetup ? 'Add your player details' : 'Update your player details'}</Text>
          </View>
          <Pressable
            onPress={() => void onSave()}
            disabled={loading}
            style={({ pressed }) => [styles.saveTop, pressed && { opacity: 0.88 }, loading && { opacity: 0.65 }]}
            accessibilityRole="button"
            accessibilityLabel={isSetup ? 'Complete profile' : 'Save profile'}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <>
                <Ionicons name="checkmark" size={17} color={colors.white} />
                <Text style={styles.saveTopText}>{isSetup ? 'Finish' : 'Save'}</Text>
              </>
            )}
          </Pressable>
        </View>

        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.profileHero}>
              <Pressable
                onPress={() => void pickAvatar()}
                disabled={uploading || loading}
                style={styles.avatarWrap}
                accessibilityRole="button"
                accessibilityLabel="Change profile picture"
              >
                {avatar ? (
                  <Image source={{ uri: avatar }} style={styles.avatarImg} />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarInitial}>
                      {(profile?.realName || profile?.username || '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
              </Pressable>
              <View style={styles.profileHeroCopy}>
                <Text style={styles.profileEyebrow}>PLAYER PROFILE</Text>
                <Text style={styles.avatarName} numberOfLines={1}>
                  {realName.trim() || profile?.username || 'Your player profile'}
                </Text>
                {username.trim() ? <Text style={styles.avatarUsername}>@{username.trim()}</Text> : null}
                <Pressable onPress={() => void pickAvatar()} disabled={uploading || loading} style={styles.changePhoto}>
                  {uploading ? (
                    <ActivityIndicator size="small" color={colors.primaryBright} />
                  ) : (
                    <Ionicons name="camera-outline" size={15} color={colors.primaryBright} />
                  )}
                  <Text style={styles.avatarText}>{uploading ? 'Uploading…' : 'Change photo'}</Text>
                </Pressable>
              </View>
            </View>

            <Section title="Personal details" icon="person-outline">
              <Field label="Real Name" placeholder="Your full name" value={realName} onChange={(v) => { setRealName(v); clearError('realName'); }} error={errors.realName} />
              <Field label="Username" placeholder="e.g. ffx_player" value={username} onChange={(v) => { setUsername(v.replace(/\s/g, '')); clearError('username'); }} error={errors.username} />
              <Field
                label="Email"
                placeholder="you@example.com"
                value={profile?.email ?? ''}
                onChange={() => undefined}
                keyboardType="email-address"
                editable={false}
                hint="Email is linked to your account login."
              />
            </Section>

            <Section title="Game profile" icon="game-controller-outline">
              <Field label="In-Game Name (IGN)" placeholder="Your IGN" value={ign} onChange={(v) => { setIgn(v); clearError('ign'); }} error={errors.ign} />
              <Field
                label="Game UID"
                placeholder="Free Fire UID"
                value={gameUid}
                onChange={(v) => { setGameUid(v.replace(/[^0-9]/g, '')); clearError('gameUid'); }}
                keyboardType="number-pad"
                error={errors.gameUid}
              />
              <Field
                label="Game Level"
                placeholder="e.g. 62"
                value={gameLevel}
                onChange={(v) => { setGameLevel(v.replace(/[^0-9]/g, '')); clearError('gameLevel'); }}
                keyboardType="number-pad"
                error={errors.gameLevel}
              />
              <SelectField
                label="Game Region"
                value={gameRegion}
                onPress={() => setOpenPicker(openPicker === 'region' ? null : 'region')}
                open={openPicker === 'region'}
              />
              {openPicker === 'region'
                ? selectOptions(
                  ['India', 'Bangladesh', 'Pakistan', 'Indonesia', 'Malaysia', 'Singapore', 'Thailand', 'Brazil', 'Middle East', 'Europe', 'North America', 'South America'],
                  setGameRegion,
                  gameRegion,
                )
                : null}
            </Section>

            <Section title="About you" icon="sparkles-outline">
              <SelectField
                label="Gender"
                value={gender}
                onPress={() => setOpenPicker(openPicker === 'gender' ? null : 'gender')}
                open={openPicker === 'gender'}
              />
              {openPicker === 'gender' ? selectOptions(PROFILE_GENDERS, (value) => setGender(toProfileGender(value)), gender) : null}
              <Text style={styles.hint}>Shown on your player profile. “Prefer not to say” stays hidden.</Text>
              <SelectField label="Country" value={country} onPress={() => setOpenPicker(openPicker === 'country' ? null : 'country')} open={openPicker === 'country'} />
              {openPicker === 'country' ? selectOptions(COUNTRIES, setCountry, country) : null}
              <SelectField label="Language" value={language} onPress={() => setOpenPicker(openPicker === 'language' ? null : 'language')} open={openPicker === 'language'} />
              {openPicker === 'language' ? selectOptions(LANGUAGES, setLanguage, language) : null}
              <Field label="Bio" placeholder="Tell players about yourself…" value={bio} onChange={setBio} multiline />
              <Field label="Free Fire Custom HUD" placeholder="Your custom HUD code (optional)" value={customHud} onChange={setCustomHud} hint="Shown on your profile" />
              <Field
                label="Device"
                placeholder="Detected from your device"
                value={deviceName}
                onChange={() => undefined}
                editable={false}
                hint="Auto-detected"
              />
            </Section>

            <Section title="Nearby players" icon="navigate-circle-outline">
              <View style={styles.locationStatus}>
                <View style={[styles.locationStatusIcon, locationStatus.enabled && styles.locationStatusIconEnabled]}>
                  <Ionicons
                    name={locationStatus.enabled ? 'shield-checkmark-outline' : 'location-outline'}
                    size={19}
                    color={locationStatus.enabled ? colors.success : colors.primaryBright}
                  />
                </View>
                <View style={styles.locationStatusCopy}>
                  <Text style={styles.locationStatusTitle}>
                    {locationLoading ? 'Checking saved location…' : locationStatus.enabled ? 'Private location saved' : 'No location saved'}
                  </Text>
                  <Text style={styles.locationStatusDescription}>
                    {locationStatus.enabled && locationStatus.accuracyMeters !== null
                      ? `Device reported ±${Math.round(locationStatus.accuracyMeters)} m accuracy`
                      : 'Save your precise location to help find nearby players.'}
                  </Text>
                </View>
                {locationLoading ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
              </View>
              <Text style={styles.locationPrivacy}>
                Your exact coordinates stay private and are not shown on your profile or to other players. You can remove them anytime.
              </Text>
              {locationError ? (
                <View style={styles.locationError}>
                  <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                  <Text style={styles.locationErrorText}>{locationError}</Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => void saveCurrentLocation()}
                disabled={locationBusy || locationLoading}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.locationButton,
                  pressed && { opacity: 0.88 },
                  (locationBusy || locationLoading) && { opacity: 0.6 },
                ]}
              >
                {locationBusy ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons name="locate-outline" size={18} color={colors.white} />
                )}
                <Text style={styles.locationButtonText}>
                  {locationStatus.enabled ? 'Refresh precise location' : 'Use my precise location'}
                </Text>
              </Pressable>
              {locationStatus.enabled ? (
                <Pressable
                  onPress={confirmRemoveLocation}
                  disabled={locationBusy}
                  accessibilityRole="button"
                  style={styles.removeLocationButton}
                >
                  <Text style={styles.removeLocationText}>Remove saved location</Text>
                </Pressable>
              ) : null}
            </Section>

            <Section title="Contact & socials" icon="share-social-outline">
              <Field
                label="Contact Phone"
                placeholder="+91 98765 43210"
                value={contactPhone}
                onChange={(v) => { setContactPhone(v); clearError('contactPhone'); }}
                keyboardType="phone-pad"
                error={errors.contactPhone}
              />
              <Field
                label="Contact Email"
                placeholder="contact@example.com"
                value={contactEmail}
                onChange={(v) => { setContactEmail(v); clearError('contactEmail'); }}
                keyboardType="email-address"
                error={errors.contactEmail}
              />
              <Text style={styles.subsectionLabel}>Social profiles</Text>
              {SOCIAL_META.map((meta) => (
                <View key={meta.key} style={styles.socialBlock}>
                  <View style={styles.socialHead}>
                    <Ionicons name={meta.icon} size={18} color={meta.color} />
                    <Text style={styles.socialTitle}>{meta.label}</Text>
                  </View>
                  <Field
                    placeholder={meta.handlePlaceholder}
                    value={socials[meta.handleKey]}
                    onChange={(v) => setSocial(meta.handleKey, v)}
                  />
                  <Field
                    placeholder={meta.urlPlaceholder}
                    value={socials[meta.key]}
                    onChange={(v) => setSocial(meta.key, v)}
                    keyboardType="url"
                  />
                </View>
              ))}
              <View style={styles.socialBlock}>
                <View style={styles.socialHead}>
                  <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.textMuted} />
                  <Text style={styles.socialTitle}>Discord</Text>
                </View>
                <Field placeholder="username#0000" value={socials.discord} onChange={(v) => setSocial('discord', v)} />
              </View>
            </Section>

            {errors.form ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                <Text style={styles.errorBoxText}>{errors.form}</Text>
              </View>
            ) : null}

            <View style={{ height: spacing.lg }} />
          </ScrollView>
        </KeyboardAvoidingView>
        <Modal
          visible={showSaveSuccess}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setShowSaveSuccess(false)}
        >
          <View style={styles.successOverlay}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setShowSaveSuccess(false)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss save confirmation"
            />
            <View style={styles.successCard} accessibilityViewIsModal>
              <View style={styles.successIcon}>
                <Ionicons name="checkmark" size={30} color={colors.success} />
              </View>
              <Text style={styles.successEyebrow}>PROFILE SAVED</Text>
              <Text style={styles.successTitle}>
                {isSetup ? 'Profile complete' : 'Profile updated'}
              </Text>
              <Text style={styles.successMessage}>
                {isSetup ? 'Your player profile is ready.' : 'Your changes have been saved.'}
              </Text>
              <Pressable
                onPress={() => navigation.goBack()}
                style={({ pressed }) => [styles.successButton, pressed && { opacity: 0.88 }]}
                accessibilityRole="button"
                accessibilityLabel="Done, return to the previous screen"
              >
                <Text style={styles.successButtonText}>Done</Text>
                <Ionicons name="arrow-forward" size={17} color={colors.white} />
              </Pressable>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </ChatBackground>
  );
}

function Section({ title, icon, children }: { title: string; icon: keyof typeof Ionicons.glyphMap; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionIcon}>
          <Ionicons name={icon} size={16} color={colors.primaryBright} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={{ gap: spacing.sm }}>{children}</View>
    </View>
  );
}

function Field({
  label,
  placeholder,
  value,
  onChange,
  error,
  keyboardType,
  editable = true,
  multiline = false,
  hint,
}: {
  label?: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  keyboardType?: 'default' | 'email-address' | 'number-pad' | 'phone-pad' | 'url';
  editable?: boolean;
  multiline?: boolean;
  hint?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <View
        style={[
          styles.inputBox,
          multiline && styles.inputMultiline,
          focused && editable && styles.inputFocused,
          error ? styles.inputError : null,
          !editable && styles.inputDisabled,
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.authPlaceholder}
          style={[styles.input, multiline && { minHeight: 68, textAlignVertical: 'top' }]}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType={keyboardType ?? 'default'}
          autoCapitalize={keyboardType === 'email-address' || keyboardType === 'url' ? 'none' : 'sentences'}
          autoCorrect={false}
          editable={editable}
          multiline={multiline}
          maxLength={multiline ? 500 : 80}
        />
        {!editable ? <Ionicons name="lock-closed-outline" size={14} color={colors.textFaint} /> : null}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
      {hint && !error ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

function SelectField({
  label,
  value,
  onPress,
  open,
}: {
  label: string;
  value: string;
  onPress: () => void;
  open: boolean;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.inputBox, pressed && { opacity: 0.85 }]} accessibilityRole="button">
        <Text style={styles.selectValue}>{value || 'Select'}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(108, 139, 190, 0.2)',
    backgroundColor: 'rgba(7, 11, 19, 0.94)',
  },
  headerBtn: {
    width: 42,
    height: 42,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, gap: 2 },
  headerTitle: { color: colors.text, fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: 0.1 },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  saveTop: {
    minWidth: 82,
    height: 42,
    borderRadius: 15,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
  },
  saveTopText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  profileHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(73, 101, 144, 0.32)',
    backgroundColor: 'rgba(13, 19, 31, 0.9)',
  },
  avatarWrap: { position: 'relative' },
  avatarImg: { width: 76, height: 76, borderRadius: 24, backgroundColor: colors.surfaceRaised },
  avatarPlaceholder: {
    width: 76,
    height: 76,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.3)',
  },
  avatarInitial: { color: colors.primaryBright, fontSize: 30, fontWeight: '800' },
  profileHeroCopy: { flex: 1, gap: 3 },
  profileEyebrow: { color: colors.primaryBright, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  avatarName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  avatarUsername: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  changePhoto: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 2 },
  avatarText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  section: {
    backgroundColor: 'rgba(13, 17, 25, 0.9)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(73, 101, 144, 0.28)',
    padding: spacing.md,
    gap: spacing.md,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 2 },
  sectionIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(56, 182, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  subsectionLabel: {
    color: colors.textMuted,
    fontSize: typography.tiny.fontSize,
    fontWeight: '800',
    marginTop: spacing.xs,
    letterSpacing: 0.3,
  },
  fieldLabel: { color: colors.authMuted, fontSize: 12, fontWeight: '700', marginLeft: 4 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(89, 113, 153, 0.4)',
    backgroundColor: 'rgba(10, 15, 25, 0.9)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  inputMultiline: { alignItems: 'flex-start', minHeight: 84 },
  inputFocused: { borderColor: colors.primaryBright },
  inputError: { borderColor: colors.danger },
  inputDisabled: { opacity: 0.72, backgroundColor: 'rgba(16, 20, 30, 0.9)' },
  input: { flex: 1, color: colors.white, fontSize: typography.small.fontSize, paddingVertical: 0 },
  selectValue: { flex: 1, color: colors.white, fontSize: typography.small.fontSize, fontWeight: '600' },
  fieldError: { color: colors.danger, fontSize: 11, marginLeft: 4 },
  hint: { color: colors.textFaint, fontSize: 10, marginLeft: 4 },
  optionList: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(10, 14, 24, 0.96)',
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  optionRowActive: { backgroundColor: 'rgba(47, 155, 255, 0.16)' },
  optionText: { color: colors.text, fontSize: typography.small.fontSize },
  optionTextActive: { color: colors.primaryBright, fontWeight: '700' },
  socialBlock: { gap: 6, paddingBottom: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.surfaceBorder },
  socialHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  socialTitle: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  locationStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.18)',
    backgroundColor: 'rgba(56, 182, 255, 0.06)',
  },
  locationStatusIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 182, 255, 0.13)',
  },
  locationStatusIconEnabled: { backgroundColor: 'rgba(47, 224, 140, 0.12)' },
  locationStatusCopy: { flex: 1, gap: 3 },
  locationStatusTitle: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  locationStatusDescription: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  locationPrivacy: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 18, paddingHorizontal: 2 },
  locationError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  locationErrorText: { flex: 1, color: colors.danger, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  locationButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
  },
  locationButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  removeLocationButton: { alignItems: 'center', paddingVertical: spacing.sm },
  removeLocationText: { color: colors.danger, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  errorBoxText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  successOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(2, 5, 12, 0.78)',
  },
  successCard: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    backgroundColor: '#101724',
  },
  successIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(47, 224, 140, 0.13)',
    borderWidth: 1,
    borderColor: 'rgba(47, 224, 140, 0.24)',
    marginBottom: spacing.md,
  },
  successEyebrow: {
    color: colors.success,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  successTitle: {
    color: colors.text,
    fontSize: typography.heading.fontSize,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  successMessage: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  successButton: {
    width: '100%',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  successButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
});
