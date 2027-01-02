import { apiRequest } from './apiClient';
import type { MatchSummary } from '../types/matches';

/**
 * Creators Matches service (app side) — talks to /api/creator-matches.
 * Creation form fields are admin-defined (returned by GET /api/creator-matches/config).
 */

export interface CreatorFieldConfig {
  enabled: boolean;
  required: boolean;
  label?: string;
  description?: string;
  placeholder?: string;
  defaultValue?: string | number | boolean | string[];
}

export interface CreatorFieldOption { value: string; label: string; order: number }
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
export interface CreatorOption {
  id: string;
  label: string;
  enabled: boolean;
  order: number;
  registrationType?: 'individual' | 'team';
  players?: number;
}
export interface CreatorMatchChoice {
  kind: 'preset' | 'custom';
  value: string;
}
export interface CreatorMatchOptionCatalog {
  key: string;
  label: string;
  type: 'single' | 'multi';
  options: { value: string; label: string }[];
  allowCustom: boolean;
  allowYesNo: boolean;
}
export type CreatorConditionOperator =
  | 'equals' | 'not_equals' | 'contains' | 'not_contains'
  | 'is_empty' | 'is_not_empty' | 'includes_any' | 'includes_all';
export interface CreatorLeafCondition {
  field: string;
  operator: CreatorConditionOperator;
  value?: string | number | boolean | string[];
}
export interface CreatorConditionExpr {
  op: 'AND' | 'OR';
  conditions: (CreatorConditionExpr | CreatorLeafCondition)[];
}
export interface CreatorRuleAction {
  type: 'show' | 'hide' | 'require' | 'optional' | 'enable' | 'disable';
  targets: string[];
}
export interface CreatorConditionalRule {
  id?: string;
  name?: string;
  enabled?: boolean;
  when: CreatorConditionExpr;
  actions: CreatorRuleAction[];
}
export interface CreatorFieldDependency {
  sourceField: string;
  whenValue: string | string[];
  targetField: string;
  allowed: string[];
}

export interface CreatorMatchConfig {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, CreatorFieldConfig>;
  formFields?: CreatorFieldDef[];
  sharedFormFields?: CreatorFieldDef[];
  sharedFieldKeys?: string[];
  matchTypes?: CreatorOption[];
  maps?: CreatorOption[];
  gameModes?: CreatorOption[];
  teamModes?: CreatorOption[];
  maxPlayerOptions?: number[];
  matchSettings?: string[];
  matchOptionCatalogs?: CreatorMatchOptionCatalog[];
  allowedBannerMediaTypes?: ('image' | 'video')[];
  maxMediaSizeMb?: number;
  conditionalRules?: CreatorConditionalRule[];
  dependencies?: CreatorFieldDependency[];
  requireApproval: boolean;
}

/** Upload an image or video for a creator match (returns the stored URL + kind). */
export async function uploadCreatorMedia(file: { uri: string; name: string; type: string }): Promise<{ url: string; kind: 'image' | 'video' }> {
  const base = (await import('./apiClient')).getApiBaseUrl();
  const token = (await import('./apiClient')).getSessionToken();
  const form = new FormData();
  // React Native FormData file format
  form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
  const res = await fetch(`${base}/api/creator-matches/uploads`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}`, Accept: 'application/json' } : { Accept: 'application/json' },
    body: form,
  });
  const payload = (await res.json().catch(() => null)) as { ok?: boolean; data?: { attachment: { url: string; kind: 'image' | 'video' } }; error?: { message?: string } } | null;
  if (!res.ok || !payload?.ok || !payload.data) throw new Error(payload?.error?.message ?? 'Upload failed');
  return { url: payload.data.attachment.url, kind: payload.data.attachment.kind };
}

/** Creator matches are full MatchSummary objects (same shape as the eSports/competitive feeds). */
export type CreatorMatchSummary = MatchSummary & {
  ownerUid?: string;
  creatorName?: string;
  classification?: string;
};

export async function fetchCreatorMatchConfig(): Promise<CreatorMatchConfig> {
  const data = await apiRequest<{ config: CreatorMatchConfig }>('/api/creator-matches/config');
  return data.config;
}

export async function fetchCreatorMatches(limit = 30): Promise<MatchSummary[]> {
  const data = await apiRequest<{ matches: MatchSummary[] }>(`/api/creator-matches?limit=${limit}`);
  return data.matches ?? [];
}

export async function fetchMyCreatorMatches(): Promise<MatchSummary[]> {
  const data = await apiRequest<{ matches: MatchSummary[] }>('/api/creator-matches/mine');
  return data.matches ?? [];
}

export async function createCreatorMatch(input: Record<string, unknown>): Promise<CreatorMatchSummary> {
  const data = await apiRequest<{ match: CreatorMatchSummary }>('/api/creator-matches', { method: 'POST', body: input });
  return data.match;
}

export async function updateCreatorMatch(id: string, patch: Record<string, unknown>): Promise<CreatorMatchSummary> {
  const data = await apiRequest<{ match: CreatorMatchSummary }>(`/api/creator-matches/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
  return data.match;
}

export async function setCreatorMatchStatus(id: string, status: 'cancelled' | 'success' | 'archived', reason = ''): Promise<CreatorMatchSummary> {
  const data = await apiRequest<{ match: CreatorMatchSummary }>(`/api/creator-matches/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { status, reason },
  });
  return data.match;
}

export async function fetchCreatorMatchRegistrations(id: string): Promise<unknown> {
  return apiRequest(`/api/creator-matches/${encodeURIComponent(id)}/registrations`);
}

export async function publishCreatorMatchResult(
  id: string,
  input: {
    winner?: {
      teamId?: string;
      winnerUid?: string;
      winnerName?: string;
      title?: string;
      customTeamName?: string;
      customLeaderName?: string;
      customTeamImage?: string;
      description?: string;
    } | null;
    notes?: string;
    media?: { url: string; kind: 'image' | 'video'; caption?: string }[];
  },
): Promise<unknown> {
  return apiRequest(`/api/creator-matches/${encodeURIComponent(id)}/result`, { method: 'POST', body: input });
}

/* --------------------------- room credentials (owner) --------------------------- */

export interface CredentialsStatus {
  hasCredentials: boolean;
  visible: boolean;
  released: boolean;
  releaseMode: 'immediate' | 'scheduled' | 'manual';
  releaseAt: string | null;
  note: string;
  updatedAt: string | null;
}

export async function fetchCreatorCredentials(matchId: string): Promise<CredentialsStatus> {
  const data = await apiRequest<{ status: CredentialsStatus }>(`/api/creator-matches/${encodeURIComponent(matchId)}/credentials`);
  return data.status;
}

export async function saveCreatorCredentials(
  matchId: string,
  input: { roomId: string; roomPassword: string; note?: string },
): Promise<CredentialsStatus> {
  const data = await apiRequest<{ status: CredentialsStatus }>(`/api/creator-matches/${encodeURIComponent(matchId)}/credentials`, {
    method: 'PUT',
    body: { roomId: input.roomId, roomPassword: input.roomPassword, releaseMode: 'manual', visible: false, note: input.note ?? '' },
  });
  return data.status;
}

export async function releaseCreatorCredentials(matchId: string): Promise<CredentialsStatus> {
  const data = await apiRequest<{ status: CredentialsStatus }>(`/api/creator-matches/${encodeURIComponent(matchId)}/credentials/release`, {
    method: 'POST',
    body: {},
  });
  return data.status;
}