import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useToast } from '../components/esports/Toast';
import { ErrorText } from '../components/ui';
import { updateMyTeam } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList, 'EditTeam'>;
type Route = RouteProp<MainStackParamList, 'EditTeam'>;

const NAME_MAX = 30;
const BIO_MAX = 160;

/** Edit Team — leader-only name & short bio edit. Team ID and category never change. */
export default function EditTeamScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { showToast } = useToast();
  const initial = route.params ?? { name: '', bio: '' };
  const [name, setName] = useState(initial.name);
  const [bio, setBio] = useState(initial.bio);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const trimmedName = name.trim();
    const trimmedBio = bio.trim();
    if (trimmedName.length < 3) {
      setError('Team name must be at least 3 characters.');
      return;
    }
    if (trimmedName === initial.name.trim() && trimmedBio === initial.bio.trim()) {
      setError('Nothing changed yet.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateMyTeam({ name: trimmedName, bio: trimmedBio });
      showToast('Team updated', 'checkmark-circle');
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the team.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <EsportsScaffold title="Edit Team" subtitle="Name & short bio">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.label}>TEAM NAME</Text>
          <TextInput
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            placeholder="Team name"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            maxLength={NAME_MAX}
            autoCorrect={false}
            accessibilityLabel="Team name"
          />
          <Text style={styles.counter}>
            {name.trim().length}/{NAME_MAX}
          </Text>

          <Text style={[styles.label, { marginTop: spacing.md }]}>SHORT TEAM BIO</Text>
          <TextInput
            value={bio}
            onChangeText={(v) => {
              setBio(v);
              setError(null);
            }}
            placeholder="Short bio"
            placeholderTextColor={colors.textFaint}
            style={[styles.input, styles.bioInput]}
            multiline
            maxLength={BIO_MAX}
            accessibilityLabel="Team bio"
          />
          <Text style={styles.counter}>
            {bio.trim().length}/{BIO_MAX}
          </Text>
        </View>

        <View style={styles.note}>
          <Ionicons name="lock-closed-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>Your permanent Team ID and category stay the same after editing.</Text>
        </View>

        {error ? <ErrorText message={error} /> : null}

        <Pressable
          onPress={() => void save()}
          disabled={saving}
          style={({ pressed }) => [styles.primaryBtn, saving && { opacity: 0.6 }, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel="Save team changes"
        >
          {saving ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Ionicons name="save-outline" size={19} color={colors.white} />
          )}
          <Text style={styles.primaryBtnText}>Save Changes</Text>
        </Pressable>
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.94)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
  },
  label: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1, marginBottom: 6 },
  input: {
    backgroundColor: 'rgba(18, 23, 38, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '500',
  },
  bioInput: { minHeight: 74, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', color: colors.textFaint, fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteText: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  primaryBtn: {
    height: 54,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  primaryBtnText: { color: colors.white, fontSize: typography.heading.fontSize, fontWeight: '800' },
});