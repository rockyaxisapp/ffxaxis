import { useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing } from '../../theme/tokens';

export interface SelectablePlayer {
  uid: string;
  username: string;
  realName?: string;
  ign?: string;
  gameUid?: string;
  avatar?: string;
  role?: string;
}

/**
 * Shared team-player selection for Duo (exactly 2) and Squad (exactly 4) matches.
 * Used across eSports / Fun / Creators matches — one consistent experience.
 * The leader picks exactly `required` players from their team before submitting.
 */
export function PlayerSelectionModal({
  visible,
  players,
  required,
  title,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  players: SelectablePlayer[];
  required: number;
  title?: string;
  onCancel: () => void;
  onConfirm: (selectedUids: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const reset = () => setSelected(new Set());

  const toggle = (uid: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else if (next.size < required) next.add(uid);
      return next;
    });
  };

  const count = selected.size;
  const valid = count === required;
  const header = title || `Select ${required} player${required > 1 ? 's' : ''}`;

  const sorted = useMemo(() => players.slice(), [players]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{header}</Text>
            <View style={styles.countPill}>
              <Text style={styles.countText}>{count}/{required}</Text>
            </View>
          </View>
          <Text style={styles.subtitle}>Choose exactly {required} player{required > 1 ? 's' : ''} from your team to participate.</Text>

          <ScrollView contentContainerStyle={styles.list}>
            {sorted.map((p) => {
              const isSelected = selected.has(p.uid);
              const disabled = !isSelected && count >= required;
              return (
                <Pressable
                  key={p.uid}
                  onPress={() => !disabled && toggle(p.uid)}
                  style={[styles.row, isSelected && styles.rowSelected, disabled && { opacity: 0.4 }]}
                >
                  {p.avatar ? <Image source={{ uri: p.avatar }} style={styles.avatar} /> : (
                    <View style={styles.avatarFallback}><Text style={styles.avatarInitial}>{(p.username || p.realName || '?').charAt(0).toUpperCase()}</Text></View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>@{p.username || p.realName || 'player'}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {p.role === 'leader' ? 'Leader · ' : ''}{p.ign || p.realName || ''}{p.gameUid ? ` · UID ${p.gameUid}` : ''}
                    </Text>
                  </View>
                  <Ionicons name={isSelected ? 'checkbox' : 'square-outline'} size={22} color={isSelected ? colors.primaryBright : colors.textMuted} />
                </Pressable>
              );
            })}
            {sorted.length === 0 ? <Text style={styles.empty}>No team members found.</Text> : null}
          </ScrollView>

          {count !== required ? <Text style={styles.hint}>Select {required - count} more player{required - count === 1 ? '' : 's'}.</Text> : null}

          <View style={styles.footer}>
            <Pressable style={[styles.btn, styles.btnGhost]} onPress={() => { reset(); onCancel(); }}>
              <Text style={styles.btnGhostText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.btnPrimary, !valid && { opacity: 0.5 }]}
              disabled={!valid}
              onPress={() => { const uids = Array.from(selected); reset(); onConfirm(uids); }}
            >
              <Text style={styles.btnPrimaryText}>Register {count}/{required}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0D1422', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: spacing.lg, maxHeight: '80%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.white, fontWeight: '800', fontSize: 16, flex: 1 },
  countPill: { backgroundColor: 'rgba(56,182,255,0.2)', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  countText: { color: colors.primaryBright, fontWeight: '800', fontSize: 13 },
  subtitle: { color: colors.textMuted, fontSize: 12, marginTop: 4, marginBottom: spacing.sm },
  list: { gap: spacing.sm, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  rowSelected: { borderColor: 'rgba(56,182,255,0.5)', backgroundColor: 'rgba(56,182,255,0.10)' },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarFallback: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(56,182,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: colors.white, fontWeight: '800' },
  name: { color: colors.text, fontWeight: '700', fontSize: 13 },
  meta: { color: colors.textMuted, fontSize: 11 },
  empty: { color: colors.textMuted, textAlign: 'center', paddingVertical: 20 },
  hint: { color: colors.warning, fontSize: 12, marginTop: 4, textAlign: 'center' },
  footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  btn: { flex: 1, paddingVertical: 12, borderRadius: radius.pill, alignItems: 'center' },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.08)' },
  btnGhostText: { color: colors.text, fontWeight: '700' },
  btnPrimary: { backgroundColor: colors.primaryBright },
  btnPrimaryText: { color: colors.white, fontWeight: '800' },
});