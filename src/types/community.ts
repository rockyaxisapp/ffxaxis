export type ReactionType = 'like' | 'love' | 'fire' | 'interesting' | 'support';

export interface AnnouncementMedia {
  type: 'image' | 'video';
  url: string;
  caption: string;
}

export interface ActionButton {
  label: string;
  url: string;
  style: 'primary' | 'secondary' | 'download' | 'product';
  /** Optional safe internal destination (preferred over url). */
  destination?: string;
  targetId?: string;
  visible?: boolean;
  order?: number;
}

export interface Announcement {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  categoryName: string;
  coverImage: string;
  media: AnnouncementMedia[];
  externalLinks: { label: string; url: string }[];
  actionButtons: ActionButton[];
  downloadButtons: ActionButton[];
  productLinks: ActionButton[];
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorRole: 'admin' | 'creator';
  authorAvatar: string;
  authorVerified: boolean;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledAt: string | null;
  isPinned: boolean;
  isFeatured: boolean;
  /** Optional relationship: feed post id that already represents this notice. */
  linkedFeaturePostId?: string;
  commentsEnabled: boolean;
  reactionsEnabled: boolean;
  views: number;
  commentCount: number;
  reactionCounts: Record<string, number>;
  myReaction?: ReactionType | null;
  createdAt: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface CommunityCategory {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  order: number;
  isActive: boolean;
}

export interface Comment {
  id: string;
  announcementId: string;
  parentId: string | null;
  body: string;
  author: { uid: string; username: string; realName: string; avatar: string };
  likeCount: number;
  likedByMe: boolean;
  replyCount: number;
  hidden: boolean;
  isMine: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreatorProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  isVerified: boolean;
  canPublish: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'revoked';
  featured: boolean;
  socials: { tiktok: string; youtube: string; instagram: string; other: string };
  media: AnnouncementMedia[];
  actionButtons: ActionButton[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CommunitySettings {
  commentsGloballyEnabled: boolean;
  reactionsGloballyEnabled: boolean;
  notificationsEnabled: boolean;
  allowedReactionTypes: ReactionType[];
  commentRateLimitPerMinute: number;
}

export interface JoinUsSocialLink {
  id: string;
  label: string;
  handle: string;
  url: string;
}

export interface NotificationPreferences {
  newAnnouncements: boolean;
  importantNotices: boolean;
  commentReplies: boolean;
  commentReactions: boolean;
  adminMessages: boolean;
}

export const REACTION_LABELS: Record<ReactionType, { label: string; icon: string }> = {
  like: { label: 'Like', icon: 'thumbs-up-outline' },
  love: { label: 'Love', icon: 'heart-outline' },
  fire: { label: 'Fire', icon: 'flame-outline' },
  interesting: { label: 'Interesting', icon: 'bulb-outline' },
  support: { label: 'Support', icon: 'hand-left-outline' },
};
