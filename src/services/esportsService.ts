import { apiRequest } from './apiClient';
import type {
  MyTeam,
  QualificationHistoryEntry,
  TeamCard,
  TeamCategory,
  TeamInvitation,
  TeamSearchPlayer,
} from '../types/esports';

export async function fetchTeamCategories(forceRefresh = false): Promise<TeamCategory[]> {
  const data = await apiRequest<{ categories: TeamCategory[] }>('/api/esports/categories', { forceRefresh });
  return data.categories;
}

export interface TeamPage {
  teams: TeamCard[];
  nextCursor: string | null;
  category: TeamCategory;
}

export async function fetchTeamsInCategory(categoryId: string, cursor?: string, limit?: number, forceRefresh = false): Promise<TeamPage> {
  const params = new URLSearchParams({ categoryId });
  if (cursor) params.set('cursor', cursor);
  if (limit) params.set('limit', String(limit));
  return apiRequest<TeamPage>(`/api/esports/teams?${params.toString()}`, { forceRefresh });
}

export async function searchTeamPlayers(query: string): Promise<TeamSearchPlayer[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const data = await apiRequest<{ players: TeamSearchPlayer[] }>(
    `/api/esports/players/search?q=${encodeURIComponent(trimmed)}`,
  );
  return data.players;
}

export async function fetchMyTeam(forceRefresh = false): Promise<{ team: MyTeam | null; invitationsPending: number }> {
  return apiRequest<{ team: MyTeam | null; invitationsPending: number }>('/api/esports/team/me', { forceRefresh });
}

/** Leave the current team (member leaves; leader transfers leadership or closes the team). */
export async function leaveMyTeam(input: { transferToUid?: string; reason?: string } = {}): Promise<{
  left: true;
  deletedTeam: boolean;
  transferredTo: string | null;
}> {
  return apiRequest<{ left: true; deletedTeam: boolean; transferredTo: string | null }>('/api/esports/team/me/leave', {
    method: 'POST',
    body: input,
  });
}

export async function createTeam(input: { name: string; bio: string; playerUids: string[] }): Promise<MyTeam> {
  const data = await apiRequest<{ team: MyTeam }>('/api/esports/team', { method: 'POST', body: input });
  return data.team;
}

export async function updateMyTeam(input: { name?: string; bio?: string }): Promise<MyTeam> {
  const data = await apiRequest<{ team: MyTeam }>('/api/esports/team/me', { method: 'PATCH', body: input });
  return data.team;
}

export async function deleteMyTeam(reason?: string): Promise<void> {
  const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
  await apiRequest<{ deleted: boolean }>(`/api/esports/team/me${q}`, { method: 'DELETE' });
}

export async function fetchMyTeamId(forceRefresh = false): Promise<string> {
  const data = await apiRequest<{ teamIdCode: string }>('/api/esports/team/me/team-id', { forceRefresh });
  return data.teamIdCode;
}

export async function fetchMyTeamHistory(forceRefresh = false): Promise<QualificationHistoryEntry[]> {
  const data = await apiRequest<{ history: QualificationHistoryEntry[] }>('/api/esports/team/me/history', { forceRefresh });
  return data.history;
}

export async function removeTeamMember(uid: string, reason?: string): Promise<void> {
  const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
  await apiRequest<{ removed: boolean }>(`/api/esports/team/me/members/${encodeURIComponent(uid)}${q}`, {
    method: 'DELETE',
  });
}

export async function fetchTeamInvitations(forceRefresh = false): Promise<TeamInvitation[]> {
  const data = await apiRequest<{ invitations: TeamInvitation[] }>('/api/esports/team/me/invitations', { forceRefresh });
  return data.invitations;
}

export async function sendTeamInvitation(uid: string): Promise<TeamInvitation> {
  const data = await apiRequest<{ invitation: TeamInvitation }>('/api/esports/team/me/invitations', {
    method: 'POST',
    body: { uid },
  });
  return data.invitation;
}

export async function cancelTeamInvitation(id: string): Promise<TeamInvitation> {
  const data = await apiRequest<{ invitation: TeamInvitation }>(
    `/api/esports/team/me/invitations/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  return data.invitation;
}

export async function fetchMyInvitations(forceRefresh = false): Promise<TeamInvitation[]> {
  const data = await apiRequest<{ invitations: TeamInvitation[] }>('/api/esports/invitations', { forceRefresh });
  return data.invitations;
}

export async function acceptTeamInvitation(id: string): Promise<TeamInvitation> {
  const data = await apiRequest<{ invitation: TeamInvitation }>(
    `/api/esports/invitations/${encodeURIComponent(id)}/accept`,
    { method: 'POST' },
  );
  return data.invitation;
}

export async function rejectTeamInvitation(id: string): Promise<TeamInvitation> {
  const data = await apiRequest<{ invitation: TeamInvitation }>(
    `/api/esports/invitations/${encodeURIComponent(id)}/reject`,
    { method: 'POST' },
  );
  return data.invitation;
}