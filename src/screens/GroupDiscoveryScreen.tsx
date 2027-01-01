import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  fetchDiscoverGroups,
  fetchGroupAccess,
  requestOrJoinGroup,
  type GroupAccessInfo,
} from '../services/chatService';
import type { GroupInfo } from '../types/chat';
import { navigateToConversation } from '../navigation/navigationRef';

type Nav = NativeStackNavigationProp<MainStackParamList>;

interface Row {
  group: GroupInfo;
  access: GroupAccessInfo | null;
}

/**
 * Group Discovery — lists groups the current user can see (based on their team
 * rank + each group's visibility). Shows Join / Request to Join / Open based on
 * the backend-computed access flags.
 */
export default function GroupDiscoveryScreen() {
  const navigation = useNavigation<Nav>();
  const { showDialog } = useAppDialog();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { groups } = await fetchDiscoverGroups();
      const withAccess = await Promise.all(
        groups.map(async (g) => ({ group: g, access: await fetchGroupAccess(g.conversationId).catch(() => null) })),
      );
      setRows(withAccess);
    } catch (err) {
      showDialog('Could not load groups', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setLoading(false);
    }
  }, [showDialog]);

  useEffect(() => {
    void load();
  }, [load]);

  const join = async (group: GroupInfo) => {
    setBusyId(group.conversationId);
    try {
      const result = await requestOrJoinGroup(group.conversationId);
      if (result.joined) {
        showDialog('Joined group', `You joined ${group.name}.`);
        await load();
      } else if (result.pending) {
        showDialog('Request sent', 'Your request to join was sent for approval.');
        await load();
      }
    } catch (err) {
      showDialog('Could not join', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <EsportsScaffold title="Discover Groups" subtitle="Groups available to you" leadingIcon="people-outline">
      <FlatList
        data={rows}
        keyExtractor={(r) => r.group.conversationId}
        contentContainerStyle={styles.content}
        ListEmptyComponent={loading ? <ActivityIndicator color={colors.primaryBright} style={{ marginTop: 32 }} /> : <Text style={styles.empty}>No groups available right now.</Text>}
        renderItem={({ item }) => {
          const { group, access } = item;
          const isMember = access?.isMember === true;
          const canJoin = access?.canJoinDirectly === true;
          const needsApproval = access?.needsApproval === true;
          return (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{(group.name || '?').charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{group.name}</Text>
                  <Text style={styles.desc} numberOfLines={2}>{group.description || 'No description'}</Text>
                </View>
              </View>
              <View style={styles.actions}>
                {isMember ? (
                  <Pressable
                    style={[styles.btn, styles.btnPrimary]}
                    onPress={() => navigateToConversation({ conversationId: group.conversationId, title: group.name, isGroup: true })}
                  >
                    <Text style={styles.btnText}>Open</Text>
                  </Pressable>
                ) : canJoin ? (
                  <Pressable
                    style={[styles.btn, styles.btnPrimary]}
                    disabled={busyId === group.conversationId}
                    onPress={() => void join(group)}
                  >
                    <Text style={styles.btnText}>{busyId === group.conversationId ? 'Joining…' : 'Join Group'}</Text>
                  </Pressable>
                ) : needsApproval ? (
                  <Pressable
                    style={[styles.btn, styles.btnSecondary]}
                    disabled={busyId === group.conversationId}
                    onPress={() => void join(group)}
                  >
                    <Text style={styles.btnText}>{busyId === group.conversationId ? 'Sending…' : 'Request to Join'}</Text>
                  </Pressable>
                ) : (
                  <Text style={styles.noJoin}>Not joinable for your rank</Text>
                )}
              </View>
            </View>
          );
        }}
      />
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(56,182,255,0.15)', padding: spacing.md },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(56,182,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.white, fontWeight: '800', fontSize: 18 },
  name: { color: colors.text, fontWeight: '800', fontSize: typography.small.fontSize },
  desc: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: spacing.sm },
  btn: { paddingHorizontal: spacing.lg, paddingVertical: 8, borderRadius: radius.pill },
  btnPrimary: { backgroundColor: colors.primaryBright },
  btnSecondary: { backgroundColor: 'rgba(56,182,255,0.25)' },
  btnText: { color: colors.white, fontWeight: '800', fontSize: 12.5 },
  noJoin: { color: colors.textFaint, fontSize: 12 },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 32 },
});