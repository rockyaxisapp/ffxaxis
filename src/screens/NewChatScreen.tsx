import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '../components/ScreenHeader';
import { ChatBackground } from '../components/ChatBackground';
import { createPrivateConversation, searchChatUsers } from '../services/chatService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { ChatUser } from '../types/chat';

type Nav = NativeStackNavigationProp<MainStackParamList, 'NewChat'>;

export default function NewChatScreen() {
  const navigation = useNavigation<Nav>();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(async (q: string) => {
    if (q.trim().length < 2) {
      setUsers([]);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      setUsers(await searchChatUsers(q));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) void search(query);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, search]);

  const startChat = async (user: ChatUser) => {
    setOpening(user.uid);
    setError(null);
    try {
      const result = await createPrivateConversation(user.uid);
      navigation.replace('Conversation', {
        conversationId: result.conversationId,
        title: user.realName || user.username,
        otherUserId: user.uid,
        isGroup: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start chat');
    } finally {
      setOpening(null);
    }
  };

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="New Message" subtitle="Find a player to chat privately" />
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={18} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search by username or name"
          placeholderTextColor={colors.textFaint}
          style={styles.searchInput}
          autoFocus
          returnKeyType="search"
        />
        {searching ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={users}
        keyExtractor={(u) => u.uid}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            {query.trim().length < 2 ? 'Type at least 2 characters to search players.' : 'No players found.'}
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void startChat(item)}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
            disabled={opening === item.uid}
          >
            <View style={styles.avatar}>
              {item.avatar ? (
                <Image source={{ uri: item.avatar }} style={styles.avatarImage} />
              ) : (
                <Text style={styles.avatarLetter}>{(item.realName || item.username || '?').charAt(0).toUpperCase()}</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.realName}</Text>
              <Text style={styles.username}>@{item.username}</Text>
            </View>
            {opening === item.uid ? (
              <ActivityIndicator color={colors.primaryBright} />
            ) : (
              <Ionicons name="chatbubble-outline" size={18} color={colors.primaryBright} />
            )}
          </Pressable>
        )}
      />
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.body.fontSize },
  error: { color: colors.danger, fontSize: typography.small.fontSize, paddingHorizontal: spacing.xl, marginBottom: spacing.sm },
  list: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: 46, height: 46, borderRadius: 23 },
  avatarLetter: { color: colors.primaryBright, fontSize: 18, fontWeight: '800' },
  name: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '700' },
  username: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  emptyText: { color: colors.textFaint, fontSize: typography.small.fontSize, textAlign: 'center', marginTop: spacing.xxl },
});
