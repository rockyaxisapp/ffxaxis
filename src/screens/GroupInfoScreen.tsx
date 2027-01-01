import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../components/AppDialog';
import { ScreenHeader } from '../components/ScreenHeader';
import { ChatBackground } from '../components/ChatBackground';
import { useAuth } from '../hooks/useAuth';
import {
  addGroupMembers,
  deleteGroup,
  fetchGroupDetails,
  leaveGroup,
  removeGroupMember,
  searchChatUsers,
  setGroupMemberRole,
  transferGroupOwnership,
  updateGroup,
  type GroupDetails,
} from '../services/chatService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import type { ChatUser } from '../types/chat';

type Nav = NativeStackNavigationProp<MainStackParamList, 'GroupInfo'>;
type Route = RouteProp<MainStackParamList, 'GroupInfo'>;

export default function GroupInfoScreen() {
  const { showDialog } = useAppDialog();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const { conversationId } = route.params;
  const { profile } = useAuth();
  const myUid = profile?.uid ?? '';

  const [details, setDetails] = useState<GroupDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<ChatUser[]>([]);
  const [announcements, setAnnouncements] = useState<{ id: string; title: string; body: string; pinned: boolean; authorName: string; createdAt: string | null }[]>([]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchGroupDetails(conversationId);
      setDetails(data);
      setName(data.group.name);
      setDescription(data.group.description);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load group info.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      await load();
      if (cancelled) return;
      // Group announcements — visible to members (or public if the group allows).
      import('../services/chatService')
        .then((svc) => svc.fetchGroupAnnouncements(conversationId))
        .then((res) => {
          if (!cancelled) setAnnouncements(res.announcements ?? []);
        })
        .catch(() => undefined);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (search.trim().length < 2) {
      const clear = setTimeout(() => setCandidates([]), 0);
      return () => clearTimeout(clear);
    }
    const timer = setTimeout(() => {
      searchChatUsers(search).then(setCandidates).catch(() => setCandidates([]));
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const group = details?.group;
  const myRole = details?.members.find((m) => m.userId === myUid)?.role ?? 'member';
  const isOwner = group?.ownerId === myUid;
  const isAdmin = isOwner || myRole === 'admin';
  const canEdit = isAdmin || group?.whoCanEditInfo === 'everyone';
  const canManage = isOwner || (isAdmin && group?.whoCanManageMembership !== 'owner');

  const saveInfo = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateGroup(conversationId, { name: name.trim(), description: description.trim() });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save group info.');
    } finally {
      setSaving(false);
    }
  };

  const changeSetting = async (patch: Parameters<typeof updateGroup>[1]) => {
    try {
      await updateGroup(conversationId, patch);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update setting.');
    }
  };

  const addMember = async (user: ChatUser) => {
    try {
      await addGroupMembers(conversationId, [user.uid]);
      setSearch('');
      setCandidates([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add member.');
    }
  };

  const removeMember = (userId: string) => {
    showDialog('Remove member', 'Remove this member from the group?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeGroupMember(conversationId, userId);
            await load();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not remove member.');
          }
        },
      },
    ]);
  };

  const toggleAdmin = async (userId: string, role: string) => {
    try {
      await setGroupMemberRole(conversationId, userId, role === 'admin' ? 'member' : 'admin');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change role.');
    }
  };

  const transfer = (userId: string) => {
    showDialog('Transfer ownership', 'Make this member the new group owner?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Transfer',
        onPress: async () => {
          try {
            await transferGroupOwnership(conversationId, userId);
            await load();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not transfer ownership.');
          }
        },
      },
    ]);
  };

  const leave = () => {
    showDialog('Leave group', 'Are you sure you want to leave this group?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          try {
            await leaveGroup(conversationId);
            navigation.popToTop();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not leave group.');
          }
        },
      },
    ]);
  };

  const destroy = () => {
    showDialog('Delete group', 'This closes the group for everyone. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteGroup(conversationId);
            navigation.popToTop();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not delete group.');
          }
        },
      },
    ]);
  };

  if (loading && !details) {
    return (
      <ChatBackground>
        <SafeAreaView style={styles.root} edges={['top']}>
          <ScreenHeader title="Group Info" subtitle="Loading…" />
          <View style={styles.center}>
            <ActivityIndicator color={colors.primaryBright} />
          </View>
        </SafeAreaView>
      </ChatBackground>
    );
  }
  if (!details || !group) {
    return (
      <ChatBackground>
        <SafeAreaView style={styles.root} edges={['top']}>
          <ScreenHeader title="Group Info" subtitle="Unavailable" />
          <View style={styles.center}>
            <Text style={styles.errorText}>{error ?? 'Group not found.'}</Text>
          </View>
        </SafeAreaView>
      </ChatBackground>
    );
  }

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
      <ScreenHeader title={group.name} subtitle={group.isOfficial ? 'Official group' : 'Group info'} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.card}>
          <View style={styles.avatar}>
            {group.picture ? (
              <Image source={{ uri: group.picture }} style={styles.avatarImage} />
            ) : (
              <Ionicons name="people" size={34} color={colors.authPurple} />
            )}
          </View>
          <Text style={styles.groupName}>{group.name}</Text>
          <Text style={styles.groupSub}>
            {group.visibilityMode ? `${group.visibilityMode.replace(/_/g, ' ')} group` : group.visibility === 'public' ? 'Public group' : 'Private group'} · {details.members.length} members{group.maxMembers ? ` / ${group.maxMembers}` : ''}
          </Text>
          {group.category ? (
            <View style={styles.badge}>
              <Ionicons name="pricetag-outline" size={12} color={colors.primaryBright} />
              <Text style={styles.badgeText}>{group.category}</Text>
            </View>
          ) : null}
          {group.description ? <Text style={styles.description}>{group.description}</Text> : null}
          {group.coverImageUrl ? (
            <Image source={{ uri: group.coverImageUrl }} style={styles.cover} />
          ) : null}
          {group.links && group.links.length > 0 ? (
            <View style={styles.linkList}>
              {group.links.map((l) => (
                <Pressable key={l.url} style={styles.linkRow} onPress={() => void Linking.openURL(l.url)}>
                  <Ionicons name="link-outline" size={14} color={colors.primaryBright} />
                  <Text style={styles.linkText} numberOfLines={1}>{l.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {group.socials && Object.keys(group.socials).length > 0 ? (
            <View style={styles.linkList}>
              {Object.entries(group.socials).filter(([, url]) => typeof url === 'string' && url.length > 0).map(([k, url]) => (
                <Pressable key={k} style={styles.linkRow} onPress={() => void Linking.openURL(String(url))}>
                  <Ionicons name="share-social-outline" size={14} color={colors.primaryBright} />
                  <Text style={styles.linkText} numberOfLines={1}>{k}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {group.isGloballyPinned ? (
            <View style={styles.badge}>
              <Ionicons name="pin" size={12} color={colors.warning} />
              <Text style={styles.badgeText}>Pinned by FFx Axis</Text>
            </View>
          ) : null}
        </View>

        {announcements.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Announcements</Text>
            {announcements.map((a) => (
              <View key={a.id} style={styles.annCard}>
                <View style={styles.annHead}>
                  {a.pinned ? <Ionicons name="pin" size={12} color={colors.warning} /> : <Ionicons name="megaphone-outline" size={12} color={colors.primaryBright} />}
                  <Text style={styles.annTitle} numberOfLines={1}>{a.title}</Text>
                </View>
                <Text style={styles.annBody}>{a.body}</Text>
                <Text style={styles.annMeta}>— {a.authorName}{a.createdAt ? ` · ${new Date(a.createdAt).toLocaleString()}` : ''}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {canEdit ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Group details</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Group name"
              placeholderTextColor={colors.textFaint}
              style={styles.field}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Description"
              placeholderTextColor={colors.textFaint}
              style={[styles.field, { height: 70 }]}
              multiline
            />
            <Pressable onPress={() => void saveInfo()} disabled={saving} style={styles.primaryBtn}>
              {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryBtnText}>Save</Text>}
            </Pressable>
          </View>
        ) : null}

        {isAdmin ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Permissions</Text>
            <SettingRow
              label="Who can send messages"
              value={group.whoCanSendMessages === 'everyone' ? 'Everyone' : group.whoCanSendMessages === 'admins' ? 'Admins only' : 'Selected roles'}
              onPress={() =>
                void changeSetting({
                  whoCanSendMessages:
                    group.whoCanSendMessages === 'everyone' ? 'admins' : 'everyone',
                })
              }
            />
            <SettingRow
              label="Who can edit group info"
              value={group.whoCanEditInfo === 'everyone' ? 'Everyone' : 'Admins only'}
              onPress={() =>
                void changeSetting({ whoCanEditInfo: group.whoCanEditInfo === 'everyone' ? 'admins' : 'everyone' })
              }
            />
            <SettingRow
              label="Who can add members"
              value={group.whoCanAddMembers === 'everyone' ? 'Everyone' : 'Admins only'}
              onPress={() =>
                void changeSetting({ whoCanAddMembers: group.whoCanAddMembers === 'everyone' ? 'admins' : 'everyone' })
              }
            />
            <SettingRow
              label="Who can manage membership"
              value={group.whoCanManageMembership === 'owner' ? 'Owner only' : 'Admins'}
              onPress={() =>
                void changeSetting({
                  whoCanManageMembership: group.whoCanManageMembership === 'owner' ? 'admins' : 'owner',
                })
              }
            />
            <SettingRow
              label="Visibility"
              value={group.visibility === 'public' ? 'Public' : 'Private'}
              onPress={() =>
                void changeSetting({ visibility: group.visibility === 'public' ? 'private' : 'public' })
              }
            />
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Members ({details.members.length})</Text>
          {details.members.map((member) => {
            const online = details.presence[member.userId]?.online === true;
            return (
              <View key={member.userId} style={styles.memberRow}>
                <View style={styles.memberAvatar}>
                  {member.user.avatar ? (
                    <Image source={{ uri: member.user.avatar }} style={styles.memberAvatarImage} />
                  ) : (
                    <Text style={styles.memberLetter}>{member.user.realName.charAt(0)}</Text>
                  )}
                  {online ? <View style={styles.onlineDot} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.memberName}>{member.user.realName}</Text>
                  <Text style={styles.memberRole}>
                    @{member.user.username} · {member.role}
                  </Text>
                </View>
                {member.role === 'owner' ? (
                  <Ionicons name="shield-checkmark" size={17} color={colors.primaryBright} />
                ) : null}
                {isOwner && member.userId !== myUid ? (
                  <>
                    <Pressable onPress={() => void toggleAdmin(member.userId, member.role)} hitSlop={8}>
                      <Ionicons
                        name={member.role === 'admin' ? 'star' : 'star-outline'}
                        size={17}
                        color={colors.warning}
                      />
                    </Pressable>
                    <Pressable onPress={() => transfer(member.userId)} hitSlop={8}>
                      <Ionicons name="swap-horizontal" size={17} color={colors.textMuted} />
                    </Pressable>
                  </>
                ) : null}
                {canManage && member.userId !== myUid && member.role !== 'owner' ? (
                  <Pressable onPress={() => removeMember(member.userId)} hitSlop={8}>
                    <Ionicons name="remove-circle-outline" size={18} color={colors.danger} />
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>

        {canManage ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Add members</Text>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search players by name or username"
              placeholderTextColor={colors.textFaint}
              style={styles.field}
            />
            {candidates.slice(0, 6).map((user) => (
              <Pressable key={user.uid} onPress={() => void addMember(user)} style={styles.candidateRow}>
                <Text style={styles.candidateName}>{user.realName}</Text>
                <Text style={styles.candidateHandle}>@{user.username}</Text>
                <Ionicons name="add-circle-outline" size={20} color={colors.primaryBright} />
              </Pressable>
            ))}
          </View>
        ) : null}

        <Pressable onPress={leave} style={styles.dangerBtn}>
          <Ionicons name="exit-outline" size={18} color={colors.danger} />
          <Text style={styles.dangerText}>Leave group</Text>
        </Pressable>
        {isOwner ? (
          <Pressable onPress={destroy} style={styles.dangerBtn}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.dangerText}>Delete group</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      </SafeAreaView>
    </ChatBackground>
  );
}

function SettingRow({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.settingRow, pressed && { opacity: 0.7 }]}>
      <Text style={styles.settingLabel}>{label}</Text>
      <Text style={styles.settingValue}>{value}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  errorText: { color: colors.danger, fontSize: typography.small.fontSize },
  card: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.xl,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(168, 85, 247, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 84, height: 84, borderRadius: 42 },
  groupName: { color: colors.text, fontSize: typography.title.fontSize, fontWeight: '800' },
  groupSub: { color: colors.textMuted, fontSize: typography.small.fontSize },
  description: { color: colors.text, fontSize: typography.small.fontSize, textAlign: 'center', lineHeight: 19 },
  cover: { width: '100%', height: 130, borderRadius: 14, marginTop: 12 },
  linkList: { width: '100%', marginTop: 10, gap: 6 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(56,182,255,0.10)' },
  linkText: { color: colors.primaryBright, fontWeight: '700', fontSize: 12.5, flex: 1 },
  annCard: { borderRadius: 12, backgroundColor: 'rgba(56,182,255,0.08)', borderWidth: 1, borderColor: 'rgba(56,182,255,0.2)', padding: 10, marginBottom: 8 },
  annHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  annTitle: { color: colors.white, fontWeight: '800', fontSize: 13, flex: 1 },
  annBody: { color: colors.text, fontSize: 12.5, marginTop: 4, lineHeight: 18 },
  annMeta: { color: colors.textMuted, fontSize: 10.5, marginTop: 6 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 182, 72, 0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  badgeText: { color: colors.warning, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  field: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.small.fontSize,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  settingLabel: { color: colors.text, fontSize: typography.small.fontSize },
  settingValue: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '700' },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  memberAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarImage: { width: 38, height: 38, borderRadius: 19 },
  memberLetter: { color: colors.primaryBright, fontSize: 16, fontWeight: '800' },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  memberName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  memberRole: { color: colors.textMuted, fontSize: typography.tiny.fontSize, textTransform: 'capitalize' },
  candidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.surfaceBorder,
  },
  candidateName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700', flex: 1 },
  candidateHandle: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.4)',
    backgroundColor: colors.dangerSoft,
  },
  dangerText: { color: colors.danger, fontSize: typography.small.fontSize, fontWeight: '800' },
});
