import { FieldValue } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { cached, invalidateKey, TTL } from '../lib/cache.js';
import {
  MATCH,
  db,
  matchStartsAtMs,
  type MatchActor,
} from './match_common.js';
import { CREATOR_FORM_FIELDS, MatchConfigChoiceSchema, type ConfigChoice, type CreateMatchInput, type MatchResultInput } from '../schemas/match_schemas.js';
import { adminSaveResult, adminSetResultStatus, adminGetResult } from './match_result_report_service.js';
import { createMatch, getMatchView, setMatchStatus, updateMatch, type CreatorMatchCreationContext, type MatchView } from './match_service.js';
import { listMatchRegistrations } from './match_registration_service.js';
import { findRuleProblems, resolveFieldStates, type FieldDependency } from '../lib/match_form_engine.js';
import { MATCH_OPTION_CATALOGS, type OptionCatalog } from './match_config_engine.js';

/**
 * Creators Matches — any registered FFx Axis user can host their own match.
 *
 * Implemented as a thin ownership layer on top of the EXISTING match engine:
 *  - Every creator match is forced to `classification: 'creator'`, `createdByUid`
 *    and `ownerUid` = creator. It can never be placed in eSports / competitive.
 *  - Creators may only submit the admin-configured fields (see creator config).
 *  - Edit / status / result operations are owner-gated on the backend.
 *  - Registration, team locks, the 60-minute leave rule and results all reuse the
 *    existing match services unchanged.
 */

const LEGACY_CREATOR_CONFIG_DOC = 'creatorMatchConfig';
const CREATOR_CONFIG_CACHE_KEY = 'creator-matches:form-config:v2';

export interface CreatorOption {
  id: string;
  label: string;
  enabled: boolean;
  order: number;
  registrationType?: 'individual' | 'team';
  players?: number;
}
export interface CreatorFieldOption { value: string; label: string; order: number }
export interface CreatorFieldConfig {
  enabled: boolean;
  required: boolean;
  label?: string;
  description?: string;
  placeholder?: string;
  defaultValue?: string | number | boolean | string[];
}
export interface CreatorFieldDef {
  id: string;
  key: string;
  label: string;
  group?: string;
  description: string;
  placeholder: string;
  type: string;
  required: boolean;
  enabled: boolean;
  order: number;
  options: CreatorFieldOption[];
  defaultValue?: string | number | boolean | string[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  preventPast?: boolean;
  mapTo?: string;
  shared?: boolean;
}

export interface CreatorMatchConfig {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, CreatorFieldConfig>;
  /** Admin-defined dynamic form fields (form builder). */
  formFields?: CreatorFieldDef[];
  /** Shared, versioned match fields explicitly exposed to creator forms. */
  sharedFormFields?: CreatorFieldDef[];
  sharedFieldKeys?: string[];
  /** Admin-editable game configuration lists. */
  matchTypes?: CreatorOption[];
  maps?: CreatorOption[];
  gameModes?: CreatorOption[];
  teamModes?: CreatorOption[];
  maxPlayerOptions?: number[];
  /** Admin Match option groups enabled for creator matches. */
  matchSettings?: string[];
  /** Shared Admin Match option catalogs used to render those groups. */
  matchOptionCatalogs?: OptionCatalog[];
  allowedBannerMediaTypes?: ('image' | 'video')[];
  maxMediaSizeMb?: number;
  /** Conditional logic rules (shared engine). */
  conditionalRules?: import('../lib/match_form_engine.js').ConditionalRule[];
  /** Dependent option filters. */
  dependencies?: import('../lib/match_form_engine.js').FieldDependency[];
  /** keep hidden field values as draft (true) or drop them (false) */
  preserveHiddenValues?: boolean;
  requireApproval: boolean;
  maxMatchesPerCreator?: number;
}

/** Sensible default game-config lists (admin can edit/add/disable at any time). */
export const DEFAULT_MATCH_TYPES: CreatorOption[] = [
  { id: 'br', label: 'Battle Royale (BR)', enabled: true, order: 0 },
  { id: 'cs', label: 'Clash Squad (CS)', enabled: true, order: 1 },
  { id: 'lone_wolf', label: 'Lone Wolf', enabled: true, order: 2 },
  { id: 'craftland', label: 'Craftland', enabled: true, order: 3 },
  { id: 'custom', label: 'Custom', enabled: true, order: 4 },
];
export const DEFAULT_MAPS: CreatorOption[] = [
  { id: 'bermuda', label: 'Bermuda', enabled: true, order: 0 },
  { id: 'purgatory', label: 'Purgatory', enabled: true, order: 1 },
  { id: 'kalahari', label: 'Kalahari', enabled: true, order: 2 },
  { id: 'nexterra', label: 'Nexterra', enabled: true, order: 3 },
  { id: 'solara', label: 'Solara', enabled: true, order: 4 },
  { id: 'custom', label: 'Custom Map', enabled: true, order: 5 },
];
export const DEFAULT_GAME_MODES: CreatorOption[] = DEFAULT_MATCH_TYPES;
export const DEFAULT_TEAM_MODES: CreatorOption[] = [
  { id: 'solo', label: 'Solo', enabled: true, order: 0, registrationType: 'individual', players: 1 },
  { id: 'duo', label: 'Duo', enabled: true, order: 1, registrationType: 'team', players: 2 },
  { id: 'squad', label: 'Squad', enabled: true, order: 2, registrationType: 'team', players: 4 },
];
export const DEFAULT_MAX_PLAYER_OPTIONS = [20, 32, 48];
const CORE_MATCH_SETTING_KEYS = new Set(['gameMode', 'maps', 'team.mode']);
const CREATOR_MATCH_SETTING_KEYS = new Set([
  ...MATCH_OPTION_CATALOGS.filter((catalog) => !CORE_MATCH_SETTING_KEYS.has(catalog.key)).map((catalog) => catalog.key),
  'team.players',
  'team.minLevel',
  'team.spectators',
]);
export const DEFAULT_CREATOR_MATCH_SETTINGS = [...CREATOR_MATCH_SETTING_KEYS];

export const DEFAULT_CREATOR_FIELDS: Record<string, CreatorFieldConfig> = {
  title: { enabled: true, required: true, label: 'Match title' },
  description: { enabled: true, required: true, label: 'Description' },
  coverImageUrl: { enabled: true, required: false, label: 'Banner / cover image' },
  competitionType: { enabled: true, required: true, label: 'Match category' },
  matchType: { enabled: true, required: true, label: 'Game mode' },
  gameMode: { enabled: true, required: false, label: 'Match format' },
  map: { enabled: true, required: false, label: 'Map' },
  endTime: { enabled: true, required: false, label: 'End time' },
  timezone: { enabled: true, required: false, label: 'Time zone', defaultValue: 'Asia/Kathmandu' },
  teamMode: { enabled: true, required: false, label: 'Team mode' },
  registrationType: { enabled: true, required: true, label: 'Registration (Solo / Duo / Squad)' },
  maxPlayers: { enabled: true, required: false, label: 'Max players (Solo)' },
  maxTeams: { enabled: true, required: false, label: 'Max teams' },
  matchDate: { enabled: true, required: true, label: 'Match date' },
  startTime: { enabled: true, required: true, label: 'Start time' },
  registrationClosesAt: { enabled: true, required: false, label: 'Registration deadline' },
  rulesText: { enabled: true, required: false, label: 'Rules & instructions' },
  announcement: { enabled: true, required: false, label: 'Announcement' },
};

/**
 * Pure validation of a creator's match input against the admin config.
 * Returns an error-code+message if invalid, or null if OK.
 */
export function validateCreatorInput(
  config: CreatorMatchConfig,
  input: Record<string, unknown>,
  partial = false,
): { code: string; message: string } | null {
  const nonEmpty = (value: unknown) =>
    value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);
  const formFields = [...(config.formFields ?? []), ...(config.sharedFormFields ?? [])];
  const customValues = (input.customValues && typeof input.customValues === 'object' && !Array.isArray(input.customValues) ? input.customValues : {}) as Record<string, unknown>;
  const fieldValues: Record<string, unknown> = {
    ...input,
    ...(Array.isArray(input.maps) && input.maps.length > 0 ? { map: input.maps } : {}),
    ...customValues,
  };
  const states = resolveFieldStates(
    [
      ...Object.entries(config.fields).map(([key, field]) => ({ key, required: field.required, enabled: field.enabled })),
      ...formFields.map((field) => ({ key: field.key, required: field.required, enabled: field.enabled })),
    ],
    config.conditionalRules,
    fieldValues,
  );
  for (const key of Object.keys(config.fields)) {
    const f = config.fields[key];
    if (!f) continue;
    if (key === 'matchType' || key === 'gameMode' || key === 'teamMode' || key === 'registrationType' || key === 'maxPlayers') continue;
    const value = key === 'map' && Array.isArray(input.maps) && input.maps.length > 0
      ? input.maps
      : key === 'coverImageUrl' && (input.bannerMediaType === 'video' || input.videoUrl !== undefined)
        ? input.videoUrl
        : input[key];
    const empty = !nonEmpty(value) || (typeof value === 'string' && value.trim() === '');
    const state = states[key];
    if (f.enabled === false && nonEmpty(value)) {
      return { code: 'field_disabled', message: `The field "${key}" is not available for creator matches.` };
    }
    if (!state?.visible || !state.enabled) continue;
    if (state?.required && (!partial || value !== undefined) && empty) {
      return { code: 'field_required', message: `"${f.label ?? key}" is required.` };
    }
  }
  const type = String(input.competitionType ?? '').trim();
  if ((!partial || input.competitionType !== undefined) && !config.allowedTypes.includes(type)) {
    return { code: 'invalid_type', message: `Match type "${type}" is not allowed for creator matches.` };
  }
  const validateChoice = (key: string, value: unknown, options: CreatorOption[] | undefined, fallback: CreatorOption[]) => {
    if (value === undefined || value === '') return null;
    const allowed = (options ?? fallback).filter((option) => option.enabled !== false).map((option) => option.id);
    return allowed.includes(String(value)) ? null : { code: 'invalid_option', message: `Invalid ${key} selection.` };
  };
  const modeOptions = config.matchTypes ?? config.gameModes ?? DEFAULT_MATCH_TYPES;
  const selectedMode = input.matchType ?? input.gameMode;
  const modeFieldStates = [states.matchType, states.gameMode];
  const modeEnabled = modeFieldStates.some((state) => state?.visible !== false && state?.enabled !== false);
  const modeRequired = modeFieldStates.some(
    (state) => state?.visible !== false && state?.enabled !== false && state?.required === true,
  );
  const modeProvided = input.matchType !== undefined || input.gameMode !== undefined;
  const customMode = typeof input.customGameMode === 'string' ? input.customGameMode.trim() : '';
  if (!modeEnabled && (nonEmpty(input.matchType) || nonEmpty(input.gameMode) || nonEmpty(input.customGameMode))) {
    return { code: 'field_disabled', message: 'The game mode field is not available for creator matches.' };
  }
  if (modeEnabled && modeRequired && (!partial || modeProvided) && !nonEmpty(selectedMode)) {
    return { code: 'field_required', message: '"Game mode" is required.' };
  }
  if (modeProvided && selectedMode === 'custom' && !customMode) {
    return { code: 'field_required', message: '"Custom game mode" is required.' };
  }
  if (input.customGameMode !== undefined && !customMode) {
    return { code: 'field_required', message: '"Custom game mode" cannot be empty.' };
  }
  if ((!partial || modeProvided) && selectedMode !== 'custom' && customMode) {
    return { code: 'invalid_option', message: 'Custom game mode text is only allowed when Custom is selected.' };
  }
  const matchTypeError = validateChoice('game mode', selectedMode, modeOptions, DEFAULT_MATCH_TYPES);
  if (matchTypeError) return matchTypeError;
  const selectedMaps = Array.isArray(input.maps) && input.maps.length > 0 ? input.maps : input.map ? [input.map] : [];
  if (config.fields.map?.enabled === false && (nonEmpty(input.map) || nonEmpty(input.maps) || nonEmpty(input.customMapName))) {
    return { code: 'field_disabled', message: 'The map field is not available for creator matches.' };
  }
  for (const selectedMap of selectedMaps) {
    const mapError = validateChoice('map', selectedMap, config.maps, DEFAULT_MAPS);
    if (mapError) return mapError;
  }
  if (selectedMaps.includes('custom') && !String(input.customMapName ?? '').trim()) {
    return { code: 'field_required', message: '"Custom map name" is required.' };
  }
  if (input.customMapName && !selectedMaps.includes('custom')) {
    return { code: 'invalid_option', message: 'Custom map name is only allowed when Custom Map is selected.' };
  }
  const gameSettings = input.gameSettings && typeof input.gameSettings === 'object' && !Array.isArray(input.gameSettings)
    ? input.gameSettings as Record<string, unknown>
    : {};
  const allowedSettings = new Set(config.matchSettings ?? DEFAULT_CREATOR_MATCH_SETTINGS);
  const validateSetting = (key: string, value: unknown): { code: string; message: string } | null => {
    if (!nonEmpty(value)) return null;
    if (!allowedSettings.has(key)) {
      return { code: 'field_disabled', message: `The "${key}" setting is not available for creator matches.` };
    }
    if (key === 'team.players') {
      const n = Number(value);
      return Number.isInteger(n) && n >= 1 && n <= 60 ? null : { code: 'invalid_value', message: 'Players per team must be between 1 and 60.' };
    }
    if (key === 'team.minLevel' || key === 'team.spectators') {
      const n = Number(value);
      const max = key === 'team.minLevel' ? 100 : 200;
      return Number.isInteger(n) && n >= 0 && n <= max ? null : { code: 'invalid_value', message: `${key === 'team.minLevel' ? 'Minimum level' : 'Spectators'} must be between 0 and ${max}.` };
    }
    const catalog = MATCH_OPTION_CATALOGS.find((item) => item.key === key);
    if (!catalog) return { code: 'invalid_match_setting', message: `Unsupported match setting "${key}".` };
    if (key === 'team.presetMode') {
      return catalog.options.some((option) => option.value === value)
        ? null
        : { code: 'invalid_option', message: `Invalid ${catalog.label} selection.` };
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { code: 'invalid_value', message: `Invalid ${catalog.label} selection.` };
    }
    const choice = value as { kind?: unknown; value?: unknown };
    if (choice.kind === 'custom') {
      return catalog.allowCustom && typeof choice.value === 'string' && choice.value.trim()
        ? null
        : { code: 'invalid_option', message: `Custom ${catalog.label} must have a value.` };
    }
    if (choice.kind !== 'preset' || typeof choice.value !== 'string' ||
        !catalog.options.some((option) => option.value === choice.value && option.value !== 'custom')) {
      return { code: 'invalid_option', message: `Invalid ${catalog.label} selection.` };
    }
    return null;
  };
  const inspectSettings = (value: unknown, prefix = ''): { code: string; message: string } | null => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const settingKey = prefix ? `${prefix}.${key}` : key;
      const error = nested && typeof nested === 'object' && !Array.isArray(nested) && !('kind' in nested)
        ? inspectSettings(nested, settingKey)
        : validateSetting(settingKey, nested);
      if (error) return error;
    }
    return null;
  };
  const gameSettingsError = inspectSettings(gameSettings);
  if (gameSettingsError) return gameSettingsError;
  const teamModeOptions = config.teamModes ?? DEFAULT_TEAM_MODES;
  const selectedTeamModeId = typeof input.teamMode === 'string'
    ? input.teamMode
    : typeof input.registrationType === 'string'
      ? teamModeOptions.find((option) => (option.registrationType ?? (option.id === 'solo' ? 'individual' : 'team')) === input.registrationType)?.id
      : undefined;
  const teamFieldStates = [states.teamMode, states.registrationType];
  const teamFieldEnabled = teamFieldStates.some((state) => state?.visible !== false && state?.enabled !== false);
  const teamFieldRequired = teamFieldStates.some(
    (state) => state?.visible !== false && state?.enabled !== false && state?.required === true,
  );
  const teamModeProvided = input.teamMode !== undefined || input.registrationType !== undefined;
  if (!teamFieldEnabled && (nonEmpty(input.teamMode) || nonEmpty(input.registrationType))) {
    return { code: 'field_disabled', message: 'The team mode field is not available for creator matches.' };
  }
  if (teamFieldEnabled && teamFieldRequired && (!partial || teamModeProvided) && !nonEmpty(selectedTeamModeId)) {
    return { code: 'field_required', message: '"Team mode" is required.' };
  }
  const teamModeError = validateChoice('team mode', selectedTeamModeId, teamModeOptions, DEFAULT_TEAM_MODES);
  if (teamModeError) return teamModeError;
  const selectedTeamMode = teamModeOptions.find((option) => option.id === selectedTeamModeId);
  if (input.registrationType !== undefined && !selectedTeamMode) {
    return { code: 'invalid_registration_type', message: 'Registration type does not match an available team mode.' };
  }
  if (input.registrationType !== undefined && selectedTeamMode) {
    const expectedRegistration = selectedTeamMode.registrationType ?? (selectedTeamMode.id === 'solo' ? 'individual' : 'team');
    if (input.registrationType !== expectedRegistration) {
      return { code: 'invalid_registration_type', message: 'Registration type does not match the selected participation mode.' };
    }
  }
  const effectiveTeamMode = selectedTeamMode ?? (!partial ? teamModeOptions.find((option) => option.enabled !== false) : undefined);
  const effectiveRegistrationType = effectiveTeamMode
    ? effectiveTeamMode.registrationType ?? (effectiveTeamMode.id === 'solo' ? 'individual' : 'team')
    : input.registrationType;
  const maxPlayersState = states.maxPlayers;
  if (config.fields.maxPlayers?.enabled === false && nonEmpty(input.maxPlayers)) {
    return { code: 'field_disabled', message: 'The max player field is not available for creator matches.' };
  }
  const maxPlayerOptions = config.maxPlayerOptions ?? DEFAULT_MAX_PLAYER_OPTIONS;
  if (maxPlayersState?.visible && maxPlayersState.enabled) {
    if (effectiveRegistrationType === 'individual' && maxPlayersState.required &&
        (!partial || input.maxPlayers !== undefined) && !nonEmpty(input.maxPlayers)) {
      return { code: 'field_required', message: '"Max players" is required for Solo matches.' };
    }
    if (nonEmpty(input.maxPlayers) && effectiveRegistrationType !== 'individual') {
      return { code: 'invalid_option', message: 'Max player limits are only available for Solo matches. Use Max teams for Duo or Squad.' };
    }
    if (nonEmpty(input.maxPlayers) && !maxPlayerOptions.includes(Number(input.maxPlayers))) {
      return { code: 'invalid_option', message: 'Choose one of the configured maximum player limits.' };
    }
  }
  const enabledModes = modeOptions.filter((option) => option.enabled !== false).map((option) => option.id);
  const builtInOptions: Record<string, string[]> = {
    competitionType: config.allowedTypes,
    matchType: enabledModes,
    map: (config.maps ?? DEFAULT_MAPS).filter((option) => option.enabled !== false).map((option) => option.id),
    gameMode: enabledModes,
    teamMode: (config.teamModes ?? DEFAULT_TEAM_MODES).filter((option) => option.enabled !== false).map((option) => option.id),
    registrationType: ['individual', 'team'],
    maxPlayers: maxPlayerOptions.map(String),
  };
  const dependenciesByTarget = new Map<string, FieldDependency[]>();
  for (const dependency of config.dependencies ?? []) {
    dependenciesByTarget.set(dependency.targetField, [...(dependenciesByTarget.get(dependency.targetField) ?? []), dependency]);
  }
  for (const [targetKey, dependencies] of dependenciesByTarget) {
    const targetField = formFields.find((field) => field.key === targetKey);
    const targetOptions = targetField
      ? targetField.options.length > 0 ? targetField.options.map((option) => option.value) : undefined
      : builtInOptions[targetKey];
    if (!targetOptions?.length) continue;
    const targetValue = fieldValues[targetKey];
    if (!nonEmpty(targetValue)) continue;
    const allowed = new Set<string>();
    for (const dependency of dependencies) {
      const source = fieldValues[dependency.sourceField];
      const sourceValues = Array.isArray(source) ? source.map(String) : [String(source ?? '')];
      const triggerValues = Array.isArray(dependency.whenValue) ? dependency.whenValue.map(String) : [String(dependency.whenValue)];
      if (triggerValues.some((value) => sourceValues.includes(value))) dependency.allowed.forEach((value) => allowed.add(value));
    }
    if (allowed.size === 0) continue;
    const selectedValues = Array.isArray(targetValue) ? targetValue.map(String) : [String(targetValue)];
    if (selectedValues.some((value) => !allowed.has(value) || !targetOptions.includes(value))) {
      return { code: 'invalid_dependent_option', message: `Invalid option for "${targetField?.label ?? targetKey}".` };
    }
  }
  if (input.matchDate !== undefined && !isValidDateValue(input.matchDate)) {
    return { code: 'invalid_date', message: 'Match date must be a valid YYYY-MM-DD date.' };
  }
  if (input.startTime !== undefined && (typeof input.startTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime))) {
    return { code: 'invalid_time', message: 'Start time must be in HH:MM format.' };
  }
  if (input.endTime !== undefined && input.endTime !== '' && (typeof input.endTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.endTime))) {
    return { code: 'invalid_time', message: 'End time must be in HH:MM format.' };
  }
  if (input.timezone !== undefined && input.timezone !== '') {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: String(input.timezone) });
    } catch {
      return { code: 'invalid_timezone', message: 'Choose a valid IANA time zone.' };
    }
  }
  if (input.registrationClosesAt !== undefined) {
    const closeAt = input.registrationClosesAt;
    if (typeof closeAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(closeAt) || !isValidDateValue(closeAt.slice(0, 10))) {
      return { code: 'invalid_datetime', message: 'Registration deadline must be a valid date and time.' };
    }
  }
  if (input.matchDate !== undefined && input.startTime !== undefined) {
    const timezone = String(input.timezone ?? 'Asia/Kathmandu');
    const startAt = matchStartsAtMs({ matchDate: String(input.matchDate), startTime: String(input.startTime), timezone });
    if (startAt !== null && startAt <= Date.now()) {
      return { code: 'past_match_date', message: 'Match date and time must be in the future.' };
    }
    if (typeof input.registrationClosesAt === 'string') {
      const closeAt = input.registrationClosesAt;
      const closeTime = matchStartsAtMs({ matchDate: closeAt.slice(0, 10), startTime: closeAt.slice(11), timezone });
      if (closeTime !== null && startAt !== null && closeTime >= startAt) {
        return { code: 'invalid_registration_deadline', message: 'Registration must close before the match starts.' };
      }
    }
  }
  const bannerType = input.bannerMediaType === 'video' || (input.bannerMediaType === undefined && input.videoUrl !== undefined) ? 'video' : 'image';
  if (!(config.allowedBannerMediaTypes ?? ['image', 'video']).includes(bannerType)) {
    return { code: 'media_type_disabled', message: `The ${bannerType} banner option is not available.` };
  }
  for (const [field, expectedType] of [['coverImageUrl', 'image'], ['videoUrl', 'video']] as const) {
    const raw = input[field];
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    if (expectedType !== bannerType) {
      return { code: 'invalid_media_type', message: `The ${field} does not match the selected banner type.` };
    }
    if (!isAllowedMediaUrl(raw.trim())) {
      return { code: 'invalid_media_url', message: `Enter a valid HTTP(S) URL for ${field}.` };
    }
  }
  // Dynamic admin-defined form fields validation — respecting conditional rules.
  for (const f of formFields) {
    const s = states[f.key];
    const value = customValues[f.key];
    const empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
    if (f.enabled === false && nonEmpty(value)) {
      return { code: 'field_disabled', message: `The field "${f.label}" is not available.` };
    }
    // Hidden / disabled (by rule or config) → skip validation (and don't require it).
    if (!s || !s.visible || !s.enabled) continue;
    if (f.enabled === false) continue;
    if (s.required && (!partial || Object.prototype.hasOwnProperty.call(customValues, f.key)) && empty) {
      return { code: 'field_required', message: `"${f.label}" is required.` };
    }
    if (empty) continue;
    // Selection-type fields must use one of the configured options.
    const optValues = (f.options ?? []).map((o) => o.value);
    if (f.type === 'select' || f.type === 'single_choice') {
      if (!optValues.includes(String(value))) {
        return { code: 'invalid_option', message: `Invalid selection for "${f.label}".` };
      }
    }
    if (f.type === 'multi_choice') {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !optValues.includes(v))) {
        return { code: 'invalid_option', message: `Invalid selection for "${f.label}".` };
      }
    }
    if (f.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      return { code: 'invalid_number', message: `"${f.label}" must be a number.` };
    }
    if (f.type === 'number' && f.min !== undefined && Number(value) < f.min) {
      return { code: 'out_of_range', message: `"${f.label}" must be at least ${f.min}.` };
    }
    if (f.type === 'number' && f.max !== undefined && Number(value) > f.max) {
      return { code: 'out_of_range', message: `"${f.label}" must be at most ${f.max}.` };
    }
    if ((f.type === 'text' || f.type === 'textarea' || f.type === 'url' || f.type === 'image_url' || f.type === 'video_url') && typeof value !== 'string') {
      return { code: 'invalid_value', message: `"${f.label}" must be text.` };
    }
    if (typeof value === 'string' && f.minLength !== undefined && value.length < f.minLength) {
      return { code: 'too_short', message: `"${f.label}" must have at least ${f.minLength} characters.` };
    }
    if (typeof value === 'string' && f.maxLength !== undefined && value.length > f.maxLength) {
      return { code: 'too_long', message: `"${f.label}" must have at most ${f.maxLength} characters.` };
    }
    if (f.type === 'toggle' && typeof value !== 'boolean') {
      return { code: 'invalid_value', message: `"${f.label}" must be a yes/no value.` };
    }
    if ((f.type === 'url' || f.type === 'image_url' || f.type === 'image_upload' || f.type === 'video_url' || f.type === 'video_upload') &&
        (typeof value !== 'string' || !isAllowedMediaUrl(value))) {
      return { code: 'invalid_media_url', message: `"${f.label}" must be a valid HTTP(S) media URL.` };
    }
    if (f.type === 'date' && !isValidDateValue(value)) {
      return { code: 'invalid_date', message: `"${f.label}" must be a valid date (YYYY-MM-DD).` };
    }
    if (f.type === 'time' && (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) {
      return { code: 'invalid_time', message: `"${f.label}" must be a valid time (HH:MM).` };
    }
    if (f.type === 'datetime' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) || !isValidDateValue(value.slice(0, 10)))) {
      return { code: 'invalid_datetime', message: `"${f.label}" must be a valid date and time.` };
    }
    if (f.preventPast && (f.type === 'date' || f.type === 'datetime')) {
      const dateValue = f.type === 'date' ? String(value) : String(value).slice(0, 10);
      const timeValue = f.type === 'date' ? '23:59' : String(value).slice(11);
      const selectedAt = matchStartsAtMs({ matchDate: dateValue, startTime: timeValue, timezone: String(input.timezone ?? 'Asia/Kathmandu') });
      if (selectedAt !== null && selectedAt < Date.now()) {
        return { code: 'past_date', message: `"${f.label}" must not be in the past.` };
      }
    }
  }
  return null;
}

function sanitizeCustomValues(config: CreatorMatchConfig, value: unknown, context: Record<string, unknown> = {}): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const submitted = value as Record<string, unknown>;
  const activeFields = [...(config.formFields ?? []), ...(config.sharedFormFields ?? [])].filter((field) => field.enabled !== false);
  const states = resolveFieldStates(
    activeFields.map((field) => ({ key: field.key, required: field.required, enabled: field.enabled })),
    config.conditionalRules,
    { ...context, ...submitted },
  );
  return Object.fromEntries(Object.entries(submitted).filter(([key]) => {
    if (!activeFields.some((field) => field.key === key)) return false;
    const state = states[key];
    return config.preserveHiddenValues === true || (state?.visible !== false && state?.enabled !== false);
  }));
}

function isAllowedMediaUrl(value: string): boolean {
  if (/^\/uploads\/[a-z0-9/_-]+\.[a-z0-9]{2,8}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function isValidDateValue(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

function creatorChoiceGroup(source: Record<string, unknown>, keys: string[]): Record<string, ConfigChoice | null> {
  return Object.fromEntries(keys.map((key) => [
    key,
    source[key] == null ? null : MatchConfigChoiceSchema.parse(source[key]),
  ]));
}

export function mapSharedCreatorFields(data: Record<string, unknown>, legacyFields: CreatorFieldDef[] = []): CreatorFieldDef[] {
  const sections = new Map(
    (Array.isArray(data.sections) ? data.sections : [])
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((section) => [String(section.id ?? ''), section]),
  );
  const legacyKeys = new Set(legacyFields.map((field) => field.key));
  const typeMap: Record<string, string> = {
    short_text: 'text',
    long_text: 'textarea',
    number: 'number',
    yes_no: 'toggle',
    dropdown: 'select',
    multi_select: 'multi_choice',
    date: 'date',
    time: 'time',
    datetime: 'datetime',
    url: 'url',
    image: 'image_url',
    video: 'video_url',
  };
  return (Array.isArray(data.fields) ? data.fields : [])
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .filter((field) => Array.isArray(field.audience) && field.audience.includes('creator'))
    .map((field) => {
      const id = String(field.id ?? '');
      const section = sections.get(String(field.sectionId ?? ''));
      const rawOptions = Array.isArray(field.options) ? field.options : [];
      const options = rawOptions.filter((option): option is string => typeof option === 'string').map((value, order) => ({ value, label: value, order }));
      return {
        id,
        key: id,
        label: String(field.label ?? id),
        group: typeof section?.title === 'string' ? section.title : undefined,
        description: String(field.description ?? ''),
        placeholder: '',
        type: typeMap[String(field.type ?? 'short_text')] ?? 'text',
        required: field.required === true,
        enabled: field.visible !== false && section?.isActive !== false,
        order: typeof field.order === 'number' ? field.order : 0,
        options,
        ...(field.defaultValue !== undefined && field.defaultValue !== null ? { defaultValue: field.defaultValue as CreatorFieldDef['defaultValue'] } : {}),
        shared: true,
      };
    })
    .filter((field) => !legacyKeys.has(field.key) && !CREATOR_FORM_FIELDS.includes(field.key as (typeof CREATOR_FORM_FIELDS)[number]) && field.key !== 'videoUrl');
}

export async function getCreatorMatchConfig(): Promise<CreatorMatchConfig> {
  return cached(CREATOR_CONFIG_CACHE_KEY, { ttl: TTL.SHORT }, async () => {
    const [sharedSettings, sharedDefinitions] = await Promise.all([
      db().collection(MATCH.settings).doc('current').get(),
      db().collection(MATCH.fieldDefs).doc('current').get(),
    ]);
    let d = (sharedSettings.data()?.creatorMatchPolicy ?? {}) as Record<string, unknown>;
    if (!sharedSettings.exists || !sharedSettings.data()?.creatorMatchPolicy) {
      const legacy = await db().collection('matchSettings').doc(LEGACY_CREATOR_CONFIG_DOC).get();
      d = (legacy.exists ? legacy.data() : {}) ?? {};
    }
    const legacyFields = Array.isArray(d.formFields) ? d.formFields as CreatorFieldDef[] : [];
    const sharedFormFields = mapSharedCreatorFields(sharedDefinitions.data() ?? {}, legacyFields);
    const configuredBuiltInFields =
      d.fields && typeof d.fields === 'object' && !Array.isArray(d.fields)
        ? d.fields as Record<string, CreatorFieldConfig>
        : {};
    const builtInFields = { ...DEFAULT_CREATOR_FIELDS, ...configuredBuiltInFields };
    const creatorFieldDefinitions = [
      ...Object.entries(builtInFields).map(([key, field]) => ({ key, enabled: field.enabled, required: field.required })),
      ...legacyFields.map((field) => ({ key: field.key, enabled: field.enabled, required: field.required })),
      ...sharedFormFields.map((field) => ({ key: field.key, enabled: field.enabled, required: field.required })),
    ];
    const knownCreatorFields = new Set(creatorFieldDefinitions.map((field) => field.key));
    const conditionalRules = (Array.isArray(d.conditionalRules) ? d.conditionalRules : [])
      .filter((rule) => findRuleProblems(creatorFieldDefinitions, [rule], []).length === 0);
    const dependencies = (Array.isArray(d.dependencies) ? d.dependencies as NonNullable<CreatorMatchConfig['dependencies']> : [])
      .filter((dependency) => knownCreatorFields.has(dependency.sourceField) && knownCreatorFields.has(dependency.targetField) && dependency.sourceField !== dependency.targetField);
    const sortOpts = (list: unknown, fallback: CreatorOption[]): CreatorOption[] => {
      if (!Array.isArray(list)) return fallback;
      return (list as CreatorOption[]).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    };
    const configuredMaps = sortOpts(d.maps, DEFAULT_MAPS);
    const mapOptions = configuredMaps.some((option) => option.id === 'custom')
      ? configuredMaps
      : [...configuredMaps, { id: 'custom', label: 'Custom Map', enabled: true, order: configuredMaps.length }];
    const rawModeOptions = Array.isArray(d.matchTypes) ? d.matchTypes : Array.isArray(d.gameModes) ? d.gameModes : undefined;
    const configuredModeOptions = sortOpts(rawModeOptions, DEFAULT_MATCH_TYPES);
    const modeOptions = configuredModeOptions.some((option) => option.id === 'custom')
      ? configuredModeOptions
      : [...configuredModeOptions, { id: 'custom', label: 'Custom', enabled: true, order: configuredModeOptions.length }];
    return {
      enabled: d.enabled !== false,
      allowedTypes: Array.isArray(d.allowedTypes) ? d.allowedTypes : ['fun', 'giveaway'],
      fields: builtInFields,
      formFields: legacyFields,
      sharedFormFields,
      sharedFieldKeys: sharedFormFields.map((field) => field.key),
      matchTypes: modeOptions,
      maps: mapOptions,
      gameModes: modeOptions,
      teamModes: sortOpts(d.teamModes, DEFAULT_TEAM_MODES),
      maxPlayerOptions: (() => {
        const options = Array.isArray(d.maxPlayerOptions)
          ? d.maxPlayerOptions.filter((value): value is number => Number.isInteger(value) && value > 0 && value <= 10000)
          : DEFAULT_MAX_PLAYER_OPTIONS;
        const uniqueOptions = [...new Set(options)];
        return uniqueOptions.length > 0 ? uniqueOptions : DEFAULT_MAX_PLAYER_OPTIONS;
      })(),
      matchSettings: (() => {
        const values = Array.isArray(d.matchSettings)
          ? d.matchSettings.filter((value): value is string => typeof value === 'string' && CREATOR_MATCH_SETTING_KEYS.has(value))
          : DEFAULT_CREATOR_MATCH_SETTINGS;
        return [...new Set(values)];
      })(),
      matchOptionCatalogs: MATCH_OPTION_CATALOGS,
      allowedBannerMediaTypes: Array.isArray(d.allowedBannerMediaTypes) ? d.allowedBannerMediaTypes : ['image', 'video'],
      maxMediaSizeMb: typeof d.maxMediaSizeMb === 'number' ? d.maxMediaSizeMb : 25,
      conditionalRules,
      dependencies,
      preserveHiddenValues: d.preserveHiddenValues === true,
      requireApproval: d.requireApproval === true,
      maxMatchesPerCreator: typeof d.maxMatchesPerCreator === 'number' ? d.maxMatchesPerCreator : 0,
    };
  });
}

export async function setCreatorMatchConfig(patch: Partial<CreatorMatchConfig>): Promise<CreatorMatchConfig> {
  const current = await getCreatorMatchConfig();
  const next = {
    ...current,
    ...patch,
    fields: { ...current.fields, ...(patch.fields ?? {}) },
  };
  if (patch.matchSettings?.some((key) => !CREATOR_MATCH_SETTING_KEYS.has(key))) {
    throw new ApiError(400, 'invalid_match_setting', 'One or more creator match settings are not supported.');
  }
  const ruleProblems = findRuleProblems(
    [
      ...Object.entries(next.fields).map(([key, field]) => ({ key, enabled: field.enabled, required: field.required })),
      ...(next.formFields ?? []).map((field) => ({ key: field.key, enabled: field.enabled, required: field.required })),
      ...(next.sharedFormFields ?? []).map((field) => ({ key: field.key, enabled: field.enabled, required: field.required })),
    ],
    next.conditionalRules,
    next.dependencies,
  );
  if (ruleProblems.length > 0) {
    throw new ApiError(400, 'invalid_form_rules', ruleProblems[0]!);
  }
  const ref = db().collection(MATCH.settings).doc('current');
  const { sharedFormFields: _sharedFormFields, sharedFieldKeys: _sharedFieldKeys, matchOptionCatalogs: _matchOptionCatalogs, ...persistedPolicy } = next;
  await ref.set({
    creatorMatchPolicy: persistedPolicy,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  await invalidateKey(CREATOR_CONFIG_CACHE_KEY);
  return getCreatorMatchConfig();
}

/** Per-user creation permission (admin can disable a user). */
export async function isCreatorAllowed(uid: string): Promise<boolean> {
  const doc = await db().collection('users').doc(uid).get().catch(() => null);
  if (!doc?.exists) return false;
  const d = doc.data() ?? {};
  if (d.isActive === false || d.banned === true) return false;
  if (d.creatorMatchesDisabled === true) return false;
  return true;
}

export async function setCreatorPermission(uid: string, allowed: boolean): Promise<void> {
  const ref = db().collection('users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'user_not_found', 'User not found');
  await ref.update({ creatorMatchesDisabled: !allowed, updatedAt: FieldValue.serverTimestamp() });
}

/** Asserts the actor owns the creator match (or is an admin). */
export async function assertCreatorOwnsMatch(actor: { uid: string; role?: string }, matchId: string): Promise<MatchView> {
  const match = await getMatchView(matchId);
  if (!match) throw new ApiError(404, 'match_not_found', 'Match not found');
  const raw = (match as unknown as { createdByUid?: string; ownerUid?: string; classification?: string });
  const isCreatorMatch = raw.classification === 'creator';
  if (!isCreatorMatch) {
    if (actor.role === 'admin') return match;
    throw new ApiError(403, 'forbidden', 'Only the match creator or an admin can manage this match.');
  }
  const owner = raw.ownerUid || raw.createdByUid || '';
  if (actor.uid !== owner && actor.role !== 'admin') {
    throw new ApiError(403, 'not_match_owner', 'You can only manage matches you created.');
  }
  return match;
}

/**
 * Creates a creator-owned match. The backend FORCES classification='creator'
 * and ignores any attempt by the creator to pick eSports/competitive categories.
 */
export async function createCreatorMatch(
  creatorUid: string,
  input: Record<string, unknown>,
): Promise<MatchView> {
  const config = await getCreatorMatchConfig();
  if (!config.enabled) {
    throw new ApiError(403, 'creator_matches_disabled', 'Creator match creation is currently disabled.');
  }
  if (!(await isCreatorAllowed(creatorUid))) {
    throw new ApiError(403, 'creator_matches_disabled', 'You are not allowed to create matches.');
  }
  // Enforce admin-configured fields: drop fields admin disabled; require required ones.
  const vErr = validateCreatorInput(config, input);
  if (vErr) throw new ApiError(400, vErr.code, vErr.message);
  const competitionType = String(input.competitionType ?? '').trim();

  const teamModeOptions = config.teamModes ?? DEFAULT_TEAM_MODES;
  const teamMode = String(
    input.teamMode ??
      teamModeOptions.find((option) =>
        input.registrationType !== undefined &&
        (option.registrationType ?? (option.id === 'solo' ? 'individual' : 'team')) === input.registrationType,
      )?.id ??
      teamModeOptions.find((option) => option.enabled !== false)?.id ??
      'squad',
  );
  const selectedTeamMode = teamModeOptions.find((option) => option.id === teamMode);
  const registrationType = selectedTeamMode?.registrationType ?? (teamMode === 'solo' ? 'individual' : 'team');
  const teamPlayers = selectedTeamMode?.players ?? (teamMode === 'duo' ? 2 : teamMode === 'solo' ? 1 : 4);
  const submittedGameSettings = input.gameSettings && typeof input.gameSettings === 'object' && !Array.isArray(input.gameSettings)
    ? input.gameSettings as Record<string, unknown>
    : {};
  const submittedTeamSettings = submittedGameSettings.team && typeof submittedGameSettings.team === 'object'
    ? submittedGameSettings.team as Record<string, unknown>
    : {};
  const selectedMode = String(input.matchType ?? input.gameMode ?? '');
  const selectedModeOption = (config.matchTypes ?? config.gameModes ?? DEFAULT_MATCH_TYPES).find((option) => option.id === selectedMode);
  const nativeGameModes: Record<string, string> = {
    br: 'battle_royale',
    battle_royale: 'battle_royale',
    cs: 'clash_squad',
    clash_squad: 'clash_squad',
    lone_wolf: 'lone_wolf',
    craftland: 'craftland',
    custom: 'custom',
  };
  const nativeGameMode = nativeGameModes[selectedMode] ?? 'custom';
  const nativeTeamModes = new Set(['solo', 'duo', 'squad', 'custom']);
  const nativeMaps = new Set(['bermuda', 'nexterra', 'purgatory', 'kalahari', 'solara', 'custom']);
  const selectedMaps = Array.isArray(input.maps) && input.maps.length > 0 ? input.maps.map(String) : input.map ? [String(input.map)] : [];
  const mapOptions = config.maps ?? DEFAULT_MAPS;
  const persistedMaps = selectedMaps.map((value) => {
    const option = mapOptions.find((item) => item.id === value);
    return {
      value: nativeMaps.has(value) ? value : 'custom',
      custom: value === 'custom' ? String(input.customMapName ?? '') : nativeMaps.has(value) ? '' : option?.label ?? value,
    };
  });
  const gameSettingsGroup = (key: string) =>
    submittedGameSettings[key] && typeof submittedGameSettings[key] === 'object'
      ? submittedGameSettings[key] as Record<string, unknown>
      : {};
  const gameplaySettings = gameSettingsGroup('gameplay');
  const ruleSettings = gameSettingsGroup('rules');
  const eventSettings = gameSettingsGroup('event');

  const schedule = {
    matchDate: input.matchDate ? String(input.matchDate) : null,
    startTime: String(input.startTime ?? ''),
    endTime: String(input.endTime ?? ''),
    timezone: String(input.timezone ?? config.fields.timezone?.defaultValue ?? 'Asia/Kathmandu'),
  };

  const status = config.requireApproval ? 'draft' : 'active';

  const bannerMediaType = input.bannerMediaType === 'video' ? 'video' : 'image';
  const createInput = {
    title: String(input.title ?? 'Creator Match').trim(),
    description: String(input.description ?? ''),
    coverImageUrl: String(input.coverImageUrl ?? ''),
    galleryUrls: [],
    videoUrl: bannerMediaType === 'video' ? String(input.videoUrl ?? '') : '',
    categoryId: 'creator',
    categoryName: 'Creators Matches',
    competitionType,
    classification: 'creator',
    schedule,
    registrationType,
    maxPlayers: input.maxPlayers != null ? Number(input.maxPlayers) : null,
    approvalMode: 'auto',
    capacity: {
      unlimitedRegistrations: input.maxTeams == null,
      maxRegisteredTeams: input.maxTeams != null ? Number(input.maxTeams) : null,
      roomCapacity: null,
      waitlist: false,
      registrationOpensAt: null,
      registrationClosesAt: input.registrationClosesAt ? String(input.registrationClosesAt) : null,
      allowCancel: true,
    },
    eligibility: { allTeams: true, categoryIds: [], minTeamMembers: null, maxTeamMembers: null, requireFreeFireProfile: false, customRequirements: '' },
    rulesText: String(input.rulesText ?? ''),
    status,
    visibility: 'public',
    logoUrl: '',
    featured: false,
    featuredOrder: 0,
    announcements: input.announcement ? [{ id: 'creator', title: 'Announcement', body: String(input.announcement), pinned: true }] : [],
    registrationEnabled: true,
    config: {
      gameMode: {
        value: nativeGameMode,
        custom: nativeGameMode === 'custom'
          ? String(input.customGameMode ?? (selectedMode === 'custom' ? '' : selectedModeOption?.label ?? selectedMode))
          : '',
      },
      maps: persistedMaps,
      team: {
        mode: nativeTeamModes.has(teamMode) ? teamMode : 'custom',
        customMode: nativeTeamModes.has(teamMode) ? '' : selectedTeamMode?.label ?? teamMode,
        players: Number(submittedTeamSettings.players ?? teamPlayers),
        minLevel: submittedTeamSettings.minLevel == null ? null : Number(submittedTeamSettings.minLevel),
        spectators: submittedTeamSettings.spectators == null ? null : Number(submittedTeamSettings.spectators),
        presetMode: String(submittedTeamSettings.presetMode ?? 'classic'),
      },
      gameplay: creatorChoiceGroup(gameplaySettings, ['movementSpeed', 'hp', 'jumpHeight', 'ep', 'revival', 'supplyGadget', 'ammoLimit']),
      rules: creatorChoiceGroup(ruleSettings, ['warChest', 'loadout', 'friendlyFire', 'headshot', 'gunAttributes', 'genericEnemyOutfit', 'inGameMission', 'preciseAim', 'inMatchQuests']),
      characterSkills: submittedGameSettings.characterSkills == null ? null : MatchConfigChoiceSchema.parse(submittedGameSettings.characterSkills),
      voice: submittedGameSettings.voice == null ? null : MatchConfigChoiceSchema.parse(submittedGameSettings.voice),
      environment: submittedGameSettings.environment == null ? null : MatchConfigChoiceSchema.parse(submittedGameSettings.environment),
      event: creatorChoiceGroup(eventSettings, ['eventGameplay', 'airdrop', 'quitOutPenalty', 'zoneShrinkSpeed', 'vehicles', 'outOfZoneDamage', 'highTierLootZone', 'movingSafeZone', 'deathSpectate', 'switchPositions', 'blockEmulators']),
      customGameMode: String(input.customGameMode ?? ''),
      map: selectedMaps[0] ?? '',
      teamMode,
      bannerMediaType,
    },
    // Executor validates customValues against the ADMIN field definitions; the
    // creator's admin-defined dynamic values are written separately after creation.
    customValues: {},
  };

  const creatorContext: CreatorMatchCreationContext = {
    creatorName: await displayName(creatorUid),
    creatorFormSnapshot: {
      fields: [...(config.formFields ?? []), ...(config.sharedFormFields ?? [])],
      builtInFields: config.fields,
      matchTypes: config.matchTypes ?? DEFAULT_MATCH_TYPES,
      maps: config.maps ?? DEFAULT_MAPS,
      gameModes: config.matchTypes ?? config.gameModes ?? DEFAULT_GAME_MODES,
      teamModes: config.teamModes ?? DEFAULT_TEAM_MODES,
      maxPlayerOptions: config.maxPlayerOptions ?? DEFAULT_MAX_PLAYER_OPTIONS,
      matchSettings: config.matchSettings ?? DEFAULT_CREATOR_MATCH_SETTINGS,
      allowedTypes: config.allowedTypes,
    },
    customValues: sanitizeCustomValues(config, input.customValues, input),
    maxMatchesPerCreator: config.maxMatchesPerCreator ?? 0,
  };
  const match = await createMatch(
    { uid: creatorUid, role: 'user' },
    { ...createInput, classification: 'creator' } as unknown as CreateMatchInput,
    creatorContext,
  );
  return match;
}

async function displayName(uid: string): Promise<string> {
  const doc = await db().collection('users').doc(uid).get().catch(() => null);
  const d = doc?.data() ?? {};
  return String(d.username || d.realName || 'Player');
}

/** Update a creator-owned match (owner-only, admin-allowed fields only). */
export async function updateCreatorMatch(creatorUid: string, matchId: string, input: Record<string, unknown>): Promise<MatchView> {
  const existingMatch = await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const config = await getCreatorMatchConfig();
  if (input.customGameMode !== undefined && input.matchType === undefined && input.gameMode === undefined) {
    const matchConfig = (existingMatch as unknown as { config?: Record<string, unknown> }).config ?? {};
    if ((matchConfig.matchType ?? matchConfig.gameMode) !== 'custom') {
      throw new ApiError(400, 'invalid_option', 'Custom game mode text is only allowed when Custom is selected.');
    }
  }
  const validationError = validateCreatorInput(config, input, true);
  if (validationError) throw new ApiError(400, validationError.code, validationError.message);
  if (input.matchDate !== undefined || input.startTime !== undefined || input.timezone !== undefined) {
    const schedule = existingMatch.schedule;
    const startAt = matchStartsAtMs({
      matchDate: input.matchDate === undefined ? schedule.matchDate : String(input.matchDate),
      startTime: input.startTime === undefined ? schedule.startTime : String(input.startTime),
      timezone: input.timezone === undefined ? schedule.timezone : String(input.timezone),
    });
    if (startAt !== null && startAt <= Date.now()) {
      throw new ApiError(400, 'past_match_date', 'Match date and time must be in the future.');
    }
  }
  if (input.registrationClosesAt !== undefined) {
    const closeAt = String(input.registrationClosesAt);
    const schedule = existingMatch.schedule;
    const timezone = String(input.timezone ?? schedule.timezone ?? 'Asia/Kathmandu');
    const closeTime = matchStartsAtMs({ matchDate: closeAt.slice(0, 10), startTime: closeAt.slice(11), timezone });
    const startAt = matchStartsAtMs({
      matchDate: input.matchDate === undefined ? schedule.matchDate : String(input.matchDate),
      startTime: input.startTime === undefined ? schedule.startTime : String(input.startTime),
      timezone: input.timezone === undefined ? schedule.timezone : String(input.timezone),
    });
    if (closeTime !== null && closeTime <= Date.now()) {
      throw new ApiError(400, 'past_registration_deadline', 'Registration deadline must be in the future.');
    }
    if (closeTime !== null && startAt !== null && closeTime >= startAt) {
      throw new ApiError(400, 'invalid_registration_deadline', 'Registration must close before the match starts.');
    }
  }
  const patch: Record<string, unknown> = {};
  const setIf = (key: string, target: string, transform?: (v: unknown) => unknown) => {
    if (input[key] === undefined) return;
    if (config.fields[key]?.enabled === false) {
      throw new ApiError(400, 'field_disabled', `The field "${key}" is not available for creator matches.`);
    }
    patch[target] = transform ? transform(input[key]) : input[key];
  };
  setIf('title', 'title');
  setIf('description', 'description');
  setIf('coverImageUrl', 'coverImageUrl');
  setIf('rulesText', 'rulesText');
  if (input.videoUrl !== undefined) {
    if (config.fields.coverImageUrl?.enabled === false) {
      throw new ApiError(400, 'field_disabled', 'The banner field is not available for creator matches.');
    }
    patch.videoUrl = input.videoUrl;
  }
  if (input.customValues !== undefined) {
    const currentValues = (existingMatch as unknown as { customValues?: Record<string, unknown> }).customValues ?? {};
    patch.customValues = { ...currentValues, ...sanitizeCustomValues(config, input.customValues, input) };
  }
  if (
    input.matchType !== undefined || input.gameMode !== undefined || input.customGameMode !== undefined ||
    input.map !== undefined || input.maps !== undefined || input.customMapName !== undefined ||
    input.gameSettings !== undefined || input.bannerMediaType !== undefined || input.coverImageUrl !== undefined || input.videoUrl !== undefined
  ) {
    const m = await getMatchView(matchId);
    const existingConfig = (m as unknown as { config?: Record<string, unknown> }).config ?? {};
    const nextConfig: Record<string, unknown> = { ...existingConfig };
    const selectedMode = String(input.matchType ?? input.gameMode ?? existingConfig.matchType ?? existingConfig.gameMode ?? '');
    if (input.matchType !== undefined || input.gameMode !== undefined || input.customGameMode !== undefined) {
      const option = (config.matchTypes ?? config.gameModes ?? DEFAULT_MATCH_TYPES).find((item) => item.id === selectedMode);
      const nativeModes: Record<string, string> = { br: 'battle_royale', battle_royale: 'battle_royale', cs: 'clash_squad', clash_squad: 'clash_squad', lone_wolf: 'lone_wolf', craftland: 'craftland', custom: 'custom' };
      const value = nativeModes[selectedMode] ?? 'custom';
      nextConfig.gameMode = {
        value,
        custom: value === 'custom' ? String(input.customGameMode ?? (selectedMode === 'custom' ? '' : option?.label ?? selectedMode)) : '',
      };
      nextConfig.matchType = selectedMode;
      nextConfig.customGameMode = String(input.customGameMode ?? '');
    }
    if (input.maps !== undefined || input.map !== undefined) {
      const selectedMaps = Array.isArray(input.maps) && input.maps.length > 0 ? input.maps.map(String) : input.map ? [String(input.map)] : [];
      const mapOptions = config.maps ?? DEFAULT_MAPS;
      const validNativeMaps = new Set(['bermuda', 'nexterra', 'purgatory', 'kalahari', 'solara', 'custom']);
      nextConfig.maps = selectedMaps.map((value) => ({
        value: validNativeMaps.has(value) ? value : 'custom',
        custom: value === 'custom' ? String(input.customMapName ?? '') : validNativeMaps.has(value) ? '' : mapOptions.find((item) => item.id === value)?.label ?? value,
      }));
      nextConfig.map = selectedMaps[0] ?? '';
    }
    if (input.gameSettings && typeof input.gameSettings === 'object' && !Array.isArray(input.gameSettings)) {
      const settings = input.gameSettings as Record<string, unknown>;
      for (const group of ['team', 'gameplay', 'rules', 'event']) {
        const values = settings[group];
        if (values && typeof values === 'object' && !Array.isArray(values)) {
          nextConfig[group] = {
            ...((existingConfig[group] as Record<string, unknown> | undefined) ?? {}),
            ...(values as Record<string, unknown>),
          };
        }
      }
      for (const key of ['characterSkills', 'voice', 'environment']) {
        if (settings[key] !== undefined) nextConfig[key] = settings[key];
      }
    }
    if (input.bannerMediaType !== undefined || input.videoUrl !== undefined || input.coverImageUrl !== undefined) {
      nextConfig.bannerMediaType = input.bannerMediaType ?? (input.videoUrl !== undefined ? 'video' : 'image');
    }
    patch.config = nextConfig;
  }
  if (input.competitionType !== undefined) {
    if (!config.allowedTypes.includes(String(input.competitionType))) {
      throw new ApiError(400, 'invalid_type', 'That match type is not allowed for creator matches.');
    }
    patch.competitionType = input.competitionType;
  }
  if (input.matchDate !== undefined || input.startTime !== undefined || input.endTime !== undefined || input.timezone !== undefined) {
    const m = await getMatchView(matchId);
    patch.schedule = {
      ...(m as unknown as { schedule?: Record<string, unknown> }).schedule,
      ...(input.matchDate !== undefined ? { matchDate: input.matchDate } : {}),
      ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
      ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
    };
  }
  if (Object.keys(patch).length === 0) {
    return (await getMatchView(matchId))!;
  }
  const match = await updateMatch({ uid: creatorUid, role: 'user' }, matchId, patch as never);
  return match;
}

/** Creator sets their match status (cancel / complete / archive) — owner only, with
 *  strict transition rules: can cancel only BEFORE start; an Expired match can never
 *  be cancelled/reactivated but can be finalised Successful. */
export async function setCreatorMatchStatus(creatorUid: string, matchId: string, status: 'cancelled' | 'success' | 'archived', reason = ''): Promise<MatchView> {
  const match = await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const current = String((match as unknown as { status?: string }).status ?? '');
  if (!['cancelled', 'success', 'archived'].includes(status)) {
    throw new ApiError(400, 'invalid_status', 'Creators can only cancel, complete or archive their match.');
  }
  if (status === 'cancelled') {
    if (current === 'expired') throw new ApiError(409, 'expired_cannot_cancel', 'An expired match cannot be cancelled.');
    if (current === 'success' || current === 'cancelled') throw new ApiError(409, 'final_status', 'This match is already finalised.');
    // Cancel only BEFORE the scheduled start time (server-authoritative).
    const sch = (match as unknown as { schedule?: { matchDate?: string | null; startTime?: string; timezone?: string } }).schedule ?? {};
    const startsAt = matchStartsAtMs({ matchDate: sch.matchDate ?? null, startTime: sch.startTime ?? '', timezone: sch.timezone });
    if (startsAt !== null && Date.now() >= startsAt) {
      throw new ApiError(409, 'start_passed', 'The match has started — it can no longer be cancelled.');
    }
    return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'cancelled', reason);
  }
  if (status === 'success') {
    if (current === 'cancelled') throw new ApiError(409, 'cancelled_final', 'A cancelled match cannot be completed.');
    // Both Ongoing (playing) and Expired can be finalised Successful.
    return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'success', reason);
  }
  // archive
  return setMatchStatus({ uid: creatorUid, role: 'user' }, matchId, 'archived', reason);
}

/** Creator publishes a result (winner team or custom title/description/image). */
export async function publishCreatorResult(
  creatorUid: string,
  matchId: string,
  input: MatchResultInput,
): Promise<unknown> {
  await assertCreatorOwnsMatch({ uid: creatorUid }, matchId);
  const actor: MatchActor = { uid: creatorUid, role: 'user' };
  await adminSaveResult(actor, matchId, input);
  return adminSetResultStatus(actor, matchId, 'publish', 'Published by creator');
}

export async function getCreatorResult(matchId: string) {
  return adminGetResult(matchId);
}

/** Creators' own matches (any status), newest first. */
export async function listCreatorMatches(creatorUid: string): Promise<MatchView[]> {
  const snap = await db()
    .collection(MATCH.matches)
    .where('ownerUid', '==', creatorUid)
    .get()
    .catch(() => null);
  const docs = snap?.docs ?? [];
  const ids = docs.map((d) => d.id);
  const views = await Promise.all(ids.map((id) => getMatchView(id).catch(() => null)));
  return views
    .filter((m): m is MatchView => Boolean(m))
    .sort((a, b) => String((b as unknown as { createdAt?: string }).createdAt ?? '').localeCompare(String((a as unknown as { createdAt?: string }).createdAt ?? '')));
}

export async function getCreatorMatchRegistrations(matchId: string) {
  return listMatchRegistrations(matchId);
}

/** Public Creator Matches listing for the dedicated section. */
export async function listPublicCreatorMatches(limit = 30): Promise<MatchView[]> {
  const { listPublicMatches } = await import('./match_service.js');
  // Public creator feed: active (upcoming), playing (ongoing), expired and success.
  const statuses = ['active', 'playing', 'expired', 'success'] as const;
  const pages = await Promise.all(
    statuses.map((status) => listPublicMatches({ status, limit } as never).catch(() => ({ matches: [] as MatchView[] }))),
  );
  const all = pages.flatMap((p) => p.matches ?? []);
  return all
    .filter((m) => String((m as unknown as { classification?: string }).classification) === 'creator')
    .sort((a, b) => String((b as unknown as { publishedAt?: string; createdAt?: string }).publishedAt ?? (b as unknown as { createdAt?: string }).createdAt ?? '').localeCompare(String((a as unknown as { publishedAt?: string; createdAt?: string }).publishedAt ?? (a as unknown as { createdAt?: string }).createdAt ?? '')));
}
