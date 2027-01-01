import { apiRequest } from './apiClient';
import type {
  Announcement,
  Comment,
  CommunityCategory,
  CommunitySettings,
  CreatorProfile,
  JoinUsSocialLink,
  NotificationPreferences,
  ReactionType,
} from '../types/community';

export async function fetchJoinUsLinks(): Promise<JoinUsSocialLink[]> {
  const data = await apiRequest<{ links: JoinUsSocialLink[] }>('/api/community/join-us-links');
  return data.links;
}

export interface AnnouncementPage {
  announcements: Announcement[];
  nextCursor: string | null;
  categories: CommunityCategory[];
  settings: CommunitySettings;
}

export async function fetchAnnouncements(params: {
  category?: string;
  search?: string;
  cursor?: string;
  limit?: number;
} = {}, forceRefresh = false): Promise<AnnouncementPage> {
  const query = new URLSearchParams();
  if (params.category) query.set('category', params.category);
  if (params.search) query.set('search', params.search);
  if (params.cursor) query.set('cursor', params.cursor);
  query.set('limit', String(params.limit ?? 20));
  return apiRequest<AnnouncementPage>(`/api/community/announcements?${query.toString()}`, { forceRefresh });
}

export interface AnnouncementDetail {
  announcement: Announcement;
  myReaction: ReactionType | null;
  comments: Comment[];
  nextCursor: string | null;
  categories: CommunityCategory[];
  settings: CommunitySettings;
}

export async function fetchAnnouncement(id: string): Promise<AnnouncementDetail> {
  return apiRequest<AnnouncementDetail>(`/api/community/announcements/${encodeURIComponent(id)}`);
}

export async function fetchMoreComments(
  announcementId: string,
  cursor: string,
): Promise<{ comments: Comment[]; nextCursor: string | null }> {
  const query = new URLSearchParams({ cursor, limit: '15' });
  return apiRequest<{ comments: Comment[]; nextCursor: string | null }>(
    `/api/community/announcements/${encodeURIComponent(announcementId)}/comments?${query.toString()}`,
  );
}

export async function addComment(
  announcementId: string,
  body: string,
  parentId: string | null = null,
): Promise<Comment> {
  const data = await apiRequest<{ comment: Comment }>(
    `/api/community/announcements/${encodeURIComponent(announcementId)}/comments`,
    { method: 'POST', body: { body, parentId } },
  );
  return data.comment;
}

export async function editComment(commentId: string, body: string): Promise<Comment> {
  const data = await apiRequest<{ comment: Comment }>(
    `/api/community/comments/${encodeURIComponent(commentId)}`,
    { method: 'PATCH', body: { body } },
  );
  return data.comment;
}

export async function deleteComment(commentId: string): Promise<void> {
  await apiRequest(`/api/community/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
}

export async function toggleCommentLike(commentId: string): Promise<{ liked: boolean; likeCount: number }> {
  return apiRequest<{ liked: boolean; likeCount: number }>(
    `/api/community/comments/${encodeURIComponent(commentId)}/like`,
    { method: 'POST' },
  );
}

export async function reportComment(commentId: string, reason: string, details = ''): Promise<void> {
  await apiRequest(`/api/community/comments/${encodeURIComponent(commentId)}/report`, {
    method: 'POST',
    body: { reason, details },
  });
}

export async function fetchReplies(commentId: string): Promise<Comment[]> {
  const data = await apiRequest<{ replies: Comment[] }>(
    `/api/community/comments/${encodeURIComponent(commentId)}/replies`,
  );
  return data.replies;
}

export async function setAnnouncementReaction(
  announcementId: string,
  type: ReactionType | null,
): Promise<{ reactionCounts: Record<string, number>; myReaction: ReactionType | null }> {
  return apiRequest<{ reactionCounts: Record<string, number>; myReaction: ReactionType | null }>(
    `/api/community/announcements/${encodeURIComponent(announcementId)}/reaction`,
    { method: 'POST', body: { type } },
  );
}

export async function fetchCreators(): Promise<CreatorProfile[]> {
  const data = await apiRequest<{ creators: CreatorProfile[] }>('/api/community/creators');
  return data.creators;
}

export async function fetchCreator(id: string): Promise<{ creator: CreatorProfile; announcements: Announcement[] }> {
  return apiRequest<{ creator: CreatorProfile; announcements: Announcement[] }>(
    `/api/community/creators/${encodeURIComponent(id)}`,
  );
}

export async function applyAsCreator(input: {
  displayName: string;
  username: string;
  bio?: string;
  avatarUrl?: string;
  socials?: { tiktok?: string; youtube?: string; instagram?: string; other?: string };
}): Promise<CreatorProfile> {
  const data = await apiRequest<{ creator: CreatorProfile }>('/api/community/creators/apply', {
    method: 'POST',
    body: {
      displayName: input.displayName,
      username: input.username,
      bio: input.bio ?? '',
      avatarUrl: input.avatarUrl ?? '',
      socials: input.socials,
    },
  });
  return data.creator;
}

export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  const data = await apiRequest<{ preferences: NotificationPreferences }>(
    '/api/community/notification-preferences',
  );
  return data.preferences;
}

export async function updateNotificationPreferences(
  patch: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  const data = await apiRequest<{ preferences: NotificationPreferences }>(
    '/api/community/notification-preferences',
    { method: 'PATCH', body: patch },
  );
  return data.preferences;
}

export async function registerDeviceToken(token: string, platform: 'android' | 'ios' | 'web' = 'android') {
  await apiRequest('/api/community/device-token', { method: 'POST', body: { token, platform } });
}
