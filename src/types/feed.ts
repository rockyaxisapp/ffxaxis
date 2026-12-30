export interface FeedAttachment {
  type: 'image' | 'video';
  url: string;
  name: string;
  size: number;
}

export const FEED_CATEGORY_IDS = [
  'general',
  'gaming',
  'lifestyle',
  'tips_tricks',
  'showcase',
  'question',
] as const;

export type FeedCategoryId = (typeof FEED_CATEGORY_IDS)[number];

export const FEED_POST_TYPES = ['text', 'image', 'video', 'mixed'] as const;
export type FeedPostTypeId = (typeof FEED_POST_TYPES)[number];

/** Feed tabs: public feed, or my posts (public + private). */
export type FeedScope = 'all' | 'mine';

export const FEED_CATEGORY_LABELS: Record<FeedCategoryId, string> = {
  general: 'General',
  gaming: 'Gaming',
  lifestyle: 'Lifestyle',
  tips_tricks: 'Tips & Tricks',
  showcase: 'Showcase',
  question: 'Question',
};

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  category: FeedCategoryId;
  type: FeedPostTypeId;
  isPrivate: boolean;
  attachments: FeedAttachment[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isOwner: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
}

export interface FeedComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  body: string;
  /** Set when this comment is a reply to a top-level comment. */
  parentId: string | null;
  /** Number of replies attached to this top-level comment. */
  replyCount: number;
  createdAt: string | null;
}

export interface FeedPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface FeedCommentsPage extends FeedPage<FeedComment> {
  total: number;
}

export interface FeedCategoryFacet {
  id: FeedCategoryId;
  count: number;
}

export interface FeedPostsPage extends FeedPage<FeedPost> {
  canPost: boolean;
  nextPostAt: string | null;
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  categories: FeedCategoryFacet[];
}

export interface FeedPostQuery {
  scope?: FeedScope;
  category?: FeedCategoryId;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface FeedPostDraft {
  title: string;
  description: string;
  category: FeedCategoryId;
  isPrivate: boolean;
  attachments: FeedAttachment[];
}
