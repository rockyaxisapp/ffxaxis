import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useToast } from '../components/esports/Toast';
import { fetchMyTeamId } from '../services/esportsService';
import { colors, radius, spacing, typography } from '../theme/tokens';

/** Team ID Display — private, leader-only permanent Team ID with copy button. */
export default function TeamIdDisplayScreen() {
  const { showToast } = useToast();
  const [teamIdCode, setTeamIdCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTeamIdCode(await fetchMyTeamId());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your Team ID.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      return undefined;
    }, [load]),
  );

  const copy = async () => {
    if (!teamIdCode) return;
    try {
      await Clipboard.setStringAsync(teamIdCode);
      setCopied(true);
      showToast('Team ID copied!');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Could not copy Team ID', 'alert-circle');
    }
  };

  return (
    <EsportsScaffold title="Private Team ID" subtitle="Only you and admins can see this">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        ) : error ? (
          <View style={styles.emptyBox}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.warning} />
            <Text style={styles.emptyTitle}>Team ID unavailable</Text>
            <Text style={styles.emptyText}>{error}</Text>
          </View>
        ) : teamIdCode ? (
          <>
            <View style={styles.card}>
              <View style={styles.lockRow}>
                <View style={styles.lockIcon}>
                  <Ionicons name="key" size={20} color={colors.primaryBright} />
                </View>
                <Text style={styles.label}>PERMANENT TEAM ID</Text>
              </View>

              {revealed ? (
                <Text style={styles.teamId} selectable>
                  {teamIdCode}
                </Text>
              ) : (
                <Pressable
                  onPress={() => setRevealed(true)}
                  style={styles.hiddenBox}
                  accessibilityRole="button"
                  accessibilityLabel="Reveal Team ID"
                >
                  <Ionicons name="eye-outline" size={18} color={colors.primaryBright} />
                  <Text style={styles.hiddenText}>Tap to reveal your Team ID</Text>
                </Pressable>
              )}

              <View style={styles.buttonRow}>
                <Pressable
                  onPress={() => setRevealed((current) => !current)}
                  style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.75 }]}
                  accessibilityRole="button"
                  accessibilityLabel={revealed ? 'Hide Team ID' : 'Reveal Team ID'}
                >
                  <Ionicons name={revealed ? 'eye-off-outline' : 'eye-outline'} size={17} color={colors.primaryBright} />
                  <Text style={styles.ghostBtnText}>{revealed ? 'Hide' : 'Reveal'}</Text>
                </Pressable>
                <Pressable
                  onPress={() => void copy()}
                  disabled={!revealed}
                  style={({ pressed }) => [
                    styles.copyBtn,
                    !revealed && { opacity: 0.45 },
                    copied && styles.copyBtnDone,
                    pressed && revealed && { opacity: 0.85 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Copy Team ID"
                >
                  <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={17} color={colors.white} />
                  <Text style={styles.copyBtnText}>{copied ? 'Copied!' : 'Copy Team ID'}</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.note}>
              <Ionicons name="information-circle-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.noteText}>
                This ID is private to the team leader and FFx Axis administrators. It never appears on public team
                cards, never changes after promotion, demotion or team edits, and will be used for future Esports
                Matches.
              </Text>
            </View>
          </>
        ) : null}
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  center: { paddingVertical: spacing.xxl, alignItems: 'center' },
  emptyBox: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(13, 17, 25, 0.8)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  emptyTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  card: {
    backgroundColor: 'rgba(13, 17, 25, 0.95)',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.35)',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  lockIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.textFaint, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2 },
  teamId: {
    color: colors.white,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 1.6,
    textAlign: 'center',
    paddingVertical: spacing.md,
    backgroundColor: 'rgba(8, 11, 18, 0.85)',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  hiddenBox: {
    height: 76,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(56, 182, 255, 0.4)',
    backgroundColor: 'rgba(8, 11, 18, 0.85)',
  },
  hiddenText: { color: colors.primaryBright, fontSize: 14, fontWeight: '700' },
  buttonRow: { flexDirection: 'row', gap: spacing.sm },
  ghostBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  ghostBtnText: { color: colors.primaryBright, fontSize: 14, fontWeight: '800' },
  copyBtn: {
    flex: 1.6,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  copyBtnDone: { backgroundColor: colors.success },
  copyBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: 'rgba(30, 144, 255, 0.08)',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noteText: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600', lineHeight: 18 },
});