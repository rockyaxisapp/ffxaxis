import { apiRequest, getApiBaseUrl, getSessionToken } from './apiClient';
import type {
  FeedAttachment,
  FeedComment,
  FeedPage,
  FeedPost,
  FeedPostsPage,
} from '../types/feed';

export async function fetchFeedPosts(cursor?: string): Promise<FeedPostsPage> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  return apiRequest<FeedPostsPage>(`/api/feed/posts?${query.toString()}`);
}

export async function createFeedPost(input: {
  title: string;
  description: string;
  attachments: FeedAttachment[];
}): Promise<{ post: FeedPost; nextPostAt: string }> {
  return apiRequest<{ post: FeedPost; nextPostAt: string }>('/api/feed/posts', {
    method: 'POST',
    body: input,
  });
}

export async function uploadFeedMedia(file: {
  uri: string;
  name: string;
  type: string;
}): Promise<FeedAttachment> {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in to continue.');

  return new Promise<FeedAttachment>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/api/feed/uploads`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 90_000;

    xhr.onload = () => {
      let payload: {
        ok?: boolean;
        data?: { attachment?: FeedAttachment };
        error?: { message?: string };
      } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.ok && payload.data?.attachment) {
        resolve(payload.data.attachment);
        return;
      }
      reject(new Error(payload?.error?.message ?? 'Media upload failed'));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading media'));
    xhr.ontimeout = () => reject(new Error('Media upload timed out'));

    const form = new FormData();
    form.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
    xhr.send(form);
  });
}

export async function toggleFeedPostLike(
  postId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  return apiRequest<{ liked: boolean; likeCount: number }>(
    `/api/feed/posts/${encodeURIComponent(postId)}/like`,
    { method: 'POST' },
  );
}

export async function fetchFeedComments(
  postId: string,
  cursor?: string,
): Promise<FeedPage<FeedComment>> {
  const query = new URLSearchParams({ limit: '15' });
  if (cursor) query.set('cursor', cursor);
  return apiRequest<FeedPage<FeedComment>>(
    `/api/feed/posts/${encodeURIComponent(postId)}/comments?${query.toString()}`,
  );
}

export async function addFeedComment(postId: string, body: string): Promise<FeedComment> {
  const data = await apiRequest<{ comment: FeedComment }>(
    `/api/feed/posts/${encodeURIComponent(postId)}/comments`,
    { method: 'POST', body: { body } },
  );
  return data.comment;
}
