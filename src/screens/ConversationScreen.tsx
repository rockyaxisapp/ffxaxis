import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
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

import { useAuth } from '../hooks/useAuth';
import { chatRealtime, type RealtimeEvent } from '../services/chatRealtime';
import {
  deleteChatMessage,
  editChatMessage,
  fetchGroupDetails,
  fetchMessages,
  forwardChatMessage,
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
  type GroupInfo,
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

export default function ConversationScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { conversationId, title } = route.params;
  const { profile } = useAuth();
  const myUid = profile?.uid ?? '';

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [reactionTarget, setReactionTarget] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, number>>({});
  const [group, setGroup] = useState<GroupInfo | null>(null);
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
    setError(null);
    try {
      const page = await fetchMessages(conversationId, { limit: 30 });
      setMessages(page.messages);
      setCursor(page.nextCursor);
      await markChatRead(conversationId).catch(() => undefined);
      chatRealtime.subscribe([conversationId]);
      chatRealtime.markRead(conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load messages.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  // Group info (for header menu / calls).
  useEffect(() => {
    if (route.params.isGroup === false) return;
    fetchGroupDetails(conversationId)
      .then((details) => setGroup(details.group))
      .catch(() => undefined);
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
    setSending(true);
    try {
      if (editing) {
        const updated = await editChatMessage(conversationId, editing.id, body);
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setEditing(null);
      } else {
        const sent = await sendChatMessage(conversationId, {
          text: body,
          replyToMessageId: replyTo?.id ?? null,
        });
        setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
        setReplyTo(null);
      }
      setText('');
      chatRealtime.setTyping(conversationId, false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (err) {
      Alert.alert('Message not sent', err instanceof Error ? err.message : 'Try again');
    } finally {
      setSending(false);
    }
  };

  const appendMessage = (message: ChatMessage) => {
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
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
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Try again');
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission required', 'Photo library permission is needed to send images.');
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
        Alert.alert('Microphone permission', 'Microphone access is needed to record voice messages.');
        return;
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      setRecordingMs(0);
      recTimer.current = setInterval(() => setRecordingMs((ms) => ms + 200), 200);
    } catch (err) {
      Alert.alert('Recording failed', err instanceof Error ? err.message : 'Try again');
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
      Alert.alert('Playback failed', 'Could not play this voice message.');
    }
  };

  const openAttachmentMenu = () => {
    Alert.alert('Send', undefined, [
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
      Alert.alert('Reaction failed', err instanceof Error ? err.message : 'Try again');
    }
  };

  const deleteMessage = (message: ChatMessage) => {
    Alert.alert('Delete message', 'What do you want to do?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete for me',
        onPress: async () => {
          try {
            await deleteChatMessage(conversationId, message.id, 'me');
            setMessages((prev) => prev.filter((m) => m.id !== message.id));
          } catch (err) {
            Alert.alert('Delete failed', err instanceof Error ? err.message : 'Try again');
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
                Alert.alert('Delete failed', err instanceof Error ? err.message : 'Try again');
              }
            },
          },
        ]
        : []),
    ]);
  };

  const forward = (message: ChatMessage) => {
    Alert.alert('Forward message', 'Forward to another conversation?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forward here',
        onPress: async () => {
          try {
            await forwardChatMessage(conversationId, message.id, [conversationId]);
            Alert.alert('Forwarded', 'Message forwarded.');
          } catch (err) {
            Alert.alert('Forward failed', err instanceof Error ? err.message : 'Try again');
          }
        },
      },
    ]);
  };

  const startVoiceCall = async (kind: 'voice' | 'video') => {
    try {
      const result = await startCall({
        kind,
        conversationId,
        isGroup: Boolean(route.params.isGroup ?? group),
      });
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
      Alert.alert(kind === 'video' ? 'Video call' : 'Voice call', err instanceof Error ? err.message : 'Try again');
    }
  };

  const openMenu = () => {
    Alert.alert('Message options', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy text', onPress: () => { } },
    ]);
  };
  void openMenu;

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const mine = item.senderId === myUid;
    const reactions = Object.entries(item.reactions ?? {}).filter(([, users]) => users.length > 0);
    return (
      <View style={[styles.messageRow, mine && styles.messageRowMine]}>
        <Pressable
          onLongPress={() => setReactionTarget(reactionTarget === item.id ? null : item.id)}
          delayLongPress={300}
          style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}
        >
          {item.replyPreview ? (
            <View style={styles.replyQuote}>
              <Text style={styles.replyQuoteText} numberOfLines={2}>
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
                <Pressable onPress={() => void Linking.openURL(item.attachment!.url)}>
                  <Image source={{ uri: item.attachment.url }} style={styles.imageAttachment} resizeMode="cover" />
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
                    color={colors.primaryBright}
                  />
                  <View style={styles.waveform}>
                    {(item.attachment.waveform ?? Array.from({ length: 24 }, (_, i) => 0.3 + ((i * 7) % 10) / 20)).map(
                      (v, i) => (
                        <View key={i} style={[styles.waveBar, { height: 6 + v * 20 }]} />
                      ),
                    )}
                  </View>
                  <Text style={styles.voiceDuration}>{formatDuration(item.attachment.durationMs)}</Text>
                </Pressable>
              ) : null}
              {item.text ? (
                <Text style={[styles.messageText, mine && styles.messageTextMine]}>{item.text}</Text>
              ) : null}
            </>
          )}

          <View style={styles.messageFooter}>
            <Text style={styles.messageTime}>{timeLabel(item.createdAt)}</Text>
            {item.editedAt ? <Text style={styles.editedLabel}>edited</Text> : null}
            {mine ? (
              <Ionicons
                name="checkmark-done"
                size={14}
                color={colors.primaryBright}
                style={{ marginLeft: 4 }}
              />
            ) : null}
          </View>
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
    );
  };

  const typingNames = Object.keys(typingUsers).length;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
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
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {typingNames > 0
              ? 'typing…'
              : group
                ? `${group.name}${group.isOfficial ? ' · Official' : ''}`
                : 'Private chat'}
          </Text>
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
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          onScrollBeginDrag={() => setReactionTarget(null)}
          ListHeaderComponent={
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
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
    gap: spacing.xs,
  },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, paddingHorizontal: spacing.xs },
  headerTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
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
  messageRow: { alignItems: 'flex-start', marginVertical: 2 },
  messageRowMine: { alignItems: 'flex-end' },
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bubbleOther: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.surfaceBorder },
  bubbleMine: { backgroundColor: colors.primary },
  replyQuote: {
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(255,255,255,0.6)',
    paddingLeft: spacing.sm,
    marginBottom: 4,
  },
  replyQuoteText: { color: 'rgba(255,255,255,0.85)', fontSize: typography.tiny.fontSize },
  messageText: { color: colors.text, fontSize: typography.body.fontSize, lineHeight: 21 },
  messageTextMine: { color: colors.white },
  messageFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 3 },
  messageTime: { color: 'rgba(255,255,255,0.65)', fontSize: 10 },
  editedLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10, marginLeft: 4 },
  imageAttachment: { width: 200, height: 150, borderRadius: radius.md, marginBottom: 4 },
  videoAttachment: {
    width: 200,
    height: 130,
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
    borderTopColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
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
