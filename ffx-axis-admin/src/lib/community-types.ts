export type ReactionType = 'like' | 'love' | 'fire' | 'interesting' | 'support';

export const REACTION_TYPES: ReactionType[] = ['like', 'love', 'fire', 'interesting', 'support'];

export interface AnnouncementMedia {
  type: 'image' | 'video';
  url: string;
  caption: string;
}

export interface ActionButton {
  label: string;
  url: string;
  style: 'primary' | 'secondary' | 'download' | 'product';
}

export interface AdminAnnouncement {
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
  authorRole: 'admin' | 'creator';
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledAt: string | null;
  isPinned: boolean;
  isFeatured: boolean;
  commentsEnabled: boolean;
  reactionsEnabled: boolean;
  views: number;
  commentCount: number;
  reactionCounts: Record<string, number>;
  createdAt: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface AdminCategory {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  order: number;
  isActive: boolean;
}

export interface AdminComment {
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
}

export interface AdminCreator {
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
}

export interface AdminReport {
  id: string;
  commentId: string;
  announcementId: string;
  reporterUid: string;
  reason: string;
  details: string;
  status: string;
  createdAt: string | null;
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

export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  announcementId: string | null;
  target: 'all' | 'creators' | 'admins';
  status: 'sent' | 'scheduled' | 'failed';
  scheduledAt: string | null;
  sentAt: string | null;
  successCount: number;
  failureCount: number;
  tokenCount: number;
  createdBy: string;
}

export interface NotificationTemplate {
  id: string;
  key: string;
  name: string;
  title: string;
  body: string;
}

export interface CommunityAnalytics {
  totalAnnouncements: number;
  publishedAnnouncements: number;
  draftAnnouncements: number;
  scheduledAnnouncements: number;
  totalViews: number;
  totalComments: number;
  totalReactions: number;
  totalCreators: number;
  pendingCreators: number;
  openReports: number;
  mostViewed: { id: string; title: string; views: number }[];
  mostEngaged: { id: string; title: string; engagement: number }[];
  recentActivity: { id: string; action: string; target: string; actorEmail: string; createdAt: string | null }[];
}
