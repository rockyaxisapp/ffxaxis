import { apiRequest } from './api';
import type {
  EsportsAuditLog,
  EsportsCategory,
  EsportsDashboard,
  EsportsHistoryEntry,
  EsportsTeam,
} from './types';

const BASE = '/api/admin/esports';

export function fetchEsportsDashboard(): Promise<EsportsDashboard> {
  return apiRequest<EsportsDashboard>(`${BASE}/dashboard`);
}

export function fetchEsportsCategories(): Promise<EsportsCategory[]> {
  return apiRequest<{ categories: EsportsCategory[] }>(`${BASE}/categories`).then((d) => d.categories);
}

export function createEsportsCategory(input: {
  name: string;
  description: string;
  teamLimit: number | null;
  rankingEnabled: boolean;
  rankingLimit: number | null;
  order?: number;
  isActive: boolean;
}): Promise<EsportsCategory> {
  return apiRequest<{ category: EsportsCategory }>(`${BASE}/categories`, { method: 'POST', body: input }).then(
    (d) => d.category,
  );
}

export function updateEsportsCategory(
  id: string,
  patch: Partial<{
    name: string;
    description: string;
    teamLimit: number | null;
    rankingEnabled: boolean;
    rankingLimit: number | null;
    order: number;
    isActive: boolean;
    archived: boolean;
  }>,
): Promise<EsportsCategory> {
  return apiRequest<{ category: EsportsCategory }>(`${BASE}/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  }).then((d) => d.category);
}

export interface EsportsTeamPage {
  teams: EsportsTeam[];
  nextCursor: string | null;
  total: number;
  searchMode?: string;
}

export function fetchEsportsTeams(filter: {
  q?: string;
  categoryId?: string;
  status?: string;
  cursor?: string;
}): Promise<EsportsTeamPage> {
  const params = new URLSearchParams();
  if (filter.q) params.set('q', filter.q);
  if (filter.categoryId) params.set('categoryId', filter.categoryId);
  if (filter.status) params.set('status', filter.status);
  if (filter.cursor) params.set('cursor', filter.cursor);
  const q = params.toString();
  return apiRequest<EsportsTeamPage>(`${BASE}/teams${q ? `?${q}` : ''}`);
}

export function fetchEsportsTeam(id: string): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(`${BASE}/teams/${encodeURIComponent(id)}`).then((d) => d.team);
}

export function patchEsportsTeam(
  id: string,
  patch: { name?: string; bio?: string; status?: 'active' | 'suspended' | 'banned'; reason?: string },
): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(`${BASE}/teams/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  }).then((d) => d.team);
}

export function deleteEsportsTeam(id: string, reason: string): Promise<void> {
  return apiRequest<{ deleted: boolean }>(
    `${BASE}/teams/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}`,
    { method: 'DELETE' },
  ).then(() => undefined);
}

export function addEsportsMember(teamId: string, uid: string): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(`${BASE}/teams/${encodeURIComponent(teamId)}/members`, {
    method: 'POST',
    body: { uid },
  }).then((d) => d.team);
}

export function removeEsportsMember(teamId: string, uid: string, reason: string): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(
    `${BASE}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(uid)}?reason=${encodeURIComponent(reason)}`,
    { method: 'DELETE' },
  ).then((d) => d.team);
}

export function changeEsportsLeader(teamId: string, uid: string, reason: string): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(`${BASE}/teams/${encodeURIComponent(teamId)}/leader`, {
    method: 'POST',
    body: { uid, reason },
  }).then((d) => d.team);
}

export function promoteEsportsTeam(
  id: string,
  input: {
    targetCategoryId: string;
    ranking: number | null;
    conflict: 'error' | 'swap' | 'displace';
    reason: string;
  },
): Promise<EsportsTeam> {
  return apiRequest<{ team: EsportsTeam }>(`${BASE}/teams/${encodeURIComponent(id)}/promote`, {
    method: 'POST',
    body: input,
  }).then((d) => d.team);
}

export function swapEsportsRanking(
  id: string,
  otherTeamId: string,
  reason: string,
): Promise<{ a: EsportsTeam; b: EsportsTeam }> {
  return apiRequest<{ a: EsportsTeam; b: EsportsTeam }>(
    `${BASE}/teams/${encodeURIComponent(id)}/swap-ranking`,
    { method: 'POST', body: { otherTeamId, reason } },
  );
}

export function fetchEsportsTeamHistory(id: string): Promise<EsportsHistoryEntry[]> {
  return apiRequest<{ history: EsportsHistoryEntry[] }>(
    `${BASE}/teams/${encodeURIComponent(id)}/history`,
  ).then((d) => d.history);
}

export function fetchEsportsHistory(): Promise<EsportsHistoryEntry[]> {
  return apiRequest<{ history: EsportsHistoryEntry[] }>(`${BASE}/history`).then((d) => d.history);
}

export function fetchEsportsIntegrity(): Promise<{
  issues: {
    type: string;
    severity: 'info' | 'warning' | 'critical';
    message: string;
    teamIds: string[];
    details?: Record<string, unknown>;
  }[];
  checkedAt: string;
}> {
  return apiRequest(`${BASE}/integrity`);
}

export function fetchEsportsAudit(): Promise<EsportsAuditLog[]> {
  return apiRequest<{ logs: EsportsAuditLog[] }>(`${BASE}/audit?limit=50`).then((d) => d.logs);
}

/** Lightweight player lookup for admin add-member (uses the existing player search API). */
export async function searchPlayersForTeam(q: string): Promise<{ uid: string; username: string; ign: string; gameUid: string }[]> {
  if (q.trim().length < 2) return [];
  const data = await apiRequest<{ players: { uid: string; username: string; ign: string; gameUid: string }[] }>(
    `/api/esports/players/search?q=${encodeURIComponent(q.trim())}`,
  );
  return data.players;
}/* ------------------------------------------------------------------ */
/* Team system settings                                                */
/* ------------------------------------------------------------------ */

export interface TeamSettings {
  globalTeamLimit: number | null;
  maxMembersPerTeam: number;
  teamCreationEnabled: boolean;
  teamJoiningEnabled: boolean;
  updatedAt: string | null;
}

export function fetchTeamSettings(): Promise<TeamSettings> {
  return apiRequest<{ settings: TeamSettings }>(`${BASE}/settings`).then((d) => d.settings);
}

export function updateTeamSettings(patch: Partial<Omit<TeamSettings, 'updatedAt'>>): Promise<TeamSettings> {
  return apiRequest<{ settings: TeamSettings }>(`${BASE}/settings`, { method: 'PATCH', body: patch }).then(
    (d) => d.settings,
  );
}