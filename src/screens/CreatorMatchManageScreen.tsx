import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { useAppDialog } from '../components/AppDialog';
import { useToast } from '../components/esports/Toast';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  fetchCreatorCredentials,
  saveCreatorCredentials,
  releaseCreatorCredentials,
  setCreatorMatchStatus,
  publishCreatorMatchResult,
  type CredentialsStatus,
} from '../services/creatorMatchService';

type Route = RouteProp<MainStackParamList, 'CreatorMatchManage'>;

/**
 * Creator's own-match management: room credentials (save vs release separately),
 * status actions (cancel only before start; complete for Ongoing OR Expired),
 * and result publishing.
 */
export default function CreatorMatchManageScreen() {
  const navigation = useNavigation();
  const route = useRoute<Route>();
  const { matchId, title, status } = route.params;
  const { showDialog } = useAppDialog();
  const { showToast } = useToast();

  const [creds, setCreds] = useState<CredentialsStatus | null>(null);
  const [roomId, setRoomId] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [winnerTitle, setWinnerTitle] = useState('');
  const [winnerDescription, setWinnerDescription] = useState('');
  const [winnerImage, setWinnerImage] = useState('');
  const [winnerTeamId, setWinnerTeamId] = useState('');

  const load = useCallback(async () => {
    try {
      setCreds(await fetchCreatorCredentials(matchId));
    } catch (err) {
      showDialog('Could not load credentials', err instanceof Error ? err.message : 'Try again.');
    }
  }, [matchId, showDialog]);

  useEffect(() => { void load(); }, [load]);

  const saveCreds = async () => {
    if (!roomId.trim() || !roomPassword.trim()) { showToast('Enter Room ID and Password', 'alert-circle'); return; }
    setBusy('save');
    try {
      setCreds(await saveCreatorCredentials(matchId, { roomId: roomId.trim(), roomPassword: roomPassword.trim() }));
      showToast('Credentials saved (not released yet)', 'checkmark-circle');
    } catch (err) { showDialog('Save failed', err instanceof Error ? err.message : 'Try again.'); }
    finally { setBusy(null); }
  };

  const releaseCreds = async () => {
    setBusy('release');
    try {
      setCreds(await releaseCreatorCredentials(matchId));
      showToast('Credentials released to participants', 'checkmark-circle');
    } catch (err) { showDialog('Release failed', err instanceof Error ? err.message : 'Try again.'); }
    finally { setBusy(null); }
  };

  const changeStatus = async (next: 'cancelled' | 'success') => {
    setBusy(next);
    try {
      await setCreatorMatchStatus(matchId, next);
      showToast(next === 'cancelled' ? 'Match cancelled' : 'Match marked successful', 'checkmark-circle');
      navigation.goBack();
    } catch (err) { showDialog('Action failed', err instanceof Error ? err.message : 'Try again.'); }
    finally { setBusy(null); }
  };

  const publishResult = async () => {
    if (!winnerTitle.trim()) { showToast('Enter a winner title', 'alert-circle'); return; }
    setBusy('result');
    try {
      // Winner: a team (Duo/Squad) if a team id was entered, else a custom/solo winner.
      const winner = winnerTeamId.trim()
        ? { teamId: winnerTeamId.trim(), title: winnerTitle.trim(), description: winnerDescription.trim(), customTeamImage: winnerImage.trim() }
        : { winnerName: winnerTitle.trim(), title: 'Champion', customTeamName: winnerTitle.trim(), description: winnerDescription.trim(), customTeamImage: winnerImage.trim() };
      await publishCreatorMatchResult(matchId, {
        winner,
        notes: winnerDescription.trim(),
        media: winnerImage.trim() ? [{ url: winnerImage.trim(), kind: 'image', caption: winnerTitle.trim() }] : [],
      });
      showToast('Result published', 'checkmark-circle');
      await changeStatus('success');
    } catch (err) { showDialog('Publish failed', err instanceof Error ? err.message : 'Try again.'); }
    finally { setBusy(null); }
  };

  const statusLower = String(status ?? '').toLowerCase();
  const canCancel = statusLower === 'active' || statusLower === 'draft';
  const canComplete = statusLower === 'playing' || statusLower === 'expired' || statusLower === 'active' || statusLower === 'draft';
  const credState = !creds?.hasCredentials ? 'No credentials added' : creds?.released ? 'Released' : 'Added — not released';

  return (
    <EsportsScaffold title="Manage Match" subtitle={title || matchId} leadingIcon="settings-outline">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Custom Room ID & Password</Text>
          <Text style={styles.state}>Status: {credState}{creds?.releaseAt ? ` · released ${new Date(creds.releaseAt).toLocaleString()}` : ''}</Text>
          <TextInput style={styles.input} placeholder="Room ID" placeholderTextColor={colors.textFaint} value={roomId} onChangeText={setRoomId} />
          <TextInput style={styles.input} placeholder="Password" placeholderTextColor={colors.textFaint} value={roomPassword} onChangeText={setRoomPassword} />
          <View style={styles.row}>
            <Pressable style={[styles.btn, styles.btnGhost, busy === 'save' && { opacity: 0.5 }]} disabled={busy === 'save'} onPress={() => void saveCreds()}>
              <Text style={styles.btnGhostText}>Save</Text>
            </Pressable>
            <Pressable style={[styles.btn, styles.btnPrimary, busy === 'release' && { opacity: 0.5 }]} disabled={busy === 'release'} onPress={() => void releaseCreds()}>
              <Ionicons name="send-outline" size={15} color={colors.white} />
              <Text style={styles.btnPrimaryText}>Release</Text>
            </Pressable>
          </View>
          <Text style={styles.hint}>Saving does not release. Release sends the room to registered participants. Credentials must be released before start or the match will auto-expire.</Text>
        </View>

        {canComplete ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Publish result & mark Successful</Text>
            <TextInput style={styles.input} placeholder="Winner title (e.g. Champion / team name)" placeholderTextColor={colors.textFaint} value={winnerTitle} onChangeText={setWinnerTitle} />
            <TextInput style={styles.input} placeholder="Winning team ID (Duo/Squad — optional for Solo)" placeholderTextColor={colors.textFaint} value={winnerTeamId} onChangeText={setWinnerTeamId} />
            <TextInput style={[styles.input, { height: 80 }]} multiline placeholder="Description" placeholderTextColor={colors.textFaint} value={winnerDescription} onChangeText={setWinnerDescription} />
            <TextInput style={styles.input} placeholder="Winner image URL (optional)" placeholderTextColor={colors.textFaint} value={winnerImage} onChangeText={setWinnerImage} />
            <Pressable style={[styles.btn, styles.btnPrimary, busy === 'result' && { opacity: 0.5 }]} disabled={busy === 'result'} onPress={() => void publishResult()}>
              <Text style={styles.btnPrimaryText}>{busy === 'result' ? 'Publishing…' : 'Publish Result & Complete'}</Text>
            </Pressable>
          </View>
        ) : null}

        {canCancel ? (
          <Pressable style={[styles.btn, styles.btnDanger]} disabled={busy === 'cancelled'} onPress={() => void changeStatus('cancelled')}>
            <Ionicons name="close-circle-outline" size={16} color={colors.white} />
            <Text style={styles.btnPrimaryText}>{busy === 'cancelled' ? 'Cancelling…' : 'Cancel Match (only before start)'}</Text>
          </Pressable>
        ) : (
          <Text style={styles.hint}>Cancellation is no longer available for this match status.</Text>
        )}
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(56,182,255,0.15)', padding: spacing.md, gap: spacing.sm },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: typography.small.fontSize },
  state: { color: colors.textMuted, fontSize: 12 },
  input: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10, color: colors.text, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  row: { flexDirection: 'row', gap: spacing.sm },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: radius.pill },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.08)' },
  btnGhostText: { color: colors.text, fontWeight: '700' },
  btnPrimary: { backgroundColor: colors.primaryBright },
  btnPrimaryText: { color: colors.white, fontWeight: '800' },
  btnDanger: { backgroundColor: '#C0392B' },
  hint: { color: colors.textMuted, fontSize: 11.5 },
});