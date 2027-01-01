import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  Linking,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  useAudioPlayer,
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
} from 'expo-audio';

import { ImageViewer, useImageViewer } from '../components/ImageViewer';

import { useAppDialog } from '../components/AppDialog';
import { useAuth } from '../hooks/useAuth';
import { ChatBackground } from '../components/ChatBackground';
import { chatRealtime, type RealtimeEvent } from '../services/chatRealtime';
import {
  claimCallSlot,
  getActiveCall,
  releaseCallSlot,
  reserveActiveCall,
} from '../services/callController';
import {
  deleteChatMessage,
  editChatMessage,
  fetchGroupDetails,
  fetchMessages,
  forwardChatMessage,
  fetchActiveGroupCall,
  getCallToken,
  callAction,
  markChatRead,
  reactToChatMessage,
  sendChatMessage,
  startCall,
  uploadChatMedia,
} from '../services/chatService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  CHAT_REACTIONS,
  type ChatMessage,
  type CallSession,
  type GroupInfo,
  type GroupMember,
  type ReactionType,
} from '../types/chat';

type Nav = NativeStackNavigationProp<MainStackParamList, 'Conversation'>;
type Route = RouteProp<MainStackParamList, 'Conversation'>;

function timeLabel(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  if (sameDay) return `${hours}:${minutes}`;
  return `${date.getDate()}/${date.getMonth() + 1} ${hours}:${minutes}`;
}

function formatDuration(ms: number | undefined): string {
  if (!ms) return '0:00';
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const IMAGE_MAX_WIDTH = 220;
const IMAGE_MIN_WIDTH = 120;
const CONVERSATION_CACHE_TTL_MS = 20_000;
const MAX_CACHED_CONVERSATIONS = 24;

interface CachedConversationMessages {
  messages: ChatMessage[];
  nextCursor: string | null;
  fetchedAt: number;
}

const conversationMessageCache = new Map<string, CachedConversationMessages>();

function cacheConversationMessages(key: string, entry: CachedConversationMessages): void {
  conversationMessageCache.delete(key);
  conversationMessageCache.set(key, entry);
  while (conversationMessageCache.size > MAX_CACHED_CONVERSATIONS) {
    const oldestKey = conversationMessageCache.keys().next().value;
    if (oldestKey === undefined) break;
    conversationMessageCache.delete(oldestKey);
  }
}

/** Responsive image sizing: scales to the attachment's aspect ratio within sensible bounds. */
function responsiveImageStyle(width?: number, height?: number): { width: number; height: number } {
  if (!width || !height || width <= 0 || height <= 0) return { width: IMAGE_MAX_WIDTH, height: 160 };
  const ratio = width / height;
  let w = IMAGE_MAX_WIDTH;
  let h = Math.round(w / ratio);
  if (h > 280) {
    h = 280;
    w = Math.round(h * ratio);
  }
  if (w < IMAGE_MIN_WIDTH) w = IMAGE_MIN_WIDTH;
  return { width: w, height: h };
}

export default function ConversationScreen() {
  const { showDialog } = useAppDialog();
  const viewer = useImageViewer();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { conversationId, title } = route.params;
  const { profile } = useAuth();
  const myUid = profile?.uid ?? '';
  const messageCacheKey = JSON.stringify([myUid, conversationId]);
  const initialMessageCache = conversationMessageCache.get(messageCacheKey);

  const [messages, setMessages] = useState<ChatMessage[]>(initialMessageCache?.messages ?? []);
  const messagesRef = useRef<ChatMessage[]>([]);
  const loadInProgressRef = useRef(false);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [cursor, setCursor] = useState<string | null>(initialMessageCache?.nextCursor ?? null);
  const [loading, setLoading] = useState(!initialMessageCache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [reactionTarget, setReactionTarget] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, number>>({});
  const [peerOnline, setPeerOnline] = useState(false);
  const [group, setGroup] = useState<GroupInfo | null>(null);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [activeGroupCall, setActiveGroupCall] = useState<CallSession | null>(null);
  const [activeGroupCallError, setActiveGroupCallError] = useState<string | null>(null);
  const [joiningGroupCall, setJoiningGroupCall] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Media + voice message state.
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [pendingVoice, setPendingVoice] = useState<{ uri: string; durationMs: number } | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const player = useAudioPlayer(pendingVoice ? { uri: pendingVoice.uri } : null);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    if (loadInProgressRef.current) return;
    loadInProgressRef.current = true;
    setError(null);
    try {
      const cached = conversationMessageCache.get(messageCacheKey);
      if (cached) {
        setMessages(cached.messages);
        setCursor(cached.nextCursor);
        setLoading(false);
      } else {
        setLoading(true);
      }
      if (cached && Date.now() - cached.fetchedAt < CONVERSATION_CACHE_TTL_MS) {
        chatRealtime.subscribe([conversationId]);
        chatRealtime.markRead(conversationId);
        await markChatRead(conversationId).catch(() => undefined);
        return;
      }

      const page = await fetchMessages(conversationId, { limit: 30 });
      setMessages(page.messages);
      setCursor(page.nextCursor);
      cacheConversationMessages(messageCacheKey, {
        messages: page.messages,
        nextCursor: page.nextCursor,
        fetchedAt: Date.now(),
      });
      await markChatRead(conversationId).catch(() => undefined);
      chatRealtime.subscribe([conversationId]);
      chatRealtime.markRead(conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load messages.');
    } finally {
      setLoading(false);
      loadInProgressRef.current = false;
    }
  }, [conversationId, messageCacheKey]);

  useEffect(() => {
    const cached = conversationMessageCache.get(messageCacheKey);
    if (!messages.length && !cached) return;
    const savedMessages = messages.filter((message) =>
      !message.id.startsWith('local-') && !message.pending && !message.failed,
    );
    cacheConversationMessages(messageCacheKey, {
      messages: savedMessages,
      nextCursor: cursor,
      fetchedAt: cached?.fetchedAt ?? 0,
    });
  }, [conversationId, cursor, messageCacheKey, messages]);

  useEffect(() => {
    void Promise.resolve().then(load);
    // No cancelled flag — load() is idempotent and the subscription
    // is managed separately in the realtime listener below.
  }, [load]);

  // Slow safety-net poll (12s) for the rare case the WebSocket drops. Live
  // updates come from the WebSocket (Render supports WebSockets); this only
  // catches missed events to avoid relying on polling for delivery.
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const last = messagesRef.current.filter((m) => !m.pending && !m.failed && !m.id.startsWith('temp-')).slice(-1)[0];
        const res = await fetchMessages(conversationId, { limit: 50, ...(last ? { after: last.id } : {}) });
        const incoming = res.messages;
        if (incoming.length === 0) return;
        setMessages((prev) => {
          const ids = new Set(prev.map((m) => m.id));
          const fresh = incoming.filter((m) => !ids.has(m.id));
          return fresh.length ? [...prev, ...fresh] : prev;
        });
        if (incoming.length > 0) await markChatRead(conversationId).catch(() => undefined);
      } catch {
        // best effort — next tick retries
      }
    }, 12000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Group info (for header menu / calls).
  useEffect(() => {
    if (route.params.isGroup === false) return;
    let cancelled = false;
    fetchGroupDetails(conversationId)
      .then((details) => {
        if (!cancelled) {
          setGroup(details.group);
          setGroupMembers(details.members);
        }
      })
      .catch(() => undefined);
    fetchActiveGroupCall(conversationId)
      .then((call) => {
        if (!cancelled) {
          setActiveGroupCall(call);
          setActiveGroupCallError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setActiveGroupCallError(err instanceof Error ? err.message : 'Could not check for an active call.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, route.params.isGroup]);

  // Live events for this conversation.
  useEffect(() => {
    const unsubscribe = chatRealtime.addListener((event: RealtimeEvent) => {
      if (event.type === 'message' && event.conversationId === conversationId) {
        const incoming = event.message as ChatMessage;
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        if (incoming.senderId !== myUid) {
          chatRealtime.markRead(conversationId);
          void markChatRead(conversationId).catch(() => undefined);
        }
      } else if (event.type === 'message:update' && event.conversationId === conversationId) {
        const updated = event.message as ChatMessage;
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      } else if (event.type === 'message:delete' && event.conversationId === conversationId) {
        if (event.mode === 'all') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === event.messageId ? { ...m, deletedForEveryone: true, text: '', attachment: null } : m,
            ),
          );
        } else if (event.by === myUid) {
          setMessages((prev) => prev.filter((m) => m.id !== event.messageId));
        }
      } else if (event.type === 'message:reaction' && event.conversationId === conversationId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === event.messageId ? { ...m, reactions: event.reactions } : m)),
        );
      } else if (event.type === 'typing' && event.conversationId === conversationId) {
        if (event.userId !== myUid) {
          setTypingUsers((prev) => {
            const next = { ...prev };
            if (event.isTyping) next[event.userId] = Date.now();
            else delete next[event.userId];
            return next;
          });
        }
      } else if (event.type === 'call') {
        const call = event.call as CallSession;
        if (
          call?.conversationId === conversationId &&
          call.isGroup &&
          call.status === 'active'
        ) {
          setActiveGroupCall(call);
        } else if (call?.conversationId === conversationId && call.status === 'ended') {
          setActiveGroupCall(null);
        }
      }
    });
    return unsubscribe;
  }, [conversationId, myUid]);

  // Cleanup stale typing indicators.
  useEffect(() => {
    const interval = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        const next: Record<string, number> = {};
        let changed = false;
        for (const [uid, at] of Object.entries(prev)) {
          if (now - at < 5000) next[uid] = at;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const onType = (value: string) => {
    setText(value);
    chatRealtime.setTyping(conversationId, true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => chatRealtime.setTyping(conversationId, false), 2000);
  };

  const loadOlder = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchMessages(conversationId, { limit: 30, before: cursor });
      setMessages((prev) => [...page.messages, ...prev]);
      setCursor(page.nextCursor);
    } catch {
      // Keep current messages on failure.
    } finally {
      setLoadingMore(false);
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    if (editing) {
      // Editing still needs the server round-trip.
      setSending(true);
      try {
        const updated = await editChatMessage(conversationId, editing.id, body);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setEditing(null);
        setText('');
      } catch (err) {
        showDialog('Message not edited', err instanceof Error ? err.message : 'Try again');
      } finally {
        setSending(false);
      }
      return;
    }
    // Optimistic send: show the message immediately (local temp id), clear input,
    // then reconcile with the server copy when it responds.
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId,
      senderId: myUid,
      senderAvatar: profile?.profileImageUrl ?? '',
      type: 'text',
      text: body,
      attachment: null,
      replyToMessageId: replyTo?.id ?? null,
      replyPreview: replyTo ? { id: replyTo.id, senderId: replyTo.senderId, text: replyTo.text || '[attachment]' } : null,
      reactions: {},
      editedAt: null,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      isMine: true,
      pending: true,
    };
    const pendingReplyTo = replyTo;
    setMessages((prev) => [...prev, optimistic]);
    setText('');
    setReplyTo(null);
    chatRealtime.setTyping(conversationId, false);
    setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
    try {
      const sent = await sendChatMessage(conversationId, {
        text: body,
        replyToMessageId: pendingReplyTo?.id ?? null,
      });
      // Replace the temp message with the authoritative server message (dedupe by id).
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId && m.id !== sent.id);
        return [...withoutTemp, sent];
      });
      setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
    } catch (err) {
      // Mark the optimistic message as failed (user can retry by tapping).
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
      showDialog('Message not sent', err instanceof Error ? err.message : 'Try again');
    }
  };

  const appendMessage = (message: ChatMessage) => {
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 100);
  };

  /** Retries a failed optimistic message (tap the warning icon). */
  const retryMessage = async (item: ChatMessage) => {
    if (item.type !== 'text' || !item.text.trim()) return;
    const tempId = item.id;
    setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, pending: true, failed: false } : m)));
    try {
      const sent = await sendChatMessage(conversationId, {
        text: item.text,
        replyToMessageId: item.replyToMessageId ?? null,
      });
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId && m.id !== sent.id);
        return [...withoutTemp, sent];
      });
      setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 60);
    } catch (err) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, pending: false, failed: true } : m)));
      showDialog('Message not sent', err instanceof Error ? err.message : 'Try again');
    }
  };

  /** Uploads media and sends it as a message of the matching type. */
  const uploadAndSend = async (
    file: { uri: string; name: string; type: string },
    type: 'image' | 'video' | 'file' | 'audio',
    extra?: { durationMs?: number },
  ) => {
    setUploadingMedia(true);
    try {
      const uploaded = await uploadChatMedia(conversationId, file);
      const sent = await sendChatMessage(conversationId, {
        type,
        text: '',
        attachment: {
          url: uploaded.url,
          mimeType: uploaded.mimeType || file.type,
          name: uploaded.name || file.name,
          size: uploaded.size || 0,
          width: uploaded.width,
          height: uploaded.height,
          durationMs: extra?.durationMs ?? uploaded.durationMs,
        },
        replyToMessageId: replyTo?.id ?? null,
      });
      appendMessage(sent);
      setReplyTo(null);
    } catch (err) {
      showDialog('Upload failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showDialog('Permission required', 'Photo library permission is needed to send images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const isVideo = asset.type === 'video' || (asset.mimeType ?? '').startsWith('video/');
    const name = asset.fileName ?? `${isVideo ? 'video' : 'image'}_${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`;
    await uploadAndSend(
      {
        uri: asset.uri,
        name,
        type: asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
      },
      isVideo ? 'video' : 'image',
      { durationMs: asset.duration ?? undefined },
    );
  };

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    await uploadAndSend(
      { uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream' },
      'file',
    );
  };

  const startRecording = async () => {
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        showDialog('Microphone permission', 'Microphone access is needed to record voice messages.');
        return;
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      setRecordingMs(0);
      recTimer.current = setInterval(() => setRecordingMs((ms) => ms + 200), 200);
    } catch (err) {
      showDialog('Recording failed', err instanceof Error ? err.message : 'Try again');
    }
  };

  const stopRecording = async (keep: boolean) => {
    if (recTimer.current) {
      clearInterval(recTimer.current);
      recTimer.current = null;
    }
    try {
      await recorder.stop();
    } catch {
      // Ignore stop errors.
    }
    setRecording(false);
    const uri = recorder.uri;
    if (keep && uri) {
      setPendingVoice({ uri, durationMs: Math.max(500, recordingMs) });
    } else {
      setPendingVoice(null);
    }
    setRecordingMs(0);
  };

  const sendVoice = async () => {
    if (!pendingVoice) return;
    const voice = pendingVoice;
    setPendingVoice(null);
    await uploadAndSend(
      { uri: voice.uri, name: `voice_${Date.now()}.m4a`, type: 'audio/m4a' },
      'audio',
      { durationMs: voice.durationMs },
    );
  };

  const playVoice = async (message: ChatMessage) => {
    if (!message.attachment) return;
    if (playingId === message.id) {
      player.pause();
      setPlayingId(null);
      return;
    }
    try {
      player.replace({ uri: message.attachment.url });
      player.play();
      setPlayingId(message.id);
    } catch {
      showDialog('Playback failed', 'Could not play this voice message.');
    }
  };

  const openAttachmentMenu = () => {
    showDialog('Send', undefined, [
      { text: 'Photo / Video', onPress: () => void pickImage() },
      { text: 'Document', onPress: () => void pickDocument() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const react = async (message: ChatMessage, type: ReactionType) => {
    setReactionTarget(null);
    try {
      const result = await reactToChatMessage(conversationId, message.id, type);
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, reactions: result.reactions } : m)));
    } catch (err) {
      showDialog('Reaction failed', err instanceof Error ? err.message : 'Try again');
    }
  };

  const deleteMessage = (message: ChatMessage) => {
    showDialog('Delete message', 'What do you want to do?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete for me',
        onPress: async () => {
          try {
            await deleteChatMessage(conversationId, message.id, 'me');
            setMessages((prev) => prev.filter((m) => m.id !== message.id));
          } catch (err) {
            showDialog('Delete failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
      ...(message.senderId === myUid
        ? [
          {
            text: 'Delete for everyone',
            style: 'destructive' as const,
            onPress: async () => {
              try {
                await deleteChatMessage(conversationId, message.id, 'all');
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === message.id ? { ...m, deletedForEveryone: true, text: '', attachment: null } : m,
                  ),
                );
              } catch (err) {
                showDialog('Delete failed', err instanceof Error ? err.message : 'Try again');
              }
            },
          },
        ]
        : []),
    ]);
  };

  const forward = (message: ChatMessage) => {
    showDialog('Forward message', 'Forward to another conversation?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forward here',
        onPress: async () => {
          try {
            await forwardChatMessage(conversationId, message.id, [conversationId]);
            showDialog('Forwarded', 'Message forwarded.');
          } catch (err) {
            showDialog('Forward failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
    ]);
  };

  const startVoiceCall = async (kind: 'voice' | 'video') => {
    if (!claimCallSlot()) {
      showDialog('Call already active', 'End your current call before starting another one.');
      return;
    }
    try {
      const result = await startCall({
        kind,
        conversationId,
        isGroup: Boolean(route.params.isGroup ?? group),
      });
      if (!reserveActiveCall(result.call.id, {
        kind,
        isGroup: result.call.isGroup,
        conversationId,
        role: 'caller',
        peerName: title,
      })) {
        await callAction(result.call.id, 'end');
        throw new Error('You are already in another call.');
      }
      navigation.navigate('Call', {
        callId: result.call.id,
        kind,
        isGroup: result.call.isGroup,
        conversationId,
        role: 'caller',
        room: result.token.room,
        token: result.token.token,
        url: result.token.url,
        peerName: title,
      });
    } catch (err) {
      releaseCallSlot();
      showDialog(kind === 'video' ? 'Video call' : 'Voice call', err instanceof Error ? err.message : 'Try again');
    }
  };

  const joinActiveGroupCall = async () => {
    if (!activeGroupCall || joiningGroupCall) return;
    if (!claimCallSlot()) {
      const current = getActiveCall();
      if (current?.callId === activeGroupCall.id) {
        navigation.navigate('Call', {
          callId: current.callId,
          ...current.metadata,
        });
      } else {
        showDialog('Call already active', 'End your current call before joining another one.');
      }
      return;
    }
    setJoiningGroupCall(true);
    try {
      const result = await getCallToken(activeGroupCall.id);
      if (!reserveActiveCall(result.call.id, {
        kind: result.call.kind,
        isGroup: true,
        conversationId,
        role: 'caller',
        peerName: title,
      })) {
        throw new Error('You are already in another call.');
      }
      navigation.navigate('Call', {
        callId: result.call.id,
        kind: result.call.kind,
        isGroup: true,
        conversationId,
        role: 'caller',
        room: result.token.room,
        token: result.token.token,
        url: result.token.url,
        peerName: title,
      });
    } catch (err) {
      showDialog('Join group call', err instanceof Error ? err.message : 'Could not join the call.');
    } finally {
      releaseCallSlot();
      setJoiningGroupCall(false);
    }
  };

  const openMenu = () => {
    showDialog('Message options', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy text', onPress: () => { } },
    ]);
  };
  void openMenu;

  /** Day header text for date dividers between messages. */
  const dayLabel = (iso: string | null): string => {
    if (!iso) return '';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const renderMessage = ({ item, index }: { item: ChatMessage; index: number }) => {
    const mine = item.senderId === myUid;
    const prev = messages[index - 1];
    const next = messages[index + 1];
    const sameDayPrev = prev && dayLabel(prev.createdAt) === dayLabel(item.createdAt);
    const sameSenderPrev = prev?.senderId === item.senderId && sameDayPrev;
    const sameSenderNext = next?.senderId === item.senderId && dayLabel(next.createdAt) === dayLabel(item.createdAt);
    const senderMember = groupMembers.find((member) => member.userId === item.senderId);
    const senderAvatar = mine
      ? profile?.profileImageUrl || item.senderAvatar
      : group
        ? senderMember?.user.avatar || item.senderAvatar
        : route.params.otherUserAvatar || item.senderAvatar;
    const senderName = senderMember?.user.realName || senderMember?.user.username || `Member ${item.senderId.slice(-4)}`;
    // Messenger-style grouping: first of a run shows avatar/name, last shows the
    // read/delivered ticks + time; middle bubbles are tightened.
    const isFirstInGroup = !sameSenderPrev;
    const isLastInGroup = !sameSenderNext;
    const showDayDivider = !sameDayPrev;
    const reactions = Object.entries(item.reactions ?? {}).filter(([, users]) => users.length > 0);

    const bubbleShape = [
      styles.bubble,
      mine ? styles.bubbleMine : styles.bubbleOther,
      !isFirstInGroup && (mine ? styles.bubbleMineMid : styles.bubbleOtherMid),
      !isLastInGroup && (mine ? styles.bubbleMineMid : styles.bubbleOtherMid),
      isFirstInGroup && (mine ? styles.bubbleMineFirst : styles.bubbleOtherFirst),
      isLastInGroup && (mine ? styles.bubbleMineLast : styles.bubbleOtherLast),
    ];

    return (
      <View>
        {showDayDivider ? <Text style={styles.dayDivider}>{dayLabel(item.createdAt)}</Text> : null}
        <View
          style={[
            styles.messageRow,
            mine && styles.messageRowMine,
            isFirstInGroup && { marginTop: 6 },
            !isLastInGroup && { marginBottom: 0 },
          ]}
        >
          {isFirstInGroup ? (
            <View style={[styles.senderAvatar, mine && styles.senderAvatarMine]}>
              {senderAvatar ? (
                <Image source={{ uri: senderAvatar }} style={styles.senderAvatarImage} />
              ) : (
                <Ionicons name="person" size={16} color={colors.primaryBright} />
              )}
            </View>
          ) : (
            <View style={{ width: 28 }} />
          )}

          <View style={{ maxWidth: '80%' }}>
            {!mine && isFirstInGroup && group ? (
              <Text style={styles.senderName} numberOfLines={1}>
                {senderName}
              </Text>
            ) : null}

            <Pressable
              onLongPress={() => setReactionTarget(reactionTarget === item.id ? null : item.id)}
              delayLongPress={280}
              style={bubbleShape}
            >
              {item.replyPreview ? (
                <View style={[styles.replyQuote, mine && styles.replyQuoteMine]}>
                  <Text style={[styles.replyQuoteText, !mine && { color: colors.textMuted }]} numberOfLines={2}>
                    ↪ {item.replyPreview.text}
                  </Text>
                </View>
              ) : null}

              {item.deletedForEveryone ? (
                <Text style={[styles.messageText, { fontStyle: 'italic', color: colors.textFaint }]}>
                  Message deleted
                </Text>
              ) : (
                <>
                  {item.type === 'image' && item.attachment ? (
                    <Pressable onPress={() => viewer.open(item.attachment!.url, 'Photo')}>
                      <Image
                        source={{ uri: item.attachment.url }}
                        style={[
                          styles.imageAttachment,
                          responsiveImageStyle(item.attachment.width, item.attachment.height),
                        ]}
                        resizeMode="cover"
                      />
                    </Pressable>
                  ) : null}
                  {item.type === 'match' && item.attachment ? (
                    <Pressable
                      onPress={() => {
                        const mid = item.attachment?.matchShare?.matchId;
                        if (mid) navigation.navigate('MatchDetail', { matchId: mid });
                      }}
                      style={styles.matchCard}
                      accessibilityRole="button"
                      accessibilityLabel="Open shared match"
                    >
                      {item.attachment.matchShare?.coverImageUrl ? (
                        <Image source={{ uri: item.attachment.matchShare.coverImageUrl }} style={styles.matchCardCover} />
                      ) : (
                        <View style={[styles.matchCardCover, styles.matchCardCoverFallback]}>
                          <Ionicons name="game-controller" size={26} color={colors.primaryBright} />
                        </View>
                      )}
                      <View style={styles.matchCardBody}>
                        <Text style={styles.matchCardKind}>SHARED MATCH</Text>
                        <Text style={styles.matchCardTitle} numberOfLines={1}>
                          {item.attachment.matchShare?.title || 'Match'}
                        </Text>
                        <Text style={styles.matchCardMeta} numberOfLines={1}>
                          {[item.attachment.matchShare?.categoryName, item.attachment.matchShare?.matchDate, item.attachment.matchShare?.startTime]
                            .filter(Boolean)
                            .join(' · ') || 'Tap to view'}
                        </Text>
                        <View style={styles.matchCardOpenRow}>
                          <Text style={styles.matchCardOpenText}>Open match</Text>
                          <Ionicons name="chevron-forward" size={14} color={colors.primaryBright} />
                        </View>
                      </View>
                    </Pressable>
                  ) : null}
                  {item.type === 'video' && item.attachment ? (
                    <Pressable onPress={() => void Linking.openURL(item.attachment!.url)} style={styles.videoAttachment}>
                      <Ionicons name="play-circle" size={38} color={colors.white} />
                      <Text style={styles.attachmentLabel}>Video</Text>
                    </Pressable>
                  ) : null}
                  {item.type === 'file' && item.attachment ? (
                    <Pressable onPress={() => void Linking.openURL(item.attachment!.url)} style={styles.fileAttachment}>
                      <Ionicons name="document-attach-outline" size={22} color={colors.primaryBright} />
                      <Text style={styles.fileName} numberOfLines={1}>
                        {item.attachment.name || 'File'}
                      </Text>
                    </Pressable>
                  ) : null}
                  {item.type === 'audio' && item.attachment ? (
                    <Pressable onPress={() => void playVoice(item)} style={styles.voiceRow}>
                      <Ionicons
                        name={playingId === item.id ? 'pause-circle' : 'play-circle'}
                        size={30}
                        color={mine ? colors.white : colors.primaryBright}
                      />
                      <View style={styles.waveform}>
                        {(item.attachment.waveform ?? Array.from({ length: 24 }, (_, i) => 0.3 + ((i * 7) % 10) / 20)).map(
                          (v, i) => (
                            <View
                              key={i}
                              style={[styles.waveBar, { height: 6 + v * 20 }, mine && { backgroundColor: 'rgba(255,255,255,0.9)' }]}
                            />
                          ),
                        )}
                      </View>
                      <Text style={[styles.voiceDuration, mine && { color: colors.white }]}>
                        {formatDuration(item.attachment.durationMs)}
                      </Text>
                    </Pressable>
                  ) : null}
                  {item.text ? (
                    <Text style={[styles.messageText, mine && styles.messageTextMine]}>{item.text}</Text>
                  ) : null}
                </>
              )}

              {/* Time + ticks inside the bubble, shown on the last message of a run. */}
              {isLastInGroup || item.pending || item.failed ? (
                <View style={styles.messageFooter}>
                  {item.editedAt ? <Text style={styles.editedLabel}>edited </Text> : null}
                  <Text style={styles.messageTime}>{timeLabel(item.createdAt)}</Text>
                  {mine ? (
                    item.pending ? (
                      <Ionicons name="time-outline" size={12} color="rgba(255,255,255,0.65)" style={{ marginLeft: 4 }} />
                    ) : item.failed ? (
                      <Pressable
                        onPress={() => void retryMessage(item)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Retry sending message"
                      >
                        <Ionicons name="alert-circle" size={14} color={colors.warning} style={{ marginLeft: 4 }} />
                      </Pressable>
                    ) : item.id.startsWith('local-') ? null : (
                      <Ionicons
                        name="checkmark-done"
                        size={14}
                        color={colors.primaryBright}
                        style={{ marginLeft: 4 }}
                      />
                    )
                  ) : null}
                </View>
              ) : null}
            </Pressable>

            {reactions.length > 0 ? (
              <View style={[styles.reactionsRow, mine && { justifyContent: 'flex-end' }]}>
                {reactions.map(([type, users]) => {
                  const meta = CHAT_REACTIONS.find((r) => r.type === type);
                  return (
                    <View key={type} style={[styles.reactionPill, users.includes(myUid) && styles.reactionPillMine]}>
                      <Text style={styles.reactionEmoji}>{meta?.emoji ?? '👍'}</Text>
                      <Text style={styles.reactionCount}>{users.length}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>

          {reactionTarget === item.id && !item.deletedForEveryone ? (
            <View style={[styles.quickActions, mine && { alignSelf: 'flex-end' }]}>
              <View style={styles.reactionPicker}>
                {CHAT_REACTIONS.map((r) => (
                  <Pressable key={r.type} onPress={() => void react(item, r.type)} style={styles.reactionBtn}>
                    <Text style={{ fontSize: 20 }}>{r.emoji}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => {
                    setReplyTo(item);
                    setReactionTarget(null);
                  }}
                  style={styles.actionBtn}
                >
                  <Ionicons name="return-up-back-outline" size={15} color={colors.textMuted} />
                  <Text style={styles.actionLabel}>Reply</Text>
                </Pressable>
                {mine && item.type === 'text' ? (
                  <Pressable
                    onPress={() => {
                      setEditing(item);
                      setText(item.text);
                      setReactionTarget(null);
                    }}
                    style={styles.actionBtn}
                  >
                    <Ionicons name="create-outline" size={15} color={colors.textMuted} />
                    <Text style={styles.actionLabel}>Edit</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => forward(item)} style={styles.actionBtn}>
                  <Ionicons name="arrow-redo-outline" size={15} color={colors.textMuted} />
                  <Text style={styles.actionLabel}>Forward</Text>
                </Pressable>
                <Pressable onPress={() => deleteMessage(item)} style={styles.actionBtn}>
                  <Ionicons name="trash-outline" size={15} color={colors.danger} />
                  <Text style={[styles.actionLabel, { color: colors.danger }]}>Delete</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  // Presence: mark the other user online when the socket reports it.
  useEffect(() => {
    const otherId = route.params.otherUserId;
    if (!otherId) return;
    const unsubscribe = chatRealtime.addListener((event) => {
      if (event.type === 'presence' && event.userId === otherId) {
        setPeerOnline(event.online);
      }
    });
    return unsubscribe;
  }, [route.params.otherUserId]);

  const typingNames = Object.keys(typingUsers).length;

  return (
    <>
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
        >
        <View style={styles.headerRow}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.headerBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Pressable
          onPress={() =>
            group
              ? navigation.navigate('GroupInfo', { conversationId })
              : navigation.navigate('UserProfile', { userId: route.params.otherUserId ?? '' })
          }
          style={styles.headerCenter}
        >
          <View style={[styles.headerAvatar, group && { backgroundColor: 'rgba(168, 85, 247, 0.32)' }]}>
            {group?.picture || (!group && route.params.otherUserAvatar) ? (
              <Image
                source={{ uri: group?.picture || route.params.otherUserAvatar! }}
                style={styles.headerAvatarImg}
              />
            ) : (
              <Ionicons name={group ? 'people' : 'person'} size={17} color={group ? colors.authPurple : colors.primaryBright} />
            )}
            {!group && peerOnline ? <View style={styles.headerOnlineDot} /> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[styles.headerSub, peerOnline && typingNames === 0 && { color: colors.success }]} numberOfLines={1}>
              {typingNames > 0
                ? 'typing…'
                : group
                  ? `${group.name}${group.isOfficial ? ' · Official' : ''}`
                  : peerOnline
                    ? 'Active now'
                    : 'Private chat'}
            </Text>
          </View>
        </Pressable>
        {!group || group.isOfficial || group.whoCanSendMessages !== 'admins' ? (
          <>
            <Pressable onPress={() => void startVoiceCall('voice')} hitSlop={8} style={styles.headerBtn}>
              <Ionicons name="call-outline" size={21} color={colors.primaryBright} />
            </Pressable>
            <Pressable onPress={() => void startVoiceCall('video')} hitSlop={8} style={styles.headerBtn}>
              <Ionicons name="videocam-outline" size={22} color={colors.primaryBright} />
            </Pressable>
          </>
        ) : null}
      </View>

      {activeGroupCall ? (
        <Pressable
          onPress={() => void joinActiveGroupCall()}
          disabled={joiningGroupCall}
          style={({ pressed }) => [styles.activeCallBanner, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.activeCallIcon}>
            <Ionicons name={activeGroupCall.kind === 'video' ? 'videocam' : 'call'} size={18} color={colors.white} />
          </View>
          <View style={styles.activeCallCopy}>
            <Text style={styles.activeCallTitle}>Live group call</Text>
            <Text style={styles.activeCallSubtitle}>Tap to join your group</Text>
          </View>
          {joiningGroupCall ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <View style={styles.joinCallPill}>
              <Text style={styles.joinCallLabel}>Join</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.white} />
            </View>
          )}
        </Pressable>
      ) : null}
      {activeGroupCallError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{activeGroupCallError}</Text>
          <Pressable
            onPress={() => {
              setActiveGroupCallError(null);
              void fetchActiveGroupCall(conversationId)
                .then(setActiveGroupCall)
                .catch((err: unknown) => {
                  setActiveGroupCallError(err instanceof Error ? err.message : 'Could not check for an active call.');
                });
            }}
          >
            <Text style={{ color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' }}>
              Retry
            </Text>
          </Pressable>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primaryBright} />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          inverted
          // Inverted list: newest message at the bottom → the chat always opens
          // at the LAST message (not the first) without relying on scrollToEnd.
          data={[...messages].reverse()}
          keyExtractor={(m) => m.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => setReactionTarget(null)}
          ListFooterComponent={
            cursor ? (
              <Pressable onPress={() => void loadOlder()} disabled={loadingMore} style={styles.loadOlder}>
                {loadingMore ? (
                  <ActivityIndicator color={colors.primaryBright} />
                ) : (
                  <Text style={styles.loadOlderText}>Load older messages</Text>
                )}
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={<Text style={styles.emptyText}>No messages yet. Say hello 👋</Text>}
        />
      )}

      {replyTo || editing ? (
        <View style={styles.composeBanner}>
          <Text style={styles.composeBannerText} numberOfLines={1}>
            {editing ? `Editing message` : `Replying to: ${replyTo?.text ?? ''}`}
          </Text>
          <Pressable
            onPress={() => {
              setReplyTo(null);
              setEditing(null);
              setText('');
            }}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      {pendingVoice ? (
        <View style={styles.voicePreview}>
          <Ionicons name="mic" size={18} color={colors.primaryBright} />
          <Text style={styles.voicePreviewText}>Voice message · {formatDuration(pendingVoice.durationMs)}</Text>
          <Pressable onPress={() => void playVoice({ id: '__pending__', attachment: { url: pendingVoice.uri, mimeType: 'audio/m4a', name: '', size: 0 } } as ChatMessage)} hitSlop={8}>
            <Ionicons
              name={playingId === '__pending__' ? 'pause-circle' : 'play-circle'}
              size={26}
              color={colors.primaryBright}
            />
          </Pressable>
          <Pressable onPress={() => setPendingVoice(null)} hitSlop={8}>
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </Pressable>
          <Pressable onPress={() => void sendVoice()} disabled={uploadingMedia} style={styles.voiceSendBtn}>
            {uploadingMedia ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <Ionicons name="send" size={16} color={colors.white} />
            )}
          </Pressable>
        </View>
      ) : null}

      {recording ? (
        <View style={styles.recordingBar}>
          <View style={styles.recordingDot} />
          <Text style={styles.recordingText}>Recording… {formatDuration(recordingMs)}</Text>
          <Pressable onPress={() => void stopRecording(false)} style={styles.recordingBtn}>
            <Ionicons name="close" size={18} color={colors.danger} />
            <Text style={styles.recordingCancel}>Cancel</Text>
          </Pressable>
          <Pressable onPress={() => void stopRecording(true)} style={styles.voiceSendBtn}>
            <Ionicons name="checkmark" size={18} color={colors.white} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.composer}>
          <Pressable onPress={openAttachmentMenu} disabled={uploadingMedia} style={styles.composerIcon} accessibilityLabel="Attach">
            {uploadingMedia ? (
              <ActivityIndicator size="small" color={colors.primaryBright} />
            ) : (
              <Ionicons name="add-circle-outline" size={25} color={colors.primaryBright} />
            )}
          </Pressable>
          <TextInput
            value={text}
            onChangeText={onType}
            placeholder={editing ? 'Edit message…' : 'Message…'}
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            multiline
            maxLength={4000}
          />
          {text.trim() ? (
            <Pressable
              onPress={() => void send()}
              disabled={sending}
              style={[styles.sendBtn, sending && { opacity: 0.45 }]}
              accessibilityLabel="Send message"
            >
              {sending ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Ionicons name={editing ? 'checkmark' : 'send'} size={19} color={colors.white} />
              )}
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void startRecording()}
              style={[styles.sendBtn, { backgroundColor: colors.surfaceRaised }]}
              accessibilityLabel="Record voice message"
            >
              <Ionicons name="mic" size={20} color={colors.primaryBright} />
            </Pressable>
          )}
        </View>
      )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ChatBackground>
    {viewer.modal}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(30, 39, 53, 0.8)',
    backgroundColor: 'rgba(9, 13, 22, 0.72)',
    gap: spacing.xs,
  },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs },
  headerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(56, 182, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  headerAvatarImg: { width: 36, height: 36, borderRadius: 18 },
  headerOnlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: '#0B1020',
  },
  headerTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  activeCallBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(27, 149, 91, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(133, 255, 197, 0.45)',
  },
  activeCallIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  activeCallCopy: { flex: 1 },
  activeCallTitle: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  activeCallSubtitle: { color: 'rgba(255,255,255,0.78)', fontSize: typography.tiny.fontSize, marginTop: 2 },
  joinCallPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  joinCallLabel: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  errorBox: { backgroundColor: colors.dangerSoft, padding: spacing.sm },
  errorText: { color: colors.danger, fontSize: typography.tiny.fontSize, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, gap: spacing.xs },
  loadOlder: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: spacing.sm,
  },
  loadOlderText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  emptyText: { color: colors.textFaint, fontSize: typography.small.fontSize, textAlign: 'center', marginTop: spacing.xxl },
  dayDivider: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    letterSpacing: 0.3,
  },
  senderAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(56, 182, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginTop: 18,
  },
  senderAvatarMine: { marginRight: 0, marginLeft: 8 },
  senderAvatarImage: { width: 28, height: 28, borderRadius: 14 },
  senderName: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 3,
    marginLeft: 4,
  },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', marginVertical: 1 },
  messageRowMine: { flexDirection: 'row-reverse' },
  bubble: {
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 20,
  },
  bubbleOther: {
    backgroundColor: 'rgba(19, 25, 39, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.14)',
  },
  bubbleMine: {
    backgroundColor: 'rgba(30, 144, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(120, 200, 255, 0.35)',
  },
  // Tighten corners on consecutive bubbles from the same sender.
  bubbleOtherMid: { borderBottomLeftRadius: 6 },
  bubbleMineMid: { borderBottomRightRadius: 6 },
  bubbleOtherFirst: { borderTopLeftRadius: 20, borderBottomLeftRadius: 6 },
  bubbleMineFirst: { borderTopRightRadius: 20, borderBottomRightRadius: 6 },
  bubbleOtherLast: { borderBottomLeftRadius: 6, borderTopLeftRadius: 6 },
  bubbleMineLast: { borderBottomRightRadius: 6, borderTopRightRadius: 6 },
  replyQuote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.primaryBright,
    paddingLeft: spacing.sm,
    marginBottom: 4,
  },
  replyQuoteMine: { borderLeftColor: 'rgba(255,255,255,0.75)' },
  replyQuoteText: { color: 'rgba(255,255,255,0.85)', fontSize: typography.tiny.fontSize },
  messageText: { color: colors.text, fontSize: typography.body.fontSize, lineHeight: 21 },
  messageTextMine: { color: colors.white },
  messageFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 3 },
  messageTime: { color: 'rgba(255,255,255,0.65)', fontSize: 10 },
  editedLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10, marginLeft: 4 },
  imageAttachment: { width: 220, height: 160, borderRadius: radius.md, marginBottom: 4 },
  matchCard: {
    width: 240,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: 'rgba(12,20,36,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(56,182,255,0.3)',
  },
  matchCardCover: { width: '100%', height: 96 },
  matchCardCoverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(56,182,255,0.12)' },
  matchCardBody: { padding: spacing.sm },
  matchCardKind: { color: colors.primaryBright, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  matchCardTitle: { color: colors.white, fontWeight: '800', fontSize: 13.5, marginTop: 2 },
  matchCardMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  matchCardOpenRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 6 },
  matchCardOpenText: { color: colors.primaryBright, fontWeight: '800', fontSize: 11.5 },
  videoAttachment: {
    width: 220,
    height: 140,
    borderRadius: radius.md,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  attachmentLabel: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  fileAttachment: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 4 },
  fileName: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '600', maxWidth: 150 },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 4 },
  waveform: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 30 },
  waveBar: { width: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.8)' },
  voiceDuration: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  reactionsRow: { flexDirection: 'row', gap: 4, marginTop: 3 },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionPillMine: { backgroundColor: colors.primarySoft },
  reactionEmoji: { fontSize: 12 },
  reactionCount: { color: colors.text, fontSize: 11, fontWeight: '700' },
  quickActions: { marginTop: 6, gap: spacing.sm },
  reactionPicker: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  reactionBtn: { paddingHorizontal: 4 },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionLabel: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  composeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  composeBannerText: { flex: 1, color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(30, 39, 53, 0.8)',
    backgroundColor: 'rgba(9, 13, 22, 0.78)',
  },
  input: {
    flex: 1,
    maxHeight: 110,
    minHeight: 42,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body.fontSize,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerIcon: {
    width: 38,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },
  voicePreviewText: {
    flex: 1,
    color: colors.text,
    fontSize: typography.small.fontSize,
    fontWeight: '600',
  },
  voiceSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
  },
  recordingDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  recordingText: {
    flex: 1,
    color: colors.text,
    fontSize: typography.small.fontSize,
    fontWeight: '700',
  },
  recordingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
  },
  recordingCancel: {
    color: colors.danger,
    fontSize: typography.tiny.fontSize,
    fontWeight: '700',
  },
});
