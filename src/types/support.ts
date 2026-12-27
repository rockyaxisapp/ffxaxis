export const SUPPORT_CATEGORIES = [
  { value: 'account_access', label: 'Account & login' },
  { value: 'technical_issue', label: 'Technical issue' },
  { value: 'payment', label: 'Payment or order' },
  { value: 'player_report', label: 'Report a player' },
  { value: 'feature_request', label: 'Suggestion or feature request' },
  { value: 'other', label: 'Other' },
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]['value'];
export type SupportStatus = 'pending' | 'in_progress' | 'resolved' | 'closed';

export interface SupportAttachment {
  type: 'image' | 'video';
  url: string;
  name: string;
  size: number;
}

export interface SupportTicket {
  id: string;
  userId: string;
  category: SupportCategory;
  title: string;
  description: string;
  attachments: SupportAttachment[];
  status: SupportStatus;
  replyCount: number;
  lastMessagePreview: string;
  lastReplyRole: 'user' | 'admin';
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SupportReply {
  id: string;
  body: string;
  authorId: string;
  authorRole: 'user' | 'admin';
  authorName: string;
  createdAt: string | null;
}

export interface SupportPage<T> {
  items: T[];
  nextCursor: string | null;
}
