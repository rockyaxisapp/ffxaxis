import { apiRequest, getApiBaseUrl, getSessionToken } from './apiClient';
import type {
  CompetitionTypeInfo,
  MatchCredentialsStatus,
  MatchDetailPayload,
  MatchEligibilityView,
  MatchMetaDefinitions,
  MatchReportView,
  MatchResultView,
  MatchSummary,
  MyMatchEntry,
} from '../types/matches';

export interface MatchPage {
  matches: MatchSummary[];
  nextCursor: string | null;
}

export interface MatchListParams {
  status?: 'active' | 'playing' | 'expired' | 'success';
  categoryId?: string;
  q?: string;
  cursor?: string;
  limit?: number;
  classification?: 'esports' | 'competitive';
  competitionType?: string;
  gameMode?: string;
  map?: string;
  teamMode?: string;
  date?: string;
  timeFrom?: string;
  timeTo?: string;
  when?: 'upcoming' | 'playing' | 'past';
  registration?: 'open' | 'closed';
  availableSlots?: 'true' | 'false';
  unlimited?: 'true' | 'false';
  visibility?: 'public' | 'private' | 'any';
  registrationType?: 'team' | 'individual';
  featured?: 'true' | 'false';
  sort?: 'recent' | 'soon' | 'updated' | 'most_joined';
}

/** Filtered public match search (real backend filtering, sorting, pagination). */
export async function fetchMatches(params: MatchListParams = {}, forceRefresh = false): Promise<MatchPage> {
  const query = new URLSearchParams();
  (Object.keys(params) as (keyof MatchListParams)[]).forEach((key) => {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const qs = query.toString();
  return apiRequest<MatchPage>(`/api/matches/search${qs ? `?${qs}` : ''}`, { forceRefresh });
}

export async function fetchCompetitionTypes(): Promise<CompetitionTypeInfo[]> {
  const data = await apiRequest<{ competitionTypes: CompetitionTypeInfo[] }>('/api/matches/competition-types');
  return data.competitionTypes;
}

export async function fetchMyMatches(params: {
  tab?: 'all' | 'upcoming' | 'live' | 'waitlist' | 'pending' | 'completed' | 'cancelled';
  classification?: 'esports' | 'competitive';
  competitionType?: string;
  categoryId?: string;
  status?: string;
  q?: string;
} = {}, forceRefresh = false): Promise<{ entries: MyMatchEntry[]; total: number }> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  const qs = query.toString();
  return apiRequest<{ entries: MyMatchEntry[]; total: number }>(`/api/matches/my${qs ? `?${qs}` : ''}`, { forceRefresh });
}

export async function fetchSavedMatchIds(forceRefresh = false): Promise<string[]> {
  const data = await apiRequest<{ matchIds: string[] }>('/api/matches/saved/ids', { forceRefresh });
  return data.matchIds;
}

export async function toggleSavedMatch(matchId: string): Promise<boolean> {
  const data = await apiRequest<{ saved: boolean }>('/api/matches/saved', { method: 'POST', body: { matchId } });
  return data.saved;
}

export async function acceptMatchInvite(token: string): Promise<unknown> {
  return apiRequest('/api/matches/invites/accept', { method: 'POST', body: { token } });
}

export async function fetchMatchDetail(id: string, forceRefresh = false): Promise<MatchDetailPayload> {
  const data = await apiRequest<MatchDetailPayload & { reported: boolean; eligibility: MatchEligibilityView }>(
    `/api/matches/${encodeURIComponent(id)}`,
    { forceRefresh },
  );
  return data;
}

export async function fetchMatchEligibility(id: string): Promise<MatchEligibilityView> {
  return apiRequest<MatchEligibilityView>(`/api/matches/${encodeURIComponent(id)}/eligibility`);
}

export async function registerTeamForMatch(id: string, options?: { playerUids?: string[]; teamId?: string }): Promise<{
  registration: string;
  match: { registeredTeams: number; registeredPlayers: number; waitlistedTeams: number; roomCapacity: number | null; registrationOpen: boolean; status: string };
}> {
  return apiRequest(`/api/matches/${encodeURIComponent(id)}/register`, {
    method: 'POST',
    body: options && (options.playerUids || options.teamId)
      ? { ...(options.playerUids ? { playerUids: options.playerUids } : {}), ...(options.teamId ? { teamId: options.teamId } : {}) }
      : undefined,
  });
}

export async function cancelMatchRegistration(id: string): Promise<{
  match: { registeredTeams: number; registeredPlayers: number; waitlistedTeams: number; roomCapacity: number | null; registrationOpen: boolean; status: string };
}> {
  return apiRequest(`/api/matches/${encodeURIComponent(id)}/cancel-registration`, { method: 'POST' });
}

export async function fetchMyMatchCredentials(id: string): Promise<MatchCredentialsStatus> {
  return apiRequest<MatchCredentialsStatus>(`/api/matches/${encodeURIComponent(id)}/credentials`);
}

export async function fetchMatchResult(id: string, forceRefresh = false): Promise<MatchResultView> {
  const data = await apiRequest<{ result: MatchResultView }>(`/api/matches/${encodeURIComponent(id)}/result`, { forceRefresh });
  return data.result;
}

export async function submitMatchDispute(
  id: string,
  input: { title: string; description: string; evidence: { url: string; kind: 'image' | 'video' }[] },
): Promise<unknown> {
  return apiRequest(`/api/matches/${encodeURIComponent(id)}/disputes`, { method: 'POST', body: input });
}

export async function submitMatchReport(input: {
  type: 'player' | 'team' | 'match' | 'other';
  matchId: string;
  targetPlayerUid: string;
  targetTeamId: string;
  title: string;
  description: string;
  evidence: { url: string; kind: 'image' | 'video'; name: string }[];
}): Promise<MatchReportView> {
  const data = await apiRequest<{ report: MatchReportView }>('/api/matches/reports', { method: 'POST', body: input });
  return data.report;
}

export async function fetchMatchMetaDefinitions(): Promise<MatchMetaDefinitions> {
  return apiRequest<MatchMetaDefinitions>('/api/matches/meta/definitions');
}

/** Uploads image/video evidence to the match media endpoint via XHR (RN FormData). */
export async function uploadMatchMedia(file: { uri: string; name: string; type: string }): Promise<{ url: string; kind: 'image' | 'video'; name: string; size: number }> {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in to continue.');
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/api/matches/uploads`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 90_000;
    xhr.onload = () => {
      let payload: { ok?: boolean; data?: { attachment?: { url: string; kind: 'image' | 'video'; name: string; size: number } }; error?: { message?: string } } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.ok && payload.data?.attachment) {
        resolve(payload.data.attachment);
        return;
      }
      reject(new Error(payload?.error?.message ?? 'Upload failed'));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading media'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    const form = new FormData();
    form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    xhr.send(form);
  });
}