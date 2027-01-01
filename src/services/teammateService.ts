import { apiRequest } from './apiClient';
import type {
  CreateTeammateRequestInput,
  MyTeammateRequestPage,
  TeammateRequest,
  TeammateRequestPage,
} from '../types/teammate';

export async function fetchTeammateRequests(search = '', cursor?: string, forceRefresh = false): Promise<TeammateRequestPage> {
  const params = new URLSearchParams();
  if (search.trim().length >= 2) params.set('search', search.trim());
  if (cursor) params.set('cursor', cursor);
  const query = params.toString();
  return apiRequest<TeammateRequestPage>(`/api/teammates${query ? `?${query}` : ''}`, { forceRefresh });
}

export async function createTeammateRequest(
  input: CreateTeammateRequestInput,
): Promise<{ request: TeammateRequest; nextAllowedAt: string }> {
  return apiRequest<{ request: TeammateRequest; nextAllowedAt: string }>('/api/teammates', {
    method: 'POST',
    body: input,
  });
}

export async function fetchMyTeammateRequests(cursor?: string, forceRefresh = false): Promise<MyTeammateRequestPage> {
  const cursorParam = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return apiRequest<MyTeammateRequestPage>(`/api/teammates/mine${cursorParam}`, { forceRefresh });
}

export async function updateTeammateRequest(
  id: string,
  input: CreateTeammateRequestInput,
): Promise<TeammateRequest> {
  const response = await apiRequest<{ request: TeammateRequest }>(
    `/api/teammates/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: input },
  );
  return response.request;
}

export async function deleteTeammateRequest(id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(
    `/api/teammates/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}
