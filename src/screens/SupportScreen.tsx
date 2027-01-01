import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { ScreenHeader } from '../components/ScreenHeader';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { useAuth } from '../hooks/useAuth';
import type { MainStackParamList } from '../navigation/types';
import {
  createSupportTicket,
  fetchSupportReplies,
  fetchSupportTicket,
  fetchSupportTickets,
  sendSupportReply,
  uploadSupportAttachment,
} from '../services/supportService';
import {
  SUPPORT_CATEGORIES,
  type SupportAttachment,
  type SupportCategory,
  type SupportReply,
  type SupportStatus,
  type SupportTicket,
} from '../types/support';

type Nav = NativeStackNavigationProp<MainStackParamList, 'Support'>;
type ViewMode = 'requests' | 'new';

const SUPPORT_BACKGROUND = require('../../assets/images/app-background.jpeg');
const MAX_ATTACHMENTS = 4;

function categoryLabel(category: SupportCategory): string {
  return SUPPORT_CATEGORIES.find((item) => item.value === category)?.label ?? 'Other';
}

function statusLabel(status: SupportStatus): string {
  if (status === 'in_progress') return 'In progress';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusColor(status: SupportStatus): string {
  if (status === 'resolved' || status === 'closed') return colors.success;
  if (status === 'in_progress') return colors.primaryBright;
  return colors.warning;
}

function formatDate(value: string | null): string {
  if (!value) return 'Just now';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently' : date.toLocaleString();
}

function mediaType(asset: ImagePicker.ImagePickerAsset): 'image' | 'video' {
  return asset.type === 'video' || (asset.mimeType ?? '').startsWith('video/') ? 'video' : 'image';
}

function assetName(asset: ImagePicker.ImagePickerAsset): string {
  return asset.fileName || `${mediaType(asset)} attachment`;
}

function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes < 1) return '';
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TicketStatus({ status }: { status: SupportStatus }) {
  const color = statusColor(status);
  return (
    <View style={[styles.statusPill, { borderColor: `${color}55`, backgroundColor: `${color}16` }]}>
      <View style={[styles.statusDot, { backgroundColor: color }]} />
      <Text style={[styles.statusText, { color }]}>{statusLabel(status)}</Text>
    </View>
  );
}

function AttachmentList({
  attachments,
  onOpen,
}: {
  attachments: SupportAttachment[];
  onOpen: (url: string) => void;
}) {
  if (attachments.length === 0) return null;
  return (
    <View style={styles.attachments}>
      {attachments.map((attachment, index) => (
        <Pressable
          key={`${attachment.url}-${index}`}
          onPress={() => onOpen(attachment.url)}
          style={({ pressed }) => [styles.attachmentRow, pressed && styles.pressed]}
          accessibilityRole="link"
          accessibilityLabel={`Open attached ${attachment.type}`}
        >
          {attachment.type === 'image' ? (
            <Image source={{ uri: attachment.url }} style={styles.attachmentThumbnail} />
          ) : (
            <View style={styles.videoThumbnail}>
              <Ionicons name="play" size={18} color={colors.primaryBright} />
            </View>
          )}
          <View style={styles.attachmentCopy}>
            <Text style={styles.attachmentName} numberOfLines={1}>{attachment.name}</Text>
            <Text style={styles.attachmentMeta}>{attachment.type.toUpperCase()} · {formatSize(attachment.size)}</Text>
          </View>
          <Ionicons name="open-outline" size={16} color={colors.textFaint} />
        </Pressable>
      ))}
    </View>
  );
}

function MessageAvatar({
  imageUrl,
  name,
  team = false,
}: {
  imageUrl?: string | null;
  name?: string | null;
  team?: boolean;
}) {
  return (
    <View
      style={[styles.messageAvatar, team ? styles.teamAvatar : styles.userAvatar]}
      accessibilityLabel={team ? 'FFx Axis Support profile' : 'Your profile picture'}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.messageAvatarImage} />
      ) : team ? (
        <Ionicons name="headset-outline" size={15} color={colors.authPurple} />
      ) : name ? (
        <Text style={styles.avatarInitial}>{name.charAt(0).toUpperCase()}</Text>
      ) : (
        <Ionicons name="person-outline" size={15} color={colors.primaryBright} />
      )}
    </View>
  );
}

export default function SupportScreen() {
  const navigation = useNavigation<Nav>();
  const { profile } = useAuth();
  const [mode, setMode] = useState<ViewMode>('requests');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketCursor, setTicketCursor] = useState<string | null>(null);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [ticketsLoadingMore, setTicketsLoadingMore] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [category, setCategory] = useState<SupportCategory>('technical_issue');
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [activeTicket, setActiveTicket] = useState<SupportTicket | null>(null);
  const [replies, setReplies] = useState<SupportReply[]>([]);
  const [replyCursor, setReplyCursor] = useState<string | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [olderRepliesLoading, setOlderRepliesLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replySending, setReplySending] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const page = await fetchSupportTickets();
        if (!active) return;
        setTickets(page.items);
        setTicketCursor(page.nextCursor);
      } catch (err) {
        if (active) setTicketsError(err instanceof Error ? err.message : 'Could not load your support requests.');
      } finally {
        if (active) setTicketsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const loadMoreTickets = async () => {
    if (!ticketCursor || ticketsLoadingMore) return;
    setTicketsLoadingMore(true);
    setTicketsError(null);
    try {
      const page = await fetchSupportTickets(ticketCursor);
      setTickets((current) => [...current, ...page.items]);
      setTicketCursor(page.nextCursor);
    } catch (err) {
      setTicketsError(err instanceof Error ? err.message : 'Could not load more requests.');
    } finally {
      setTicketsLoadingMore(false);
    }
  };

  const refreshTickets = async () => {
    setTicketsLoading(true);
    setTicketsError(null);
    try {
      const page = await fetchSupportTickets(undefined, true);
      setTickets(page.items);
      setTicketCursor(page.nextCursor);
    } catch (err) {
      setTicketsError(err instanceof Error ? err.message : 'Could not refresh your requests.');
    } finally {
      setTicketsLoading(false);
    }
  };

  const openTicket = async (ticket: SupportTicket) => {
    setActiveTicket(ticket);
    setReplies([]);
    setReplyCursor(null);
    setThreadError(null);
    setThreadLoading(true);
    try {
      const [latestTicket, page] = await Promise.all([
        fetchSupportTicket(ticket.id),
        fetchSupportReplies(ticket.id),
      ]);
      setActiveTicket(latestTicket);
      setTickets((current) => current.map((item) => item.id === latestTicket.id ? latestTicket : item));
      setReplies(page.items);
      setReplyCursor(page.nextCursor);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not load this conversation.');
    } finally {
      setThreadLoading(false);
    }
  };

  const loadOlderReplies = async () => {
    if (!activeTicket || !replyCursor || olderRepliesLoading) return;
    setOlderRepliesLoading(true);
    setThreadError(null);
    try {
      const page = await fetchSupportReplies(activeTicket.id, replyCursor);
      setReplies((current) => [...page.items, ...current]);
      setReplyCursor(page.nextCursor);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not load older replies.');
    } finally {
      setOlderRepliesLoading(false);
    }
  };

  const pickMedia = async () => {
    if (selectedMedia.length >= MAX_ATTACHMENTS) return;
    setFormError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setFormError('Allow photo library access to attach images or videos.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - selectedMedia.length,
        quality: 0.8,
      });
      if (!result.canceled) {
        const oversized = result.assets.some((asset) => (asset.fileSize ?? 0) > 25 * 1024 * 1024);
        const validAssets = result.assets.filter((asset) => (asset.fileSize ?? 0) <= 25 * 1024 * 1024);
        if (oversized) setFormError('Each image or video must be 25 MB or smaller.');
        setSelectedMedia((current) => [...current, ...validAssets].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not open your media library.');
    }
  };

  const submitTicket = async () => {
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    if (trimmedTitle.length < 4 || trimmedDescription.length < 10) {
      setFormError('Add a title (at least 4 characters) and explain the issue (at least 10 characters).');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setNotice(null);
    try {
      const attachments: SupportAttachment[] = [];
      for (let index = 0; index < selectedMedia.length; index += 1) {
        const asset = selectedMedia[index]!;
        setUploadProgress(`Uploading attachment ${index + 1} of ${selectedMedia.length}…`);
        attachments.push(await uploadSupportAttachment({
          uri: asset.uri,
          name: assetName(asset),
          type: asset.mimeType ?? (mediaType(asset) === 'video' ? 'video/mp4' : 'image/jpeg'),
        }));
      }
      setUploadProgress('Sending your request…');
      const ticket = await createSupportTicket({
        category,
        title: trimmedTitle,
        description: trimmedDescription,
        attachments,
      });
      setTickets((current) => [ticket, ...current.filter((item) => item.id !== ticket.id)]);
      setTitle('');
      setDescription('');
      setSelectedMedia([]);
      setMode('requests');
      setNotice('Your request was sent. Our team will reply here.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not send your request.');
    } finally {
      setSubmitting(false);
      setUploadProgress('');
    }
  };

  const sendReply = async () => {
    if (!activeTicket || !replyBody.trim()) return;
    setReplySending(true);
    setThreadError(null);
    try {
      const result = await sendSupportReply(activeTicket.id, replyBody.trim());
      setReplies((current) => [...current, result.reply]);
      setActiveTicket(result.ticket);
      setTickets((current) => current.map((ticket) => ticket.id === result.ticket.id ? result.ticket : ticket));
      setReplyBody('');
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not send your reply.');
    } finally {
      setReplySending(false);
    }
  };

  const openAttachment = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Could not open this attachment.');
    }
  };

  const backAction = () => {
    if (activeTicket) {
      setActiveTicket(null);
      setReplies([]);
      setThreadError(null);
      return;
    }
    navigation.goBack();
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ImageBackground source={SUPPORT_BACKGROUND} resizeMode="cover" style={styles.background} />
      <View pointerEvents="none" style={styles.scrim} />
      <ScreenHeader
        title={activeTicket ? 'Support conversation' : 'Help & Support'}
        subtitle={activeTicket ? `Request #${activeTicket.id.slice(-7)}` : 'Tell us how we can help'}
        showSignOut={false}
        leadingIcon="help-circle-outline"
        brandedHeader
        brandedBackAction={{ onPress: backAction, accessibilityLabel: activeTicket ? 'Back to requests' : 'Go back' }}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {activeTicket ? (
          <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.ticketHeader}>
              <View style={styles.ticketHeadingCopy}>
                <Text style={styles.ticketTitle}>{activeTicket.title}</Text>
                <Text style={styles.metaText}>
                  {categoryLabel(activeTicket.category)} · {formatDate(activeTicket.createdAt)}
                </Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable
                  onPress={() => void openTicket(activeTicket)}
                  disabled={threadLoading}
                  style={styles.refreshButton}
                  accessibilityRole="button"
                  accessibilityLabel="Refresh conversation"
                >
                  <Ionicons name="refresh-outline" size={17} color={colors.primaryBright} />
                </Pressable>
                <TicketStatus status={activeTicket.status} />
              </View>
            </View>

            {threadError ? <Text style={styles.errorText}>{threadError}</Text> : null}
            {threadLoading ? (
              <View style={styles.loadingCard}>
                <ActivityIndicator color={colors.primaryBright} />
                <Text style={styles.mutedText}>Loading conversation…</Text>
              </View>
            ) : (
              <>
                {replyCursor ? (
                  <Pressable
                    onPress={() => void loadOlderReplies()}
                    disabled={olderRepliesLoading}
                    style={styles.olderButton}
                  >
                    {olderRepliesLoading ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
                    <Text style={styles.olderButtonText}>
                      {olderRepliesLoading ? 'Loading older replies…' : 'Load older replies'}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={[styles.messageLine, styles.userMessageLine]}>
                  <View style={[styles.messageBubble, styles.userBubble]}>
                    <View style={styles.messageHeading}>
                      <Text style={styles.messageAuthor}>You · Original request</Text>
                      <Text style={styles.messageDate}>{formatDate(activeTicket.createdAt)}</Text>
                    </View>
                    <Text style={styles.messageBody}>{activeTicket.description}</Text>
                    <AttachmentList attachments={activeTicket.attachments} onOpen={(url) => void openAttachment(url)} />
                  </View>
                  <MessageAvatar imageUrl={profile?.profileImageUrl} name={profile?.realName || profile?.username} />
                </View>

                {replies.map((reply) => {
                  const fromTeam = reply.authorRole === 'admin';
                  return (
                    <View
                      key={reply.id}
                      style={[styles.messageLine, !fromTeam && styles.userMessageLine]}
                    >
                      {fromTeam ? (
                        <MessageAvatar team />
                      ) : null}
                      <View style={[styles.messageBubble, fromTeam ? styles.teamBubble : styles.userBubble]}>
                        <View style={styles.messageHeading}>
                          <Text style={[styles.messageAuthor, fromTeam && styles.teamAuthor]}>
                            {fromTeam ? 'FFx Axis Support' : 'You'}
                          </Text>
                          <Text style={styles.messageDate}>{formatDate(reply.createdAt)}</Text>
                        </View>
                        <Text style={styles.messageBody}>{reply.body}</Text>
                      </View>
                      {!fromTeam ? (
                        <MessageAvatar imageUrl={profile?.profileImageUrl} name={profile?.realName || profile?.username} />
                      ) : null}
                    </View>
                  );
                })}
                {replies.length === 0 ? (
                  <Text style={styles.noReplies}>No replies yet. Our team will respond here.</Text>
                ) : null}
              </>
            )}

            <View style={styles.replyComposer}>
              <TextInput
                value={replyBody}
                onChangeText={setReplyBody}
                placeholder="Write a reply…"
                placeholderTextColor={colors.textFaint}
                style={styles.replyInput}
                multiline
                maxLength={4000}
                editable={!replySending}
                textAlignVertical="top"
              />
              <Pressable
                onPress={() => void sendReply()}
                disabled={!replyBody.trim() || replySending}
                style={[styles.sendReplyButton, (!replyBody.trim() || replySending) && styles.buttonDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Send reply"
              >
                {replySending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="send" size={18} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <>
            <View style={styles.modeTabs}>
              <Pressable
                onPress={() => setMode('requests')}
                style={[styles.modeTab, mode === 'requests' && styles.modeTabActive]}
              >
                <Ionicons name="chatbubbles-outline" size={16} color={mode === 'requests' ? colors.primaryBright : colors.textFaint} />
                <Text style={[styles.modeTabText, mode === 'requests' && styles.modeTabTextActive]}>My requests</Text>
              </Pressable>
              <Pressable
                onPress={() => { setMode('new'); setNotice(null); }}
                style={[styles.modeTab, mode === 'new' && styles.modeTabActive]}
              >
                <Ionicons name="add-circle-outline" size={17} color={mode === 'new' ? colors.primaryBright : colors.textFaint} />
                <Text style={[styles.modeTabText, mode === 'new' && styles.modeTabTextActive]}>New request</Text>
              </Pressable>
            </View>

            {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}
            {mode === 'requests' ? (
              <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                <View style={styles.listIntro}>
                  <View>
                    <Text style={styles.sectionTitle}>Your conversations</Text>
                    <Text style={styles.mutedText}>Replies from our team appear here.</Text>
                  </View>
                  <Pressable
                    onPress={() => void refreshTickets()}
                    disabled={ticketsLoading}
                    style={styles.refreshButton}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh support requests"
                  >
                    {ticketsLoading ? (
                      <ActivityIndicator size="small" color={colors.primaryBright} />
                    ) : (
                      <Ionicons name="refresh-outline" size={17} color={colors.primaryBright} />
                    )}
                  </Pressable>
                </View>
                {ticketsError ? (
                  <View style={styles.errorRow}>
                    <Text style={[styles.errorText, styles.errorRowText]}>{ticketsError}</Text>
                    <Pressable onPress={() => void refreshTickets()}>
                      <Text style={styles.retryText}>Try again</Text>
                    </Pressable>
                  </View>
                ) : null}
                {ticketsLoading ? (
                  <View style={styles.loadingCard}>
                    <ActivityIndicator color={colors.primaryBright} />
                    <Text style={styles.mutedText}>Loading your requests…</Text>
                  </View>
                ) : ticketsError && tickets.length === 0 ? null : tickets.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <View style={styles.emptyIcon}>
                      <Ionicons name="chatbox-ellipses-outline" size={25} color={colors.primaryBright} />
                    </View>
                    <Text style={styles.emptyTitle}>No support requests yet</Text>
                    <Text style={styles.mutedText}>Send us a message and keep the conversation here.</Text>
                    <Pressable onPress={() => setMode('new')} style={styles.primaryButton}>
                      <Text style={styles.primaryButtonText}>Contact support</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.ticketList}>
                    {tickets.map((ticket) => (
                      <Pressable
                        key={ticket.id}
                        onPress={() => void openTicket(ticket)}
                        style={({ pressed }) => [styles.ticketCard, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={`Open support request ${ticket.title}`}
                      >
                        <View style={styles.ticketCardTop}>
                          <View style={styles.ticketHeadingCopy}>
                            <Text style={styles.ticketTitle} numberOfLines={2}>{ticket.title}</Text>
                            <Text style={styles.metaText}>
                              {categoryLabel(ticket.category)} · {formatDate(ticket.updatedAt)}
                            </Text>
                          </View>
                          <TicketStatus status={ticket.status} />
                        </View>
                        <Text style={styles.previewText} numberOfLines={2}>{ticket.lastMessagePreview}</Text>
                        <View style={styles.ticketCardFooter}>
                          <Text style={styles.ticketId}>#{ticket.id.slice(-7)}</Text>
                          <View style={styles.replyCount}>
                            <Ionicons name="chatbubble-outline" size={14} color={colors.textFaint} />
                            <Text style={styles.metaText}>{ticket.replyCount}</Text>
                          </View>
                          <Ionicons name="chevron-forward" size={17} color={colors.textFaint} />
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}
                {ticketCursor ? (
                  <Pressable
                    onPress={() => void loadMoreTickets()}
                    disabled={ticketsLoadingMore}
                    style={styles.loadMoreButton}
                  >
                    {ticketsLoadingMore ? <ActivityIndicator size="small" color={colors.primaryBright} /> : null}
                    <Text style={styles.loadMoreText}>
                      {ticketsLoadingMore ? 'Loading…' : 'Load older requests'}
                    </Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            ) : (
              <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <View style={styles.formIntro}>
                  <Text style={styles.formTitle}>How can we help?</Text>
                  <Text style={styles.mutedText}>Share the details and our team will reply in this inbox.</Text>
                </View>

                <Text style={styles.fieldLabel}>Category</Text>
                <Pressable onPress={() => setCategoryPickerOpen(true)} style={styles.selectField}>
                  <View style={styles.selectIcon}>
                    <Ionicons name="list-outline" size={18} color={colors.primaryBright} />
                  </View>
                  <Text style={styles.selectText}>{categoryLabel(category)}</Text>
                  <Ionicons name="chevron-down" size={18} color={colors.textFaint} />
                </Pressable>

                <Text style={styles.fieldLabel}>Title</Text>
                <TextInput
                  value={title}
                  onChangeText={(value) => {
                    setTitle(value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="A short summary"
                  placeholderTextColor={colors.textFaint}
                  style={styles.textInput}
                  maxLength={120}
                  returnKeyType="next"
                />
                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput
                  value={description}
                  onChangeText={(value) => {
                    setDescription(value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Tell us what happened and what you need help with…"
                  placeholderTextColor={colors.textFaint}
                  style={[styles.textInput, styles.descriptionInput]}
                  multiline
                  maxLength={5000}
                  textAlignVertical="top"
                />
                <Text style={styles.characterCount}>{description.length}/5000</Text>

                <View style={styles.attachmentHeading}>
                  <View>
                    <Text style={styles.fieldLabel}>Photos or video</Text>
                    <Text style={styles.mutedText}>Up to {MAX_ATTACHMENTS} files · max 25 MB each</Text>
                  </View>
                  <Pressable
                    onPress={() => void pickMedia()}
                    disabled={selectedMedia.length >= MAX_ATTACHMENTS || submitting}
                    style={styles.addMediaButton}
                  >
                    <Ionicons name="attach-outline" size={17} color={colors.primaryBright} />
                    <Text style={styles.addMediaText}>Attach</Text>
                  </Pressable>
                </View>
                {selectedMedia.map((asset, index) => {
                  const isVideo = mediaType(asset) === 'video';
                  return (
                    <View key={`${asset.uri}-${index}`} style={styles.selectedMediaRow}>
                      {isVideo ? (
                        <View style={styles.videoThumbnail}>
                          <Ionicons name="videocam-outline" size={19} color={colors.primaryBright} />
                        </View>
                      ) : (
                        <Image source={{ uri: asset.uri }} style={styles.attachmentThumbnail} />
                      )}
                      <View style={styles.attachmentCopy}>
                        <Text style={styles.attachmentName} numberOfLines={1}>{assetName(asset)}</Text>
                        <Text style={styles.attachmentMeta}>{isVideo ? 'VIDEO' : 'IMAGE'} · {formatSize(asset.fileSize)}</Text>
                      </View>
                      <Pressable
                        onPress={() => setSelectedMedia((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        style={styles.removeMediaButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${assetName(asset)}`}
                      >
                        <Ionicons name="close-circle" size={22} color={colors.danger} />
                      </Pressable>
                    </View>
                  );
                })}

                {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
                {uploadProgress ? <Text style={styles.progressText}>{uploadProgress}</Text> : null}
                <Pressable
                  onPress={() => void submitTicket()}
                  disabled={submitting}
                  style={[styles.primaryButton, submitting && styles.buttonDisabled]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: submitting }}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="send-outline" size={17} color="#FFFFFF" />
                  )}
                  <Text style={styles.primaryButtonText}>{submitting ? 'Sending…' : 'Send to support'}</Text>
                </Pressable>
              </ScrollView>
            )}
          </>
        )}
      </KeyboardAvoidingView>

      <Modal
        transparent
        visible={categoryPickerOpen}
        animationType="fade"
        onRequestClose={() => setCategoryPickerOpen(false)}
      >
        <View style={styles.modalScrim}>
          <View style={styles.categoryModal}>
            <Text style={styles.modalTitle}>Choose a category</Text>
            {SUPPORT_CATEGORIES.map((item) => (
              <Pressable
                key={item.value}
                onPress={() => { setCategory(item.value); setCategoryPickerOpen(false); }}
                style={[styles.categoryOption, category === item.value && styles.categoryOptionActive]}
              >
                <Text style={[styles.categoryOptionText, category === item.value && styles.categoryOptionTextActive]}>
                  {item.label}
                </Text>
                {category === item.value ? <Ionicons name="checkmark-circle" size={18} color={colors.primaryBright} /> : null}
              </Pressable>
            ))}
            <Pressable onPress={() => setCategoryPickerOpen(false)} style={styles.modalCancel}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  background: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(3, 6, 14, 0.76)',
  },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.md },
  modeTabs: {
    flexDirection: 'row',
    marginHorizontal: spacing.xl,
    marginTop: spacing.xs,
    padding: 4,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(12, 19, 31, 0.92)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  modeTab: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radius.md,
  },
  modeTabActive: { backgroundColor: 'rgba(56, 182, 255, 0.12)' },
  modeTabText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  modeTabTextActive: { color: colors.primaryBright },
  sectionTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  listIntro: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  headerActions: { alignItems: 'flex-end', gap: spacing.xs },
  refreshButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.88)',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 106, 0.28)',
    backgroundColor: 'rgba(255, 77, 106, 0.08)',
  },
  errorRowText: { flex: 1 },
  retryText: { color: colors.primaryBright, fontSize: 10, fontWeight: '800' },
  noticeText: {
    color: colors.success,
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    fontSize: typography.tiny.fontSize,
    fontWeight: '700',
  },
  ticketList: { gap: spacing.sm },
  ticketCard: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  ticketCardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  ticketHeadingCopy: { flex: 1, gap: 4 },
  ticketTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800', lineHeight: 21 },
  metaText: { color: colors.textFaint, fontSize: 10 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 9, fontWeight: '800' },
  previewText: { color: colors.textMuted, fontSize: typography.tiny.fontSize, lineHeight: 18 },
  ticketCardFooter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  ticketId: { color: colors.textFaint, fontSize: 10, fontWeight: '700', flex: 1 },
  replyCount: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  loadMoreButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(12, 19, 31, 0.86)',
  },
  loadMoreText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, fontWeight: '800' },
  loadingCard: {
    minHeight: 110,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.9)',
  },
  emptyCard: {
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.92)',
  },
  emptyIcon: {
    width: 50,
    height: 50,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 182, 255, 0.12)',
  },
  emptyTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  mutedText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, lineHeight: 17 },
  primaryButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: typography.tiny.fontSize, fontWeight: '800' },
  buttonDisabled: { opacity: 0.45 },
  formIntro: { gap: 4, marginBottom: spacing.xs },
  formTitle: { color: colors.text, fontSize: 21, fontWeight: '900' },
  fieldLabel: { color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '800', marginBottom: -spacing.xs },
  selectField: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  selectIcon: {
    width: 31,
    height: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(56, 182, 255, 0.1)',
  },
  selectText: { flex: 1, color: colors.text, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  textInput: {
    minHeight: 48,
    color: colors.text,
    fontSize: typography.small.fontSize,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.md,
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  descriptionInput: { minHeight: 140, paddingTop: spacing.md, lineHeight: 21 },
  characterCount: { alignSelf: 'flex-end', color: colors.textFaint, fontSize: 10, marginTop: -spacing.sm },
  attachmentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  addMediaButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.3)',
    backgroundColor: 'rgba(56, 182, 255, 0.08)',
  },
  addMediaText: { color: colors.primaryBright, fontSize: 10, fontWeight: '800' },
  selectedMediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: 'rgba(12, 19, 31, 0.84)',
  },
  attachmentThumbnail: { width: 42, height: 42, borderRadius: 10, backgroundColor: colors.surface },
  videoThumbnail: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(56, 182, 255, 0.12)',
  },
  attachmentCopy: { flex: 1, gap: 3 },
  attachmentName: { color: colors.text, fontSize: 10, fontWeight: '700' },
  attachmentMeta: { color: colors.textFaint, fontSize: 9, fontWeight: '700' },
  removeMediaButton: { padding: spacing.xs },
  progressText: { color: colors.primaryBright, fontSize: typography.tiny.fontSize, textAlign: 'center' },
  errorText: { color: colors.danger, fontSize: typography.tiny.fontSize, lineHeight: 18 },
  modalScrim: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: spacing.md,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
  },
  categoryModal: {
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: '#101827',
  },
  modalTitle: { color: colors.text, fontSize: typography.body.fontSize, fontWeight: '900', padding: spacing.sm },
  categoryOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  categoryOptionActive: { backgroundColor: 'rgba(56, 182, 255, 0.1)' },
  categoryOptionText: { color: colors.textMuted, fontSize: typography.tiny.fontSize },
  categoryOptionTextActive: { color: colors.primaryBright, fontWeight: '800' },
  modalCancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
  modalCancelText: { color: colors.textFaint, fontSize: typography.tiny.fontSize, fontWeight: '700' },
  ticketHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  messageBubble: {
    flex: 1,
    flexShrink: 1,
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: 'rgba(12, 19, 31, 0.94)',
  },
  messageLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  userMessageLine: { justifyContent: 'flex-end' },
  messageAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  userAvatar: { backgroundColor: colors.primarySoft, borderColor: 'rgba(56, 182, 255, 0.3)' },
  teamAvatar: { backgroundColor: 'rgba(168, 85, 247, 0.14)', borderColor: 'rgba(168, 85, 247, 0.32)' },
  messageAvatarImage: { width: '100%', height: '100%' },
  avatarInitial: { color: colors.primaryBright, fontSize: 13, fontWeight: '800' },
  userBubble: { borderColor: 'rgba(56, 182, 255, 0.22)' },
  teamBubble: { borderColor: 'rgba(168, 85, 247, 0.28)', backgroundColor: 'rgba(29, 21, 43, 0.94)' },
  messageHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  messageAuthor: { color: colors.textMuted, fontSize: 10, fontWeight: '800', flex: 1 },
  teamAuthor: { color: colors.authPurple },
  messageDate: { color: colors.textFaint, fontSize: 9 },
  messageBody: { color: colors.text, fontSize: typography.small.fontSize, lineHeight: 21 },
  attachments: { gap: spacing.xs },
  attachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  pressed: { opacity: 0.76 },
  olderButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  olderButtonText: { color: colors.primaryBright, fontSize: 10, fontWeight: '800' },
  noReplies: { color: colors.textFaint, fontSize: typography.tiny.fontSize, textAlign: 'center', padding: spacing.md },
  replyComposer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(12, 19, 31, 0.96)',
  },
  replyInput: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    color: colors.text,
    fontSize: typography.small.fontSize,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  sendReplyButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.primary,
  },
});
