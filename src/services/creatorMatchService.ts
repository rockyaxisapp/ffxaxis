import { apiRequest } from './apiClient';

/**
 * Creators Matches service (app side) — talks to /api/creator-matches.
 * Creation form fields are admin-defined (returned by GET /api/creator-matches/config).
 */

export interface CreatorFieldConfig {
  enabled: boolean;
  required: boolean;
  label?: string;
}

export interface CreatorMatchConfig {
  enabled: boolean;
  allowedTypes: string[];
  fields: Record<string, CreatorFieldConfig>;
  requireApproval: boolean;
}

export interface CreatorMatchSummary {
  id: string;
  title: string;
  description?: string;
  coverImageUrl?: string;
  status: string;
  competitionType?: string;
  categoryName?: string;
  classification?: string;
  ownerUid?: string;
  creatorName?: string;
  registeredTeams?: number;
  registeredPlayers?: number;
  maxPlayers?: number | null;
  schedule?: { matchDate?: string | null; startTime?: string };
  config?: { team?: { players?: number }; teamMode?: string };
  winner?: unknown;
  createdAt?: string;
}

export async function fetchCreatorMatchConfig(): Promise<CreatorMatchConfig> {
  const data = await apiRequest<{ config: CreatorMatchConfig }>('/api/creator-matches/config');
  return data.config;
}

export async function fetchCreatorMatches(limit = 30): Promise<CreatorMatchSummary[]> {
  const data = await apiRequest<{ matches: CreatorMatchSummary[] }>(`/api/creator-matches?limit=${limit}`);
  return data.matches ?? [];
}

export async function fetchMyCreatorMatches(): Promise<CreatorMatchSummary[]> {
  const data = await apiRequest<{ matches: CreatorMatchSummary[] }>('/api/creator-matches/mine');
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