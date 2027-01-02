import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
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
  type CreatorFieldDependency,
  type CreatorMatchChoice,
  type CreatorMatchOptionCatalog,
  type CreatorOption,
  type CreatorConditionExpr,
  type CreatorLeafCondition,
  type CreatorMatchConfig,
} from '../services/creatorMatchService';

const pickerType = (type: string): 'date' | 'time' | 'datetime' | null =>
  type === 'date' ? 'date' : type === 'time' ? 'time' : type === 'datetime' ? 'datetime' : null;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function evaluateCondition(expr: CreatorConditionExpr | CreatorLeafCondition, values: Record<string, unknown>): boolean {
  if ('field' in expr) {
    const actual = values[expr.field];
    const expected = expr.value;
    const empty = actual == null || actual === '' || (Array.isArray(actual) && actual.length === 0);
    switch (expr.operator) {
      case 'is_empty': return empty;
      case 'is_not_empty': return !empty;
      case 'equals': return String(actual ?? '') === String(expected ?? '');
      case 'not_equals': return String(actual ?? '') !== String(expected ?? '');
      case 'contains': return Array.isArray(actual) ? actual.map(String).includes(String(expected ?? '')) : String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
      case 'not_contains': return Array.isArray(actual) ? !actual.map(String).includes(String(expected ?? '')) : !String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
      case 'includes_any': {
        const actualValues = Array.isArray(actual) ? actual.map(String) : [String(actual ?? '')];
        const expectedValues = Array.isArray(expected) ? expected.map(String) : [String(expected ?? '')];
        return expectedValues.some((item) => actualValues.includes(item));
      }
      case 'includes_all': {
        const actualValues = Array.isArray(actual) ? actual.map(String) : [String(actual ?? '')];
        const expectedValues = Array.isArray(expected) ? expected.map(String) : [String(expected ?? '')];
        return expectedValues.length > 0 && expectedValues.every((item) => actualValues.includes(item));
      }
    }
  }
  const results = expr.conditions.map((condition) => evaluateCondition(condition, values));
  return expr.op === 'AND' ? results.every(Boolean) : results.some(Boolean);
}

function resolveCreatorFieldStates(config: CreatorMatchConfig | null, values: Record<string, unknown>) {
  const states: Record<string, { visible: boolean; required: boolean; enabled: boolean }> = {};
  for (const [key, field] of Object.entries(config?.fields ?? {})) {
    states[key] = { visible: field.enabled !== false, enabled: field.enabled !== false, required: field.required === true };
  }
  for (const field of [...(config?.formFields ?? []), ...(config?.sharedFormFields ?? [])]) {
    states[field.key] = { visible: field.enabled !== false, enabled: field.enabled !== false, required: field.required === true };
  }
  for (const rule of config?.conditionalRules ?? []) {
    if (rule.enabled === false || !evaluateCondition(rule.when, values)) continue;
    for (const action of rule.actions) {
      for (const key of action.targets) {
        const state = states[key];
        if (!state) continue;
        if (action.type === 'show') state.visible = true;
        if (action.type === 'hide') state.visible = false;
        if (action.type === 'require') state.required = true;
        if (action.type === 'optional') state.required = false;
        if (action.type === 'enable') state.enabled = true;
        if (action.type === 'disable') state.enabled = false;
      }
    }
  }
  for (const state of Object.values(states)) {
    if (!state.visible) state.required = false;
  }
  return states;
}

function filterCreatorOptions(
  fieldKey: string,
  options: CreatorOption[],
  dependencies: CreatorFieldDependency[] | undefined,
  values: Record<string, unknown>,
): CreatorOption[] {
  const allowedValues = filterDependentValues(fieldKey, options.map((option) => option.id), dependencies, values);
  return options.filter((option) => allowedValues.includes(option.id));
}

function filterDependentValues(
  fieldKey: string,
  allValues: string[],
  dependencies: CreatorFieldDependency[] | undefined,
  values: Record<string, unknown>,
): string[] {
  const allowed = new Set<string>();
  const applicable = (dependencies ?? []).filter((dependency) => dependency.targetField === fieldKey);
  for (const dependency of applicable) {
    const source = values[dependency.sourceField];
    const sourceValues = Array.isArray(source) ? source.map(String) : [String(source ?? '')];
    const triggerValues = Array.isArray(dependency.whenValue) ? dependency.whenValue.map(String) : [String(dependency.whenValue)];
    if (triggerValues.some((value) => sourceValues.includes(value))) dependency.allowed.forEach((value) => allowed.add(value));
  }
  return allowed.size > 0 ? allValues.filter((value) => allowed.has(value)) : allValues;
}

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
  const [customGameMode, setCustomGameMode] = useState('');
  const [maps, setMaps] = useState<string[]>([]);
  const [customMapName, setCustomMapName] = useState('');
  const [teamMode, setTeamMode] = useState('squad');
  const [matchDate, setMatchDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kathmandu');
  const [registrationClosesAt, setRegistrationClosesAt] = useState('');
  const [gameSettingChoices, setGameSettingChoices] = useState<Record<string, CreatorMatchChoice | null>>({});
  const [teamPlayers, setTeamPlayers] = useState('');
  const [teamMinLevel, setTeamMinLevel] = useState('');
  const [teamSpectators, setTeamSpectators] = useState('');
  const [teamPresetMode, setTeamPresetMode] = useState('classic');
  const [openMatchSections, setOpenMatchSections] = useState<Record<string, boolean>>({});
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
        const defaultText = (key: string, fallback = '') => {
          const value = cfg.fields[key]?.defaultValue;
          return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
        };
        setTitle(defaultText('title'));
        setDescription(defaultText('description'));
        setCompetitionType(defaultText('competitionType', cfg.allowedTypes[0] ?? 'fun'));
        setBannerMediaType((cfg.allowedBannerMediaTypes ?? ['image', 'video'])[0] ?? 'image');
        setCoverImageUrl(defaultText('coverImageUrl'));
        setVideoUrl(defaultText('videoUrl'));
        const defaultMode = defaultText(
          'matchType',
          defaultText('gameMode', (cfg.matchTypes ?? cfg.gameModes ?? []).find((o) => o.enabled !== false)?.id ?? ''),
        );
        setMatchType(defaultMode);
        setGameMode(defaultMode);
        setCustomGameMode('');
        const defaultMap = defaultText('map', (cfg.maps ?? []).find((o) => o.enabled !== false)?.id ?? '');
        setMaps(defaultMap ? [defaultMap] : []);
        setCustomMapName('');
        const defaultTeamMode = defaultText(
          'teamMode',
          (cfg.teamModes ?? []).find((option) => option.id === 'squad' && option.enabled !== false)?.id ??
            (cfg.teamModes ?? []).find((option) => option.enabled !== false)?.id ??
            'squad',
        );
        setTeamMode(defaultTeamMode);
        setMatchDate(defaultText('matchDate'));
        setStartTime(defaultText('startTime'));
        setEndTime(defaultText('endTime'));
        setTimezone(defaultText('timezone', 'Asia/Kathmandu'));
        setGameSettingChoices({});
        setTeamPlayers('');
        setTeamMinLevel('');
        setTeamSpectators('');
        setTeamPresetMode('classic');
        setOpenMatchSections({});
        setRegistrationClosesAt(defaultText('registrationClosesAt'));
        const maxPlayerOptions = cfg.maxPlayerOptions?.length ? cfg.maxPlayerOptions : [20, 32, 48];
        const maxPlayersDefault = defaultText('maxPlayers');
        setMaxPlayers(maxPlayerOptions.includes(Number(maxPlayersDefault)) ? maxPlayersDefault : '');
        setMaxTeams(defaultText('maxTeams'));
        setRulesText(defaultText('rulesText'));
        setAnnouncement(defaultText('announcement'));
        // Seed dynamic field defaults.
        const seed: Record<string, unknown> = {};
        for (const f of [...(cfg.formFields ?? []), ...(cfg.sharedFormFields ?? [])]) {
          if (f.enabled !== false && f.defaultValue !== undefined) seed[f.key] = f.defaultValue;
        }
        setCustomValues(seed);
      })
      .catch((err) => showDialog('Could not load form', err instanceof Error ? err.message : 'Try again.'))
      .finally(() => setLoadingCfg(false));
  }, [showDialog]);

  const participation = (config?.teamModes ?? []).find((m) => m.id === teamMode && m.enabled !== false);
  const registrationType = participation?.registrationType ?? (teamMode === 'solo' ? 'individual' : 'team');
  const values = useMemo(() => ({
    title, description, competitionType, matchType, gameMode, customGameMode, map: maps, maps, teamMode, registrationType, matchDate, startTime,
    endTime, timezone, registrationClosesAt, maxPlayers, maxTeams, rulesText, announcement,
    coverImageUrl: bannerMediaType === 'video' ? videoUrl : coverImageUrl,
    videoUrl,
    ...customValues,
  }), [title, description, competitionType, matchType, gameMode, customGameMode, maps, teamMode, registrationType, matchDate, startTime, endTime, timezone, registrationClosesAt, maxPlayers, maxTeams, rulesText, announcement, bannerMediaType, videoUrl, coverImageUrl, customValues]);
  const fieldStates = useMemo(() => resolveCreatorFieldStates(config, values), [config, values]);
  const enabled = useCallback((key: string) => fieldStates[key]?.visible !== false && fieldStates[key]?.enabled !== false, [fieldStates]);
  const label = (key: string, fallback: string) => config?.fields[key]?.label || fallback;
  const required = (key: string) => fieldStates[key]?.required === true;
  const fieldDescription = (key: string) => config?.fields[key]?.description;
  const placeholder = (key: string, fallback = '') => config?.fields[key]?.placeholder || fallback;
  const creatorChoices = (key: string, options: CreatorOption[]) =>
    filterCreatorOptions(key, options.filter((option) => option.enabled !== false), config?.dependencies, values);
  const categoryChoices = creatorChoices(
    'competitionType',
    (config?.allowedTypes ?? ['fun']).map((id, order) => ({ id, label: id, enabled: true, order })),
  );
  const modeOptions = config?.matchTypes?.length ? config.matchTypes : config?.gameModes ?? [];
  const matchTypeChoices = creatorChoices('matchType', modeOptions).filter((option) =>
    creatorChoices('gameMode', modeOptions).some((gameModeOption) => gameModeOption.id === option.id),
  );
  const mapChoices = creatorChoices('map', config?.maps ?? []);
  const map = maps[0] ?? '';
  const teamModeChoices = creatorChoices('teamMode', config?.teamModes ?? []);
  const teamModeFieldEnabled = enabled('teamMode') || enabled('registrationType');
  const teamModeFieldRequired = (enabled('teamMode') && required('teamMode')) || (enabled('registrationType') && required('registrationType'));
  const teamModeLabel = config?.fields.teamMode?.label || config?.fields.registrationType?.label || 'Team mode';
  const teamModeDescription = config?.fields.teamMode?.description || config?.fields.registrationType?.description;
  const maxPlayerOptions = config?.maxPlayerOptions?.length ? config.maxPlayerOptions : [20, 32, 48];
  const modeFieldEnabled = enabled('matchType') || enabled('gameMode');
  const modeFieldRequired = (enabled('matchType') && required('matchType')) || (enabled('gameMode') && required('gameMode'));
  const modeLabel = config?.fields.matchType?.label || config?.fields.gameMode?.label || 'Game mode';
  const modeDescription = config?.fields.matchType?.description || config?.fields.gameMode?.description;
  const isMatchSettingEnabled = (key: string) => config?.matchSettings?.includes(key) ?? true;
  const creatorSettingCatalogs = (config?.matchOptionCatalogs ?? [])
    .filter((catalog) => !['gameMode', 'maps', 'team.mode', 'team.presetMode'].includes(catalog.key) && isMatchSettingEnabled(catalog.key));
  const matchSettingGroups = [
    { title: 'Gameplay attributes', catalogs: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('gameplay.')) },
    { title: 'Gameplay rules', catalogs: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('rules.')) },
    { title: 'Skills, voice & environment', catalogs: creatorSettingCatalogs.filter((catalog) => ['characterSkills', 'voice', 'environment'].includes(catalog.key)) },
    { title: 'Event gameplay settings', catalogs: creatorSettingCatalogs.filter((catalog) => catalog.key.startsWith('event.')) },
  ].filter((group) => group.catalogs.length > 0);

  const sortedFormFields = useMemo<CreatorFieldDef[]>(
    () => ([...(config?.formFields ?? []), ...(config?.sharedFormFields ?? [])])
      .filter((f) => fieldStates[f.key]?.visible !== false && fieldStates[f.key]?.enabled !== false)
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((field) => {
        const availableValues = filterDependentValues(field.key, field.options.map((item) => item.value), config?.dependencies, values);
        return {
          ...field,
          required: fieldStates[field.key]?.required ?? field.required,
          options: field.options.filter((option) => availableValues.includes(option.value)),
        };
      }),
    [config, fieldStates],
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
      const maxBytes = (config?.maxMediaSizeMb ?? 25) * 1024 * 1024;
      if (a.fileSize && a.fileSize > maxBytes) {
        showToast(`Choose a file no larger than ${config?.maxMediaSizeMb ?? 25} MB`, 'alert-circle');
        return;
      }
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
      const maxBytes = (config?.maxMediaSizeMb ?? 25) * 1024 * 1024;
      if (a.fileSize && a.fileSize > maxBytes) {
        showToast(`Choose a file no larger than ${config?.maxMediaSizeMb ?? 25} MB`, 'alert-circle');
        return;
      }
      const uploaded = await uploadCreatorMedia({ uri: a.uri, name: a.fileName ?? `file.${isVideo ? 'mp4' : 'jpg'}`, type: a.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg') });
      setCustomValues((p) => ({ ...p, [f.key]: uploaded.url }));
      showToast('Uploaded', 'checkmark-circle');
    } catch (err) {
      showDialog('Upload failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const submit = async () => {
    if (!config) return;
    const selectedBannerUrl = bannerMediaType === 'video' ? videoUrl.trim() : coverImageUrl.trim();
    if (enabled('coverImageUrl') && selectedBannerUrl && !isHttpUrl(selectedBannerUrl)) {
      showToast('Enter a valid HTTP(S) banner URL', 'alert-circle');
      return;
    }
    if (enabled('map') && required('map') && maps.length === 0) {
      showToast('Choose at least one map', 'alert-circle');
      return;
    }
    if (enabled('map') && maps.includes('custom') && !customMapName.trim()) {
      showToast('Enter the custom map name', 'alert-circle');
      return;
    }
    const payload: Record<string, unknown> = {};
    if (enabled('title')) payload.title = title.trim();
    if (enabled('description')) payload.description = description.trim();
    if (enabled('competitionType')) payload.competitionType = competitionType;
    if (modeFieldEnabled && modeFieldRequired && !matchType) {
      showToast('Choose a game mode', 'alert-circle');
      return;
    }
    if (modeFieldEnabled && matchType) {
      if (matchType === 'custom' && !customGameMode.trim()) {
        showToast('Enter the custom game mode', 'alert-circle');
        return;
      }
      payload.matchType = matchType;
      payload.gameMode = matchType;
      if (matchType === 'custom') payload.customGameMode = customGameMode.trim();
    }
    if (enabled('maxPlayers') && registrationType === 'individual' && required('maxPlayers') && !maxPlayers) {
      showToast('Choose a maximum player limit', 'alert-circle');
      return;
    }
    if (enabled('map') && maps.length > 0) {
      payload.maps = maps;
      payload.map = map;
      if (maps.includes('custom')) payload.customMapName = customMapName.trim();
    }
    if (teamModeFieldEnabled && teamMode) payload.teamMode = teamMode;
    if (enabled('registrationType')) payload.registrationType = registrationType;
    if (enabled('matchDate')) payload.matchDate = matchDate.trim();
    if (enabled('startTime')) payload.startTime = startTime.trim();
    if (enabled('endTime') && endTime.trim()) payload.endTime = endTime.trim();
    if (enabled('timezone') && timezone.trim()) payload.timezone = timezone.trim();
    if (enabled('maxPlayers') && registrationType === 'individual' && maxPlayers.trim()) payload.maxPlayers = Number(maxPlayers);
    if (enabled('maxTeams') && maxTeams.trim()) payload.maxTeams = Number(maxTeams);
    if (enabled('registrationClosesAt') && registrationClosesAt.trim()) payload.registrationClosesAt = registrationClosesAt.trim();
    if (enabled('rulesText')) payload.rulesText = rulesText.trim();
    if (enabled('announcement') && announcement.trim()) payload.announcement = announcement.trim();
    const gameSettings: Record<string, unknown> = {};
    const teamSettings: Record<string, unknown> = {};
    const setNestedSetting = (key: string, value: unknown) => {
      const separator = key.indexOf('.');
      if (separator < 0) {
        gameSettings[key] = value;
        return;
      }
      const group = key.slice(0, separator);
      const field = key.slice(separator + 1);
      const section = (gameSettings[group] as Record<string, unknown> | undefined) ?? {};
      section[field] = value;
      gameSettings[group] = section;
    };
    for (const [key, value] of Object.entries(gameSettingChoices)) {
      if (!isMatchSettingEnabled(key) || !value) continue;
      if (value.kind === 'custom' && !value.value.trim()) {
        showToast(`Enter a value for ${config.matchOptionCatalogs?.find((catalog) => catalog.key === key)?.label ?? key}`, 'alert-circle');
        return;
      }
      setNestedSetting(key, value);
    }
    if (isMatchSettingEnabled('team.players') && teamPlayers.trim()) {
      const value = Number(teamPlayers);
      if (!Number.isInteger(value) || value < 1 || value > 60) {
        showToast('Players per team must be between 1 and 60', 'alert-circle');
        return;
      }
      teamSettings.players = value;
    }
    if (isMatchSettingEnabled('team.minLevel') && teamMinLevel.trim()) {
      const value = Number(teamMinLevel);
      if (!Number.isInteger(value) || value < 0 || value > 100) {
        showToast('Minimum level must be between 0 and 100', 'alert-circle');
        return;
      }
      teamSettings.minLevel = value;
    }
    if (isMatchSettingEnabled('team.spectators') && teamSpectators.trim()) {
      const value = Number(teamSpectators);
      if (!Number.isInteger(value) || value < 0 || value > 200) {
        showToast('Spectator slots must be between 0 and 200', 'alert-circle');
        return;
      }
      teamSettings.spectators = value;
    }
    if (isMatchSettingEnabled('team.presetMode')) teamSettings.presetMode = teamPresetMode;
    if (Object.keys(teamSettings).length > 0) gameSettings.team = teamSettings;
    if (Object.keys(gameSettings).length > 0) payload.gameSettings = gameSettings;
    // Banner media.
    if (enabled('coverImageUrl')) {
      payload.bannerMediaType = bannerMediaType;
      if (bannerMediaType === 'video') payload.videoUrl = videoUrl.trim();
      else payload.coverImageUrl = coverImageUrl.trim();
    }
    // Dynamic form-builder values.
    payload.customValues = customValues;

    for (const key of Object.keys(config.fields)) {
      const fieldValue = key === 'coverImageUrl' && bannerMediaType === 'video' ? payload.videoUrl : payload[key];
      if (required(key) && enabled(key) && (fieldValue === undefined || fieldValue === '')) {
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
        {enabled('title') ? <Field label={label('title', 'Match title') + (required('title') ? ' *' : '')} value={title} onChange={setTitle} description={fieldDescription('title')} placeholder={placeholder('title', 'e.g. Friday Night Fun Cup')} /> : null}
        {enabled('description') ? <Field label={label('description', 'Description') + (required('description') ? ' *' : '')} value={description} onChange={setDescription} description={fieldDescription('description')} multiline placeholder={placeholder('description', 'Talk about the match')} /> : null}
        <Text style={styles.hint}>Choose the time zone used for this match schedule.</Text>

        {enabled('coverImageUrl') ? (
          <View style={styles.block}>
            <Text style={styles.label}>{label('coverImageUrl', 'Banner')}</Text>
            {fieldDescription('coverImageUrl') ? <Text style={styles.hint}>{fieldDescription('coverImageUrl')}</Text> : null}
            <View style={styles.chips}>
              {(config?.allowedBannerMediaTypes ?? ['image', 'video']).includes('image') ? <Pressable onPress={() => setBannerMediaType('image')} style={[styles.chip, bannerMediaType === 'image' && styles.chipActive]}>
                <Ionicons name="image-outline" size={13} color={bannerMediaType === 'image' ? colors.white : colors.textMuted} />
                <Text style={[styles.chipText, bannerMediaType === 'image' && styles.chipTextActive]}>Image</Text>
              </Pressable> : null}
              {(config?.allowedBannerMediaTypes ?? ['image', 'video']).includes('video') ? <Pressable onPress={() => setBannerMediaType('video')} style={[styles.chip, bannerMediaType === 'video' && styles.chipActive]}>
                <Ionicons name="videocam-outline" size={13} color={bannerMediaType === 'video' ? colors.white : colors.textMuted} />
                <Text style={[styles.chipText, bannerMediaType === 'video' && styles.chipTextActive]}>Video</Text>
              </Pressable> : null}
            </View>
            <Pressable style={styles.uploadBtn} onPress={() => void pickBanner()} disabled={uploadingBanner}>
              <Ionicons name="cloud-upload-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.uploadBtnText}>{uploadingBanner ? 'Uploading…' : bannerMediaType === 'video' ? 'Upload video' : 'Upload image'}</Text>
            </Pressable>
            <TextInput
              value={bannerMediaType === 'video' ? videoUrl : coverImageUrl}
              onChangeText={bannerMediaType === 'video' ? setVideoUrl : setCoverImageUrl}
              placeholder={placeholder('coverImageUrl', bannerMediaType === 'video' ? 'Or paste a video URL (https://…)' : 'Or paste an image URL (https://…)')}
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            {bannerMediaType === 'image' && coverImageUrl.trim() ? (
              <Image source={{ uri: coverImageUrl.trim() }} style={styles.preview} />
            ) : null}
            {bannerMediaType === 'video' && videoUrl.trim() ? (
              <Pressable style={styles.videoPreview} onPress={() => void Linking.openURL(videoUrl.trim()).catch(() => showToast('Could not open this video', 'alert-circle'))}>
                <Ionicons name="videocam" size={22} color={colors.primaryBright} />
                <Text style={styles.videoPreviewText} numberOfLines={1}>Tap to preview · {videoUrl.trim()}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {enabled('competitionType') ? (
          <>
            <Text style={styles.label}>{label('competitionType', 'Match category')}{required('competitionType') ? ' *' : ''}</Text>
            {fieldDescription('competitionType') ? <Text style={styles.hint}>{fieldDescription('competitionType')}</Text> : null}
            <View style={styles.chips}>
              {categoryChoices.map((option) => (
                <Pressable key={option.id} onPress={() => setCompetitionType(option.id)} style={[styles.chip, competitionType === option.id && styles.chipActive]}>
                  <Text style={[styles.chipText, competitionType === option.id && styles.chipTextActive]}>{option.label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {modeFieldEnabled && matchTypeChoices.length > 0 ? (
          <>
            <Text style={styles.label}>{modeLabel}{modeFieldRequired ? ' *' : ''}</Text>
            {modeDescription ? <Text style={styles.hint}>{modeDescription}</Text> : null}
            <View style={styles.chips}>
              {matchTypeChoices.map((o) => (
                <Pressable key={o.id} onPress={() => { setMatchType(o.id); setGameMode(o.id); }} style={[styles.chip, matchType === o.id && styles.chipActive]}>
                  <Text style={[styles.chipText, matchType === o.id && styles.chipTextActive]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
            {matchType === 'custom' ? (
              <Field label="Custom game mode *" value={customGameMode} onChange={setCustomGameMode} placeholder="Enter the game mode name" />
            ) : null}
          </>
        ) : null}

        {enabled('map') && mapChoices.length > 0 ? (
          <>
            <Text style={styles.label}>{label('map', 'Map')}{required('map') ? ' *' : ''}</Text>
            {fieldDescription('map') ? <Text style={styles.hint}>{fieldDescription('map')}</Text> : null}
            <View style={styles.chips}>
              {mapChoices.map((o) => (
                <Pressable
                  key={o.id}
                  onPress={() => setMaps((current) => current.includes(o.id) ? current.filter((value) => value !== o.id) : [...current, o.id])}
                  style={[styles.chip, maps.includes(o.id) && styles.chipActive]}
                >
                  <Text style={[styles.chipText, maps.includes(o.id) && styles.chipTextActive]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.hint}>Select one or more maps.</Text>
            {maps.includes('custom') ? <Field label="Custom map name *" value={customMapName} onChange={setCustomMapName} placeholder="Enter the map name" /> : null}
          </>
        ) : null}

        {teamModeFieldEnabled ? (
          <>
            <Text style={styles.label}>{teamModeLabel}{teamModeFieldRequired ? ' *' : ''}</Text>
            {teamModeDescription ? <Text style={styles.hint}>{teamModeDescription}</Text> : null}
            <View style={styles.chips}>
              {teamModeChoices.map((m) => (
                <Pressable key={m.id} onPress={() => setTeamMode(m.id)} style={[styles.chip, teamMode === m.id && styles.chipActive]}>
                  <Text style={[styles.chipText, teamMode === m.id && styles.chipTextActive]}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.hint}>{registrationType === 'individual' ? 'Players register individually.' : `Team leader selects ${participation?.players ?? (teamMode === 'duo' ? 2 : 4)} players from their team.`}</Text>
          </>
        ) : null}

        {isMatchSettingEnabled('team.players') || isMatchSettingEnabled('team.minLevel') ||
        isMatchSettingEnabled('team.spectators') || isMatchSettingEnabled('team.presetMode') ? (
          <View style={styles.block}>
            <Pressable style={styles.settingsHeader} onPress={() => setOpenMatchSections((current) => ({ ...current, team: !current.team }))}>
              <View><Text style={styles.sectionTitle}>Advanced team settings</Text><Text style={styles.hint}>Optional player, level and spectator limits</Text></View>
              <Ionicons name={openMatchSections.team ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
            </Pressable>
            {openMatchSections.team ? (
              <View>
                {isMatchSettingEnabled('team.players') ? <Field label="Players per team" value={teamPlayers} onChange={setTeamPlayers} keyboardType="number-pad" placeholder={String(participation?.players ?? 4)} description="Overrides the team size suggested by the participation choice." /> : null}
                {isMatchSettingEnabled('team.minLevel') ? <Field label="Minimum player level" value={teamMinLevel} onChange={setTeamMinLevel} keyboardType="number-pad" placeholder="Optional" /> : null}
                {isMatchSettingEnabled('team.spectators') ? <Field label="Spectator slots" value={teamSpectators} onChange={setTeamSpectators} keyboardType="number-pad" placeholder="Optional" /> : null}
                {isMatchSettingEnabled('team.presetMode') ? (
                  <>
                    <Text style={styles.label}>Preset mode</Text>
                    <View style={styles.chips}>
                      {(config?.matchOptionCatalogs?.find((catalog) => catalog.key === 'team.presetMode')?.options ?? []).map((option) => (
                        <Pressable key={option.value} onPress={() => setTeamPresetMode(option.value)} style={[styles.chip, teamPresetMode === option.value && styles.chipActive]}>
                          <Text style={[styles.chipText, teamPresetMode === option.value && styles.chipTextActive]}>{option.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {matchSettingGroups.map((group) => (
          <View key={group.title} style={styles.block}>
            <Pressable style={styles.settingsHeader} onPress={() => setOpenMatchSections((current) => ({ ...current, [group.title]: !current[group.title] }))}>
              <View><Text style={styles.sectionTitle}>{group.title}</Text><Text style={styles.hint}>{group.catalogs.length} optional settings</Text></View>
              <Ionicons name={openMatchSections[group.title] ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
            </Pressable>
            {openMatchSections[group.title] ? group.catalogs.map((catalog) => (
              <MatchSettingField
                key={catalog.key}
                catalog={catalog}
                value={gameSettingChoices[catalog.key] ?? null}
                onChange={(value) => setGameSettingChoices((current) => ({ ...current, [catalog.key]: value }))}
              />
            )) : null}
          </View>
        ))}

        {enabled('matchDate') ? <DateTimePickerField label={label('matchDate', 'Match date') + (required('matchDate') ? ' *' : '')} mode="date" value={matchDate} onChange={setMatchDate} description={fieldDescription('matchDate')} placeholder={placeholder('matchDate', 'Select match date')} /> : null}
        {enabled('startTime') ? <DateTimePickerField label={label('startTime', 'Start time') + (required('startTime') ? ' *' : '')} mode="time" value={startTime} onChange={setStartTime} description={fieldDescription('startTime')} placeholder={placeholder('startTime', 'Select start time')} preventPast={false} /> : null}
        {enabled('endTime') ? <DateTimePickerField label={label('endTime', 'End time')} mode="time" value={endTime} onChange={setEndTime} description={fieldDescription('endTime')} placeholder={placeholder('endTime', 'Optional')} preventPast={false} /> : null}
        {enabled('timezone') ? <Field label={label('timezone', 'Time zone')} value={timezone} onChange={setTimezone} description={fieldDescription('timezone') || 'Use an IANA time zone, for example Asia/Kathmandu or UTC.'} placeholder={placeholder('timezone', 'Asia/Kathmandu')} /> : null}
        {enabled('registrationClosesAt') ? <DateTimePickerField label={label('registrationClosesAt', 'Registration deadline')} mode="datetime" value={registrationClosesAt} onChange={setRegistrationClosesAt} description={fieldDescription('registrationClosesAt')} placeholder={placeholder('registrationClosesAt', 'Select deadline')} /> : null}
        {enabled('maxPlayers') && registrationType === 'individual' ? (
          <>
            <Text style={styles.label}>{label('maxPlayers', 'Max players')}{required('maxPlayers') ? ' *' : ''}</Text>
            {fieldDescription('maxPlayers') ? <Text style={styles.hint}>{fieldDescription('maxPlayers')}</Text> : null}
            <View style={styles.chips}>
              {!required('maxPlayers') ? (
                <Pressable onPress={() => setMaxPlayers('')} style={[styles.chip, !maxPlayers && styles.chipActive]}>
                  <Text style={[styles.chipText, !maxPlayers && styles.chipTextActive]}>Unlimited</Text>
                </Pressable>
              ) : null}
              {maxPlayerOptions.map((option) => (
                <Pressable key={option} onPress={() => setMaxPlayers(String(option))} style={[styles.chip, maxPlayers === String(option) && styles.chipActive]}>
                  <Text style={[styles.chipText, maxPlayers === String(option) && styles.chipTextActive]}>{option}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {enabled('maxTeams') && registrationType === 'team' ? <Field label={label('maxTeams', 'Max teams')} value={maxTeams} onChange={setMaxTeams} description={fieldDescription('maxTeams')} placeholder={placeholder('maxTeams', 'e.g. 25')} keyboardType="number-pad" /> : null}
        {enabled('rulesText') ? <Field label={label('rulesText', 'Rules & instructions')} value={rulesText} onChange={setRulesText} description={fieldDescription('rulesText')} multiline placeholder={placeholder('rulesText', 'Rules, prizes, instructions')} /> : null}
        {enabled('announcement') ? <Field label={label('announcement', 'Announcement')} value={announcement} onChange={setAnnouncement} description={fieldDescription('announcement')} multiline placeholder={placeholder('announcement', 'Optional pinned note')} /> : null}

        {/* Dynamic admin-defined fields (form builder). */}
        {sortedFormFields.length > 0 ? <Text style={styles.sectionTitle}>Additional details</Text> : null}
        {sortedFormFields.map((f, index) => (
          <View key={f.id}>
            {f.group && (index === 0 || sortedFormFields[index - 1]?.group !== f.group) ? <Text style={styles.sectionTitle}>{f.group}</Text> : null}
            <DynamicField
              field={f}
              value={customValues[f.key]}
              onChange={(v) => setCustomValues((p) => ({ ...p, [f.key]: v }))}
              onPickMedia={() => void pickDynamicMedia(f)}
            />
          </View>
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
  const description = field.description ? <Text style={styles.hint}>{field.description}</Text> : null;

  if (picker) {
    return <DateTimePickerField label={labelText} mode={picker} value={typeof value === 'string' ? value : ''} placeholder={field.placeholder} description={field.description} onChange={(v) => onChange(v)} preventPast={field.preventPast} />;
  }
  if (field.type === 'textarea') {
    return <View>{description}<Field label={labelText} value={typeof value === 'string' ? value : ''} onChange={onChange} multiline placeholder={field.placeholder} /></View>;
  }
  if (field.type === 'number') {
    return <View>{description}<Field label={labelText} value={value != null ? String(value) : ''} onChange={(v) => onChange(v === '' ? undefined : Number(v))} keyboardType="number-pad" placeholder={field.placeholder} /></View>;
  }
  if (field.type === 'text' || field.type === 'url' || field.type === 'image_url' || field.type === 'video_url') {
    return <View>{description}<Field label={labelText} value={typeof value === 'string' ? value : ''} onChange={onChange} placeholder={field.placeholder || (field.type === 'text' ? '' : 'https://…')} keyboardType={field.type === 'text' ? 'default' : 'url'} /></View>;
  }
  if (field.type === 'toggle') {
    const on = value === true;
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        {description}
        <Switch value={on} onValueChange={onChange} trackColor={{ false: colors.surfaceBorder, true: colors.primaryBright }} />
      </View>
    );
  }
  if (field.type === 'image_upload' || field.type === 'video_upload') {
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        {description}
        <Pressable style={styles.uploadBtn} onPress={onPickMedia}>
          <Ionicons name="cloud-upload-outline" size={16} color={colors.primaryBright} />
          <Text style={styles.uploadBtnText}>{typeof value === 'string' && value ? 'Uploaded ✓ (tap to replace)' : field.type === 'video_upload' ? 'Upload video' : 'Upload image'}</Text>
        </Pressable>
      </View>
    );
  }
  if (field.type === 'select') {
    return <DropdownField field={field} value={typeof value === 'string' ? value : ''} onChange={onChange} />;
  }
  if (field.type === 'multi_choice') {
    const arr = Array.isArray(value) ? (value as string[]) : [];
    return (
      <View style={{ marginBottom: spacing.md }}>
        <Text style={styles.label}>{labelText}</Text>
        {description}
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
      {description}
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

function MatchSettingField({
  catalog,
  value,
  onChange,
}: {
  catalog: CreatorMatchOptionCatalog;
  value: CreatorMatchChoice | null;
  onChange: (value: CreatorMatchChoice | null) => void;
}) {
  const isCustom = value?.kind === 'custom';
  return (
    <View style={styles.block}>
      <Text style={styles.label}>{catalog.label}</Text>
      <View style={styles.chips}>
        <Pressable onPress={() => onChange(null)} style={[styles.chip, !value && styles.chipActive]}>
          <Text style={[styles.chipText, !value && styles.chipTextActive]}>Not set</Text>
        </Pressable>
        {catalog.options.filter((option) => option.value !== 'custom').map((option) => {
          const selected = value?.kind === 'preset' && value.value === option.value;
          return (
            <Pressable key={option.value} onPress={() => onChange({ kind: 'preset', value: option.value })} style={[styles.chip, selected && styles.chipActive]}>
              <Text style={[styles.chipText, selected && styles.chipTextActive]}>{option.label}</Text>
            </Pressable>
          );
        })}
        {catalog.allowCustom ? (
          <Pressable onPress={() => onChange({ kind: 'custom', value: isCustom ? value?.value ?? '' : '' })} style={[styles.chip, isCustom && styles.chipActive]}>
            <Text style={[styles.chipText, isCustom && styles.chipTextActive]}>Custom</Text>
          </Pressable>
        ) : null}
      </View>
      {isCustom ? (
        <Field label={`Custom ${catalog.label}`} value={value?.value ?? ''} onChange={(text) => onChange({ kind: 'custom', value: text })} placeholder={`Enter ${catalog.label.toLowerCase()}`} />
      ) : null}
    </View>
  );
}

function DropdownField({ field, value, onChange }: { field: CreatorFieldDef; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const options = field.options.slice().sort((a, b) => a.order - b.order);
  const selectedLabel = options.find((option) => option.value === value)?.label;
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{field.label}{field.required ? ' *' : ''}</Text>
      {field.description ? <Text style={styles.hint}>{field.description}</Text> : null}
      <Pressable style={styles.input} onPress={() => setOpen(true)}>
        <Text style={{ color: selectedLabel ? colors.text : colors.textFaint, flex: 1 }}>{selectedLabel ?? field.placeholder ?? 'Select an option'}</Text>
        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dropdownBackdrop} onPress={() => setOpen(false)}>
          <View style={styles.dropdownSheet}>
            <Text style={styles.sectionTitle}>{field.label}</Text>
            <ScrollView>
              {options.map((option) => (
                <Pressable
                  key={option.value}
                  style={styles.dropdownOption}
                  onPress={() => { onChange(option.value); setOpen(false); }}
                >
                  <Text style={{ color: value === option.value ? colors.primaryBright : colors.text, fontWeight: '700' }}>{option.label}</Text>
                  {value === option.value ? <Ionicons name="checkmark" size={18} color={colors.primaryBright} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function Field({ label, value, onChange, multiline, placeholder, keyboardType, description }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string; keyboardType?: 'default' | 'number-pad' | 'url'; description?: string }) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      {description ? <Text style={styles.hint}>{description}</Text> : null}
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
  settingsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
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
  dropdownBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: spacing.lg },
  dropdownSheet: { maxHeight: '75%', backgroundColor: '#0D1422', borderRadius: radius.xl, padding: spacing.lg, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  dropdownOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  submit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primaryBright, borderRadius: radius.pill, paddingVertical: 14, marginTop: spacing.md },
  submitText: { color: colors.white, fontWeight: '800', fontSize: 14.5 },
});