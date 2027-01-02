import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { DateTimePickerField } from '../components/matches/DateTimePickerField';
import { colors, radius, spacing, typography } from '../theme/tokens';
import {
  createCreatorMatch,
  fetchCreatorMatchConfig,
  uploadCreatorMedia,
  type CreatorFieldDef,
  type CreatorMatchConfig,
} from '../services/creatorMatchService';

const TEAM_MODES = [
  { value: 'solo', label: 'Solo', registrationType: 'individual' as const },
  { value: 'duo', label: 'Duo', registrationType: 'team' as const },
  { value: 'squad', label: 'Squad', registrationType: 'team' as const },
];

const pickerType = (type: string): 'date' | 'time' | 'datetime' | null =>
  type === 'date' ? 'date' : type === 'time' ? 'time' : type === 'datetime' ? 'datetime' : null;

/**
 * Creator Match creation — 100% ADMIN-DEFINED (GET /api/creator-matches/config).
 * Built-in fields, dynamic form-builder fields (all input types), game-config
 * lists and banner image/video are all driven by the admin config.
 */
export default function CreatorMatchCreateScreen() {
  const navigation = useNavigation();
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();

  const [config, setConfig] = useState<CreatorMatchConfig | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [competitionType, setCompetitionType] = useState('');
  const [matchType, setMatchType] = useState('');
  const [gameMode, setGameMode] = useState('');
  const [map, setMap] = useState('');
  const [teamMode, setTeamMode] = useState('squad');
  const [matchDate, setMatchDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [registrationClosesAt, setRegistrationClosesAt] = useState('');
  const [maxPlayers, setMaxPlayers] = useState('');
  const [maxTeams, setMaxTeams] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [announcement, setAnnouncement] = useState('');
  // Banner media (image or video — uploaded or URL).
  const [bannerMediaType, setBannerMediaType] = useState<'image' | 'video'>('image');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  // Dynamic form-builder values.
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchCreatorMatchConfig()
      .then((cfg) => {
        setConfig(cfg);
        setCompetitionType(cfg.allowedTypes[0] ?? 'fun');
        setMatchType((cfg.matchTypes ?? []).find((o) => o.enabled !== false)?.id ?? '');
        setGameMode((cfg.gameModes ?? []).find((o) => o.enabled !== false)?.id ?? '');
        setMap((cfg.maps ?? []).find((o) => o.enabled !== false)?.id ?? '');
        // Seed dynamic field defaults.
        const seed: Record<string, unknown> = {};
        for (const f of cfg.formFields ?? []) {
          if (f.defaultValue !== undefined) seed[f.key] = f.defaultValue;
        }
        setCustomValues(seed);
      })
      .catch((err) => showDialog('Could not load form', err instanceof Error ? err.message : 'Try again.'))
      .finally(() => setLoadingCfg(false));
  }, [showDialog]);

  const enabled = useCallback((key: string) => config?.fields[key]?.enabled !== false, [config]);
  const label = (key: string, fallback: string) => config?.fields[key]?.label || fallback;
  const required = (key: string) => config?.fields[key]?.required === true;

  const sortedFormFields = useMemo<CreatorFieldDef[]>(
    () => (config?.formFields ?? []).filter((f) => f.enabled !== false).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [config],
  );

  const pickBanner = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { showToast('Permission required', 'alert-circle'); return; }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: bannerMediaType === 'video' ? ['videos'] : ['images'],
        quality: 0.9,
      });
      if (result.canceled || !result.assets[0]) return;
      const a = result.assets[0];
      setUploadingBanner(true);
      const uploaded = await uploadCreatorMedia({ uri: a.uri, name: a.fileName ?? `banner.${bannerMediaType === 'video' ? 'mp4' : 'jpg'}`, type: a.mimeType ?? (bannerMediaType === 'video' ? 'video/mp4' : 'image/jpeg') });
      if (bannerMediaType === 'video') setVideoUrl(uploaded.url);
      else setCoverImageUrl(uploaded.url);
      showToast('Banner uploaded', 'checkmark-circle');
    } catch (err) {
      showDialog('Upload failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const pickDynamicMedia = async (f: CreatorFieldDef) => {
    try {
      const isVideo = f.type === 'video_upload' || f.type === 'video_url';
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { showToast('Permission required', 'alert-circle'); return; }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: isVideo ? ['videos'] : ['images'], quality: 0.9 });
      if (result.canceled || !result.assets[0]) return;
      const a = result.assets[0];
      const uploaded = await uploadCreatorMedia({ uri: a.uri, name: a.fileName ?? `file.${isVideo ? 'mp4' : 'jpg'}`, type: a.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg') });
      setCustomValues((p) => ({ ...p, [f.key]: uploaded.url }));
      showToast('Uploaded', 'checkmark-circle');
    } catch (err) {
      showDialog('Upload failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const submit = async () => {
    if (!config) return;
    const mode = TEAM_MODES.find((m) => m.value === teamMode) ?? TEAM_MODES[2]!;
    const payload: Record<string, unknown> = { teamMode: mode.value, registrationType: mode.registrationType };
    if (enabled('title')) payload.title = title.trim();
    if (enabled('description')) payload.description = description.trim();
    if (enabled('competitionType')) payload.competitionType = competitionType;
    if (matchType) payload.matchType = matchType;
    if (gameMode) payload.gameMode = gameMode;
    if (map) payload.map = map;
    if (enabled('matchDate')) payload.matchDate = matchDate.trim();
    if (enabled('startTime')) payload.startTime = startTime.trim();
    if (enabled('maxPlayers') && maxPlayers.trim()) payload.maxPlayers = Number(maxPlayers);
    if (enabled('maxTeams') && maxTeams.trim()) payload.maxTeams = Number(maxTeams);
    if (enabled('registrationClosesAt') && registrationClosesAt.trim()) payload.registrationClosesAt = registrationClosesAt.trim();
    if (enabled('rulesText')) payload.rulesText = rulesText.trim();
    if (enabled('announcement') && announcement.trim()) payload.announcement = announcement.trim();
    // Banner media.
    if (enabled('coverImageUrl')) {
      payload.bannerMediaType = bannerMediaType;
      if (bannerMediaType === 'video') payload.videoUrl = videoUrl.trim();
      else payload.coverImageUrl = coverImageUrl.trim();
    }
    // Dynamic form-builder values.
    payload.customValues = customValues;

    for (const key of Object.keys(config.fields)) {
      if (required(key) && enabled(key) && (payload[key] === undefined || payload[key] === '')) {
        showToast(`${label(key, key)} is required`, 'alert-circle');
        return;
      }
    }
    for (const f of sortedFormFields) {
      if (f.required) {
        const v = customValues[f.key];
        const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
        if (empty) { showToast(`${f.label} is required`, 'alert-circle'); return; }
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

        {enabled('coverImageUrl') ? (
          <View style={styles.block}>
            <Text style={styles.label}>{label('coverImageUrl', 'Banner')}</Text>
            <View style={styles.chips}>
              <Pressable onPress={() => setBannerMediaType('image')} style={[styles.chip, bannerMediaType === 'image' && styles.chipActive]}>
                <Ionicons name="image-outline" size={13} color={bannerMediaType === 'image' ? colors.white : colors.textMuted} />
                <Text style={[styles.chipText, bannerMediaType === 'image' && styles.chipTextActive]}>Image</Text>
              </Pressable>
              <Pressable onPress={() => setBannerMediaType('video')} style={[styles.chip, bannerMediaType === 'video' && styles.chipActive]}>
                <Ionicons name="videocam-outline" size={13} color={bannerMediaType === 'video' ? colors.white : colors.textMuted} />
                <Text style={[styles.chipText, bannerMediaType === 'video' && styles.chipTextActive]}>Video</Text>
              </Pressable>
            </View>
            <Pressable style={styles.uploadBtn} onPress={() => void pickBanner()} disabled={uploadingBanner}>
              <Ionicons name="cloud-upload-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.uploadBtnText}>{uploadingBanner ? 'Uploading…' : bannerMediaType === 'video' ? 'Upload video' : 'Upload image'}</Text>
            </Pressable>
            <TextInput
              value={bannerMediaType === 'video' ? videoUrl : coverImageUrl}
              onChangeText={bannerMediaType === 'video' ? setVideoUrl : setCoverImageUrl}
              placeholder={bannerMediaType === 'video' ? 'Or paste a video URL (https://…)' : 'Or paste an image URL (https://…)'}
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            {bannerMediaType === 'image' && coverImageUrl.trim() ? (
              <Image source={{ uri: coverImageUrl.trim() }} style={styles.preview} />
            ) : null}
            {bannerMediaType === 'video' && videoUrl.trim() ? (
              <View style={styles.videoPreview}>
                <Ionicons name="videocam" size={22} color={colors.primaryBright} />
                <Text style={styles.videoPreviewText} numberOfLines={1}>{videoUrl.trim()}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.label}>{label('competitionType', 'Match type')}{required('competitionType') ? ' *' : ''}</Text>
        <View style={styles.chips}>
          {(config?.allowedTypes ?? ['fun']).map((t) => (
            <Pressable key={t} onPress={() => setCompetitionType(t)} style={[styles.chip, competitionType === t && styles.chipActive]}>
              <Text style={[styles.chipText, competitionType === t && styles.chipTextActive]}>{t}</Text>
            </Pressable>
          ))}
        </View>

        {(config?.matchTypes ?? []).filter((o) => o.enabled !== false).length > 0 ? (
          <>
            <Text style={styles.label}>Game type</Text>
            <View style={styles.chips}>
              {(config?.matchTypes ?? []).filter((o) => o.enabled !== false).map((o) => (
                <Pressable key={o.id} onPress={() => setMatchType(o.id)} style={[styles.chip, matchType === o.id && styles.chipActive]}>
                  <Text style={[styles.chipText, matchType === o.id && styles.chipTextActive]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {(config?.maps ?? []).filter((o) => o.enabled !== false).length > 0 ? (
          <>
            <Text style={styles.label}>Map</Text>
            <View style={styles.chips}>
              {(config?.maps ?? []).filter((o) => o.enabled !== false).map((o) => (
                <Pressable key={o.id} onPress={() => setMap(o.id)} style={[styles.chip, map === o.id && styles.chipActive]}>
                  <Text style={[styles.chipText, map === o.id && styles.chipTextActive]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <Text style={styles.label}>{label('registrationType', 'Registration')}{required('registrationType') ? ' *' : ''}</Text>
        <View style={styles.chips}>
          {TEAM_MODES.map((m) => (
            <Pressable key={m.value} onPress={() => setTeamMode(m.value)} style={[styles.chip, teamMode === m.value && styles.chipActive]}>
              <Text style={[styles.chipText, teamMode === m.value && styles.chipTextActive]}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>{teamMode === 'solo' ? 'Players register individually.' : teamMode === 'duo' ? 'Team leader selects 2 players from their team.' : 'Team leader selects 4 players from their team.'}</Text>

        {enabled('matchDate') ? <DateTimePickerField label={label('matchDate', 'Match date') + (required('matchDate') ? ' *' : '')} mode="date" value={matchDate} onChange={setMatchDate} placeholder="Select match date" /> : null}
        {enabled('startTime') ? <DateTimePickerField label={label('startTime', 'Start time') + (required('startTime') ? ' *' : '')} mode="time" value={startTime} onChange={setStartTime} placeholder="Select start time" /> : null}
        {enabled('registrationClosesAt') ? <DateTimePickerField label={label('registrationClosesAt', 'Registration deadline')} mode="datetime" value={registrationClosesAt} onChange={setRegistrationClosesAt} placeholder="Select deadline" /> : null}
        {enabled('maxPlayers') && teamMode === 'solo' ? <Field label={label('maxPlayers', 'Max participants')} value={maxPlayers} onChange={setMaxPlayers} placeholder="e.g. 100" keyboardType="number-pad" /> : null}
        {enabled('maxTeams') && teamMode !== 'solo' ? <Field label={label('maxTeams', 'Max teams')} value={maxTeams} onChange={setMaxTeams} placeholder="e.g. 25" keyboardType="number-pad" /> : null}
        {enabled('rulesText') ? <Field label={label('rulesText', 'Rules & instructions')} value={rulesText} onChange={setRulesText} multiline placeholder="Rules, prizes, instructions" /> : null}
        {enabled('announcement') ? <Field label={label('announcement', 'Announcement')} value={announcement} onChange={setAnnouncement} multiline placeholder="Optional pinned note" /> : null}

        {/* Dynamic admin-defined fields (form builder). */}
        {sortedFormFields.length > 0 ? <Text style={styles.sectionTitle}>Additional details</Text> : null}
        {sortedFormFields.map((f) => (
          <DynamicField
            key={f.id}
            field={f}
            value={customValues[f.key]}
            onChange={(v) => setCustomValues((p) => ({ ...p, [f.key]: v }))}
            onPickMedia={() => void pickDynamicMedia(f)}
          />
        ))}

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

/** Renders one admin-defined dynamic field by its type. */
function DynamicField({ field, value, onChange, onPickMedia }: { field: CreatorFieldDef; value: unknown; onChange: (v: unknown) => void; onPickMedia: () => void }) {
  const labelText = `${field.label}${field.required ? ' *' : ''}`;
  const picker = pickerType(field.type);

  if (picker) {
    return <DateTimePickerField label={labelText} mode={picker} value={typeof value === 'string' ? value : ''} placeholder={field.placeholder} onChange={(v) => onChange(v)} />;
  }
  if (field.type === 'textarea') {
    return <Field label={labelText} value={typeof value === 'string' ? value : ''} onChange={onChange} multiline placeholder={field.placeholder} />;
  }
  if (field.type === 'number') {
    return <Field label={labelText} value={value != null ? String(value) : ''} onChange={(v) => onChange(v)} keyboardType="number-pad" placeholder={field.placeholder} />;
  }
  if (field.type === 'text' || field.type === 'image_url' || field.type === 'video_url') {
    return <Field label={labelText} value={typeof value === 'string' ? value : ''} onChange={onChange} placeholder={field.placeholder || (field.type === 'text' ? '' : 'https://…')} />;
  }
  if (field.type === 'toggle') {
    const on = value === true;
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        <Pressable onPress={() => onChange(!on)} style={[styles.chip, on && styles.chipActive, { alignSelf: 'flex-start' }]}>
          <Text style={[styles.chipText, on && styles.chipTextActive]}>{on ? 'Yes' : 'No'}</Text>
        </Pressable>
      </View>
    );
  }
  if (field.type === 'image_upload' || field.type === 'video_upload') {
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        <Pressable style={styles.uploadBtn} onPress={onPickMedia}>
          <Ionicons name="cloud-upload-outline" size={16} color={colors.primaryBright} />
          <Text style={styles.uploadBtnText}>{typeof value === 'string' && value ? 'Uploaded ✓ (tap to replace)' : field.type === 'video_upload' ? 'Upload video' : 'Upload image'}</Text>
        </Pressable>
      </View>
    );
  }
  if (field.type === 'multi_choice') {
    const arr = Array.isArray(value) ? (value as string[]) : [];
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        <View style={styles.chips}>
          {(field.options ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((o) => {
            const on = arr.includes(o.value);
            return (
              <Pressable key={o.value} onPress={() => onChange(on ? arr.filter((v) => v !== o.value) : [...arr, o.value])} style={[styles.chip, on && styles.chipActive]}>
                <Text style={[styles.chipText, on && styles.chipTextActive]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }
  // select / single_choice
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{labelText}</Text>
      <View style={styles.chips}>
        {(field.options ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((o) => {
          const on = value === o.value;
          return (
            <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.chip, on && styles.chipActive]}>
              <Text style={[styles.chipText, on && styles.chipTextActive]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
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
  block: { marginBottom: spacing.md },
  label: { color: colors.text, fontWeight: '700', fontSize: typography.small.fontSize, marginBottom: 6 },
  sectionTitle: { color: colors.white, fontWeight: '800', fontSize: 14, marginTop: spacing.md, marginBottom: spacing.sm },
  input: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 10, color: colors.text, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.06)' },
  chipActive: { backgroundColor: colors.primaryBright },
  chipText: { color: colors.textMuted, fontWeight: '700', fontSize: 12.5, textTransform: 'capitalize' },
  chipTextActive: { color: colors.white },
  hint: { color: colors.textMuted, fontSize: 11.5, marginBottom: spacing.md },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: 'rgba(56,182,255,0.12)', borderRadius: radius.lg, paddingVertical: 10, marginBottom: spacing.sm },
  uploadBtnText: { color: colors.primaryBright, fontWeight: '800', fontSize: 12.5 },
  preview: { width: '100%', height: 150, borderRadius: radius.lg, marginTop: spacing.sm },
  videoPreview: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(56,182,255,0.1)', borderRadius: radius.lg, padding: spacing.sm, marginTop: spacing.sm },
  videoPreviewText: { color: colors.text, fontSize: 12, flex: 1 },
  submit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primaryBright, borderRadius: radius.pill, paddingVertical: 14, marginTop: spacing.md },
  submitText: { color: colors.white, fontWeight: '800', fontSize: 14.5 },
});