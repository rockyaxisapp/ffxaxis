import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiClientError } from '../services/apiClient';
import { chatRealtime, type RealtimeEvent } from '../services/chatRealtime';
import { fetchConversations, markChatRead } from '../services/chatService';
import { useAuth } from './useAuth';
import type { CallSession, ChatSettings, ConversationSummary, PresenceState } from '../types/chat';

export type ChatFilter = 'all' | 'unread' | 'groups';

export interface UseChatsResult {
  conversations: ConversationSummary[];
  filtered: ConversationSummary[];
  presence: Record<string, PresenceState>;
  settings: ChatSettings | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  filter: ChatFilter;
  setFilter: (filter: ChatFilter) => void;
  search: string;
  setSearch: (value: string) => void;
  refresh: () => void;
  markRead: (conversationId: string) => void;
  refreshIfStale: () => void;
  /** Incoming call event (for the global ringing banner). */
  incomingCall: CallSession | null;
  clearIncomingCall: () => void;
}

function describeError(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'network_error') return 'You are offline. Check your connection and try again.';
    return err.message;
  }
  return err instanceof Error ? err.message : 'Could not load chats.';
}

export function useChats(): UseChatsResult {
  const { profile } = useAuth();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [presence, setPresence] = useState<Record<string, PresenceState>>({});
  const [settings, setSettings] = useState<ChatSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [search, setSearch] = useState('');
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const conversationIdsRef = useRef<string[]>([]);
  const loadInProgressRef = useRef(false);
  const lastLoadedAtRef = useRef(0);

  const load = useCallback(async (isRefresh = false) => {
    if (loadInProgressRef.current) return;
    loadInProgressRef.current = true;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await fetchConversations(isRefresh);
      lastLoadedAtRef.current = Date.now();
      setConversations(data.conversations);
      setPresence(data.presence);
      setSettings(data.settings);
      conversationIdsRef.current = data.conversations.map((c) => c.id);
      chatRealtime.connect();
      if (conversationIdsRef.current.length > 0) {
        chatRealtime.subscribe(conversationIdsRef.current);
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
      loadInProgressRef.current = false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load(false);
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  // Live updates from the websocket.
  useEffect(() => {
    const unsubscribe = chatRealtime.addListener((event: RealtimeEvent) => {
      if (event.type === 'presence') {
        setPresence((prev) => ({
          ...prev,
          [event.userId]: {
            ...(prev[event.userId] ?? { uid: event.userId, showOnlineStatus: true, showLastSeen: true }),
            online: event.online,
            lastSeenAt: event.lastSeenAt,
          },
        }));
      } else if (event.type === 'message') {
        const message = event.message as {
          senderId: string;
          text: string;
          type: string;
          createdAt: string | null;
          conversationId: string;
        };
        setConversations((prev) => {
          const next = prev.map((c) =>
            c.id === event.conversationId
              ? {
                ...c,
                lastMessage: {
                  text: message.type === 'text' ? message.text : `[${message.type}]`,
                  senderId: message.senderId,
                  senderName: c.lastMessage?.senderName ?? '',
                  type: message.type,
                  createdAt: message.createdAt,
                },
                lastActivityAt: message.createdAt,
                unreadCount: c.unreadCount + (message.senderId === profile?.uid ? 0 : 1),
              }
              : c,
          );
          return [...next].sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            if (a.isGloballyPinned !== b.isGloballyPinned) return a.isGloballyPinned ? -1 : 1;
            return (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '');
          });
        });
      } else if (event.type === 'read') {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === event.conversationId && event.userId !== undefined ? { ...c } : c,
          ),
        );
      } else if (event.type === 'call' && event.event === 'ringing') {
        const call = event.call as CallSession;
        setIncomingCall(call);
      }
    });
    return unsubscribe;
  }, [profile?.uid]);

  const refresh = useCallback(() => {
    void load(true);
  }, [load]);

  const refreshIfStale = useCallback(() => {
    if (Date.now() - lastLoadedAtRef.current >= 30_000) {
      void load(lastLoadedAtRef.current > 0);
    }
  }, [load]);

  const markRead = useCallback((conversationId: string) => {
    setConversations((prev) => prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c)));
    chatRealtime.markRead(conversationId);
    void markChatRead(conversationId).catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === 'unread' && c.unreadCount === 0) return false;
      if (filter === 'groups' && c.type !== 'group') return false;
      if (!needle) return true;
      return (
        c.title.toLowerCase().includes(needle) ||
        (c.lastMessage?.text ?? '').toLowerCase().includes(needle)
      );
    });
  }, [conversations, filter, search]);

  return {
    conversations,
    filtered,
    presence,
    settings,
    loading,
    refreshing,
    error,
    filter,
    setFilter,
    search,
    setSearch,
    refresh,
    refreshIfStale,
    markRead,
    incomingCall,
    clearIncomingCall: () => setIncomingCall(null),
  };
}
