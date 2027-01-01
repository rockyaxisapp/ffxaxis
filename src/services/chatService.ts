import { apiRequest, getApiBaseUrl, getSessionToken } from './apiClient';
import type {
  CallSession,
  CallToken,
  ChatMessage,
  ChatNotificationPreferences,
  ChatSettings,
  ChatUser,
  ConversationSummary,
  GroupInfo,
  GroupMember,
  MessageAttachment,
  PresenceState,
  PrivacySettings,
  ReactionType,
} from '../types/chat';

/* ------------------------------ conversations ------------------------------ */

export interface ConversationsResponse {
  conversations: ConversationSummary[];
  presence: Record<string, PresenceState>;
  settings: ChatSettings;
}

export async function fetchConversations(forceRefresh = false): Promise<ConversationsResponse> {
  return apiRequest<ConversationsResponse>('/api/chats/conversations', { forceRefresh });
}

export async function createPrivateConversation(userId: string): Promise<{ conversationId: string; created: boolean }> {
  return apiRequest<{ conversationId: string; created: boolean }>('/api/chats/conversations/private', {
    method: 'POST',
    body: { userId },
  });
}

export async function createGroup(input: {
  name: string;
  description?: string;
  pictureUrl?: string;
  memberIds?: string[];
  visibility?: 'public' | 'private';
}): Promise<GroupInfo> {
  const data = await apiRequest<{ group: GroupInfo }>('/api/chats/conversations/group', {
    method: 'POST',
    body: input,
  });
  return data.group;
}

export async function fetchOfficialGroups(): Promise<GroupInfo[]> {
  const data = await apiRequest<{ groups: GroupInfo[] }>('/api/chats/groups/official');
  return data.groups;
}

export async function searchChatUsers(query: string): Promise<ChatUser[]> {
  const data = await apiRequest<{ users: ChatUser[] }>(
    `/api/chats/users/search?q=${encodeURIComponent(query)}`,
  );
  return data.users;
}

export async function fetchChatUser(userId: string): Promise<{ user: ChatUser; presence: PresenceState | null }> {
  return apiRequest<{ user: ChatUser; presence: PresenceState | null }>(
    `/api/chats/users/${encodeURIComponent(userId)}`,
  );
}

/* ------------------------------- messages ---------------------------------- */

export async function fetchMessages(
  conversationId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<{ messages: ChatMessage[]; nextCursor: string | null }> {
  const query = new URLSearchParams();
  query.set('limit', String(options.limit ?? 30));
  if (options.before) query.set('before', options.before);
  if (options.after) query.set('after', options.after);
  return apiRequest<{ messages: ChatMessage[]; nextCursor: string | null }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages?${query.toString()}`,
  );
}

export async function sendChatMessage(
  conversationId: string,
  input: {
    type?: ChatMessage['type'];
    text?: string;
    attachment?: MessageAttachment;
    replyToMessageId?: string | null;
  },
): Promise<ChatMessage> {
  const data = await apiRequest<{ message: ChatMessage }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: {
        type: input.type ?? 'text',
        text: input.text ?? '',
        attachment: input.attachment,
        replyToMessageId: input.replyToMessageId ?? null,
      },
    },
  );
  return data.message;
}

export async function editChatMessage(conversationId: string, messageId: string, text: string): Promise<ChatMessage> {
  const data = await apiRequest<{ message: ChatMessage }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    { method: 'PATCH', body: { text } },
  );
  return data.message;
}

export async function deleteChatMessage(
  conversationId: string,
  messageId: string,
  mode: 'me' | 'all',
): Promise<void> {
  await apiRequest(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}?mode=${mode}`,
    { method: 'DELETE' },
  );
}

export async function reactToChatMessage(
  conversationId: string,
  messageId: string,
  type: ReactionType | null,
): Promise<{ reactions: Record<string, string[]> }> {
  return apiRequest<{ reactions: Record<string, string[]> }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reaction`,
    { method: 'POST', body: { type } },
  );
}

export async function forwardChatMessage(
  conversationId: string,
  messageId: string,
  conversationIds: string[],
): Promise<{ forwarded: number }> {
  return apiRequest<{ forwarded: number }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/forward`,
    { method: 'POST', body: { conversationIds } },
  );
}

export async function markChatRead(conversationId: string): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/read`, { method: 'POST' });
}

export async function fetchReadReceipts(conversationId: string, messageId: string): Promise<{ readBy: string[] }> {
  return apiRequest<{ readBy: string[] }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/receipts`,
  );
}

/* --------------------------- conversation prefs ---------------------------- */

export async function pinConversation(conversationId: string, pinned: boolean): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/pin`, {
    method: 'PATCH',
    body: { pinned },
  });
}

export async function muteConversation(conversationId: string, muted: boolean): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/mute`, {
    method: 'PATCH',
    body: { muted },
  });
}

/* -------------------------------- groups ----------------------------------- */

export interface GroupDetails {
  group: GroupInfo;
  members: GroupMember[];
  presence: Record<string, PresenceState>;
}

export async function fetchGroupDetails(conversationId: string): Promise<GroupDetails> {
  return apiRequest<GroupDetails>(`/api/chats/conversations/${encodeURIComponent(conversationId)}/group`);
}

export async function updateGroup(
  conversationId: string,
  patch: Partial<{
    name: string;
    description: string;
    pictureUrl: string;
    visibility: 'public' | 'private';
    whoCanAddMembers: 'everyone' | 'admins';
    whoCanEditInfo: 'everyone' | 'admins';
    whoCanSendMessages: 'everyone' | 'admins' | 'selected';
    senderRoles: string[];
    whoCanManageMembership: 'owner' | 'admins';
  }>,
): Promise<GroupInfo> {
  const data = await apiRequest<{ group: GroupInfo }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/group`,
    { method: 'PATCH', body: patch },
  );
  return data.group;
}

export async function addGroupMembers(conversationId: string, userIds: string[], role = 'member'): Promise<{ added: number }> {
  return apiRequest<{ added: number }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/group/members`,
    { method: 'POST', body: { userIds, role } },
  );
}

export async function removeGroupMember(conversationId: string, memberId: string): Promise<void> {
  await apiRequest(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/group/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE' },
  );
}

export async function setGroupMemberRole(conversationId: string, memberId: string, role: string): Promise<void> {
  await apiRequest(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/group/members/${encodeURIComponent(memberId)}/role`,
    { method: 'POST', body: { role } },
  );
}

export async function transferGroupOwnership(conversationId: string, newOwnerId: string): Promise<GroupInfo> {
  const data = await apiRequest<{ group: GroupInfo }>(
    `/api/chats/conversations/${encodeURIComponent(conversationId)}/group/transfer-ownership`,
    { method: 'POST', body: { newOwnerId } },
  );
  return data.group;
}

export async function joinGroup(conversationId: string): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/group/join`, { method: 'POST' });
}

export async function leaveGroup(conversationId: string): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/group/leave`, { method: 'POST' });
}

export async function deleteGroup(conversationId: string): Promise<void> {
  await apiRequest(`/api/chats/conversations/${encodeURIComponent(conversationId)}/group`, { method: 'DELETE' });
}

/* -------------------------------- calls ------------------------------------ */

export async function startCall(input: {
  kind: 'voice' | 'video';
  conversationId: string;
  isGroup: boolean;
}): Promise<{ call: CallSession; token: CallToken }> {
  return apiRequest<{ call: CallSession; token: CallToken }>('/api/calls', { method: 'POST', body: input });
}

export async function getCallToken(callId: string): Promise<{ call: CallSession; token: CallToken }> {
  return apiRequest<{ call: CallSession; token: CallToken }>(`/api/calls/${encodeURIComponent(callId)}/token`, {
    method: 'POST',
  });
}

export async function callAction(callId: string, action: 'accept' | 'reject' | 'end'): Promise<{ call: CallSession }> {
  return apiRequest<{ call: CallSession }>(`/api/calls/${encodeURIComponent(callId)}/action`, {
    method: 'POST',
    body: { action },
  });
}

export async function fetchCallHistory(): Promise<CallSession[]> {
  const data = await apiRequest<{ calls: CallSession[] }>('/api/calls');
  return data.calls;
}

export async function fetchActiveGroupCall(conversationId: string): Promise<CallSession | null> {
  const data = await apiRequest<{ call: CallSession | null }>(
    `/api/calls/conversations/${encodeURIComponent(conversationId)}/active`,
  );
  return data.call;
}

/* ---------------------------- privacy & safety ----------------------------- */

export async function fetchPrivacy(): Promise<PrivacySettings> {
  const data = await apiRequest<{ privacy: PrivacySettings }>('/api/chats/privacy');
  return data.privacy;
}

export async function updatePrivacy(patch: Partial<PrivacySettings>): Promise<PrivacySettings> {
  const data = await apiRequest<{ privacy: PrivacySettings }>('/api/chats/privacy', { method: 'PATCH', body: patch });
  return data.privacy;
}

export async function fetchBlockedUsers(): Promise<ChatUser[]> {
  const data = await apiRequest<{ users: ChatUser[] }>('/api/chats/blocks');
  return data.users;
}

export async function blockChatUser(userId: string): Promise<void> {
  await apiRequest(`/api/chats/blocks/${encodeURIComponent(userId)}`, { method: 'POST' });
}

export async function unblockChatUser(userId: string): Promise<void> {
  await apiRequest(`/api/chats/blocks/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

export async function reportChatTarget(input: {
  targetType: 'user' | 'message' | 'group';
  targetId: string;
  reason: string;
  details?: string;
}): Promise<void> {
  await apiRequest('/api/chats/reports', { method: 'POST', body: input });
}

/* --------------------------- notification prefs ---------------------------- */

export async function fetchChatNotificationPrefs(): Promise<ChatNotificationPreferences> {
  const data = await apiRequest<{ preferences: ChatNotificationPreferences }>('/api/chats/notification-preferences');
  return data.preferences;
}

export async function updateChatNotificationPrefs(
  patch: Partial<ChatNotificationPreferences>,
): Promise<ChatNotificationPreferences> {
  const data = await apiRequest<{ preferences: ChatNotificationPreferences }>('/api/chats/notification-preferences', {
    method: 'PATCH',
    body: patch,
  });
  return data.preferences;
}

export async function registerChatPushToken(token: string, platform: 'android' | 'ios' | 'web' = 'android'): Promise<void> {
  await apiRequest('/api/chats/device-token', { method: 'POST', body: { token, platform } });
}

/* ------------------------------ media upload ------------------------------- */

export interface UploadedMedia {
  url: string;
  publicId: string;
  mimeType: string;
  name: string;
  size: number;
  width?: number;
  height?: number;
  durationMs?: number;
}

/**
 * Uploads a chat attachment (image/video/voice/file) to the backend, which
 * forwards it to Cloudinary. The app never sees Cloudinary credentials.
 *
 * Uses XMLHttpRequest because React Native's native networking layer supports
 * file:// parts in XHR FormData (RN 0.88's fetch FormData requires Blobs).
 */
export async function uploadChatMedia(
  conversationId: string,
  file: { uri: string; name: string; type: string },
): Promise<UploadedMedia> {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in to continue.');

  return new Promise<UploadedMedia>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/api/chats/conversations/${encodeURIComponent(conversationId)}/upload`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.onload = () => {
      let payload: { ok: true; data: UploadedMedia } | { ok: false; error?: { message?: string } } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload && payload.ok) {
        resolve(payload.data);
        return;
      }
      reject(new Error(payload && !payload.ok ? payload.error?.message ?? 'Upload failed' : 'Upload failed'));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));

    const form = new FormData();
    form.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
    xhr.send(form);
  });
}


/* --------------------------- advanced group access --------------------------- */

export interface GroupAccessInfo {
  isMember: boolean;
  role: string | null;
  muted: boolean;
  permissions: string[];
  rankId: string | null;
  canSee: boolean;
  canJoinDirectly: boolean;
  needsApproval: boolean;
  canViewMessages: boolean;
  visibilityMode: string | null;
}

/** Groups visible to the caller given their team rank + group visibility. */
export async function fetchDiscoverGroups(): Promise<{ groups: GroupInfo[]; rankId: string | null }> {
  return apiRequest<{ groups: GroupInfo[]; rankId: string | null }>('/api/groups/discover');
}

/** Caller's access/eligibility for a group (join/request/view-only state). */
export async function fetchGroupAccess(conversationId: string): Promise<GroupAccessInfo> {
  return apiRequest<GroupAccessInfo>(`/api/groups/${encodeURIComponent(conversationId)}/access`);
}

/** Join directly or create a join request. */
export async function requestOrJoinGroup(conversationId: string, message = ''): Promise<{ joined: boolean; pending: boolean }> {
  return apiRequest<{ joined: boolean; pending: boolean }>(`/api/groups/${encodeURIComponent(conversationId)}/join`, {
    method: 'POST',
    body: { message },
  });
}

export async function cancelJoinRequest(conversationId: string): Promise<void> {
  await apiRequest(`/api/groups/${encodeURIComponent(conversationId)}/join`, { method: 'DELETE' });
}

export async function leaveGroupAdvanced(conversationId: string): Promise<void> {
  await apiRequest(`/api/groups/${encodeURIComponent(conversationId)}/leave`, { method: 'POST' });
}

export async function fetchGroupAnnouncements(conversationId: string): Promise<{ announcements: { id: string; title: string; body: string; pinned: boolean; authorName: string; createdAt: string | null }[] }> {
  return apiRequest(`/api/groups/${encodeURIComponent(conversationId)}/announcements`);
}

export async function shareMatchToGroups(matchId: string, conversationIds: string[], note = ''): Promise<{ shared: string[]; skipped: { conversationId: string; reason: string }[] }> {
  return apiRequest('/api/groups/share-match', { method: 'POST', body: { matchId, conversationIds, note } });
}