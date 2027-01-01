import { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { navigateToConversation } from '../navigation/navigationRef';
import { reactToChatMessage, sendChatMessage } from '../services/chatService';
import { colors, radius, spacing } from '../theme/tokens';

interface ChatNotice {
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  body: string;
  groupName: string;
  isGroup: boolean;
}

export function InAppChatNotification() {
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState<ChatNotice | null>(null);
  const [reply, setReply] = useState('');
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data;
      if (!data || data.type !== 'chat_message' || typeof data.conversationId !== 'string') return;
      setNotice({
        conversationId: data.conversationId,
        messageId: typeof data.messageId === 'string' ? data.messageId : '',
        senderId: typeof data.senderId === 'string' ? data.senderId : '',
        senderName: typeof data.senderName === 'string' ? data.senderName : notification.request.content.title || 'New message',
        senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : '',
        body: notification.request.content.body || '',
        groupName: typeof data.groupName === 'string' ? data.groupName : '',
        isGroup: data.isGroup === '1',
      });
      setReply('');
      setReplying(false);
      setError('');
    });
    return () => subscription.remove();
  }, []);

  const dismiss = () => {
    setNotice(null);
    setReply('');
    setReplying(false);
    setError('');
  };

  const openConversation = () => {
    if (!notice) return;
    navigateToConversation({
      conversationId: notice.conversationId,
      title: notice.groupName || notice.senderName,
      otherUserId: notice.senderId || undefined,
      otherUserAvatar: notice.senderAvatar || undefined,
      isGroup: notice.isGroup,
    });
    dismiss();
  };

  const likeMessage = async () => {
    if (!notice?.messageId) {
      setError('This message can no longer be liked from the notification.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await reactToChatMessage(notice.conversationId, notice.messageId, 'like');
      dismiss();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not like this message.');
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!notice || !text) return;
    setBusy(true);
    setError('');
    try {
      await sendChatMessage(notice.conversationId, {
        text,
        replyToMessageId: notice.messageId || null,
      });
      dismiss();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not send your reply.');
    } finally {
      setBusy(false);
    }
  };

  if (!notice) return null;

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + spacing.sm }]}>
      <View style={styles.card}>
        <View style={styles.header}>
          <Pressable onPress={openConversation} style={styles.identity} accessibilityRole="button" accessibilityLabel="Open conversation">
            {notice.senderAvatar ? (
              <Image source={{ uri: notice.senderAvatar }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Ionicons name="person" size={18} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.message}>
              <Text style={styles.name} numberOfLines={1}>
                {notice.senderName}{notice.isGroup && notice.groupName ? ` · ${notice.groupName}` : ''}
              </Text>
              <Text style={styles.body} numberOfLines={2}>{notice.body}</Text>
            </View>
          </Pressable>
          <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Dismiss notification">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>
        {replying ? (
          <View style={styles.replyRow}>
            <TextInput
              value={reply}
              onChangeText={setReply}
              placeholder="Write a reply…"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              editable={!busy}
              returnKeyType="send"
              onSubmitEditing={() => void sendReply()}
              accessibilityLabel="Message reply"
            />
            <Pressable onPress={() => void sendReply()} disabled={busy || !reply.trim()} style={styles.sendButton}>
              <Ionicons name="send" size={17} color={colors.white} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.actions}>
            <Pressable onPress={() => setReplying(true)} disabled={busy} style={styles.actionButton}>
              <Ionicons name="chatbubble-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.actionText}>Reply</Text>
            </Pressable>
            <Pressable onPress={() => void likeMessage()} disabled={busy} style={styles.actionButton}>
              <Ionicons name="thumbs-up-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.actionText}>Like</Text>
            </Pressable>
          </View>
        )}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    zIndex: 2100,
    elevation: 22,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(20, 27, 38, 0.98)',
    borderColor: 'rgba(110, 150, 190, 0.4)',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.38,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
    gap: spacing.sm,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface },
  avatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: { flex: 1, gap: 2 },
  name: { color: colors.text, fontSize: 13, fontWeight: '800' },
  body: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  actionButton: {
    minWidth: 90,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  actionText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: 13,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  error: { color: colors.danger, fontSize: 11 },
});
