import { FieldValue } from 'firebase-admin/firestore';

import { ApiError } from '../lib/errors.js';
import { cached, invalidateKey, TTL } from '../lib/cache.js';
import {
  MATCH,
  db,
  matchStartsAtMs,
  type MatchActor,
} from './match_common.js';
import { CREATOR_FORM_FIELDS, type CreateMatchInput, type MatchResultInput } from '../schemas/match_schemas.js';
import { adminSaveResult, adminSetResultStatus, adminGetResult } from './match_result_report_service.js';
import { createMatch, getMatchView, setMatchStatus, updateMatch, type CreatorMatchCreationContext, type MatchView } from './match_service.js';
import { listMatchRegistrations } from './match_registration_service.js';
import { findRuleProblems, resolveFieldStates, type FieldDependency } from '../lib/match_form_engine.js';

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
];
export const DEFAULT_GAME_MODES: CreatorOption[] = DEFAULT_MATCH_TYPES;
export const DEFAULT_TEAM_MODES: CreatorOption[] = [
  { id: 'solo', label: 'Solo', enabled: true, order: 0, registrationType: 'individual', players: 1 },
  { id: 'duo', label: 'Duo', enabled: true, order: 1, registrationType: 'team', players: 2 },
  { id: 'squad', label: 'Squad', enabled: true, order: 2, registrationType: 'team', players: 4 },
];

export const DEFAULT_CREATOR_FIELDS: Record<string, CreatorFieldConfig> = {
  title: { enabled: true, required: true, label: 'Match title' },
  description: { enabled: true, required: true, label: 'Description' },
  coverImageUrl: { enabled: true, required: false, label: 'Banner / cover image' },
  competitionType: { enabled: true, required: true, label: 'Match category' },
  matchType: { enabled: true, required: true, label: 'Game mode' },
  gameMode: { enabled: true, required: false, label: 'Match format' },
  map: { enabled: true, required: false, label: 'Map' },
  teamMode: { enabled: true, required: false, label: 'Team mode' },
  registrationType: { enabled: true, required: true, label: 'Registration (Solo / Duo / Squad)' },
  maxPlayers: { enabled: true, required: false, label: 'Max participants' },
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
  const fieldValues = { ...input, ...customValues };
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
    if (key === 'matchType' || key === 'gameMode') continue;
    const value = key === 'coverImageUrl' && (input.bannerMediaType === 'video' || input.videoUrl !== undefined) ? input.videoUrl : input[key];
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
  const mapError = validateChoice('map', input.map, config.maps, DEFAULT_MAPS);
  if (mapError) return mapError;
  const teamModeError = validateChoice('team mode', input.teamMode, config.teamModes, DEFAULT_TEAM_MODES);
  if (teamModeError) return teamModeError;
  const enabledModes = modeOptions.filter((option) => option.enabled !== false).map((option) => option.id);
  const builtInOptions: Record<string, string[]> = {
    competitionType: config.allowedTypes,
    matchType: enabledModes,
    map: (config.maps ?? DEFAULT_MAPS).filter((option) => option.enabled !== false).map((option) => option.id),
    gameMode: enabledModes,
    teamMode: (config.teamModes ?? DEFAULT_TEAM_MODES).filter((option) => option.enabled !== false).map((option) => option.id),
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
  const teamModeOptions = config.teamModes ?? DEFAULT_TEAM_MODES;
  const selectedTeamModeId = String(input.teamMode ?? teamModeOptions.find((option) => option.enabled !== false)?.id ?? '');
  const selectedTeamMode = teamModeOptions.find((option) => option.id === selectedTeamModeId);
  if (input.registrationType !== undefined && input.teamMode !== undefined && selectedTeamMode) {
    const expectedRegistration = selectedTeamMode.registrationType ?? (selectedTeamMode.id === 'solo' ? 'individual' : 'team');
    if (input.registrationType !== expectedRegistration) {
      return { code: 'invalid_registration_type', message: 'Registration type does not match the selected participation mode.' };
    }
  }
  if (input.matchDate !== undefined && !isValidDateValue(input.matchDate)) {
    return { code: 'invalid_date', message: 'Match date must be a valid YYYY-MM-DD date.' };
  }
  if (input.startTime !== undefined && (typeof input.startTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.startTime))) {
    return { code: 'invalid_time', message: 'Start time must be in HH:MM format.' };
  }
  if (input.registrationClosesAt !== undefined) {
    const closeAt = input.registrationClosesAt;
    if (typeof closeAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(closeAt) || !isValidDateValue(closeAt.slice(0, 10))) {
      return { code: 'invalid_datetime', message: 'Registration deadline must be a valid date and time.' };
    }
  }
  if (input.matchDate !== undefined && input.startTime !== undefined) {
    const startAt = matchStartsAtMs({ matchDate: String(input.matchDate), startTime: String(input.startTime) });
    if (startAt !== null && startAt <= Date.now()) {
      return { code: 'past_match_date', message: 'Match date and time must be in the future.' };
    }
    if (typeof input.registrationClosesAt === 'string') {
      const closeAt = input.registrationClosesAt;
      const closeTime = matchStartsAtMs({ matchDate: closeAt.slice(0, 10), startTime: closeAt.slice(11) });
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
      const selectedAt = matchStartsAtMs({ matchDate: dateValue, startTime: timeValue });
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
      maps: sortOpts(d.maps, DEFAULT_MAPS),
      gameModes: modeOptions,
      teamModes: sortOpts(d.teamModes, DEFAULT_TEAM_MODES),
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
  const { sharedFormFields: _sharedFormFields, sharedFieldKeys: _sharedFieldKeys, ...persistedPolicy } = next;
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
  const teamMode = String(input.teamMode ?? teamModeOptions.find((option) => option.enabled !== false)?.id ?? 'squad');
  const selectedTeamMode = teamModeOptions.find((option) => option.id === teamMode);
  const registrationType = selectedTeamMode?.registrationType ?? (teamMode === 'solo' ? 'individual' : 'team');
  const teamPlayers = selectedTeamMode?.players ?? (teamMode === 'duo' ? 2 : teamMode === 'solo' ? 1 : 4);

  const schedule = {
    matchDate: input.matchDate ? String(input.matchDate) : null,
    startTime: String(input.startTime ?? ''),
    endTime: '',
    timezone: 'Asia/Kathmandu',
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
      team: { players: teamPlayers },
      gameMode: String(input.matchType ?? input.gameMode ?? ''),
      matchType: String(input.matchType ?? input.gameMode ?? ''),
      customGameMode: String(input.customGameMode ?? ''),
      map: String(input.map ?? ''),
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
  if (input.matchDate !== undefined || input.startTime !== undefined) {
    const schedule = existingMatch.schedule;
    const startAt = matchStartsAtMs({
      matchDate: input.matchDate === undefined ? schedule.matchDate : String(input.matchDate),
      startTime: input.startTime === undefined ? schedule.startTime : String(input.startTime),
    });
    if (startAt !== null && startAt <= Date.now()) {
      throw new ApiError(400, 'past_match_date', 'Match date and time must be in the future.');
    }
  }
  if (input.registrationClosesAt !== undefined) {
    const closeAt = String(input.registrationClosesAt);
    const closeTime = matchStartsAtMs({ matchDate: closeAt.slice(0, 10), startTime: closeAt.slice(11) });
    const schedule = existingMatch.schedule;
    const startAt = matchStartsAtMs({
      matchDate: input.matchDate === undefined ? schedule.matchDate : String(input.matchDate),
      startTime: input.startTime === undefined ? schedule.startTime : String(input.startTime),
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
  if (input.matchType !== undefined || input.gameMode !== undefined || input.customGameMode !== undefined || input.map !== undefined || input.bannerMediaType !== undefined || input.coverImageUrl !== undefined || input.videoUrl !== undefined) {
    const m = await getMatchView(matchId);
    patch.config = {
      ...((m as unknown as { config?: Record<string, unknown> }).config ?? {}),
      ...(input.matchType !== undefined || input.gameMode !== undefined
        ? { matchType: input.matchType ?? input.gameMode, gameMode: input.matchType ?? input.gameMode }
        : {}),
      ...(input.customGameMode !== undefined ? { customGameMode: input.customGameMode } : {}),
      ...(input.map !== undefined ? { map: input.map } : {}),
      ...((input.bannerMediaType !== undefined || input.videoUrl !== undefined || input.coverImageUrl !== undefined)
        ? { bannerMediaType: input.bannerMediaType ?? (input.videoUrl !== undefined ? 'video' : 'image') }
        : {}),
    };
  }
  if (input.competitionType !== undefined) {
    if (!config.allowedTypes.includes(String(input.competitionType))) {
      throw new ApiError(400, 'invalid_type', 'That match type is not allowed for creator matches.');
    }
    patch.competitionType = input.competitionType;
  }
  if (input.matchDate !== undefined || input.startTime !== undefined) {
    const m = await getMatchView(matchId);
    patch.schedule = {
      ...(m as unknown as { schedule?: Record<string, unknown> }).schedule,
      ...(input.matchDate !== undefined ? { matchDate: input.matchDate } : {}),
      ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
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
    const sch = (match as unknown as { schedule?: { matchDate?: string | null; startTime?: string } }).schedule ?? {};
    const startsAt = matchStartsAtMs({ matchDate: sch.matchDate ?? null, startTime: sch.startTime ?? '' });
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
