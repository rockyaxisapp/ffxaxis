export interface FeedAttachment {
  type: 'image' | 'video';
  url: string;
  name: string;
  size: number;
}

export interface FeedPost {
  id: string;
  authorId: string;
  authorName: string;
  username: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  attachments: FeedAttachment[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  createdAt: string | null;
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
  createdAt: string | null;
}

export interface FeedPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface FeedPostsPage extends FeedPage<FeedPost> {
  canPost: boolean;
  nextPostAt: string | null;
}
