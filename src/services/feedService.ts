import { apiRequest, getApiBaseUrl, getSessionToken } from './apiClient';
import type {
  FeedAttachment,
  FeedComment,
  FeedCommentsPage,
  FeedPost,
  FeedPostDraft,
  FeedPostQuery,
  FeedPostsPage,
} from '../types/feed';

/** Default page size — kept small to stay light on Firestore reads. */
export const FEED_PAGE_SIZE = 8;

export async function fetchFeedPosts(
  query: FeedPostQuery = {},
  cursor?: string,
  forceRefresh = false,
): Promise<FeedPostsPage> {
  const params = new URLSearchParams({ limit: String(query.limit ?? FEED_PAGE_SIZE) });
  if (query.scope) params.set('scope', query.scope);
  if (query.category) params.set('category', query.category);
  if (query.q) params.set('q', query.q);
  // Category counts are not shown in the UI — skip the extra aggregation queries.
  params.set('facets', '0');
  if (cursor) params.set('cursor', cursor);
  try {
    return await apiRequest<FeedPostsPage>(`/api/feed/posts?${params.toString()}`, { forceRefresh });
  } catch (error) {
    // A stale cursor (deleted post) is recoverable — fall back to the first page.
    if (cursor && error instanceof Error && /cursor/i.test(error.message)) {
      params.delete('cursor');
      return apiRequest<FeedPostsPage>(`/api/feed/posts?${params.toString()}`, { forceRefresh });
    }
    throw error;
  }
}

export async function createFeedPost(
  input: FeedPostDraft,
): Promise<{ post: FeedPost; nextPostAt: string | null }> {
  return apiRequest<{ post: FeedPost; nextPostAt: string | null }>('/api/feed/posts', {
    method: 'POST',
    body: input,
  });
}

/** Partial update of an own post (edit content, category, privacy or attachments). */
export async function updateFeedPost(
  postId: string,
  patch: Partial<FeedPostDraft>,
): Promise<FeedPost> {
  const data = await apiRequest<{ post: FeedPost }>(
    `/api/feed/posts/${encodeURIComponent(postId)}`,
    { method: 'PATCH', body: patch },
  );
  return data.post;
}

export async function deleteFeedPost(postId: string): Promise<void> {
  await apiRequest(`/api/feed/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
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

/** Top-level comments only (replies are fetched per thread on demand to save reads). */
export async function fetchFeedComments(
  postId: string,
  cursor?: string,
): Promise<FeedCommentsPage> {
  const query = new URLSearchParams({ limit: '10' });
  if (cursor) query.set('cursor', cursor);
  return apiRequest<FeedCommentsPage>(
    `/api/feed/posts/${encodeURIComponent(postId)}/comments?${query.toString()}`,
  );
}

export async function fetchFeedCommentReplies(
  postId: string,
  commentId: string,
): Promise<FeedComment[]> {
  const data = await apiRequest<{ replies: FeedComment[] }>(
    `/api/feed/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/replies`,
  );
  return data.replies;
}

export async function addFeedComment(
  postId: string,
  body: string,
  parentId?: string,
): Promise<{ comment: FeedComment; parentReplyCount: number | null }> {
  const data = await apiRequest<{ comment: FeedComment; parentReplyCount: number | null }>(
    `/api/feed/posts/${encodeURIComponent(postId)}/comments`,
    { method: 'POST', body: parentId ? { body, parentId } : { body } },
  );
  return data;
}
