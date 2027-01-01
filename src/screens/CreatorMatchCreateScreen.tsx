import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { colors, radius, spacing, typography } from '../theme/tokens';
import {
  createCreatorMatch,
  fetchCreatorMatchConfig,
  type CreatorMatchConfig,
} from '../services/creatorMatchService';

const TEAM_MODES = [
  { value: 'solo', label: 'Solo', registrationType: 'individual' as const, players: 1 },
  { value: 'duo', label: 'Duo', registrationType: 'team' as const, players: 2 },
  { value: 'squad', label: 'Squad', registrationType: 'team' as const, players: 4 },
];

/**
 * Creator Match creation — the form shape is ADMIN-DEFINED (GET /api/creator-matches/config):
 * only enabled fields render, required fields are enforced server-side too.
 * Creators can only pick allowed competition types; classification is forced to
 * 'creator' by the backend (they cannot create eSports / official matches).
 */
export default function CreatorMatchCreateScreen() {
  const navigation = useNavigation();
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();

  const [config, setConfig] = useState<CreatorMatchConfig | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [competitionType, setCompetitionType] = useState('');
  const [teamMode, setTeamMode] = useState('squad');
  const [matchDate, setMatchDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [maxPlayers, setMaxPlayers] = useState('');
  const [maxTeams, setMaxTeams] = useState('');
  const [registrationClosesAt, setRegistrationClosesAt] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchCreatorMatchConfig()
      .then((cfg) => {
        setConfig(cfg);
        setCompetitionType(cfg.allowedTypes[0] ?? 'fun');
      })
      .catch((err) => showDialog('Could not load form', err instanceof Error ? err.message : 'Try again.'))
      .finally(() => setLoadingCfg(false));
  }, [showDialog]);

  const enabled = useCallback((key: string) => config?.fields[key]?.enabled !== false, [config]);
  const label = (key: string, fallback: string) => config?.fields[key]?.label || fallback;
  const required = (key: string) => config?.fields[key]?.required === true;

  const submit = async () => {
    if (!config) return;
    const mode = TEAM_MODES.find((m) => m.value === teamMode) ?? TEAM_MODES[2]!;
    const payload: Record<string, unknown> = { teamMode: mode.value, registrationType: mode.registrationType };
    if (enabled('title')) payload.title = title.trim();
    if (enabled('description')) payload.description = description.trim();
    if (enabled('coverImageUrl')) payload.coverImageUrl = coverImageUrl.trim();
    if (enabled('competitionType')) payload.competitionType = competitionType;
    if (enabled('matchDate')) payload.matchDate = matchDate.trim();
    if (enabled('startTime')) payload.startTime = startTime.trim();
    if (enabled('maxPlayers') && maxPlayers.trim()) payload.maxPlayers = Number(maxPlayers);
    if (enabled('maxTeams') && maxTeams.trim()) payload.maxTeams = Number(maxTeams);
    if (enabled('registrationClosesAt') && registrationClosesAt.trim()) payload.registrationClosesAt = registrationClosesAt.trim();
    if (enabled('rulesText')) payload.rulesText = rulesText.trim();
    if (enabled('announcement') && announcement.trim()) payload.announcement = announcement.trim();

    for (const key of Object.keys(config.fields)) {
      if (required(key) && enabled(key) && (payload[key] === undefined || payload[key] === '')) {
        showToast(`${label(key, key)} is required`, 'alert-circle');
        return;
      }
    }

    setBusy(true);
    try {
      await createCreatorMatch(payload);
      showToast('Match created', 'checkmark-circle');
      navigation.goBack();
    } catch (err) {
      showDialog('Could not create match', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loadingCfg) {
    return (
      <EsportsScaffold title="Create Match" leadingIcon="add-circle-outline">
        <ActivityIndicator color={colors.primaryBright} style={{ marginTop: 40 }} />
      </EsportsScaffold>
    );
  }

  return (
    <EsportsScaffold title="Create Creator Match" subtitle="Host your own FFx Axis match" leadingIcon="add-circle-outline">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {enabled('title') ? <Field label={label('title', 'Match title') + (required('title') ? ' *' : '')} value={title} onChange={setTitle} placeholder="e.g. Friday Night Fun Cup" /> : null}
        {enabled('description') ? <Field label={label('description', 'Description') + (required('description') ? ' *' : '')} value={description} onChange={setDescription} multiline placeholder="Talk about the match" /> : null}
        {enabled('coverImageUrl') ? <Field label={label('coverImageUrl', 'Banner image URL')} value={coverImageUrl} onChange={setCoverImageUrl} placeholder="https://…" /> : null}

        <Text style={styles.label}>{label('competitionType', 'Match type')}{required('competitionType') ? ' *' : ''}</Text>
        <View style={styles.chips}>
          {(config?.allowedTypes ?? ['fun']).map((t) => (
            <Pressable key={t} onPress={() => setCompetitionType(t)} style={[styles.chip, competitionType === t && styles.chipActive]}>
              <Text style={[styles.chipText, competitionType === t && styles.chipTextActive]}>{t}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>{label('registrationType', 'Registration')}{required('registrationType') ? ' *' : ''}</Text>
        <View style={styles.chips}>
          {TEAM_MODES.map((m) => (
            <Pressable key={m.value} onPress={() => setTeamMode(m.value)} style={[styles.chip, teamMode === m.value && styles.chipActive]}>
              <Text style={[styles.chipText, teamMode === m.value && styles.chipTextActive]}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>{teamMode === 'solo' ? 'Players register individually.' : teamMode === 'duo' ? 'Team leader selects 2 players from their team.' : 'Team leader selects 4 players from their team.'}</Text>

        {enabled('matchDate') ? <Field label={label('matchDate', 'Match date') + (required('matchDate') ? ' *' : '')} value={matchDate} onChange={setMatchDate} placeholder="YYYY-MM-DD" /> : null}
        {enabled('startTime') ? <Field label={label('startTime', 'Start time') + (required('startTime') ? ' *' : '')} value={startTime} onChange={setStartTime} placeholder="HH:MM (24h)" /> : null}
        {enabled('registrationClosesAt') ? <Field label={label('registrationClosesAt', 'Registration deadline')} value={registrationClosesAt} onChange={setRegistrationClosesAt} placeholder="YYYY-MM-DDTHH:MM" /> : null}
        {enabled('maxPlayers') && teamMode === 'solo' ? <Field label={label('maxPlayers', 'Max participants')} value={maxPlayers} onChange={setMaxPlayers} placeholder="e.g. 100" keyboardType="number-pad" /> : null}
        {enabled('maxTeams') && teamMode !== 'solo' ? <Field label={label('maxTeams', 'Max teams')} value={maxTeams} onChange={setMaxTeams} placeholder="e.g. 25" keyboardType="number-pad" /> : null}
        {enabled('rulesText') ? <Field label={label('rulesText', 'Rules & instructions')} value={rulesText} onChange={setRulesText} multiline placeholder="Rules, prizes, instructions" /> : null}
        {enabled('announcement') ? <Field label={label('announcement', 'Announcement')} value={announcement} onChange={setAnnouncement} multiline placeholder="Optional pinned note" /> : null}

        <Pressable style={[styles.submit, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void submit()}>
          {busy ? <ActivityIndicator color={colors.white} /> : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.white} />
              <Text style={styles.submitText}>Create Match</Text>
            </>
          )}
        </Pressable>
      </ScrollView>
    </EsportsScaffold>
  );
}

function Field({ label, value, onChange, multiline, placeholder, keyboardType }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string; keyboardType?: 'default' | 'number-pad' }) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        style={[styles.input, multiline && { height: 84, textAlignVertical: 'top' }]}
        multiline={multiline}
        keyboardType={keyboardType}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: 40 },
  label: { color: colors.text, fontWeight: '700', fontSize: typography.small.fontSize, marginBottom: 6 },
  input: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 10, color: colors.text, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.sm },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.06)' },
  chipActive: { backgroundColor: colors.primaryBright },
  chipText: { color: colors.textMuted, fontWeight: '700', fontSize: 12.5, textTransform: 'capitalize' },
  chipTextActive: { color: colors.white },
  hint: { color: colors.textMuted, fontSize: 11.5, marginBottom: spacing.md },
  submit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primaryBright, borderRadius: radius.pill, paddingVertical: 14, marginTop: spacing.md },
  submitText: { color: colors.white, fontWeight: '800', fontSize: 14.5 },
});