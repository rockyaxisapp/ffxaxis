import { apiRequest, API_URL, getToken, ApiError } from './api';

const BASE = '/api/admin/matches';

export interface MatchCategory {
  id: string;
  name: string;
  slug: string;
  kind: string;
  description: string;
  order: number;
  color: string;
  icon: string;
  isActive: boolean;
  defaultEligibility: unknown;
  defaultCapacity: unknown;
  matchCount?: number;
}

export interface MatchSchedule {
  matchDate: string | null;
  startTime: string;
  endTime: string;
  timezone: string;
}

export interface MatchConfigChoice {
  kind: 'preset' | 'custom';
  value: string;
}

export interface MatchConfigData {
  gameMode: { value: string; custom: string };
  maps: { value: string; custom: string }[];
  team: { mode: string; customMode: string; players: number; minLevel: number | null; spectators: number | null; presetMode: string };
  gameplay: Record<string, MatchConfigChoice | null>;
  rules: Record<string, MatchConfigChoice | null>;
  characterSkills: MatchConfigChoice | null;
  voice: MatchConfigChoice | null;
  environment: MatchConfigChoice | null;
  event: Record<string, MatchConfigChoice | null>;
}

export interface MatchOrganizer {
  kind: 'default' | 'custom';
  name: string;
  description: string;
  profileImageUrl: string;
  website: string;
  socialLinks: { platform: string; title: string; url: string; icon: string; visible: boolean; order: number }[];
  buttons: { title: string; url: string; icon: string; visible: boolean; order: number }[];
}

export interface MatchButton {
  title: string;
  url: string;
  icon: string;
  visible: boolean;
  order: number;
}

export interface MatchSocialLink {
  platform: string;
  title: string;
  url: string;
  icon: string;
  visible: boolean;
  order: number;
}

export interface MatchEligibilityData {
  categoryIds: string[];
  allTeams: boolean;
  allowlistTeamIds: string[];
  blocklistTeamIds: string[];
  overrideTeamIds?: string[];
  minTeamRanking: number | null;
  maxTeamRanking: number | null;
  minTeamMembers: number | null;
  maxTeamMembers: number | null;
  requireFreeFireProfile: boolean;
  customRequirements: string;
}

export interface MatchCapacityData {
  unlimitedRegistrations: boolean;
  maxRegisteredTeams: number | null;
  roomCapacity: number | null;
  waitlist: boolean;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  allowCancel: boolean;
}

export interface AdminMatch {
  id: string;
  title: string;
  description: string;
  coverImageUrl: string;
  galleryUrls: string[];
  videoUrl: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  competitionType: string;
  classification?: 'esports' | 'competitive' | 'creator';
  ownerUid?: string;
  creatorName?: string;
  visibility?: 'public' | 'private' | 'hidden' | 'invite_only';
  registrationType?: 'team' | 'individual';
  approvalMode?: 'auto' | 'manual';
  maxPlayers?: number | null;
  featured?: boolean;
  featuredOrder?: number;
  announcements?: { id: string; title: string; body: string; pinned: boolean; createdAt: string }[];
  logoUrl?: string;
  organizer: MatchOrganizer;
  buttons: MatchButton[];
  socialLinks: MatchSocialLink[];
  schedule: MatchSchedule;
  config: MatchConfigData;
  rulesText: string;
  customValues: Record<string, unknown>;
  eligibility: MatchEligibilityData;
  capacity: MatchCapacityData;
  status: 'draft' | 'active' | 'playing' | 'expired' | 'success' | 'cancelled' | 'archived';
  registrationEnabled: boolean;
  registrationOpen: boolean;
  registeredTeams: number;
  registeredPlayers: number;
  waitlistedTeams: number;
  roomCapacity: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  winner?: Record<string, unknown> | null;
}

export interface MatchRegistration {
  id: string;
  matchId: string;
  teamId: string;
  teamIdCode: string;
  teamName: string;
  leaderUid: string;
  leaderName: string;
  status: 'confirmed' | 'waitlisted' | 'cancelled' | 'pending' | 'rejected' | 'disqualified';
  registrationType?: 'team' | 'individual';
  uid?: string;
  teamSize: number;
  playerCount: number;
  roster: { uid: string; username: string; ign: string; avatar: string; role: string }[];
  createdAt: string | null;
}

export interface MatchCredentialsStatus {
  hasCredentials: boolean;
  visible: boolean;
  released: boolean;
  releaseMode: 'immediate' | 'scheduled' | 'manual';
  releaseAt: string | null;
  note: string;
  updatedAt: string | null;
}

export interface MatchResultData {
  id: string;
  matchId: string;
  status: 'draft' | 'pending_verification' | 'verified' | 'published' | 'disputed' | 'unpublished';
  winner: {
    teamId: string;
    teamIdCode: string;
    title: string;
    teamName: string;
    teamImage: string;
    leaderName: string;
    leaderImage: string;
    description: string;
    verified: boolean;
    publishedAt: string | null;
  } | null;
  runnerUp: { teamId: string; teamName: string; teamIdCode: string } | null;
  thirdPlace: { teamId: string; teamName: string; teamIdCode: string } | null;
  notes: string;
  media: { url: string; kind: 'image' | 'video'; caption: string }[];
  disputeWindowHours: number | null;
  disputeDeadline: string | null;
  verifiedAt: string | null;
  publishedAt: string | null;
}

export interface MatchDispute {
  id: string;
  matchId: string;
  submittedByUid: string;
  submittedByName: string;
  teamName: string;
  title: string;
  description: string;
  evidence: { url: string; kind: string }[];
  status: 'open' | 'accepted' | 'rejected';
  decision: string;
  createdAt: string | null;
}

export interface MatchReportData {
  id: string;
  type: string;
  matchId: string;
  targetPlayerUid: string;
  targetTeamId: string;
  title: string;
  description: string;
  evidence: { url: string; kind: string; name: string }[];
  status: 'pending' | 'reviewing' | 'resolved' | 'rejected';
  adminNote: string;
  resolution: string;
  reportedByUid: string;
  reportedByName: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MatchFieldDefinition {
  id: string;
  sectionId: string;
  label: string;
  description: string;
  type: string;
  options: string[];
  defaultValue: unknown;
  required: boolean;
  visible: boolean;
  audience?: ('admin' | 'creator')[];
  order: number;
}

export interface MatchSection {
  id: string;
  title: string;
  description: string;
  order: number;
  isActive: boolean;
  builtIn: boolean;
}

export interface MatchDefinitions {
  version: number;
  sections: MatchSection[];
  fields: MatchFieldDefinition[];
}

export interface MatchDashboardData {
  totalMatches: number;
  active: number;
  playing: number;
  expired: number;
  success: number;
  draft: number;
  cancelled: number;
  totalRegistrations: number;
  totalRegisteredPlayers: number;
  pendingReports: number;
  pendingDisputes: number;
  publishedResults: number;
  pendingResults: number;
}

export interface MatchOptionCatalog {
  key: string;
  label: string;
  type: 'single' | 'multi';
  options: { value: string; label: string }[];
  allowCustom: boolean;
  allowYesNo: boolean;
}

/* ------------------------------------------------------------------ */
/* API functions                                                       */
/* ------------------------------------------------------------------ */

export function fetchMatchDashboard(): Promise<MatchDashboardData> {
  return apiRequest<MatchDashboardData>(`${BASE}/dashboard`);
}

export function fetchMatchCategories(): Promise<MatchCategory[]> {
  return apiRequest<{ categories: MatchCategory[] }>(`${BASE}/categories`).then((d) => d.categories);
}

export function createMatchCategory(input: unknown): Promise<MatchCategory> {
  return apiRequest<{ category: MatchCategory }>(`${BASE}/categories`, { method: 'POST', body: input }).then((d) => d.category);
}

export function updateMatchCategory(id: string, patch: unknown): Promise<MatchCategory> {
  return apiRequest<{ category: MatchCategory }>(`${BASE}/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }).then((d) => d.category);
}

export function fetchMatchConfig(): Promise<{ catalogs: MatchOptionCatalog[]; sections: { id: string; title: string; order: number }[]; definitions: MatchDefinitions }> {
  return apiRequest(`${BASE}/config`);
}

export function saveMatchFieldDefinitions(definitions: MatchDefinitions): Promise<MatchDefinitions> {
  return apiRequest<{ definitions: MatchDefinitions }>(`${BASE}/field-definitions`, { method: 'PUT', body: { sections: definitions.sections, fields: definitions.fields, version: definitions.version } }).then((d) => d.definitions);
}

export function fetchMatchList(params: { status?: string; classification?: AdminMatch['classification']; q?: string; categoryId?: string; cursor?: string; limit?: number } = {}): Promise<{ matches: AdminMatch[]; total: number; nextCursor: string | null }> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.classification) q.set('classification', params.classification);
  if (params.q) q.set('q', params.q);
  if (params.categoryId) q.set('categoryId', params.categoryId);
  if (params.cursor) q.set('cursor', params.cursor);
  q.set('limit', String(params.limit ?? 100));
  return apiRequest(`${BASE}/matches?${q.toString()}`);
}

export function setCreatorMatchPermission(uid: string, allowed: boolean): Promise<{ uid: string; allowed: boolean }> {
  return apiRequest(`/api/admin/creator-matches/users/${encodeURIComponent(uid)}/permission`, {
    method: 'POST',
    body: { allowed },
  });
}

export function fetchAdminMatch(id: string): Promise<{ match: AdminMatch; registrations: { confirmed: MatchRegistration[]; waitlisted: MatchRegistration[]; cancelled: MatchRegistration[] }; credentials: MatchCredentialsStatus; result: MatchResultData | null; disputes: MatchDispute[]; audit: { id: string; action: string; reason: string; createdAt: string | null; adminEmail: string }[] }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(id)}`);
}

export function createMatch(input: unknown): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches`, { method: 'POST', body: input }).then((d) => d.match);
}

export function updateMatch(id: string, patch: unknown): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }).then((d) => d.match);
}

export function setMatchStatus(id: string, status: string, reason = ''): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status, reason } }).then((d) => d.match);
}

export function deleteMatch(id: string, reason = ''): Promise<void> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' }).then(() => undefined);
}

export function cancelMatchRegistration(matchId: string, teamId: string, reason = ''): Promise<void> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/registrations/${encodeURIComponent(teamId)}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' }).then(() => undefined);
}

export function promoteWaitlist(matchId: string, teamId: string): Promise<void> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/registrations/${encodeURIComponent(teamId)}/promote`, { method: 'POST', body: {} }).then(() => undefined);
}

export interface CredentialsOverviewItem {
  matchId: string;
  title: string;
  status: string;
  schedule: { matchDate: string | null; startTime: string };
  registeredTeams: number;
  credentials: MatchCredentialsStatus;
}

export function fetchCredentialsOverview(): Promise<CredentialsOverviewItem[]> {
  return apiRequest<{ items: CredentialsOverviewItem[] }>(`${BASE}/credentials`).then((d) => d.items);
}

export function fetchAdminCredentials(matchId: string): Promise<{ status: MatchCredentialsStatus; credentials: { roomId: string; roomPassword: string } }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/credentials`);
}

export function saveCredentials(matchId: string, input: { roomId: string; roomPassword: string; releaseMode: string; releaseAt: string | null; visible: boolean; note: string }): Promise<{ status: MatchCredentialsStatus }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/credentials`, { method: 'PUT', body: input });
}

export function releaseCredentials(matchId: string, reason = ''): Promise<{ status: MatchCredentialsStatus }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/credentials/release`, { method: 'POST', body: { reason } });
}

export function revokeCredentials(matchId: string, reason = ''): Promise<void> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/credentials/revoke`, { method: 'POST', body: { reason } }).then(() => undefined);
}

export function saveMatchResult(matchId: string, input: unknown): Promise<{ result: MatchResultData }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/result`, { method: 'PUT', body: input });
}

export function setResultStatus(matchId: string, action: 'verify' | 'publish' | 'unpublish' | 'correct' | 'dispute', reason = ''): Promise<{ result: MatchResultData }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/result/status`, { method: 'POST', body: { action, reason } });
}

export function fetchDisputes(): Promise<MatchDispute[]> {
  return apiRequest<{ disputes: MatchDispute[] }>(`${BASE}/disputes`).then((d) => d.disputes);
}

export function decideDispute(id: string, decision: 'accepted' | 'rejected', reason: string): Promise<MatchDispute> {
  return apiRequest<{ dispute: MatchDispute }>(`${BASE}/disputes/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { decision, reason } }).then((d) => d.dispute);
}

export function fetchMatchReports(params: { status?: string; type?: string; matchId?: string; q?: string } = {}): Promise<{ reports: MatchReportData[]; total: number }> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.type) q.set('type', params.type);
  if (params.matchId) q.set('matchId', params.matchId);
  if (params.q) q.set('q', params.q);
  q.set('limit', '100');
  return apiRequest(`${BASE}/reports?${q.toString()}`);
}

export function updateMatchReport(id: string, patch: unknown): Promise<MatchReportData> {
  return apiRequest<{ report: MatchReportData }>(`${BASE}/reports/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }).then((d) => d.report);
}

export function fetchMatchAudit(): Promise<{ id: string; action: string; matchId: string | null; adminEmail: string; reason: string; createdAt: string | null }[]> {
  return apiRequest<{ logs: { id: string; action: string; matchId: string | null; adminEmail: string; reason: string; createdAt: string | null }[] }>(`${BASE}/audit`).then((d) => d.logs);
}

export function runMatchMaintenance(): Promise<{ expiredMatches: number; releasedCredentials: number }> {
  return apiRequest(`${BASE}/maintenance/run`, { method: 'POST', body: {} });
}

/** Upload media for matches (cover, gallery, result, evidence). */
export async function uploadMatchAdminMedia(file: File): Promise<{ url: string; kind: 'image' | 'video'; name: string; size: number }> {
  const token = getToken();
  if (!token) throw new ApiError('Please sign in.', 'auth_required', 401);
  const form = new FormData();
  form.append('file', file);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${BASE}/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, body: form });
  } catch {
    throw new ApiError('Cannot reach the FFx Axis backend.', 'network_error', 0);
  }
  const payload = (await response.json().catch(() => null)) as { ok?: boolean; data?: { attachment?: { url: string; kind: 'image' | 'video'; name: string; size: number } }; error?: { message?: string; code?: string } } | null;
  if (!response.ok || !payload?.ok || !payload.data?.attachment) {
    throw new ApiError(payload?.error?.message ?? 'Upload failed', payload?.error?.code ?? 'upload_failed', response.status);
  }
  return payload.data.attachment;
}

export function fetchTeamSearch(q: string): Promise<{ uid: string; username: string; realName: string; ign: string; gameUid: string }[]> {
  if (q.trim().length < 2) return Promise.resolve([]);
  return apiRequest<{ players: { uid: string; username: string; realName: string; ign: string; gameUid: string }[] }>(`/api/esports/players/search?q=${encodeURIComponent(q.trim())}`).then((d) => d.players);
}/* ------------------------------------------------------------------ */
/* Match settings                                                      */
/* ------------------------------------------------------------------ */

export interface MatchSettingsData {
  competitionTypes: { id: string; label: string }[];
  defaultCompetitionType: string;
  defaultRegistrationMode: 'squad' | 'custom';
  defaultSquadSize: number;
  defaultDisputeHours: number;
  matchAutoExpireHours: number;
  ongoingMaxHours: number;
  registrationAutoCloseAtStart: boolean;
  credentialSecretHint: string;
  reminderLeadMinutes: number;
}

export function fetchMatchSettings(): Promise<MatchSettingsData> {
  return apiRequest<{ settings: MatchSettingsData }>(`${BASE}/settings`).then((d) => d.settings);
}

export function updateMatchSettings(patch: Partial<MatchSettingsData>): Promise<MatchSettingsData> {
  return apiRequest<{ settings: MatchSettingsData }>(`${BASE}/settings`, { method: 'PATCH', body: patch }).then((d) => d.settings);
}/* ------------------------------------------------------------------ */
/* Extension: competition types, templates, invites, registrations    */
/* ------------------------------------------------------------------ */

export interface CompetitionTypeAdmin {
  id: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  order: number;
  active: boolean;
  defaultRegistrationType: 'team' | 'individual';
  isDefault: boolean;
}

export function fetchAdminCompetitionTypes(): Promise<CompetitionTypeAdmin[]> {
  return apiRequest<{ competitionTypes: CompetitionTypeAdmin[] }>(`${BASE}/competition-types`).then((d) => d.competitionTypes);
}

export function createCompetitionType(input: Partial<CompetitionTypeAdmin> & { label: string }): Promise<CompetitionTypeAdmin> {
  return apiRequest<{ competitionType: CompetitionTypeAdmin }>(`${BASE}/competition-types`, { method: 'POST', body: input }).then((d) => d.competitionType);
}

export function updateCompetitionType(id: string, patch: Partial<CompetitionTypeAdmin>): Promise<CompetitionTypeAdmin> {
  return apiRequest<{ competitionType: CompetitionTypeAdmin }>(`${BASE}/competition-types/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }).then((d) => d.competitionType);
}

export function deleteCompetitionType(id: string): Promise<void> {
  return apiRequest(`${BASE}/competition-types/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => undefined);
}

export interface MatchTemplateRecord {
  id: string;
  name: string;
  description: string;
  categoryId?: string;
  competitionType?: string;
  template: Record<string, unknown>;
}

export function fetchMatchTemplates(): Promise<MatchTemplateRecord[]> {
  return apiRequest<{ templates: MatchTemplateRecord[] }>(`${BASE}/templates`).then((d) => d.templates);
}

export function createMatchTemplate(input: { name: string; description?: string; [key: string]: unknown }): Promise<MatchTemplateRecord> {
  return apiRequest<{ template: MatchTemplateRecord }>(`${BASE}/templates`, { method: 'POST', body: input }).then((d) => d.template);
}

export function deleteMatchTemplate(id: string): Promise<void> {
  return apiRequest(`${BASE}/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => undefined);
}

export function duplicateMatch(id: string): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(id)}/duplicate`, { method: 'POST', body: {} }).then((d) => d.match);
}

export function featureMatch(id: string, featured: boolean, featuredOrder = 0): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(id)}/feature`, { method: 'POST', body: { featured, featuredOrder } }).then((d) => d.match);
}

export function addAnnouncement(matchId: string, input: { title: string; body: string; pinned?: boolean }): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(matchId)}/announcements`, { method: 'POST', body: input }).then((d) => d.match);
}

export function removeAnnouncement(matchId: string, announcementId: string): Promise<AdminMatch> {
  return apiRequest<{ match: AdminMatch }>(`${BASE}/matches/${encodeURIComponent(matchId)}/announcements/${encodeURIComponent(announcementId)}`, { method: 'DELETE' }).then((d) => d.match);
}

export interface MatchInviteRecord {
  id: string;
  matchId: string;
  token: string;
  uid: string;
  email: string;
  status: string;
  createdAt: string | null;
  expiresAt: string | null;
}

export function fetchMatchInvites(matchId: string): Promise<MatchInviteRecord[]> {
  return apiRequest<{ invites: MatchInviteRecord[] }>(`${BASE}/matches/${encodeURIComponent(matchId)}/invites`).then((d) => d.invites);
}

export function createMatchInvite(matchId: string, input: { uid?: string; email?: string; expiresInHours?: number }): Promise<MatchInviteRecord> {
  return apiRequest<{ invite: MatchInviteRecord }>(`${BASE}/matches/${encodeURIComponent(matchId)}/invites`, { method: 'POST', body: input }).then((d) => d.invite);
}

export function revokeMatchInvite(inviteId: string): Promise<void> {
  return apiRequest(`${BASE}/invites/${encodeURIComponent(inviteId)}`, { method: 'DELETE' }).then(() => undefined);
}

export function decideRegistration(
  matchId: string,
  registrationId: string,
  action: 'approve' | 'reject' | 'remove' | 'disqualify' | 'reinstate' | 'move_to_waitlist' | 'promote',
  reason = '',
): Promise<void> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/registrations/${encodeURIComponent(registrationId)}/decision`, {
    method: 'POST',
    body: { action, reason },
  }).then(() => undefined);
}

export function bulkNotifyMatch(matchId: string, input: { title: string; body: string; target: string }): Promise<{ notified: number }> {
  return apiRequest(`${BASE}/matches/${encodeURIComponent(matchId)}/notify`, { method: 'POST', body: input });
}

export function registrationExportUrl(matchId: string): string {
  return `${API_URL}${BASE}/matches/${encodeURIComponent(matchId)}/registrations/export?format=csv`;
}