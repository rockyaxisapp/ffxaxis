import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppDialog } from '../components/AppDialog';
import { ChatBackground } from '../components/ChatBackground';
import { useAuth } from '../hooks/useAuth';
import { createPrivateConversation } from '../services/chatService';
import {
  createTeammateRequest,
  deleteTeammateRequest,
  fetchMyTeammateRequests,
  fetchTeammateRequests,
  updateTeammateRequest,
} from '../services/teammateService';
import { colors, radius, spacing, typography } from '../theme/tokens';
import type { MainStackParamList } from '../navigation/types';
import {
  TEAMMATE_GENDER_OPTIONS,
  TEAMMATE_PLAY_STYLE_OPTIONS,
  TEAMMATE_PLAYER_TYPE_OPTIONS,
  TEAMMATE_PREFERRED_GENDER_OPTIONS,
  TEAMMATE_SLOT_OPTIONS,
  type CreateTeammateRequestInput,
  type TeammatePlayStyle,
  type TeammatePlayerType,
  type TeammateRequest,
  type TeammateSlot,
} from '../types/teammate';

/** Maps the profile's display gender (e.g. 'Male', 'Prefer not to say') to the enum value. */
function normalizeProfileGender(value?: string | null): string {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'male') return 'male';
  if (v === 'female') return 'female';
  if (v === 'other') return 'other';
  if (v === 'prefer not to say' || v === 'prefer_not_to_say') return 'prefer_not_to_say';
  return '';
}

type Nav = NativeStackNavigationProp<MainStackParamList, 'FindTeammates'>;

function optionLabel(value: string, options: readonly { value: string; label: string }[]): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

function timeAgo(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function timeRemaining(value: string | null): string {
  if (!value) return '';
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.ceil((timestamp - Date.now()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return hours > 0 ? `${hours}h ${remainingMinutes}m` : `${remainingMinutes}m`;
}

function ExpandablePostText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [lineCount, setLineCount] = useState<number | null>(null);

  useEffect(() => {
    setExpanded(false);
    setLineCount(null);
  }, [text]);

  const hasMore = lineCount !== null && lineCount > 3;

  return (
    <View>
      <Text
        style={styles.requirementsText}
        numberOfLines={hasMore && !expanded ? 3 : undefined}
        onTextLayout={(event) => {
          setLineCount((current) => current ?? event.nativeEvent.lines.length);
        }}
      >
        {text}
      </Text>
      {hasMore ? (
        <Pressable
          onPress={() => setExpanded((current) => !current)}
          style={styles.expandAction}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less text' : 'Show more text'}
        >
          <Text style={styles.expandActionText}>{expanded ? 'Show less' : 'Show more'}</Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={colors.primaryBright}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.choiceGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.choiceRow}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => onChange(option.value)}
              style={[styles.choice, selected && styles.choiceSelected]}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
            >
              <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function TeamRequestCard({
  request,
  own,
  canManage,
  messaging,
  deleting,
  currentUserId,
  currentUserAvatar,
  onViewProfile,
  onMessage,
  onEdit,
  onDelete,
}: {
  request: TeammateRequest;
  own: boolean;
  canManage: boolean;
  messaging: boolean;
  deleting: boolean;
  currentUserId?: string;
  currentUserAvatar?: string;
  onViewProfile: () => void;
  onMessage: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const creatorName = request.creator.realName || request.creator.username || 'Player';
  const creatorAvatar = request.creator.uid === currentUserId
    ? currentUserAvatar || request.creator.avatar
    : request.creator.avatar;

  return (
    <View style={styles.postCard}>
      <View style={styles.creatorRow}>
        <Pressable
          onPress={onViewProfile}
          style={styles.creatorInfo}
          accessibilityRole="button"
          accessibilityLabel={`View ${creatorName}'s profile`}
        >
          <View style={styles.creatorAvatar}>
            {creatorAvatar ? (
              <Image source={{ uri: creatorAvatar }} style={styles.creatorAvatarImage} />
            ) : (
              <Text style={styles.creatorAvatarText}>
                {creatorName.charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.creatorCopy}>
            <Text style={styles.creatorName} numberOfLines={1}>{creatorName}</Text>
            <Text style={styles.creatorHandle} numberOfLines={1}>
              @{request.creator.username || 'player'} · {timeAgo(request.createdAt)}
            </Text>
          </View>
        </Pressable>
        <View style={styles.expiryBadge}>
          <Ionicons name="time-outline" size={13} color={colors.warning} />
          <Text style={styles.expiryText}>{timeRemaining(request.expiresAt)} left</Text>
        </View>
      </View>

      <View style={styles.detailsRow}>
        <View style={styles.detailPill}>
          <Ionicons name="people-outline" size={13} color={colors.primaryBright} />
          <Text style={styles.detailPillText}>{optionLabel(request.slot, TEAMMATE_SLOT_OPTIONS)}</Text>
        </View>
        <View style={styles.detailPill}>
          <Ionicons name="game-controller-outline" size={13} color={colors.primaryBright} />
          <Text style={styles.detailPillText}>
            {optionLabel(request.playerType, TEAMMATE_PLAYER_TYPE_OPTIONS)}
          </Text>
        </View>
        <View style={styles.detailPill}>
          <Ionicons name="flash-outline" size={13} color={colors.primaryBright} />
          <Text style={styles.detailPillText}>
            {optionLabel(request.playStyle, TEAMMATE_PLAY_STYLE_OPTIONS)}
          </Text>
        </View>
      </View>

      {(request.creator.ign || request.creator.gameUid || request.creator.gameLevel || request.creator.gameRegion
        || (request.creator.gender && request.creator.gender !== 'Prefer not to say')) ? (
        <View style={styles.gameInfo}>
          {request.creator.ign ? (
            <View style={styles.gameInfoItem}>
              <Ionicons name="game-controller-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.gameInfoText} numberOfLines={2}>Game name · {request.creator.ign}</Text>
            </View>
          ) : null}
          {request.creator.gameUid ? (
            <View style={styles.gameInfoItem}>
              <Ionicons name="id-card-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.gameInfoText} numberOfLines={2}>FF UID · {request.creator.gameUid}</Text>
            </View>
          ) : null}
          {request.creator.gameLevel ? (
            <View style={styles.gameInfoItem}>
              <Ionicons name="trending-up-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.gameInfoText}>Level {request.creator.gameLevel}</Text>
            </View>
          ) : null}
          {request.creator.gameRegion ? (
            <View style={styles.gameInfoItem}>
              <Ionicons name="globe-outline" size={13} color={colors.primaryBright} />
              <Text style={styles.gameInfoText}>{request.creator.gameRegion}</Text>
            </View>
          ) : null}
          {request.creator.gender && request.creator.gender !== 'Prefer not to say'
            ? (
              <View style={styles.gameInfoItem}>
                <Ionicons name="person-outline" size={13} color={colors.primaryBright} />
                <Text style={styles.gameInfoText}>Gender · {request.creator.gender}</Text>
              </View>
            )
            : null}
        </View>
      ) : null}

      {request.aboutMe ? (
        <View style={styles.aboutMe}>
          <Text style={styles.requirementsLabel}>About me</Text>
          <ExpandablePostText text={request.aboutMe} />
        </View>
      ) : null}

      <View style={styles.requirements}>
        <Text style={styles.requirementsLabel}>Requirements</Text>
        <ExpandablePostText text={request.requirements || 'No specific requirements'} />
      </View>

      <View style={styles.postActions}>
        <Pressable
          onPress={onViewProfile}
          style={({ pressed }) => [styles.secondaryAction, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`View ${creatorName}'s profile`}
        >
          <Ionicons name="person-outline" size={15} color={colors.primaryBright} />
          <Text style={styles.secondaryActionText}>View Profile</Text>
        </Pressable>
        {own ? (
          <View style={styles.manageActions}>
            <Pressable
              onPress={onEdit}
              style={({ pressed }) => [styles.manageButton, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Edit your team post"
            >
              <Ionicons name="create-outline" size={16} color={colors.primaryBright} />
              <Text style={styles.manageButtonText}>Edit</Text>
            </Pressable>
            <Pressable
              onPress={onDelete}
              disabled={deleting}
              style={({ pressed }) => [styles.deleteButton, pressed && !deleting && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Delete your team post"
            >
              {deleting
                ? <ActivityIndicator size="small" color={colors.danger} />
                : <Ionicons name="trash-outline" size={16} color={colors.danger} />}
              <Text style={styles.deleteButtonText}>Delete</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={onMessage}
            disabled={messaging}
            style={({ pressed }) => [styles.messageAction, pressed && !messaging && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${creatorName} now`}
          >
            {messaging ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Ionicons name="chatbubble-ellipses-outline" size={15} color={colors.white} />
            )}
            <Text style={styles.messageActionText}>Message Now</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export default function FindTeammatesScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const { showDialog } = useAppDialog();
  const [activeMode, setActiveMode] = useState<'feed' | 'mine'>('feed');
  const [requests, setRequests] = useState<TeammateRequest[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [myRequests, setMyRequests] = useState<TeammateRequest[]>([]);
  const [myNextCursor, setMyNextCursor] = useState<string | null>(null);
  const [nextAllowedAt, setNextAllowedAt] = useState<string | null>(null);
  const [cooldownExpired, setCooldownExpired] = useState(true);
  const [cooldownText, setCooldownText] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [myLoading, setMyLoading] = useState(false);
  const [myRefreshing, setMyRefreshing] = useState(false);
  const [myLoadingMore, setMyLoadingMore] = useState(false);
  const [posting, setPosting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [messagingId, setMessagingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [slot, setSlot] = useState<TeammateSlot>('squad');
  const [playerType, setPlayerType] = useState<TeammatePlayerType>('all');
  const [playStyle, setPlayStyle] = useState<TeammatePlayStyle>('casual');
  const [aboutMe, setAboutMe] = useState('');
  const [requirements, setRequirements] = useState('');
  /** Author's own gender: prefilled from the profile when set; editable if missing. */
  const [gender, setGender] = useState<string>('');
  /** Preferred gender of teammates the author wants to find (optional). */
  const [preferredGender, setPreferredGender] = useState<string>('any');
  /** Hide this request from the public feed (visible only in "My posts"). */
  const [isPrivate, setIsPrivate] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const feedRequestRef = useRef(0);
  const myRequestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const myLoadingMoreRef = useRef(false);
  const searchValueRef = useRef('');
  const searchEffectMountedRef = useRef(false);
  const activeModeRef = useRef<'feed' | 'mine'>('feed');

  const updateCooldown = useCallback((availableAt: string | null) => {
    if (!availableAt) {
      setCooldownExpired(true);
      setCooldownText('');
      return;
    }

    const remainingMs = Date.parse(availableAt) - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
      setCooldownExpired(true);
      setCooldownText('');
      return;
    }
    setCooldownExpired(false);
    const totalMinutes = Math.ceil(remainingMs / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    setCooldownText(hours > 0 ? `${hours}h ${totalMinutes % 60}m` : `${totalMinutes}m`);
  }, []);

  const loadFeed = useCallback(async (isRefresh = false, searchValue = searchValueRef.current) => {
    const requestId = ++feedRequestRef.current;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const page = await fetchTeammateRequests(searchValue, undefined, isRefresh);
      if (requestId !== feedRequestRef.current) return;
      setRequests(page.requests);
      setNextCursor(page.nextCursor);
      setNextAllowedAt(page.nextAllowedAt);
      updateCooldown(page.nextAllowedAt);
    } catch (err) {
      if (requestId !== feedRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load team requests.');
    } finally {
      if (requestId === feedRequestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [updateCooldown]);

  const loadMyPosts = useCallback(async (isRefresh = false) => {
    const requestId = ++myRequestRef.current;
    myLoadingMoreRef.current = false;
    setMyLoadingMore(false);
    if (isRefresh) setMyRefreshing(true);
    else setMyLoading(true);
    setError(null);
    try {
      const page = await fetchMyTeammateRequests(undefined, isRefresh);
      if (requestId !== myRequestRef.current) return;
      setMyRequests(page.requests);
      setMyNextCursor(page.nextCursor);
    } catch (err) {
      if (requestId !== myRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load your team posts.');
    } finally {
      if (requestId === myRequestRef.current) {
        setMyLoading(false);
        setMyRefreshing(false);
      }
    }
  }, []);

  const refreshVisiblePosts = useCallback((isRefresh = false) => {
    if (activeModeRef.current === 'mine') void loadMyPosts(isRefresh);
    else void loadFeed(isRefresh);
  }, [loadFeed, loadMyPosts]);

  useFocusEffect(useCallback(() => {
    refreshVisiblePosts();
    return () => {
      feedRequestRef.current += 1;
      myRequestRef.current += 1;
    };
  }, [refreshVisiblePosts]));

  useEffect(() => {
    if (!searchEffectMountedRef.current) {
      searchEffectMountedRef.current = true;
      return undefined;
    }

    if (activeMode !== 'feed') return undefined;
    const search = searchText.trim();
    if (search.length === 1) return undefined;

    const timeout = setTimeout(() => {
      void loadFeed(false, search);
    }, search.length >= 2 ? 400 : 0);
    return () => clearTimeout(timeout);
  }, [activeMode, loadFeed, searchText]);

  useEffect(() => {
    const visibleRequests = activeMode === 'mine' ? myRequests : requests;
    const expirations = visibleRequests
      .map((request) => Date.parse(request.expiresAt))
      .filter(Number.isFinite);
    if (expirations.length === 0) return undefined;
    const nextExpiration = Math.min(...expirations);
    const timeout = setTimeout(
      () => refreshVisiblePosts(true),
      Math.max(0, nextExpiration - Date.now()) + 500,
    );
    return () => clearTimeout(timeout);
  }, [activeMode, myRequests, refreshVisiblePosts, requests]);

  useEffect(() => {
    if (!nextAllowedAt) return undefined;
    const interval = setInterval(() => updateCooldown(nextAllowedAt), 60_000);
    return () => clearInterval(interval);
  }, [nextAllowedAt, updateCooldown]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMoreRef.current || loading) return;
    const requestId = feedRequestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await fetchTeammateRequests(searchValueRef.current, nextCursor);
      if (requestId !== feedRequestRef.current) return;
      setRequests((current) => {
        const ids = new Set(current.map((request) => request.id));
        return [...current, ...page.requests.filter((request) => !ids.has(request.id))];
      });
      setNextCursor(page.nextCursor);
      setNextAllowedAt(page.nextAllowedAt);
      updateCooldown(page.nextAllowedAt);
    } catch (err) {
      if (requestId === feedRequestRef.current) {
        setError(err instanceof Error ? err.message : 'Could not load more team requests.');
      }
    } finally {
      loadingMoreRef.current = false;
      if (requestId === feedRequestRef.current) setLoadingMore(false);
    }
  }, [loading, nextCursor, updateCooldown]);

  const loadMoreMyPosts = useCallback(async () => {
    if (!myNextCursor || myLoadingMoreRef.current || myLoading) return;
    const requestId = myRequestRef.current;
    myLoadingMoreRef.current = true;
    setMyLoadingMore(true);
    setError(null);
    try {
      const page = await fetchMyTeammateRequests(myNextCursor);
      if (requestId !== myRequestRef.current) return;
      setMyRequests((current) => {
        const ids = new Set(current.map((request) => request.id));
        return [...current, ...page.requests.filter((request) => !ids.has(request.id))];
      });
      setMyNextCursor(page.nextCursor);
    } catch (err) {
      if (requestId === myRequestRef.current) {
        setError(err instanceof Error ? err.message : 'Could not load more of your posts.');
      }
    } finally {
      myLoadingMoreRef.current = false;
      if (requestId === myRequestRef.current) setMyLoadingMore(false);
    }
  }, [myLoading, myNextCursor]);

  const canPost = !nextAllowedAt || cooldownExpired;

  const selectMode = (mode: 'feed' | 'mine') => {
    if (activeModeRef.current === mode) return;
    activeModeRef.current = mode;
    setActiveMode(mode);
    setError(null);
    if (mode === 'mine') void loadMyPosts();
  };

  const openCreateForm = () => {
    setEditingId(null);
    setSlot('squad');
    setPlayerType('all');
    setPlayStyle('casual');
    setAboutMe('');
    setRequirements('');
    // Prefill own gender from the profile when it is set; otherwise let the user pick.
    setGender(normalizeProfileGender(profile?.gender));
    setPreferredGender('any');
    setIsPrivate(false);
    setFormOpen(true);
  };

  const openEditForm = (request: TeammateRequest) => {
    setEditingId(request.id);
    setSlot(request.slot);
    setPlayerType(request.playerType);
    setPlayStyle(request.playStyle);
    setAboutMe(request.aboutMe);
    setRequirements(request.requirements);
    setGender(normalizeProfileGender(request.creator?.gender));
    setPreferredGender(request.preferredGender || 'any');
    setIsPrivate(request.isPrivate === true);
    setFormOpen(true);
  };

  const submitRequest = async () => {
    if (posting || (editingId === null && !canPost)) return;
    setPosting(true);
    const input: CreateTeammateRequestInput = {
      slot,
      playerType,
      playStyle,
      aboutMe: aboutMe.trim(),
      requirements: requirements.trim(),
      ...(gender.trim() ? { gender: gender.trim() } : {}),
      preferredGender: preferredGender || 'any',
      isPrivate,
    };
    try {
      if (editingId) {
        const updated = await updateTeammateRequest(editingId, input);
        setRequests((current) => current.map((request) => request.id === updated.id ? updated : request));
        setMyRequests((current) => current.map((request) => request.id === updated.id ? updated : request));
        setEditingId(null);
        setFormOpen(false);
        return;
      }

      const result = await createTeammateRequest(input);
      if (activeModeRef.current === 'feed') {
        if (searchValueRef.current.length >= 2) {
          void loadFeed(false, searchValueRef.current);
        } else if (searchValueRef.current.length === 0) {
          setRequests((current) => [
            result.request,
            ...current.filter((request) => request.id !== result.request.id),
          ]);
        }
      }
      setMyRequests((current) => [
        result.request,
        ...current.filter((request) => request.id !== result.request.id),
      ]);
      setNextAllowedAt(result.nextAllowedAt);
      updateCooldown(result.nextAllowedAt);
      setFormOpen(false);
    } catch (err) {
      showDialog(
        editingId ? 'Could not update post' : 'Could not post request',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setPosting(false);
    }
  };

  const removeRequest = async (request: TeammateRequest) => {
    setDeletingId(request.id);
    try {
      await deleteTeammateRequest(request.id);
      setRequests((current) => current.filter((item) => item.id !== request.id));
      setMyRequests((current) => current.filter((item) => item.id !== request.id));
      if (activeModeRef.current === 'mine') void loadMyPosts(true);
    } catch (err) {
      showDialog('Could not delete post', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (request: TeammateRequest) => {
    showDialog(
      'Delete team post?',
      'This will remove your post from the feed immediately.',
      [
        { text: 'Keep post', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void removeRequest(request) },
      ],
    );
  };

  const changeSearch = (value: string) => {
    searchValueRef.current = value.trim();
    feedRequestRef.current += 1;
    loadingMoreRef.current = false;
    setLoading(searchValueRef.current.length !== 1);
    setLoadingMore(false);
    setRequests([]);
    setNextCursor(null);
    setError(null);
    setSearchText(value);
  };

  const messageCreator = async (request: TeammateRequest) => {
    setMessagingId(request.id);
    try {
      const conversation = await createPrivateConversation(request.creator.uid);
      navigation.navigate('Conversation', {
        conversationId: conversation.conversationId,
        title: request.creator.realName || request.creator.username || 'Player',
        otherUserId: request.creator.uid,
        otherUserAvatar: request.creator.avatar,
        isGroup: false,
      });
    } catch (err) {
      showDialog('Could not start chat', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setMessagingId(null);
    }
  };

  const visibleRequests = activeMode === 'mine' ? myRequests : requests;
  const visibleLoading = activeMode === 'mine' ? myLoading : loading;
  const visibleRefreshing = activeMode === 'mine' ? myRefreshing : refreshing;
  const visibleLoadingMore = activeMode === 'mine' ? myLoadingMore : loadingMore;
  const visibleNextCursor = activeMode === 'mine' ? myNextCursor : nextCursor;
  const hasFeedSearch = searchText.trim().length > 0;

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => navigation.goBack()}
            hitSlop={8}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.headerTitle}>Find Teammates</Text>
            <Text style={styles.headerSub}>Team requests from players</Text>
          </View>
        </View>

        <View style={styles.createArea}>
          <Pressable
            onPress={openCreateForm}
            disabled={loading || !canPost}
            style={({ pressed }) => [
              styles.createButton,
              (loading || !canPost) && styles.createButtonDisabled,
              pressed && canPost && !loading && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Apply for a team"
          >
            <Ionicons
              name={canPost ? 'add-circle-outline' : 'time-outline'}
              size={20}
              color={colors.white}
            />
            <Text style={styles.createButtonText}>
              {loading ? 'Loading…' : canPost ? 'Apply for Team' : `Available in ${cooldownText}`}
            </Text>
          </Pressable>
          <Text style={styles.createHint}>One post every 24 hours · Each post expires after 24 hours</Text>
        </View>

        {activeMode === 'feed' ? (
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={searchText}
              onChangeText={changeSearch}
              placeholder="Search posts by name or username"
              placeholderTextColor={colors.textFaint}
              style={styles.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              maxLength={100}
              accessibilityLabel="Search team requests by creator"
            />
            {searchText ? (
              <Pressable
                onPress={() => changeSearch('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear team request search"
              >
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View style={styles.modeTabs}>
          <Pressable
            onPress={() => selectMode('feed')}
            style={[styles.modeTab, activeMode === 'feed' && styles.modeTabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeMode === 'feed' }}
          >
            <Ionicons name="people-outline" size={16} color={activeMode === 'feed' ? colors.primaryBright : colors.textMuted} />
            <Text style={[styles.modeTabText, activeMode === 'feed' && styles.modeTabTextActive]}>Feed</Text>
          </Pressable>
          <Pressable
            onPress={() => selectMode('mine')}
            style={[styles.modeTab, activeMode === 'mine' && styles.modeTabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeMode === 'mine' }}
          >
            <Ionicons name="person-circle-outline" size={16} color={activeMode === 'mine' ? colors.primaryBright : colors.textMuted} />
            <Text style={[styles.modeTabText, activeMode === 'mine' && styles.modeTabTextActive]}>My Posts</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => refreshVisiblePosts(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retry loading">
              <Ionicons name="refresh-outline" size={17} color={colors.danger} />
            </Pressable>
          </View>
        ) : null}

        <FlatList
          data={visibleRequests}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={visibleRefreshing}
              onRefresh={() => refreshVisiblePosts(true)}
              tintColor={colors.primaryBright}
              colors={[colors.primaryBright]}
            />
          }
          renderItem={({ item }) => (
            <TeamRequestCard
              request={item}
              own={item.creator.uid === profile?.uid}
              canManage={activeMode === 'mine'}
              messaging={messagingId === item.id}
              deleting={deletingId === item.id}
              currentUserId={profile?.uid}
              currentUserAvatar={profile?.profileImageUrl}
              onViewProfile={() => navigation.navigate('PublicProfile', { uid: item.creator.uid })}
              onMessage={() => void messageCreator(item)}
              onEdit={() => openEditForm(item)}
              onDelete={() => confirmDelete(item)}
            />
          )}
          ListEmptyComponent={
            !visibleLoading ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="people-outline" size={32} color={colors.primaryBright} />
                </View>
                <Text style={styles.emptyTitle}>
                  {activeMode === 'mine'
                    ? 'No active posts'
                    : hasFeedSearch
                      ? 'No matching team requests'
                      : 'No team requests yet'}
                </Text>
                <Text style={styles.emptyText}>
                  {activeMode === 'mine'
                    ? 'Your active posts will appear here.'
                    : hasFeedSearch
                      ? 'Try another player name or username.'
                      : 'Post one to find your next teammate.'}
                </Text>
              </View>
            ) : (
              <View style={styles.loadingState}>
                <ActivityIndicator color={colors.primaryBright} />
              </View>
            )
          }
          ListFooterComponent={
            visibleNextCursor ? (
              <Pressable
                onPress={() => activeMode === 'mine' ? void loadMoreMyPosts() : void loadMore()}
                disabled={visibleLoadingMore}
                style={({ pressed }) => [
                  styles.loadMoreButton,
                  visibleLoadingMore && styles.createButtonDisabled,
                  pressed && !visibleLoadingMore && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={activeMode === 'mine' ? 'Load more of your posts' : 'Load more team requests'}
              >
                {visibleLoadingMore ? (
                  <ActivityIndicator size="small" color={colors.primaryBright} />
                ) : (
                  <Ionicons name="chevron-down" size={17} color={colors.primaryBright} />
                )}
                <Text style={styles.loadMoreText}>
                  {visibleLoadingMore ? 'Loading posts…' : 'Load more posts'}
                </Text>
              </Pressable>
            ) : undefined
          }
        />

        <Modal
          visible={formOpen}
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setFormOpen(false)}
        >
          <SafeAreaView style={styles.modalOverlay} edges={['bottom']}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setFormOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close request form"
            />
            <KeyboardAvoidingView
              style={styles.modalPosition}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <View style={styles.formSheet}>
                <View style={styles.formHeader}>
                  <View>
                    <Text style={styles.formTitle}>{editingId ? 'Edit Team Post' : 'Apply for Team'}</Text>
                    <Text style={styles.formSubtitle}>
                      {editingId ? 'Update your post before it expires' : 'Set your play preferences'}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setFormOpen(false)}
                    disabled={posting}
                    style={styles.closeButton}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                  >
                    <Ionicons name="close" size={21} color={colors.textMuted} />
                  </Pressable>
                </View>

                <ScrollView
                  contentContainerStyle={styles.formContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  <ChoiceGroup
                    label="Slot"
                    options={TEAMMATE_SLOT_OPTIONS}
                    value={slot}
                    onChange={setSlot}
                  />
                  <ChoiceGroup
                    label="Player type"
                    options={TEAMMATE_PLAYER_TYPE_OPTIONS}
                    value={playerType}
                    onChange={setPlayerType}
                  />
                  <ChoiceGroup
                    label="Looking for"
                    options={TEAMMATE_PLAY_STYLE_OPTIONS}
                    value={playStyle}
                    onChange={setPlayStyle}
                  />
                  {/* Own gender: prefilled from the profile when set; selectable when missing. */}
                  <ChoiceGroup
                    label={gender ? 'Your gender' : 'Your gender (choose)'}
                    options={TEAMMATE_GENDER_OPTIONS}
                    value={(gender || 'prefer_not_to_say') as never}
                    onChange={setGender}
                  />
                  {/* Preferred gender of teammates to find (optional). */}
                  <ChoiceGroup
                    label="Teammate gender (optional)"
                    options={TEAMMATE_PREFERRED_GENDER_OPTIONS}
                    value={preferredGender as never}
                    onChange={setPreferredGender}
                  />
                  <Pressable
                    onPress={() => setIsPrivate((v) => !v)}
                    style={styles.privacyToggle}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isPrivate }}
                  >
                    <Ionicons name={isPrivate ? 'checkbox' : 'square-outline'} size={20} color={isPrivate ? colors.primaryBright : colors.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Keep private</Text>
                      <Text style={styles.privacyHint}>Hidden from the public feed — only you can see it in “My posts”.</Text>
                    </View>
                  </Pressable>
                  <View style={styles.requirementField}>
                    <View style={styles.requirementLabelRow}>
                      <Text style={styles.fieldLabel}>About me</Text>
                      <Text style={styles.characterCount}>{aboutMe.length}/500</Text>
                    </View>
                    <TextInput
                      value={aboutMe}
                      onChangeText={setAboutMe}
                      placeholder="Introduce yourself to potential teammates"
                      placeholderTextColor={colors.textFaint}
                      style={styles.requirementInput}
                      multiline
                      maxLength={500}
                      textAlignVertical="top"
                      accessibilityLabel="About me"
                    />
                  </View>
                  <View style={styles.requirementField}>
                    <View style={styles.requirementLabelRow}>
                      <Text style={styles.fieldLabel}>Requirements</Text>
                      <Text style={styles.characterCount}>{requirements.length}/500</Text>
                    </View>
                    <TextInput
                      value={requirements}
                      onChangeText={setRequirements}
                      placeholder="Tell players what you’re looking for"
                      placeholderTextColor={colors.textFaint}
                      style={styles.requirementInput}
                      multiline
                      maxLength={500}
                      textAlignVertical="top"
                      accessibilityLabel="Team requirements"
                    />
                  </View>
                  <Pressable
                    onPress={() => void submitRequest()}
                    disabled={posting || (!editingId && !canPost)}
                    style={({ pressed }) => [
                      styles.submitButton,
                      (posting || (!editingId && !canPost)) && styles.createButtonDisabled,
                      pressed && !posting && (editingId || canPost) && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Post team request"
                  >
                    {posting ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Ionicons
                        name={editingId ? 'checkmark-outline' : 'paper-plane-outline'}
                        size={18}
                        color={colors.white}
                      />
                    )}
                    <Text style={styles.createButtonText}>
                      {posting ? (editingId ? 'Saving…' : 'Posting…') : editingId ? 'Save Changes' : 'Post Request'}
                    </Text>
                  </Pressable>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  headerBtn: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  headerCopy: { flex: 1, gap: 2 },
  headerTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  headerSub: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  createArea: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
  searchBox: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: typography.small.fontSize, paddingVertical: spacing.sm },
  modeTabs: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  modeTab: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  modeTabActive: { borderColor: 'rgba(56, 182, 255, 0.42)', backgroundColor: colors.primarySoft },
  modeTabText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  modeTabTextActive: { color: colors.primaryBright },
  createButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.xl,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
  },
  createButtonDisabled: { opacity: 0.62 },
  createButtonText: { color: colors.white, fontSize: typography.small.fontSize, fontWeight: '800' },
  createHint: { color: colors.textFaint, fontSize: typography.tiny.fontSize, textAlign: 'center' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: typography.small.fontSize },
  list: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xxl, gap: spacing.md },
  postCard: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.22)',
    backgroundColor: 'rgba(13, 19, 31, 0.95)',
  },
  creatorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  creatorInfo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  creatorAvatar: {
    width: 44,
    height: 44,
    borderRadius: 15,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  creatorAvatarImage: { width: '100%', height: '100%' },
  creatorAvatarText: { color: colors.primaryBright, fontSize: 18, fontWeight: '800' },
  creatorCopy: { flex: 1, minWidth: 0 },
  creatorName: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '800' },
  creatorHandle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 182, 72, 0.1)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  expiryText: { color: colors.warning, fontSize: 10, fontWeight: '700' },
  detailsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  detailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  detailPillText: { color: colors.text, fontSize: 10, fontWeight: '700' },
  gameInfo: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  gameInfoItem: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(56, 182, 255, 0.08)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  gameInfoText: {
    flexShrink: 1,
    color: colors.textMuted,
    fontSize: typography.tiny.fontSize,
    fontWeight: '600',
  },
  aboutMe: {
    gap: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    padding: spacing.md,
  },
  requirements: {
    gap: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: 'rgba(20, 26, 37, 0.8)',
    padding: spacing.md,
  },
  requirementsLabel: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  requirementsText: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 19 },
  expandAction: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingTop: spacing.xs,
    paddingBottom: 2,
  },
  expandActionText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  postActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  manageActions: { flex: 1, flexDirection: 'row', gap: spacing.xs },
  manageButton: {
    minHeight: 40,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
  },
  manageButtonText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  deleteButton: {
    minHeight: 40,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerSoft,
  },
  deleteButtonText: { color: colors.danger, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  secondaryAction: {
    minHeight: 40,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.25)',
    backgroundColor: colors.primarySoft,
  },
  secondaryActionText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  messageAction: {
    minHeight: 44,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
  },
  messageActionText: { color: colors.white, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  ownBadge: { flex: 1, alignItems: 'center' },
  ownBadgeText: { color: colors.success, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  pressed: { opacity: 0.78 },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xxl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(73, 101, 144, 0.2)',
    backgroundColor: 'rgba(13, 17, 25, 0.68)',
  },
  emptyIcon: {
    width: 68,
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: typography.small.fontSize, textAlign: 'center' },
  loadingState: { flex: 1, alignItems: 'center', paddingTop: spacing.xxxl },
  loadMoreButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.28)',
    backgroundColor: 'rgba(15, 25, 40, 0.92)',
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.small.fontSize, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.72)' },
  modalPosition: { flex: 1, justifyContent: 'flex-end' },
  formSheet: {
    maxHeight: '92%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: colors.surfaceRaised,
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.md,
  },
  formTitle: { color: colors.text, fontSize: typography.heading.fontSize, fontWeight: '800' },
  formSubtitle: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  closeButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  formContent: { gap: spacing.lg, paddingBottom: spacing.md },
  choiceGroup: { gap: spacing.sm },
  fieldLabel: { color: colors.text, fontSize: typography.small.fontSize, fontWeight: '700' },
  privacyToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, paddingVertical: spacing.xs },
  privacyHint: { color: colors.textMuted, fontSize: typography.tiny.fontSize, marginTop: 2 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: {
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  choiceSelected: { borderColor: colors.primaryBright, backgroundColor: colors.primarySoft },
  choiceText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  choiceTextSelected: { color: colors.primaryBright },
  requirementField: { gap: spacing.sm },
  requirementLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  characterCount: { color: colors.textFaint, fontSize: typography.tiny.fontSize },
  requirementInput: {
    minHeight: 100,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: typography.small.fontSize,
    lineHeight: 19,
    padding: spacing.md,
  },
  submitButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
  },
});
