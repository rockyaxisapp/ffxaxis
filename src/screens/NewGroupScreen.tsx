import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Switch,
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
import { createGroup, searchChatUsers } from '../services/chatService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { ChatUser } from '../types/chat';

type Nav = NativeStackNavigationProp<MainStackParamList, 'NewGroup'>;

export default function NewGroupScreen() {
  const navigation = useNavigation<Nav>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [selected, setSelected] = useState<Record<string, ChatUser>>({});
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(async (q: string) => {
    if (q.trim().length < 2) {
      setUsers([]);
      return;
    }
    try {
      setUsers(await searchChatUsers(q));
    } catch {
      setUsers([]);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void search(query), 350);
    return () => clearTimeout(timer);
  }, [query, search]);

  const toggle = (user: ChatUser) =>
    setSelected((prev) => {
      const next = { ...prev };
      if (next[user.uid]) delete next[user.uid];
      else next[user.uid] = user;
      return next;
    });

  const create = async () => {
    if (name.trim().length < 2) {
      setError('Enter a group name (at least 2 characters).');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const group = await createGroup({
        name: name.trim(),
        description: description.trim(),
        visibility: isPublic ? 'public' : 'private',
        memberIds: Object.keys(selected),
      });
      navigation.replace('Conversation', {
        conversationId: group.conversationId,
        title: group.name,
        isGroup: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the group.');
    } finally {
      setCreating(false);
    }
  };

  const selectedList = Object.values(selected);

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <ScreenHeader title="New Group" subtitle="Create a group chat" />
      <FlatList
        data={users}
        keyExtractor={(u) => u.uid}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={{ gap: spacing.md }}>
            <View style={styles.field}>
              <Ionicons name="people-outline" size={18} color={colors.textMuted} />
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Group name"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
                maxLength={80}
              />
            </View>
            <View style={styles.field}>
              <Ionicons name="document-text-outline" size={18} color={colors.textMuted} />
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Description (optional)"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
                maxLength={500}
              />
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Public group</Text>
                <Text style={styles.switchHint}>Anyone can find and join this group.</Text>
              </View>
              <Switch
                value={isPublic}
                onValueChange={setIsPublic}
                trackColor={{ true: colors.primary, false: colors.surfaceBorder }}
              />
            </View>

            {selectedList.length > 0 ? (
              <View style={styles.selectedBox}>
                <Text style={styles.selectedTitle}>{selectedList.length} selected</Text>
                <View style={styles.selectedRow}>
                  {selectedList.map((u) => (
                    <Pressable key={u.uid} onPress={() => toggle(u)} style={styles.selectedChip}>
                      <Text style={styles.selectedName}>{u.realName}</Text>
                      <Ionicons name="close" size={13} color={colors.textMuted} />
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={18} color={colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Add members (search players)"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
              />
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </View>
        }
        ListFooterComponent={
          <Pressable
            onPress={() => void create()}
            disabled={creating}
            style={({ pressed }) => [styles.createBtn, pressed && { opacity: 0.85 }, creating && { opacity: 0.6 }]}
          >
            {creating ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={19} color={colors.white} />
                <Text style={styles.createText}>Create Group</Text>
              </>
            )}
          </Pressable>
        }
        renderItem={({ item }) => {
          const active = Boolean(selected[item.uid]);
          return (
            <Pressable onPress={() => toggle(item)} style={[styles.row, active && styles.rowActive]}>
              <View style={styles.avatar}>
                {item.avatar ? (
                  <Image source={{ uri: item.avatar }} style={styles.avatarImage} />
                ) : (
                  <Text style={styles.avatarLetter}>{(item.realName || item.username || '?').charAt(0)}</Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.realName}</Text>
                <Text style={styles.username}>@{item.username}</Text>
              </View>
              <Ionicons
                name={active ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={active ? colors.primaryBright : colors.textFaint}
              />
            </Pressable>
          );
        }}
      />
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  list: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.sm },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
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
    marginTop: spacing.sm,
  },
  input: { flex: 1, color: colors.text, fontSize: typography.body.fontSize },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  switchLabel: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  switchHint: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  selectedBox: { gap: spacing.sm },
  selectedTitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  selectedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  selectedName: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  error: { color: colors.danger, fontSize: typography.small.fontSize },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 50,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    marginTop: spacing.lg,
  },
  createText: { color: colors.white, fontSize: typography.body.fontSize, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  rowActive: { borderColor: colors.primaryBright },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: 42, height: 42, borderRadius: 21 },
  avatarLetter: { color: colors.primaryBright, fontSize: 17, fontWeight: '800' },
  name: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  username: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
});
