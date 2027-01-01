export type ReactionType = 'like' | 'love' | 'laugh' | 'wow' | 'sad';

export const CHAT_REACTIONS: { type: ReactionType; emoji: string; label: string }[] = [
  { type: 'like', emoji: '👍', label: 'Like' },
  { type: 'love', emoji: '❤️', label: 'Love' },
  { type: 'laugh', emoji: '😂', label: 'Haha' },
  { type: 'wow', emoji: '😮', label: 'Wow' },
  { type: 'sad', emoji: '😢', label: 'Sad' },
];

export interface ChatUser {
  uid: string;
  username: string;
  realName: string;
  avatar: string;
}

export interface MatchShareData {
  matchId: string;
  title: string;
  categoryId?: string;
  categoryName?: string;
  status?: string;
  matchDate?: string;
  startTime?: string;
  coverImageUrl?: string;
  note?: string;
}

export interface MessageAttachment {
  url: string;
  mimeType: string;
  name: string;
  size: number;
  width?: number;
  height?: number;
  durationMs?: number;
  waveform?: number[];
  /** Present on messages of type 'match' (shared match card). */
  type?: string;
  matchShare?: MatchShareData;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderAvatar: string;
  type: 'text' | 'image' | 'video' | 'file' | 'audio' | 'system' | 'match';
  text: string;
  attachment: MessageAttachment | null;
  replyToMessageId: string | null;
  replyPreview: { id: string; senderId: string; text: string } | null;
  reactions: Record<string, string[]>;
  editedAt: string | null;
  deletedForEveryone: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  isMine?: boolean;
  /** True while an optimistic message is still being sent to the server. */
  pending?: boolean;
  /** True if sending failed (can tap to retry). */
  failed?: boolean;
}

export interface ConversationSummary {
  id: string;
  type: 'private' | 'group';
  title: string;
  picture: string;
  otherUser: ChatUser | null;
  lastMessage: { text: string; senderId: string; senderName: string; type: string; createdAt: string | null } | null;
  lastActivityAt: string | null;
  unreadCount: number;
  muted: boolean;
  pinned: boolean;
  isGloballyPinned: boolean;
  isFeatured: boolean;
  isOfficial: boolean;
  memberCount: number;
  members: ChatUser[];
}

export interface PresenceState {
  uid: string;
  online: boolean;
  lastSeenAt: string | null;
  showOnlineStatus: boolean;
  showLastSeen: boolean;
}

export interface GroupInfo {
  id: string;
  conversationId: string;
  name: string;
  description: string;
  picture: string;
  ownerId: string;
  adminIds: string[];
  visibility: 'public' | 'private';
  isOfficial: boolean;
  isGloballyPinned: boolean;
  pinPriority: number;
  pinExpiresAt: string | null;
  isFeatured: boolean;
  archived: boolean;
  autoJoinNewUsers: boolean;
  joinPolicy: 'invite_only' | 'open' | 'auto';
  whoCanAddMembers: 'everyone' | 'admins';
  whoCanEditInfo: 'everyone' | 'admins';
  whoCanSendMessages: 'everyone' | 'admins' | 'selected';
  senderRoles: string[];
  whoCanManageMembership: 'owner' | 'admins';
  // Advanced group fields (optional, from the group management system).
  visibilityMode?: 'public' | 'private' | 'restricted' | 'invite_only' | 'approval' | null;
  coverImageUrl?: string | null;
  category?: string | null;
  links?: { label: string; url: string }[] | null;
  socials?: Record<string, string> | null;
  status?: 'active' | 'inactive' | 'archived' | null;
  maxMembers?: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface GroupMember {
  conversationId: string;
  userId: string;
  role: 'owner' | 'admin' | 'manager' | 'moderator' | 'member';
  user: ChatUser;
}

export interface CallSession {
  id: string;
  kind: 'voice' | 'video';
  conversationId: string;
  roomName: string;
  callerId: string;
  isGroup: boolean;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'rejected';
  createdAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number;
  participantIds: string[];
  endedBy: string | null;
  callerName?: string;
  callerAvatar?: string;
}

export interface CallToken {
  url: string;
  room: string;
  token: string;
  expiresInSeconds: number;
}

export interface PrivacySettings {
  showOnlineStatus: boolean;
  showLastSeen: boolean;
  showReadReceipts: boolean;
  allowMessagesFrom: 'everyone' | 'contacts' | 'none';
  allowCallsFrom: 'everyone' | 'contacts' | 'none';
}

export interface ChatNotificationPreferences {
  newMessages: boolean;
  groupMessages: boolean;
  incomingCalls: boolean;
  missedCalls: boolean;
  groupInvitations: boolean;
  messageReplies: boolean;
}

export interface ChatSettings {
  messagingEnabled: boolean;
  callsEnabled: boolean;
  groupCallsEnabled: boolean;
  maxUploadMb: number;
}
