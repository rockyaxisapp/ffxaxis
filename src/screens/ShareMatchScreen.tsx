import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import { fetchConversations, fetchGroupAccess, shareMatchToGroups } from '../services/chatService';

type Route = RouteProp<MainStackParamList, 'ShareMatch'>;

/**
 * Share an existing match into one or more groups the user is a member of and
 * allowed to share matches in (permission: share_matches).
 */
export default function ShareMatchScreen() {
  const navigation = useNavigation();
  const route = useRoute<Route>();
  const { matchId, title } = route.params;
  const { showDialog } = useAppDialog();
  const [groups, setGroups] = useState<{ id: string; name: string; allowed: boolean }[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const convs = await fetchConversations();
        const groupConvs = (convs.conversations ?? []).filter((c) => c.type === 'group');
        const withAccess = await Promise.all(
          groupConvs.map(async (c) => {
            const access = await fetchGroupAccess(c.id).catch(() => null);
            return { id: c.id, name: c.title || 'Group', allowed: access?.permissions?.includes('share_matches') === true };
          }),
        );
        setGroups(withAccess);
      } catch (err) {
        showDialog('Could not load groups', err instanceof Error ? err.message : 'Try again.');
      } finally {
        setLoading(false);
      }
    })();
  }, [showDialog]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const share = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const result = await shareMatchToGroups(matchId, Array.from(selected), note.trim());
      showDialog('Shared', `Shared to ${result.shared.length} group(s).`);
      navigation.goBack();
    } catch (err) {
      showDialog('Could not share', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <EsportsScaffold title="Share Match" subtitle={title || matchId} leadingIcon="share-social-outline">
      <FlatList
        data={groups}
        keyExtractor={(g) => g.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <TextInput
            style={styles.note}
            placeholder="Add a note (optional)"
            placeholderTextColor={colors.textFaint}
            value={note}
            onChangeText={setNote}
          />
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator color={colors.primaryBright} style={{ marginTop: 24 }} /> : <Text style={styles.empty}>You are not in any group you can share to.</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            style={[styles.row, selected.has(item.id) && styles.rowSelected, !item.allowed && styles.rowDisabled]}
            disabled={!item.allowed}
            onPress={() => toggle(item.id)}
          >
            <Ionicons
              name={selected.has(item.id) ? 'checkbox' : 'square-outline'}
              size={20}
              color={selected.has(item.id) ? colors.primaryBright : colors.textMuted}
            />
            <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
            {!item.allowed ? <Text style={styles.forbidden}>No permission</Text> : null}
          </Pressable>
        )}
      />
      <View style={styles.footer}>
        <Pressable style={[styles.shareBtn, (busy || selected.size === 0) && { opacity: 0.5 }]} disabled={busy || selected.size === 0} onPress={() => void share()}>
          <Text style={styles.shareBtnText}>{busy ? 'Sharing…' : `Share to ${selected.size} group(s)`}</Text>
        </Pressable>
      </View>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.sm },
  note: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 10, color: colors.text, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  rowSelected: { borderColor: 'rgba(56,182,255,0.4)' },
  rowDisabled: { opacity: 0.45 },
  name: { flex: 1, color: colors.text, fontWeight: '700', fontSize: typography.small.fontSize },
  forbidden: { color: colors.textFaint, fontSize: 11 },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 24 },
  footer: { padding: spacing.lg },
  shareBtn: { backgroundColor: colors.primaryBright, borderRadius: radius.pill, paddingVertical: 14, alignItems: 'center' },
  shareBtnText: { color: colors.white, fontWeight: '800', fontSize: 14 },
});